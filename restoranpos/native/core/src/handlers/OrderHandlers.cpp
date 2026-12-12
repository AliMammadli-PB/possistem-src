#include "pos/services/SunmiOutbox.hpp"
#include <algorithm>
#include <vector>
#include "pos/services/LicenseService.hpp"

#include "pos/printing/KitchenStations.hpp"
#include "pos/Crypto.hpp"
#include "pos/Error.hpp"
#include "pos/Logging.hpp"
#include "pos/handlers/Handlers.hpp"
#include "pos/protocol_generated.hpp"
#include "pos/services/BusinessDayService.hpp"
#include "pos/services/Idempotency.hpp"
#include "pos/services/InventoryService.hpp"
#include "pos/services/OrderService.hpp"
#include "pos/services/Pricing.hpp"

namespace pos::handlers {
namespace {

std::shared_ptr<spdlog::logger> logger() {
    static auto log = logging::get("core");
    return log;
}

std::vector<std::string> modifierIdsFrom(const Json& payload) {
    std::vector<std::string> ids;
    if (!payload.contains("modifiers") || !payload["modifiers"].is_array()) return ids;

    for (const auto& entry : payload["modifiers"]) {
        if (entry.is_string()) {
            ids.push_back(entry.get<std::string>());
        } else if (entry.is_object() && entry.contains("modifierId")) {
            ids.push_back(entry["modifierId"].get<std::string>());
        }
    }
    return ids;
}

/** Fetches the order item and verifies it belongs to the given order. */
Json requireItem(Context& ctx, const std::string& orderId, const std::string& itemId) {
    auto stmt = ctx.db().prepare(
        "SELECT id, status, quantity, unit_price_minor, modifier_total_minor, complimentary, "
        "       COALESCE(product_id, '') AS product_id, COALESCE(name_snapshot, '') AS name_snapshot "
        "FROM order_items WHERE id = :itemId AND order_id = :orderId");
    stmt.bind(":itemId", itemId).bind(":orderId", orderId);

    if (!stmt.step()) {
        throw PosError(std::string(protocol::err::kNotFound), "Order item was not found");
    }
    return stmt.row();
}

/**
 * A dish voided after it went to the kitchen: the cooks work from paper, so every printer the dish was sent to
 * (main kitchen, or its extra station; a set menu's parts each to their own) gets a "LƏĞV" ticket naming the table,
 * how many were voided, why, and how many stay on the table. Queued in the caller's transaction, like submit.
 */
bool queueVoidTickets(Context& ctx, const std::string& orderId, const std::string& voidedLineId,
                      std::int64_t quantity, std::int64_t keep, const std::string& reason) {
    auto info = ctx.db().prepare(
        "SELECT o.product_id, COALESCE(m.category_id, ''), "
        "       COALESCE((SELECT c.parent_id FROM menu_categories c WHERE c.id = m.category_id), '') "
        "FROM order_items o LEFT JOIN menu_items m ON m.id = o.product_id WHERE o.id = :id");
    info.bind(":id", voidedLineId);
    if (!info.step()) return false;
    const std::string productId = info.columnText(0), categoryId = info.columnText(1), parentId = info.columnText(2);
    const auto stations = printing::parseKitchenStations(ctx.setting("kitchen.stations", "[]"));
    std::vector<const printing::KitchenStation*> targets;
    const auto add = [&](const printing::KitchenStation* station) {
        if (std::find(targets.begin(), targets.end(), station) == targets.end()) targets.push_back(station);
    };
    const auto parts = printing::menuParts(ctx.db(), productId);
    if (parts.empty()) add(printing::stationFor(stations, productId, categoryId, parentId));
    for (const auto& part : parts) add(printing::stationFor(stations, part.productId, part.categoryId, part.parentCategoryId));
    const auto now = nowMs();
    for (const auto* target : targets) {
        Json payload{{"void", true}, {"itemIds", Json::array({voidedLineId})}, {"voidQuantity", quantity},
                     {"keepQuantity", keep}, {"reason", reason}};
        if (target) {
            payload["station"] = target->id;
            payload["stationName"] = target->name;
        }
        auto job = ctx.db().prepare(
            "INSERT INTO print_jobs (id, order_id, kind, target_printer, status, payload, "
            "        next_attempt_at, created_at, updated_at) "
            "VALUES (:id, :orderId, 'kitchen_ticket', :printer, 'queued', :payload, :now, :now, :now)");
        job.bind(":id", crypto::uuid4())
            .bind(":orderId", orderId)
            .bind(":printer", target ? target->printer : ctx.setting("printer.kitchen", "auto"))
            .bind(":payload", payload.dump())
            .bind(":now", now);
        job.exec();
    }
    return !targets.empty();
}

}  // namespace

void registerOrders(const ContextPtr& ctx) {
    auto& server = ctx->server();

    // ------------------------------------------------------------------ create
    server.registerHandler(
        std::string(protocol::method::kOrdersCreate), [ctx](const ipc::Request& request) {
            services::LicenseService(*ctx).requirePaidForSale();
            services::BusinessDayService(*ctx).requireOpenTill();
            ctx->requirePermission("order.create");

            const auto tableId = getOr<std::string>(request.payload, "tableId", "");
            const auto guestCount = getOr<std::int64_t>(request.payload, "guestCount", 1);
            require(!tableId.empty(), "tableId is required");
            require(guestCount > 0 && guestCount <= 50, "guestCount must be between 1 and 50");

            services::OrderService orders(*ctx);
            services::Idempotency idempotency(*ctx);

            db::Transaction txn(ctx->db());

            if (auto replay = idempotency.begin(request.idempotencyKey,
                                                std::string(protocol::method::kOrdersCreate),
                                                request.payload)) {
                // A create key belongs to one sitting. Once that bill has moved
                // to another table, been merged away or closed, replaying it
                // hands the waiter somebody else's bill to add items to - which
                // is exactly what happened after a transfer: reopening the now
                // empty table replayed the moved order, and everything added
                // landed on the other table's bill.
                const auto replayedId = [&replay] {
                    const auto it = replay->find("id");
                    return it != replay->end() && it->is_string() ? it->get<std::string>()
                                                                  : std::string();
                }();

                std::string liveTable;
                std::string liveStatus;
                if (!replayedId.empty()) {
                    auto live = ctx->db().prepare(
                        "SELECT COALESCE(table_id, ''), status FROM orders WHERE id = :id");
                    live.bind(":id", replayedId);
                    if (live.step()) {
                        liveTable = live.columnText(0);
                        liveStatus = live.columnText(1);
                    }
                }
                const bool stillOpen = liveStatus == "draft" || liveStatus == "open" ||
                                       liveStatus == "sent" || liveStatus == "partially_paid";
                if (liveTable != tableId || !stillOpen) {
                    throw PosError(std::string(protocol::err::kIdempotencyKeyReuse),
                                   "Bu masanın əvvəlki hesabı köçürülüb və ya bağlanıb - "
                                   "masanı yenidən açın");
                }
                txn.commit();
                return *replay;
            }

            auto table = ctx->db().prepare(
                "SELECT id, label FROM restaurant_tables WHERE id = :tableId AND active = 1");
            table.bind(":tableId", tableId);
            if (!table.step()) throw PosError::of(protocol::err::kTableNotFound);

            // Sales require a deliberately opened till; a new order never opens one.
            services::BusinessDayService days(*ctx);
            const std::string businessDayId = days.requireOpenTill();

            // Reopening the table's existing order is friendlier than an error:
            // two waiters tapping the same table should land in the same bill.
            if (const auto existing = orders.openOrderIdForTable(tableId); !existing.empty()) {
                // Rescues a bill left open across a Z close - without this it
                // would stay attached to the closed day and never reach a report.
                days.adoptOrderIntoDay(existing, businessDayId);

                Json order = orders.load(existing);
                idempotency.complete(request.idempotencyKey, order, "order", existing);
                txn.commit();
                return order;
            }

            const std::string orderId = crypto::uuid4();
            const std::string number = orders.nextOrderNumber();
            const auto now = nowMs();

            auto insert = ctx->db().prepare(
                "INSERT INTO orders (id, order_number, table_id, user_id, shift_id, status, "
                "                    guest_count, idempotency_key, business_day_id, "
                "                    opened_at, updated_at) "
                "VALUES (:id, :number, :tableId, :userId, :shiftId, 'draft', :guests, :key, "
                "        :day, :now, :now)");
            insert.bind(":id", orderId)
                .bind(":number", number)
                .bind(":tableId", tableId)
                .bind(":userId", ctx->session().userId)
                .bindOptional(":shiftId", ctx->session().shiftId)
                .bind(":guests", guestCount)
                .bindOptional(":key", request.idempotencyKey)
                .bind(":day", businessDayId)
                .bind(":now", now);
            insert.exec();
            // The table's deposit (banquet room minimum) comes with every new bill on it.
            {
                auto deposit = ctx->db().prepare(
                    "UPDATE orders SET deposit_minor = (SELECT COALESCE(deposit_minor, 0) FROM restaurant_tables "
                    "WHERE id = :tableId) WHERE id = :id");
                deposit.bind(":tableId", tableId).bind(":id", orderId);
                deposit.exec();
                orders.recalculate(orderId);
            }

            orders.logEvent(orderId, "order.created", Json{{"tableId", tableId}});
            orders.refreshTableStatus(tableId);
            ctx->auditRequired("order.create", "order", orderId,
                       Json{{"tableId", tableId}, {"guestCount", guestCount}});

            Json order = orders.load(orderId);
            idempotency.complete(request.idempotencyKey, order, "order", orderId);
            txn.commit();

            ctx->server().emitEvent(protocol::event::kTablesUpdated, Json{{"tableIds", {tableId}}});
            return order;
        });

    // --------------------------------------------------------------- read side
    server.registerHandler(
        std::string(protocol::method::kOrdersGet), [ctx](const ipc::Request& request) {
            ctx->requirePermission("order.view");
            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            require(!orderId.empty(), "orderId is required");
            return services::OrderService(*ctx).load(orderId);
        });

    server.registerHandler(
        std::string(protocol::method::kOrdersList), [ctx](const ipc::Request& request) {
            ctx->requirePermission("order.view");

            const auto status = getOr<std::string>(request.payload, "status", "");
            const auto tableId = getOr<std::string>(request.payload, "tableId", "");
            const auto limit = std::min<std::int64_t>(getOr<std::int64_t>(request.payload, "limit", 50), 200);

            std::string sql =
                "SELECT o.id, o.order_number AS orderNumber, o.table_id AS tableId, "
                "       t.label AS tableLabel, u.full_name AS waiterName, o.status, "
                "       o.guest_count AS guestCount, o.total_minor AS totalMinor, "
                "       o.paid_minor AS paidMinor, o.opened_at AS openedAt, "
                "       o.submitted_at AS submittedAt, "
                "       (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id "
                "        AND i.status != 'voided') AS itemCount "
                "FROM orders o "
                "LEFT JOIN restaurant_tables t ON t.id = o.table_id "
                "LEFT JOIN users u ON u.id = o.user_id WHERE 1=1";

            if (!status.empty()) sql += " AND o.status = :status";
            if (!tableId.empty()) sql += " AND o.table_id = :tableId";
            sql += " ORDER BY o.opened_at DESC LIMIT :limit";

            auto stmt = ctx->db().prepare(sql);
            if (!status.empty()) stmt.bind(":status", status);
            if (!tableId.empty()) stmt.bind(":tableId", tableId);
            stmt.bind(":limit", limit);

            return Json{{"orders", stmt.rows()}};
        });

    // ---------------------------------------------------------------- add item
    server.registerHandler(
        std::string(protocol::method::kOrdersAddItem), [ctx](const ipc::Request& request) {
            services::LicenseService(*ctx).requirePaidForSale();
            services::BusinessDayService(*ctx).requireOpenTill();
            ctx->requirePermission("order.create");

            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            const auto productId = getOr<std::string>(request.payload, "productId", "");
            const auto quantity = getOr<std::int64_t>(request.payload, "quantity", 1);
            const auto note = getOr<std::string>(request.payload, "note", "");

            require(!orderId.empty(), "orderId is required");
            require(!productId.empty(), "productId is required");
            require(quantity > 0 && quantity <= 99, "quantity must be between 1 and 99");

            services::OrderService orders(*ctx);
            services::Idempotency idempotency(*ctx);

            db::Transaction txn(ctx->db());

            if (auto replay = idempotency.begin(request.idempotencyKey,
                                                std::string(protocol::method::kOrdersAddItem),
                                                request.payload)) {
                txn.commit();
                return *replay;
            }

            orders.requireEditable(orderId);

            auto product = ctx->db().prepare(
                "SELECT id, name_az, price_minor, available, sold_out, course, station "
                "FROM menu_items WHERE id = :productId AND active = 1");
            product.bind(":productId", productId);
            if (!product.step()) {
                throw PosError(std::string(protocol::err::kNotFound), "Product was not found");
            }

            const std::string name = product.columnText(1);
            Money unitPrice = product.columnInt(2);
            // A branch (obyekt) can sell the same product at its own price: the
            // till of this PC says which branch we are in.
            {
                auto branch = ctx->db().prepare(
                    "SELECT p.sale_price_minor FROM item_prices p "
                    "JOIN ingredients i ON i.id = p.ingredient_id AND i.active = 1 AND i.sku = 'MENU-' || :productId "
                    "JOIN cash_accounts a ON a.object_id = p.object_id AND a.kind = 'till' AND a.active = 1 "
                    "WHERE a.terminal_id = :terminal AND a.terminal_id != '' LIMIT 1");
                branch.bind(":productId", productId).bind(":terminal", ctx->saleTerminalId());
                if (branch.step()) unitPrice = branch.columnInt(0);
            }
            const bool available = product.columnInt(3) != 0;
            const bool soldOut = product.columnInt(4) != 0;
            const std::string defaultCourse = product.columnText(5);

            if (!available || soldOut) {
                throw PosError(std::string(protocol::err::kSoldOut), name + " is sold out");
            }

            // Server-authoritative modifier validation: required groups, min/max
            // and single-select are enforced here, not in the UI.
            const auto modifiers = orders.resolveModifiers(productId, modifierIdsFrom(request.payload));

            Money modifierDelta = 0;
            for (const auto& modifier : modifiers) modifierDelta += modifier.priceDelta;

            const auto now = nowMs();

            // Merge into an existing draft line with the same product, note and
            // modifiers so "Burger x4" appears instead of four separate lines.
            std::string mergedItemId;
            {
                auto existing = ctx->db().prepare(
                    "SELECT i.id, i.quantity FROM order_items i "
                    "WHERE i.order_id = :orderId AND i.product_id = :productId "
                    "  AND i.status = 'draft' AND i.note = :note");
                existing.bind(":orderId", orderId)
                    .bind(":productId", productId)
                    .bind(":note", note);

                // Build a sorted key from the incoming modifier ids for comparison.
                std::vector<std::string> incomingModIds;
                for (const auto& m : modifiers) incomingModIds.push_back(m.id);
                std::sort(incomingModIds.begin(), incomingModIds.end());

                while (existing.step()) {
                    const std::string candidateId = existing.columnText(0);
                    const std::int64_t existingQty = existing.columnInt(1);

                    auto mods = ctx->db().prepare(
                        "SELECT modifier_id FROM order_item_modifiers "
                        "WHERE order_item_id = :itemId ORDER BY modifier_id");
                    mods.bind(":itemId", candidateId);
                    std::vector<std::string> candidateModIds;
                    while (mods.step()) candidateModIds.push_back(mods.columnText(0));

                    if (candidateModIds == incomingModIds) {
                        const std::int64_t newQty = existingQty + quantity;
                        require(newQty <= 99, "quantity must be between 1 and 99");
                        const Money lineTotal = services::lineTotal(unitPrice, modifierDelta, newQty);

                        auto upd = ctx->db().prepare(
                            "UPDATE order_items SET quantity = :qty, "
                            "       modifier_total_minor = :modTotal, "
                            "       line_total_minor = :lineTotal, "
                            "       updated_at = :now WHERE id = :id");
                        upd.bind(":qty", newQty)
                            .bind(":modTotal", modifierDelta * newQty)
                            .bind(":lineTotal", lineTotal)
                            .bind(":now", now)
                            .bind(":id", candidateId);
                        upd.exec();
                        mergedItemId = candidateId;
                        break;
                    }
                }
            }

            std::string itemId;
            if (!mergedItemId.empty()) {
                itemId = mergedItemId;
            } else {
                auto seqStmt = ctx->db().prepare(
                    "SELECT COALESCE(MAX(line_seq), 0) + 1 FROM order_items WHERE order_id = :orderId");
                seqStmt.bind(":orderId", orderId);
                const std::int64_t lineSeq = seqStmt.step() ? seqStmt.columnInt(0) : 1;

                itemId = crypto::uuid4();
                const Money lineTotal = services::lineTotal(unitPrice, modifierDelta, quantity);

                auto insert = ctx->db().prepare(
                    "INSERT INTO order_items (id, order_id, product_id, line_seq, name_snapshot, "
                    "        unit_price_minor, quantity, modifier_total_minor, line_total_minor, "
                    "        status, seat, course, note, created_at, updated_at) "
                    "VALUES (:id, :orderId, :productId, :seq, :name, :unitPrice, :quantity, "
                    "        :modifierTotal, :lineTotal, 'draft', :seat, :course, :note, :now, :now)");
                insert.bind(":id", itemId)
                    .bind(":orderId", orderId)
                    .bind(":productId", productId)
                    .bind(":seq", lineSeq)
                    .bind(":name", name)
                    .bind(":unitPrice", unitPrice)
                    .bind(":quantity", quantity)
                    .bind(":modifierTotal", modifierDelta * quantity)
                    .bind(":lineTotal", lineTotal)
                    .bind(":note", note)
                    .bind(":now", now);

                if (hasField(request.payload, "seat")) {
                    insert.bind(":seat", request.payload["seat"].get<std::int64_t>());
                } else {
                    insert.bind(":seat", nullptr);
                }
                insert.bind(":course", getOr<std::string>(request.payload, "course", defaultCourse));
                insert.exec();

                for (const auto& modifier : modifiers) {
                    auto link = ctx->db().prepare(
                        "INSERT INTO order_item_modifiers (id, order_item_id, modifier_id, "
                        "        group_name_snapshot, name_snapshot, price_delta_minor) "
                        "VALUES (:id, :itemId, :modifierId, :groupName, :name, :delta)");
                    link.bind(":id", crypto::uuid4())
                        .bind(":itemId", itemId)
                        .bind(":modifierId", modifier.id)
                        .bind(":groupName", modifier.groupName)
                        .bind(":name", modifier.name)
                        .bind(":delta", modifier.priceDelta);
                    link.exec();
                }
            }

            orders.recalculate(orderId);
            orders.logEvent(orderId, "item.added",
                            Json{{"itemId", itemId}, {"productId", productId}, {"quantity", quantity}});
            ctx->auditRequired("order.addItem", "order_item", itemId,
                       Json{{"orderId", orderId},
                            {"productId", productId},
                            {"name", name},
                            {"quantity", quantity},
                            {"unitPriceMinor", unitPrice}});

            Json order = orders.load(orderId);
            idempotency.complete(request.idempotencyKey, order, "order", orderId);
            txn.commit();

            return order;
        });

    // ------------------------------------------------------------- edit an item
    server.registerHandler(
        std::string(protocol::method::kOrdersUpdateItemQuantity),
        [ctx](const ipc::Request& request) {
            services::BusinessDayService(*ctx).requireOpenTill();
            ctx->requirePermission("order.create");

            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            const auto itemId = getOr<std::string>(request.payload, "itemId", "");
            const auto quantity = getOr<std::int64_t>(request.payload, "quantity", 1);
            require(quantity > 0 && quantity <= 99, "quantity must be between 1 and 99");

            services::OrderService orders(*ctx);
            db::Transaction txn(ctx->db());

            orders.requireEditable(orderId);
            Json item = requireItem(*ctx, orderId, itemId);

            if (item.value("status", "") == "voided") {
                throw PosError(std::string(protocol::err::kOrderState),
                               "A voided item cannot be changed");
            }

            const Money unitPrice = item.value("unit_price_minor", 0);
            const std::int64_t oldQuantity = std::max<std::int64_t>(1, item.value("quantity", 1));
            const Money perUnitModifier = item.value("modifier_total_minor", 0) / oldQuantity;

            auto update = ctx->db().prepare(
                "UPDATE order_items SET quantity = :quantity, "
                "       modifier_total_minor = :modifierTotal, line_total_minor = :lineTotal, "
                "       updated_at = :now WHERE id = :itemId");
            update.bind(":quantity", quantity)
                .bind(":modifierTotal", perUnitModifier * quantity)
                .bind(":lineTotal", services::lineTotal(unitPrice, perUnitModifier, quantity))
                .bind(":now", nowMs())
                .bind(":itemId", itemId);
            update.exec();

            orders.recalculate(orderId);
            orders.logEvent(orderId, "item.quantity",
                            Json{{"itemId", itemId}, {"quantity", quantity}});
            // Both quantities, because "it was two, now it is one" is the whole
            // question when a bill is disputed.
            ctx->auditRequired("order.updateItemQuantity", "order_item", itemId,
                       Json{{"orderId", orderId},
                            {"name", item.value("name_snapshot", "")},
                            {"from", oldQuantity},
                            {"to", quantity}});

            Json order = orders.load(orderId);
            txn.commit();
            return order;
        });

    const auto simpleItemUpdate = [ctx](const char* method, const char* sql,
                                        const char* eventName,
                                        std::function<void(db::Statement&, const Json&)> bindValue) {
        ctx->server().registerHandler(
            method, [ctx, sql, eventName, bindValue](const ipc::Request& request) {
                ctx->requirePermission("order.create");

                const auto orderId = getOr<std::string>(request.payload, "orderId", "");
                const auto itemId = getOr<std::string>(request.payload, "itemId", "");

                services::OrderService orders(*ctx);
                db::Transaction txn(ctx->db());

                orders.requireEditable(orderId);
                requireItem(*ctx, orderId, itemId);

                auto stmt = ctx->db().prepare(sql);
                bindValue(stmt, request.payload);
                stmt.bind(":now", nowMs()).bind(":itemId", itemId);
                stmt.exec();

                orders.logEvent(orderId, eventName, Json{{"itemId", itemId}});
                Json order = orders.load(orderId);
                txn.commit();
                return order;
            });
    };

    simpleItemUpdate(
        "orders.setItemNote",
        "UPDATE order_items SET note = :note, updated_at = :now WHERE id = :itemId",
        "item.note",
        [](db::Statement& stmt, const Json& payload) {
            stmt.bind(":note", getOr<std::string>(payload, "note", ""));
        });

    simpleItemUpdate(
        "orders.setItemSeat",
        "UPDATE order_items SET seat = :seat, updated_at = :now WHERE id = :itemId",
        "item.seat",
        [](db::Statement& stmt, const Json& payload) {
            if (hasField(payload, "seat")) stmt.bind(":seat", payload["seat"].get<std::int64_t>());
            else stmt.bind(":seat", nullptr);
        });

    simpleItemUpdate(
        "orders.setItemCourse",
        "UPDATE order_items SET course = :course, updated_at = :now WHERE id = :itemId",
        "item.course",
        [](db::Statement& stmt, const Json& payload) {
            const auto course = getOr<std::string>(payload, "course", "");
            if (course.empty()) stmt.bind(":course", nullptr);
            else stmt.bind(":course", course);
        });

    simpleItemUpdate(
        "orders.holdItem",
        "UPDATE order_items SET held = :held, status = CASE WHEN :held = 1 THEN 'held' "
        "       ELSE 'draft' END, updated_at = :now WHERE id = :itemId",
        "item.hold",
        [](db::Statement& stmt, const Json& payload) {
            stmt.bind(":held", getOr<bool>(payload, "held", true));
        });

    // ------------------------------------------------------------- remove/void
    server.registerHandler(
        std::string(protocol::method::kOrdersRemoveItem), [ctx](const ipc::Request& request) {
            ctx->requirePermission("order.create");

            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            const auto itemId = getOr<std::string>(request.payload, "itemId", "");

            services::OrderService orders(*ctx);
            db::Transaction txn(ctx->db());

            orders.requireEditable(orderId);
            Json item = requireItem(*ctx, orderId, itemId);

            // Once a line has gone to the kitchen the food exists; removing it
            // silently would lose the cost. That path requires a manager void.
            if (item.value("status", "") != "draft") {
                throw PosError(std::string(protocol::err::kOrderState),
                               "This item has already been sent to the kitchen. Use void instead.");
            }

            auto remove = ctx->db().prepare("DELETE FROM order_items WHERE id = :itemId");
            remove.bind(":itemId", itemId);
            remove.exec();

            orders.recalculate(orderId);
            orders.logEvent(orderId, "item.removed", Json{{"itemId", itemId}});
            // The row is gone, so the audit entry is the only surviving record of
            // what was on the order and for how much.
            ctx->auditRequired("order.removeItem", "order_item", itemId,
                       Json{{"orderId", orderId},
                            {"name", item.value("name_snapshot", "")},
                            {"quantity", item.value("quantity", 0)},
                            {"lineTotalMinor", item.value("line_total_minor", 0)}});

            Json order = orders.load(orderId);
            txn.commit();
            return order;
        });

    server.registerHandler(
        std::string(protocol::method::kOrdersVoidItem), [ctx](const ipc::Request& request) {
            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            const auto itemId = getOr<std::string>(request.payload, "itemId", "");
            const auto reason = getOr<std::string>(request.payload, "reason", "");
            const auto managerPin = getOr<std::string>(request.payload, "managerPin", "");

            require(!reason.empty(), "A reason is required to void an item");

            const std::string approver =
                ctx->requireManagerApproval("order.void", managerPin, "order.voidItem");

            services::OrderService orders(*ctx);
            db::Transaction txn(ctx->db());

            orders.requireEditable(orderId);
            // One void may cover several lines of the same dish ("5 kabab" sent as five taps): they are voided
            // together and the kitchen gets ONE ticket "LƏĞV: 5 x Kabab", not five.
            std::vector<std::pair<std::string, std::int64_t>> targets;
            if (request.payload.contains("lines") && request.payload["lines"].is_array()) {
                for (const auto& l : request.payload["lines"])
                    targets.emplace_back(l.value("itemId", std::string()), l.value("quantity", std::int64_t{0}));
            } else {
                targets.emplace_back(itemId, getOr<std::int64_t>(request.payload, "quantity", 0));
            }
            require(!targets.empty() && targets.size() <= 200, "Ləğv siyahısı düzgün deyil");
            std::string ticketLineId, dishProduct, dishName;
            std::int64_t kitchenQuantity = 0;
            for (const auto& target : targets) {
                const std::string& itemId = target.first;
                for (const auto& other : targets) require(&other == &target || other.first != itemId, "Eyni sətir iki dəfə seçilib");
                const Json item = requireItem(*ctx, orderId, itemId);
                require(item.value("status", "") != "voided", "Bu məhsul artıq ləğv olunub");
                const std::string productId = item.value("product_id", std::string()), name = item.value("name_snapshot", std::string());
                if (&target == &targets.front()) { dishProduct = productId; dishName = name; }
                require(dishProduct.empty() ? name == dishName : productId == dishProduct, "Bir ləğvdə yalnız eyni məhsul ola bilər");
                // Optional: void only some of the line ("3 lahmacun, 1 ləğv"). The voided pieces become their own
                // voided line (reason, approver, reports); the rest stays on the bill and in the kitchen.
                const std::int64_t lineQuantity = std::max<std::int64_t>(1, item.value("quantity", 1));
                const std::int64_t voidQuantity = target.second;
                require(voidQuantity >= 0 && voidQuantity <= lineQuantity, "Ləğv sayı düzgün deyil");
                const bool partial = voidQuantity > 0 && voidQuantity < lineQuantity;

                // The kitchen hears about it only if it already has the dish: a draft never left the till, and a
                // served dish is on the table (that void corrects the bill, the cooks have nothing to stop).
                const std::string itemStatus = item.value("status", "");
                const bool kitchenHasIt = itemStatus != "draft" && itemStatus != "held" && itemStatus != "served";
                const std::string voidedLineId = partial ? crypto::uuid4() : itemId;
                if (partial) {
                    const Money unitPrice = item.value("unit_price_minor", Money{0});
                    const Money perUnitModifier = item.value("modifier_total_minor", Money{0}) / lineQuantity;
                    const std::int64_t keep = lineQuantity - voidQuantity;
                    auto seq = ctx->db().prepare("SELECT COALESCE(MAX(line_seq), 0) + 1 FROM order_items WHERE order_id = :orderId");
                    seq.bind(":orderId", orderId);
                    seq.step();
                    const std::int64_t nextSeq = seq.columnInt(0);
                    const auto now = nowMs();
                    auto split = ctx->db().prepare(
                        "INSERT INTO order_items (id, order_id, product_id, line_seq, name_snapshot, unit_price_minor, "
                        "  quantity, modifier_total_minor, line_total_minor, status, seat, course, note, held, complimentary, "
                        "  void_reason, voided_by, sent_at, created_at, updated_at, is_gift, gift_campaign_id, original_price_minor) "
                        "SELECT :newId, order_id, product_id, :seq, name_snapshot, unit_price_minor, :quantity, :modifierTotal, "
                        "  :lineTotal, 'voided', seat, course, note, held, complimentary, :reason, :approver, sent_at, created_at, "
                        "  :now, is_gift, gift_campaign_id, original_price_minor FROM order_items WHERE id = :itemId");
                    split.bind(":newId", voidedLineId)
                        .bind(":seq", nextSeq)
                        .bind(":quantity", voidQuantity)
                        .bind(":modifierTotal", perUnitModifier * voidQuantity)
                        .bind(":lineTotal", services::lineTotal(unitPrice, perUnitModifier, voidQuantity))
                        .bind(":reason", reason)
                        .bind(":approver", approver)
                        .bind(":now", now)
                        .bind(":itemId", itemId);
                    split.exec();
                    auto shrink = ctx->db().prepare(
                        "UPDATE order_items SET quantity = :quantity, modifier_total_minor = :modifierTotal, "
                        "       line_total_minor = :lineTotal, updated_at = :now WHERE id = :itemId");
                    shrink.bind(":quantity", keep)
                        .bind(":modifierTotal", perUnitModifier * keep)
                        .bind(":lineTotal", services::lineTotal(unitPrice, perUnitModifier, keep))
                        .bind(":now", now)
                        .bind(":itemId", itemId);
                    shrink.exec();
                } else {
                    auto update = ctx->db().prepare(
                        "UPDATE order_items SET status = 'voided', void_reason = :reason, "
                        "       voided_by = :approver, updated_at = :now WHERE id = :itemId");
                    update.bind(":reason", reason)
                        .bind(":approver", approver)
                        .bind(":now", nowMs())
                        .bind(":itemId", itemId);
                    update.exec();

                    // Pull the matching kitchen ticket so the pass stops making it.
                    auto cancelJob = ctx->db().prepare(
                        "UPDATE kitchen_jobs SET status = 'completed', completed_at = :now "
                        "WHERE order_item_id = :itemId AND status != 'completed'");
                    cancelJob.bind(":now", nowMs()).bind(":itemId", itemId);
                    cancelJob.exec();
                }

                if (kitchenHasIt) {
                    if (ticketLineId.empty()) ticketLineId = voidedLineId;
                    kitchenQuantity += partial ? voidQuantity : lineQuantity;
                }
                orders.logEvent(orderId, "item.voided",
                                Json{{"itemId", itemId}, {"reason", reason}, {"approvedBy", approver},
                                     {"quantity", partial ? voidQuantity : lineQuantity}, {"kitchenTicket", kitchenHasIt}});
                ctx->auditRequired("order.void_item", "order_item", itemId,
                           Json{{"orderId", orderId}, {"reason", reason}, {"name", name},
                                {"quantity", partial ? voidQuantity : lineQuantity},
                                {"lineTotalMinor", partial
                                    ? services::lineTotal(item.value("unit_price_minor", Money{0}),
                                        item.value("modifier_total_minor", Money{0}) / lineQuantity, voidQuantity)
                                    : item.value("line_total_minor", Money{0})}}, approver);
            }

            // "Masada qalır": what is still on this bill of the same dish, across all its lines.
            std::int64_t keepQuantity = 0;
            {
                auto left = ctx->db().prepare(
                    "SELECT COALESCE(SUM(quantity), 0) FROM order_items WHERE order_id = :orderId "
                    "AND (CASE WHEN :productId != '' THEN COALESCE(product_id, '') = :productId "
                    "ELSE COALESCE(name_snapshot, '') = :name END) AND status != 'voided'");
                left.bind(":orderId", orderId).bind(":productId", dishProduct).bind(":name", dishName);
                if (left.step()) keepQuantity = left.columnInt(0);
            }
            const bool ticket = !ticketLineId.empty() &&
                queueVoidTickets(*ctx, orderId, ticketLineId, kitchenQuantity, keepQuantity, reason);

            orders.recalculate(orderId);

            Json order = orders.load(orderId);
            txn.commit();

            if (ticket) {
                drainPrintQueue(*ctx);
                ctx->server().emitEvent(protocol::event::kPrintUpdated, Json{{"orderId", orderId}});
            }
            ctx->server().emitEvent(protocol::event::kKdsUpdated, Json{{"orderIds", {orderId}}});
            return order;
        });

    // One line's price changed on this bill only (the menu stays): "bu dəfə lahmacun 4 ₼".
    // Same approval as a discount; the price before the change is kept in original_price_minor.
    server.registerHandler(
        std::string(protocol::method::kOrdersSetItemPrice), [ctx](const ipc::Request& request) {
            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            const auto itemId = getOr<std::string>(request.payload, "itemId", "");
            const Money unitPrice = getOr<Money>(request.payload, "unitPriceMinor", -1);
            const auto reason = getOr<std::string>(request.payload, "reason", "");
            const auto managerPin = getOr<std::string>(request.payload, "managerPin", "");
            require(unitPrice >= 0 && unitPrice <= Money{100000000}, "Qiymət düzgün deyil");

            const std::string approver =
                ctx->requireManagerApproval("order.discount", managerPin, "order.setItemPrice");

            services::OrderService orders(*ctx);
            db::Transaction txn(ctx->db());
            orders.requireEditable(orderId);
            const Json item = requireItem(*ctx, orderId, itemId);
            require(item.value("status", "") != "voided", "Ləğv olunmuş məhsulun qiyməti dəyişmir");
            const std::int64_t quantity = std::max<std::int64_t>(1, item.value("quantity", 1));
            const Money oldPrice = item.value("unit_price_minor", Money{0});
            const Money perUnitModifier = item.value("modifier_total_minor", Money{0}) / quantity;

            auto update = ctx->db().prepare(
                "UPDATE order_items SET original_price_minor = COALESCE(original_price_minor, unit_price_minor), "
                "       unit_price_minor = :price, line_total_minor = :lineTotal, updated_at = :now "
                "WHERE id = :itemId");
            update.bind(":price", unitPrice)
                .bind(":lineTotal", services::lineTotal(unitPrice, perUnitModifier, quantity))
                .bind(":now", nowMs())
                .bind(":itemId", itemId);
            update.exec();

            orders.recalculate(orderId);
            orders.logEvent(orderId, "item.price",
                            Json{{"itemId", itemId}, {"fromMinor", oldPrice}, {"toMinor", unitPrice}, {"reason", reason}});
            ctx->auditRequired("order.set_item_price", "order_item", itemId,
                       Json{{"orderId", orderId}, {"name", item.value("name_snapshot", "")},
                            {"fromMinor", oldPrice}, {"toMinor", unitPrice}, {"quantity", quantity}, {"reason", reason}},
                       approver);

            Json order = orders.load(orderId);
            txn.commit();
            ctx->server().emitEvent(protocol::event::kOrdersUpdated, Json{{"orderIds", {orderId}}});
            return order;
        });

    // ----------------------------------------------------------- discount etc.
    server.registerHandler(
        std::string(protocol::method::kOrdersApplyDiscount), [ctx](const ipc::Request& request) {
            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            auto type = getOr<std::string>(request.payload, "type", "");
            auto value = getOr<std::int64_t>(request.payload, "value", 0);
            const auto reason = getOr<std::string>(request.payload, "reason", "");
            const auto managerPin = getOr<std::string>(request.payload, "managerPin", "");
            const bool hasTarget = request.payload.contains("targetTotalMinor") &&
                                   !request.payload["targetTotalMinor"].is_null();
            const auto targetTotal =
                hasTarget ? getOr<std::int64_t>(request.payload, "targetTotalMinor", 0) : Money{0};

            require(type == "percent" || type == "amount" || type == "complimentary" ||
                        type == "target" || type.empty(),
                    "Unsupported discount type");
            if (type == "percent") require(value >= 0 && value <= 100, "Percent must be 0-100");

            const std::string approver =
                ctx->requireManagerApproval("order.discount", managerPin, "order.applyDiscount");

            services::OrderService orders(*ctx);
            db::Transaction txn(ctx->db());
            Json editable = orders.requireEditable(orderId);

            if (hasTarget || type == "target") {
                const Money subtotal = editable.value("subtotalMinor", Money{0});
                const Money paid = editable.value("paidMinor", Money{0});
                require(targetTotal >= paid, "Target cannot be below amount already paid");
                value = services::amountDiscountForTarget(subtotal, targetTotal, orders.taxConfig());
                type = value > 0 ? "amount" : "";
            }

            auto update = ctx->db().prepare(
                "UPDATE orders SET discount_type = :type, discount_value = :value, "
                "       discount_reason = :reason, discount_by = :approver, updated_at = :now "
                "WHERE id = :orderId");
            if (type.empty()) update.bind(":type", nullptr);
            else update.bind(":type", type);
            update.bind(":value", value)
                .bind(":reason", reason)
                .bind(":approver", approver)
                .bind(":now", nowMs())
                .bind(":orderId", orderId);
            update.exec();

            const auto totals = orders.recalculate(orderId);
            orders.logEvent(orderId, "order.discount",
                            Json{{"type", type}, {"value", value}, {"reason", reason}});
            ctx->auditRequired("order.discount", "order", orderId,
                       Json{{"type", type},
                            {"value", value},
                            {"reason", reason},
                            {"discountMinor", totals.discount}, {"beforeMinor", editable.value("totalMinor", Money{0})},
                            {"afterMinor", totals.total}},
                       approver);

            Json order = orders.load(orderId);
            txn.commit();
            ctx->server().emitEvent(protocol::event::kOrdersUpdated, Json{{"orderIds", {orderId}}});
            return order;
        });

    server.registerHandler(
        std::string(protocol::method::kOrdersSetDeposit), [ctx](const ipc::Request& request) {
            ctx->requirePermission("payment.take");
            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            const Money deposit = getOr<Money>(request.payload, "depositMinor", 0);
            require(!orderId.empty(), "orderId is required");
            require(deposit >= 0, "depositMinor must be >= 0");
            require(deposit <= Money{100000000}, "depositMinor is too large");

            services::OrderService orders(*ctx);
            db::Transaction txn(ctx->db());
            const Json editable = orders.requireEditable(orderId);
            require(editable.value("prepaidDepositMinor",Money{0})==0,"Ödənilmiş depozit bu üsulla dəyişdirilə bilməz");

            auto update = ctx->db().prepare(
                "UPDATE orders SET deposit_minor = :deposit, updated_at = :now "
                "WHERE id = :orderId");
            update.bind(":deposit", deposit)
                .bind(":now", nowMs())
                .bind(":orderId", orderId);
            update.exec();

            const auto totals = orders.recalculate(orderId);
            const Money paid = editable.value("paidMinor", Money{0});
            require(totals.total >= paid,
                    "Deposit change cannot reduce total below the paid amount");

            orders.logEvent(orderId, "order.deposit", Json{{"depositMinor", deposit}});
            ctx->audit("order.deposit", "order", orderId,
                       Json{{"depositMinor", deposit}, {"totalMinor", totals.total}});

            Json order = orders.load(orderId);
            txn.commit();
            ctx->server().emitEvent(protocol::event::kOrdersUpdated,
                                    Json{{"orderIds", {orderId}}});
            return order;
        });

    server.registerHandler(
        std::string(protocol::method::kOrdersSetGuestCount), [ctx](const ipc::Request& request) {
            ctx->requirePermission("order.create");

            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            const auto guestCount = getOr<std::int64_t>(request.payload, "guestCount", 1);
            require(guestCount > 0 && guestCount <= 50, "guestCount must be between 1 and 50");

            services::OrderService orders(*ctx);
            db::Transaction txn(ctx->db());
            orders.requireEditable(orderId);

            auto before = ctx->db().prepare("SELECT guest_count FROM orders WHERE id = :orderId");
            before.bind(":orderId", orderId);
            const std::int64_t previous = before.step() ? before.columnInt(0) : 0;

            auto update = ctx->db().prepare(
                "UPDATE orders SET guest_count = :guests, updated_at = :now WHERE id = :orderId");
            update.bind(":guests", guestCount).bind(":now", nowMs()).bind(":orderId", orderId);
            update.exec();

            // Guest count drives the service charge and the per-head figures in
            // the Z report, so an edit to it moves money.
            ctx->audit("order.setGuestCount", "order", orderId,
                       Json{{"from", previous}, {"to", guestCount}});

            Json order = orders.load(orderId);
            txn.commit();
            return order;
        });

    // ------------------------------------------------------------------ submit
    //
    // The atomic heart of the system. Order changes, kitchen jobs, the print
    // job, the sync outbox entry and the audit record all land in ONE
    // transaction: either the kitchen has the ticket and the bill reflects it,
    // or nothing happened at all. The response is only produced after COMMIT
    // returns, so the UI can never show "sent" for work that was rolled back.
    const auto submitOrder = [ctx](const ipc::Request& request) {
            const bool phone = request.method == "orders.submitFromPhone";
            ctx->requirePermission("order.create");
            std::vector<std::string> selectedIds;
            bool releaseHeld = false;
            if (phone) {
                ctx->requirePermission("order.kitchen.send");
                const auto ids = request.payload.find("itemIds");
                require(ids != request.payload.end() && ids->is_array() && !ids->empty() && ids->size() <= 40,
                        "Mətbəxə göndəriləcək məhsulları seçin");
                for (const auto& id : *ids) {
                    require(id.is_string() && !id.get_ref<const std::string&>().empty()
                                             && id.get_ref<const std::string&>().size() <= 80, "Məhsul düzgün deyil");
                    selectedIds.push_back(id.get<std::string>());
                }
                releaseHeld = getOr<bool>(request.payload, "releaseHeld", false);
            }
            services::LicenseService(*ctx).requirePaidForSale();
            services::BusinessDayService(*ctx).requireOpenTill();

            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            require(!orderId.empty(), "orderId is required");

            services::OrderService orders(*ctx);
            services::Idempotency idempotency(*ctx);

            std::string tableId;
            Json result;

            {
                db::Transaction txn(ctx->db());

                if (auto replay = idempotency.begin(request.idempotencyKey,
                                                    request.method,
                                                    request.payload)) {
                    txn.commit();
                    return *replay;
                }

                Json order = orders.requireEditable(orderId);
                tableId = (order["tableId"].is_string() ? order["tableId"].get<std::string>() : std::string{});

                auto pending = ctx->db().prepare(
                    "SELECT id, product_id, name_snapshot, quantity, course "
                    "FROM order_items WHERE order_id = :orderId "
                    "AND (status = 'draft' OR (:releaseHeld = 1 AND status = 'held')) "
                    "ORDER BY line_seq");
                pending.bind(":orderId", orderId).bind(":releaseHeld", releaseHeld ? 1 : 0);

                struct PendingLine {
                    std::string id;
                    std::string productId;
                    std::string name;
                    std::string course;
                };
                std::vector<PendingLine> lines;
                while (pending.step()) {
                    const auto id = pending.columnText(0);
                    if (phone && std::find(selectedIds.begin(), selectedIds.end(), id) == selectedIds.end()) continue;
                    lines.push_back({id, pending.columnText(1),
                                     pending.columnText(2), pending.columnText(4)});
                }

                if (lines.empty()) {
                    throw PosError(std::string(protocol::err::kOrderEmpty),
                                   "Mətbəxə göndəriləcək yeni məhsul yoxdur");
                }

                const auto now = nowMs();

                // Extra kitchen printers (Settings -> Printer): dishes of the
                // categories assigned to one print on its own ticket.
                const auto stations =
                    printing::parseKitchenStations(ctx->setting("kitchen.stations", "[]"));
                std::vector<std::pair<const printing::KitchenStation*, std::vector<std::string>>> stationLines;
                std::vector<std::string> mainKitchenIds;

                for (const auto& line : lines) {
                    auto markSent = ctx->db().prepare(
                        "UPDATE order_items SET status = 'sent', held = 0, sent_at = :now, updated_at = :now "
                        "WHERE id = :itemId");
                    markSent.bind(":now", now).bind(":itemId", line.id);
                    markSent.exec();

                    auto station = ctx->db().prepare(
                        "SELECT station, prep_minutes, category_id, "
                        "       COALESCE((SELECT c.parent_id FROM menu_categories c WHERE c.id = menu_items.category_id), '') "
                        "FROM menu_items WHERE id = :productId");
                    station.bind(":productId", line.productId);
                    std::string stationName = "kitchen";
                    std::int64_t prepMinutes = 15;
                    std::string categoryId;
                    std::string parentCategoryId;
                    if (station.step()) {
                        stationName = station.columnText(0);
                        prepMinutes = station.columnInt(1);
                        categoryId = station.columnText(2);
                        parentCategoryId = station.columnText(3);
                    }
                    const auto route = [&](const printing::KitchenStation* extra) {
                        if (!extra) {
                            if (std::find(mainKitchenIds.begin(), mainKitchenIds.end(), line.id) ==
                                mainKitchenIds.end()) {
                                mainKitchenIds.push_back(line.id);
                            }
                            return;
                        }
                        auto group = std::find_if(stationLines.begin(), stationLines.end(),
                                                  [&](const auto& entry) { return entry.first == extra; });
                        if (group == stationLines.end()) {
                            stationLines.push_back({extra, {}});
                            group = std::prev(stationLines.end());
                        }
                        if (std::find(group->second.begin(), group->second.end(), line.id) == group->second.end()) {
                            group->second.push_back(line.id);
                        }
                    };
                    // A set menu goes where its parts go: the dönər to the kitchen, the cola to the bar.
                    const auto parts = printing::menuParts(ctx->db(), line.productId);
                    if (parts.empty()) {
                        route(printing::stationFor(stations, line.productId, categoryId, parentCategoryId));
                    }
                    for (const auto& part : parts) {
                        route(printing::stationFor(stations, part.productId, part.categoryId, part.parentCategoryId));
                    }

                    auto job = ctx->db().prepare(
                        "INSERT INTO kitchen_jobs (id, order_id, order_item_id, station, status, "
                        "        course, created_at, target_minutes) "
                        "VALUES (:id, :orderId, :itemId, :station, 'new', :course, :now, :target)");
                    job.bind(":id", crypto::uuid4())
                        .bind(":orderId", orderId)
                        .bind(":itemId", line.id)
                        .bind(":station", stationName)
                        .bindOptional(":course", line.course)
                        .bind(":now", now)
                        .bind(":target", prepMinutes);
                    job.exec();
                }

                auto updateOrder = ctx->db().prepare(
                    "UPDATE orders SET status = 'sent', "
                    "       submitted_at = COALESCE(submitted_at, :now), updated_at = :now "
                    "WHERE id = :orderId");
                updateOrder.bind(":now", now).bind(":orderId", orderId);
                updateOrder.exec();

                // The kitchen ticket is queued inside the same transaction, so a
                // printer outage can never lose an order that the guest was told
                // had been sent.
                // With dish printers set up but no "all dishes" kitchen printer, the
                // other dishes (drinks) have nowhere to print: a ticket for them
                // would only wait two hours for a printer nobody chose.
                const auto mainPrinter = ctx->setting("printer.kitchen", "auto");
                const bool noMainKitchen = !stations.empty() && (mainPrinter.empty() || mainPrinter == "auto");
                if (!mainKitchenIds.empty() && !noMainKitchen) {
                    auto printJob = ctx->db().prepare(
                        "INSERT INTO print_jobs (id, order_id, kind, target_printer, status, payload, "
                        "        next_attempt_at, created_at, updated_at) "
                        "VALUES (:id, :orderId, 'kitchen_ticket', :printer, 'queued', :payload, :now, :now, :now)");
                    printJob.bind(":id", crypto::uuid4())
                        .bind(":orderId", orderId)
                        // `auto` rather than `virtual`: an unconfigured kitchen used
                        // to spool the ticket to a text file and report success, so
                        // the kitchen simply never got the order.
                        .bind(":printer", mainPrinter)
                        .bind(":payload", Json{{"itemIds", mainKitchenIds}}.dump())
                        .bind(":now", now);
                    printJob.exec();
                }
                // One ticket per extra printer, carrying only this round's dishes for it.
                for (const auto& [extra, itemIds] : stationLines) {
                    auto stationJob = ctx->db().prepare(
                        "INSERT INTO print_jobs (id, order_id, kind, target_printer, status, payload, "
                        "        next_attempt_at, created_at, updated_at) "
                        "VALUES (:id, :orderId, 'kitchen_ticket', :printer, 'queued', :payload, :now, :now, :now)");
                    stationJob.bind(":id", crypto::uuid4())
                        .bind(":orderId", orderId)
                        .bind(":printer", extra->printer)
                        .bind(":payload", Json{{"station", extra->id}, {"stationName", extra->name},
                                               {"itemIds", itemIds}}.dump())
                        .bind(":now", now);
                    stationJob.exec();
                }

                orders.recalculate(orderId);
                orders.refreshTableStatus(tableId);
                orders.logEvent(orderId, "order.submitted",
                                Json{{"itemCount", static_cast<std::int64_t>(lines.size())}});
                ctx->enqueueSync("order", orderId, "update", Json{{"status", "sent"}});
                ctx->auditRequired("order.submit", "order", orderId,
                           Json{{"itemCount", static_cast<std::int64_t>(lines.size())}});

                result = orders.load(orderId);
                idempotency.complete(request.idempotencyKey, result, "order", orderId);

                txn.commit();
            }

            // The kitchen tickets were only queued: print them now, after the
            // commit, as payments do. Nothing drained the queue here, so the
            // kitchen got its paper only when the next bill was paid.
            drainPrintQueue(*ctx);

            // Only after the commit is durable do the other screens hear about it.
            ctx->server().emitEvent(protocol::event::kKdsUpdated, Json{{"orderIds", {orderId}}});
            ctx->server().emitEvent(protocol::event::kPrintUpdated, Json{{"orderId", orderId}});
            if (!tableId.empty()) {
                ctx->server().emitEvent(protocol::event::kTablesUpdated,
                                        Json{{"tableIds", {tableId}}});
            }

            logger()->info("order {} submitted", orderId);
            return result;
    };
    server.registerHandler(std::string(protocol::method::kOrdersSubmit), submitOrder);
    server.registerHandler("orders.submitFromPhone", submitOrder);

    // ------------------------------------------------------------- close/void
    server.registerHandler(
        std::string(protocol::method::kOrdersClose), [ctx](const ipc::Request& request) {
            services::LicenseService(*ctx).requirePaidForSale();
            services::BusinessDayService(*ctx).requireOpenTill();
            ctx->requireAuth();
            const auto orderId = getOr<std::string>(request.payload, "orderId", "");

            services::OrderService orders(*ctx);
            services::Idempotency idempotency(*ctx);

            std::string tableId;
            Json result;

            {
                db::Transaction txn(ctx->db());

                if (auto replay = idempotency.begin(request.idempotencyKey,
                                                    std::string(protocol::method::kOrdersClose),
                                                    request.payload)) {
                    txn.commit();
                    return *replay;
                }

                Json order = orders.load(orderId, false);
                tableId = (order["tableId"].is_string() ? order["tableId"].get<std::string>() : std::string{});

                if (order.value("status", "") == "closed") {
                    txn.commit();
                    return order;
                }

                // An unresolved card result means the money may or may not have
                // moved. Closing here would strand it, so it is blocked until a
                // human reconciles.
                auto unknown = ctx->db().prepare(
                    "SELECT COUNT(*) FROM payments WHERE order_id = :orderId AND status = 'unknown'");
                unknown.bind(":orderId", orderId);
                if (unknown.step() && unknown.columnInt(0) > 0) {
                    throw PosError::of(protocol::err::kPaymentUnknownPending);
                }

                const auto totals = orders.recalculate(orderId);
                Json refreshed = orders.load(orderId, false);
                const Money paid = refreshed.value("paidMinor", 0);
                Money account = refreshed["accountMinor"].is_number() ? refreshed["accountMinor"].get<Money>() : 0;

                // "Borcuna yaz": what the guest did not pay goes on the partner's
                // tab (customer_ledger), and the bill closes as settled.
                if (getOr<bool>(request.payload, "toAccount", false)) {
                    ctx->requirePermission("customers.credit");
                    const std::string customerId = refreshed["customerId"].is_string()
                        ? refreshed["customerId"].get<std::string>() : std::string{};
                    require(!customerId.empty(), "Əvvəlcə sifarişə partnyor seçin");
                    const Money remainder = totals.total - paid - account;
                    if (remainder > 0) {
                        const auto stamp = nowMs();
                        auto onAccount = ctx->db().prepare(
                            "UPDATE orders SET account_minor = account_minor + :amount, updated_at = :now "
                            "WHERE id = :orderId");
                        onAccount.bind(":amount", remainder).bind(":now", stamp).bind(":orderId", orderId);
                        onAccount.exec();
                        auto charge = ctx->db().prepare(
                            "INSERT INTO customer_ledger (id, customer_id, order_id, amount_minor, kind, "
                            "                             note, actor_user_id, created_at) "
                            "VALUES (:id, :customer, :order, :amount, 'charge', :note, :actor, :now)");
                        charge.bind(":id", crypto::uuid4()).bind(":customer", customerId)
                            .bind(":order", orderId).bind(":amount", remainder)
                            .bind(":note", "Sifariş " + refreshed.value("orderNumber", std::string{}))
                            .bindOptional(":actor", ctx->session().userId).bind(":now", stamp);
                        charge.exec();
                        auto debt = ctx->db().prepare(
                            "UPDATE customers SET debt_minor = (SELECT COALESCE(SUM(CASE WHEN kind = 'payment' "
                            "  THEN -amount_minor ELSE amount_minor END), 0) FROM customer_ledger "
                            "  WHERE customer_id = :id), updated_at = :now WHERE id = :id");
                        debt.bind(":id", customerId).bind(":now", stamp);
                        debt.exec();
                        account += remainder;
                        ctx->auditRequired("order.toAccount", "order", orderId,
                                   Json{{"customerId", customerId}, {"amountMinor", remainder}});
                    }
                }

                if (paid + account < totals.total) {
                    throw PosError(std::string(protocol::err::kInsufficientPayment),
                                   "Outstanding balance remains on this order");
                }

                // A different waiter's order needs manager rights to close.
                if ((order["userId"].is_string() ? order["userId"].get<std::string>() : std::string{}) != ctx->session().userId) {
                    ctx->requirePermission("order.closeOther");
                }

                const auto now = nowMs();
                auto update = ctx->db().prepare(
                    "UPDATE orders SET status = 'closed', closed_at = :now, updated_at = :now, "
                    "       closed_by = :by WHERE id = :orderId");
                update.bind(":now", now).bind(":orderId", orderId).bindOptional(":by", ctx->session().userId);
                update.exec();

                // Settling the bill is when its dishes actually leave the store.
                // Deliberately not at send time: a sent item can still be voided,
                // and stock that moved on a voided line would need putting back,
                // which is bookkeeping nobody would trust. Dishes with no recipe
                // consume nothing, so a venue that never set one up is unaffected.
                services::InventoryService(*ctx).consumeOnClose(orderId);

                if (!tableId.empty()) {
                    // Free the table immediately — no intermediate "cleaning" state.
                    auto table = ctx->db().prepare(
                        "UPDATE restaurant_tables SET status = 'available', updated_at = :now "
                        "WHERE id = :tableId");
                    table.bind(":now", now).bind(":tableId", tableId);
                    table.exec();

                    // Settling the bill releases the merge: any table folded into
                    // this one stops being visually attached to it. This is the
                    // single point where merged_into_id is cleared.
                    auto unmerge = ctx->db().prepare(
                        "UPDATE restaurant_tables SET merged_into_id = NULL, updated_at = :now, "
                        "       row_version = row_version + 1 WHERE merged_into_id = :tableId");
                    unmerge.bind(":now", now).bind(":tableId", tableId);
                    unmerge.exec();
                }

                services::queueSunmiSale(*ctx, orderId);
                if (refreshed.value("prepaidDepositMinor",Money{0})>0 &&
                    ctx->setting("sunmi.suppressLocalReceipt","0")!="1") {
                    auto receipt=ctx->db().prepare(
                        "INSERT INTO print_jobs(id,order_id,kind,target_printer,status,next_attempt_at,created_at,updated_at) "
                        "VALUES(:id,:order,'customer_receipt',:printer,'queued',:now,:now,:now)");
                    receipt.bind(":id",crypto::uuid4()).bind(":order",orderId)
                        .bind(":printer",ctx->setting("printer.receipt","auto")).bind(":now",now).exec();
                }
                orders.logEvent(orderId, "order.closed", Json{{"totalMinor", totals.total}});
                ctx->enqueueSync("order", orderId, "update", Json{{"status", "closed"}});
                ctx->auditRequired("order.close", "order", orderId, Json{{"totalMinor", totals.total}});

                result = orders.load(orderId);
                idempotency.complete(request.idempotencyKey, result, "order", orderId);
                txn.commit();
            }

            if (!tableId.empty()) {
                ctx->server().emitEvent(protocol::event::kTablesUpdated,
                                        Json{{"tableIds", {tableId}}});
            }
            if(result.value("prepaidDepositMinor",Money{0})>0) {
                drainPrintQueue(*ctx);
                ctx->server().emitEvent(protocol::event::kPrintUpdated,Json{{"orderId",orderId}});
            }
            return result;
        });

    // The partner (employee or guest) an order belongs to; "" clears it.
    server.registerHandler(
        std::string(protocol::method::kOrdersSetPartner), [ctx](const ipc::Request& request) {
            ctx->requirePermission("customers.view");
            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            const auto customerId = getOr<std::string>(request.payload, "customerId", "");
            require(!orderId.empty(), "orderId is required");
            services::OrderService orders(*ctx);
            db::Transaction txn(ctx->db());
            Json order = orders.load(orderId, false);
            require(order.value("status", "") != "closed" && order.value("status", "") != "voided",
                    "Bağlı sifarişin partnyoru dəyişdirilə bilməz");
            if (!customerId.empty()) {
                auto found = ctx->db().prepare("SELECT 1 FROM customers WHERE id = :id AND active = 1");
                found.bind(":id", customerId);
                require(found.step(), "Partnyor tapılmadı");
            }
            auto update = ctx->db().prepare(
                "UPDATE orders SET customer_id = :customer, updated_at = :now WHERE id = :orderId");
            update.bindOptional(":customer", customerId).bind(":now", nowMs()).bind(":orderId", orderId);
            update.exec();
            ctx->audit("order.partner", "order", orderId, Json{{"customerId", customerId}});
            Json result = orders.load(orderId, false);
            txn.commit();
            return result;
        });

    server.registerHandler(
        std::string(protocol::method::kOrdersVoid), [ctx](const ipc::Request& request) {
            const auto orderId = getOr<std::string>(request.payload, "orderId", "");
            const auto reason = getOr<std::string>(request.payload, "reason", "");
            const auto managerPin = getOr<std::string>(request.payload, "managerPin", "");
            require(!reason.empty(), "A reason is required to void an order");

            const std::string approver =
                ctx->requireManagerApproval("order.void", managerPin, "orders.void");

            services::OrderService orders(*ctx);
            std::string tableId;
            Json result;

            {
                db::Transaction txn(ctx->db());

                Json order = orders.requireEditable(orderId);
                tableId = (order["tableId"].is_string() ? order["tableId"].get<std::string>() : std::string{});

                auto paid = ctx->db().prepare(
                    "SELECT COUNT(*) FROM payments WHERE order_id = :orderId AND status = 'approved'");
                paid.bind(":orderId", orderId);
                if (paid.step() && paid.columnInt(0) > 0) {
                    throw PosError(std::string(protocol::err::kOrderState),
                                   "This order has approved payments and must be refunded, not voided");
                }

                const auto now = nowMs();

                auto update = ctx->db().prepare(
                    "UPDATE orders SET status = 'voided', void_reason = :reason, closed_at = :now, "
                    "       updated_at = :now WHERE id = :orderId");
                update.bind(":reason", reason).bind(":now", now).bind(":orderId", orderId);
                update.exec();

                auto items = ctx->db().prepare(
                    "UPDATE order_items SET status = 'voided', void_reason = :reason, "
                    "       voided_by = :approver, updated_at = :now WHERE order_id = :orderId");
                items.bind(":reason", reason)
                    .bind(":approver", approver)
                    .bind(":now", now)
                    .bind(":orderId", orderId);
                items.exec();

                auto jobs = ctx->db().prepare(
                    "UPDATE kitchen_jobs SET status = 'completed', completed_at = :now "
                    "WHERE order_id = :orderId AND status != 'completed'");
                jobs.bind(":now", now).bind(":orderId", orderId);
                jobs.exec();

                orders.recalculate(orderId);
                orders.refreshTableStatus(tableId);
                orders.logEvent(orderId, "order.voided", Json{{"reason", reason}});
                ctx->auditRequired("order.void", "order", orderId, Json{{"reason", reason}, {"amountMinor", order.value("totalMinor", Money{0})}}, approver);

                result = orders.load(orderId);
                txn.commit();
            }

            ctx->server().emitEvent(protocol::event::kKdsUpdated, Json{{"orderIds", {orderId}}});
            if (!tableId.empty()) {
                ctx->server().emitEvent(protocol::event::kTablesUpdated,
                                        Json{{"tableIds", {tableId}}});
            }
            return result;
        });
}

}  // namespace pos::handlers

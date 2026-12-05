#include <map>

#include "pos/printing/KitchenStations.hpp"
#include "pos/Crypto.hpp"
#include "pos/Error.hpp"
#include "pos/handlers/Handlers.hpp"
#include "pos/protocol_generated.hpp"
#include "pos/services/CatalogAdminService.hpp"
#include "pos/services/Idempotency.hpp"

namespace pos::handlers {
namespace {

/** Localised menu rows carry az/tr/en columns; the UI picks its language. */
constexpr const char* kItemColumns =
    "i.id, i.category_id AS categoryId, i.sku, "
    "i.name_az AS nameAz, i.name_tr AS nameTr, i.name_en AS nameEn, "
    "i.description_az AS descriptionAz, i.description_tr AS descriptionTr, "
    "i.description_en AS descriptionEn, "
    "i.price_minor AS priceMinor, i.image, i.prep_minutes AS prepMinutes, "
    "i.station, i.course, i.allergens, i.calories, i.popular, i.available, "
    "i.sold_out AS soldOut, i.image_hidden AS imageHidden, "
    "i.sort_order AS sortOrder, i.active, i.archived, "
    "(SELECT COUNT(*) FROM menu_item_components c WHERE c.menu_item_id = i.id) AS componentCount";

/** allergens is stored as a JSON array string; hand it back as a real array. */
void expandAllergens(Json& row) {
    if (!row.contains("allergens") || !row["allergens"].is_string()) return;
    try {
        row["allergens"] = Json::parse(row["allergens"].get<std::string>());
    } catch (...) {
        row["allergens"] = Json::array();
    }
}

Json attachModifiers(Context& ctx, Json groups, bool availableOnly) {
    for (auto& group : groups) {
        std::string sql =
            "SELECT id, group_id AS groupId, name_az AS nameAz, name_tr AS nameTr, "
            "       name_en AS nameEn, price_delta_minor AS priceDeltaMinor, "
            "       is_default AS isDefault, available, sort_order AS sortOrder "
            "FROM modifiers WHERE group_id = :groupId";
        if (availableOnly) sql += " AND available = 1";
        sql += " ORDER BY sort_order";
        auto options = ctx.db().prepare(sql);
        options.bind(":groupId", group["id"].get<std::string>());
        group["modifiers"] = options.rows();
    }
    return groups;
}

Json loadModifierGroups(Context& ctx, const std::string& productId) {
    auto stmt = ctx.db().prepare(
        "SELECT g.id, g.name_az AS nameAz, g.name_tr AS nameTr, g.name_en AS nameEn, "
        "       g.min_select AS minSelect, g.max_select AS maxSelect, "
        "       g.required, g.multi_select AS multiSelect, l.sort_order AS sortOrder "
        "FROM modifier_groups g "
        "JOIN menu_item_modifier_groups l ON l.group_id = g.id "
        "WHERE l.item_id = :productId "
        "ORDER BY l.sort_order");
    stmt.bind(":productId", productId);
    return attachModifiers(ctx, stmt.rows(), true);
}

/** Admin list: every modifier group with nested options (incl. unavailable). */
Json loadAllModifierGroups(Context& ctx, bool includeProductLinks) {
    auto stmt = ctx.db().prepare(
        "SELECT g.id, g.name_az AS nameAz, g.name_tr AS nameTr, g.name_en AS nameEn, "
        "       g.min_select AS minSelect, g.max_select AS maxSelect, "
        "       g.required, g.multi_select AS multiSelect, g.sort_order AS sortOrder "
        "FROM modifier_groups g "
        // Half portions are hidden in the shared editor, but needed for offline ordering.
        "WHERE :includePrivate = 1 OR g.id NOT LIKE 'portion:%' "
        "ORDER BY g.sort_order, g.name_az");
    stmt.bind(":includePrivate", includeProductLinks ? 1 : 0);
    return attachModifiers(ctx, stmt.rows(), true);
}

}  // namespace

void registerCatalog(const ContextPtr& ctx) {
    auto& server = ctx->server();

    server.registerHandler(std::string(protocol::method::kCatalogCategories),
                           [ctx](const ipc::Request&) {
                               ctx->requireAuth();
                               auto stmt = ctx->db().prepare(
                                   "SELECT id, name_az AS nameAz, name_tr AS nameTr, "
                                   "       name_en AS nameEn, icon, accent, image, "
                                   "       sort_order AS sortOrder, parent_id AS parentId, "
                                   "       (SELECT COUNT(*) FROM menu_items m JOIN menu_categories k ON k.id = m.category_id "
                                   "        WHERE (k.id = c.id OR k.parent_id = c.id) AND m.active = 1 AND m.archived = 0) AS itemCount "
                                   "FROM menu_categories c WHERE active = 1 "
                                   "ORDER BY COALESCE((SELECT p.sort_order FROM menu_categories p WHERE p.id = c.parent_id), sort_order), "
                                   "COALESCE(c.parent_id, c.id), c.parent_id IS NOT NULL, sort_order");
                               return Json{{"categories", stmt.rows()}};
                           });

    server.registerHandler(
        std::string(protocol::method::kCatalogProducts), [ctx](const ipc::Request& request) {
            ctx->requireAuth();

            const auto categoryId = getOr<std::string>(request.payload, "categoryId", "");
            const auto search = getOr<std::string>(request.payload, "search", "");
            const bool popularOnly = getOr<bool>(request.payload, "popularOnly", false);
            const bool includeDrafts = getOr<bool>(request.payload, "includeDrafts", false);
            if (includeDrafts) ctx->requirePermission("catalog.manage");

            std::string sql = std::string("SELECT ") + kItemColumns +
                              (includeDrafts
                                   ? " FROM menu_items i WHERE i.archived = 0"
                                   : " FROM menu_items i WHERE i.active = 1 AND i.archived = 0");
            if (!categoryId.empty()) sql += " AND i.category_id = :categoryId";
            if (!search.empty()) {
                // Parameterised LIKE - never string concatenation into SQL.
                sql +=
                    " AND (i.name_az LIKE :search OR i.name_en LIKE :search "
                    "      OR i.name_tr LIKE :search OR i.sku LIKE :search)";
            }
            if (popularOnly) sql += " AND i.popular = 1";
            sql += " ORDER BY i.sort_order, i.name_az";

            auto stmt = ctx->db().prepare(sql);
            if (!categoryId.empty()) stmt.bind(":categoryId", categoryId);
            if (!search.empty()) stmt.bind(":search", "%" + search + "%");

            Json products = stmt.rows();
            for (auto& product : products) expandAllergens(product);
            // The selling screen shows this branch's price (Mallar → obyekt qiyməti).
            if (!includeDrafts) {
                auto branch = ctx->db().prepare(
                    "SELECT substr(i.sku, 6), p.sale_price_minor FROM item_prices p "
                    "JOIN ingredients i ON i.id = p.ingredient_id AND i.active = 1 AND i.sku LIKE 'MENU-%' "
                    "JOIN cash_accounts a ON a.object_id = p.object_id AND a.kind = 'till' AND a.active = 1 "
                    "WHERE a.terminal_id = :terminal AND a.terminal_id != ''");
                branch.bind(":terminal", ctx->saleTerminalId());
                std::map<std::string, Money> prices;
                while (branch.step()) prices[branch.columnText(0)] = branch.columnInt(1);
                for (auto& product : products) {
                    const auto it = prices.find(product.value("id", std::string{}));
                    if (it != prices.end()) product["priceMinor"] = it->second;
                }
            }

            return Json{{"products", products}};
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogProduct), [ctx](const ipc::Request& request) {
            ctx->requireAuth();
            const auto productId = getOr<std::string>(request.payload, "productId", "");
            const bool includeDrafts = getOr<bool>(request.payload, "includeDrafts", false);
            if (includeDrafts) ctx->requirePermission("catalog.manage");
            require(!productId.empty(), "productId is required");

            auto stmt =
                ctx->db().prepare(std::string("SELECT ") + kItemColumns +
                                  (includeDrafts
                                       ? " FROM menu_items i WHERE i.id = :productId AND i.archived = 0"
                                       : " FROM menu_items i WHERE i.id = :productId AND i.active = 1 AND i.archived = 0"));
            stmt.bind(":productId", productId);

            if (!stmt.step()) {
                throw PosError(std::string(protocol::err::kNotFound), "Product was not found");
            }

            Json product = stmt.row();
            expandAllergens(product);
            product["modifierGroups"] = loadModifierGroups(*ctx, productId);

            return product;
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogModifierGroups), [ctx](const ipc::Request& request) {
            ctx->requireAuth();
            const auto productId = getOr<std::string>(request.payload, "productId", "");
            if (productId.empty()) {
                const bool includeLinks = getOr<bool>(request.payload, "includeProductLinks", false);
                Json result{{"groups", loadAllModifierGroups(*ctx, includeLinks)}};
                if (includeLinks) {
                    Json productGroups = Json::object();
                    auto links = ctx->db().prepare(
                        "SELECT l.item_id, l.group_id FROM menu_item_modifier_groups l "
                        "JOIN menu_items i ON i.id=l.item_id WHERE i.active=1 AND i.archived=0 "
                        "ORDER BY l.item_id, l.sort_order, l.group_id");
                    while (links.step()) productGroups[links.columnText(0)].push_back(links.columnText(1));
                    result["productLinks"] = true;
                    result["productGroups"] = std::move(productGroups);
                }
                return result;
            }
            return Json{{"groups", loadModifierGroups(*ctx, productId)}};
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogSetAvailability),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");

            const auto productId = getOr<std::string>(request.payload, "productId", "");
            const bool available = getOr<bool>(request.payload, "available", true);
            require(!productId.empty(), "productId is required");

            auto stmt = ctx->db().prepare(
                "UPDATE menu_items SET sold_out = :soldOut, updated_at = :now "
                "WHERE id = :productId");
            stmt.bind(":soldOut", !available).bind(":now", nowMs()).bind(":productId", productId);
            stmt.exec();

            if (ctx->db().changes() == 0) {
                throw PosError(std::string(protocol::err::kNotFound), "Product was not found");
            }

            ctx->audit("catalog.availability", "menu_item", productId,
                       Json{{"available", available}});

            return Json{{"productId", productId}, {"available", available}};
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogSetSoldOut), [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            const auto productId = getOr<std::string>(request.payload, "productId", "");
            const bool soldOut = getOr<bool>(request.payload, "soldOut", true);
            require(!productId.empty(), "productId is required");
            return services::CatalogAdminService(*ctx).setSoldOut(productId, soldOut);
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogSetImageHidden), [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            const auto productId = getOr<std::string>(request.payload, "productId", "");
            const bool hidden = getOr<bool>(request.payload, "imageHidden", true);
            require(!productId.empty(), "productId is required");
            return services::CatalogAdminService(*ctx).setImageHidden(productId, hidden);
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogSetAllImagesHidden),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            const bool hidden = getOr<bool>(request.payload, "imageHidden", true);
            db::Transaction txn(ctx->db());
            const auto result = services::CatalogAdminService(*ctx).setAllImagesHidden(hidden);
            txn.commit();
            return result;
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogUpsertCategory),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            services::Idempotency idempotency(*ctx);
            const auto key = request.idempotencyKey.empty()
                                 ? getOr<std::string>(request.payload, "idempotencyKey", "")
                                 : request.idempotencyKey;
            Json result;
            {
                db::Transaction txn(ctx->db());
                if (auto replay = idempotency.begin(key,
                                                    std::string(protocol::method::kCatalogUpsertCategory),
                                                    request.payload)) {
                    txn.commit();
                    return *replay;
                }
                result = services::CatalogAdminService(*ctx).upsertCategory(request.payload);
                idempotency.complete(key, result, "menu_category",
                                     result.value("id", ""));
                txn.commit();
            }
            return result;
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogUpsertProduct),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            services::Idempotency idempotency(*ctx);
            const auto key = request.idempotencyKey.empty()
                                 ? getOr<std::string>(request.payload, "idempotencyKey", "")
                                 : request.idempotencyKey;
            Json result;
            {
                db::Transaction txn(ctx->db());
                if (auto replay = idempotency.begin(key,
                                                    std::string(protocol::method::kCatalogUpsertProduct),
                                                    request.payload)) {
                    txn.commit();
                    return *replay;
                }
                result = request.payload.contains("sizeVariants")
                    ? services::CatalogAdminService(*ctx).upsertSizedProducts(request.payload)
                    : services::CatalogAdminService(*ctx).upsertProduct(request.payload);
                // The dish editor's "Printer" choice: which kitchen printer this
                // dish prints on ("" = the main kitchen).
                if (request.payload.contains("printerStationId") &&
                    request.payload["printerStationId"].is_string()) {
                    std::string next=ctx->setting("kitchen.stations","[]");
                    const auto variants=result.value("variants",Json::array({Json{{"id",result.value("id","")}}}));
                    for(const auto& variant:variants)next=printing::assignItemToStation(next,variant.at("id").get<std::string>(),request.payload["printerStationId"].get<std::string>());
                    auto upsert = ctx->db().prepare(
                        "INSERT INTO app_settings (key, value, value_type, updated_at) "
                        "VALUES ('kitchen.stations', :value, 'string', :now) "
                        "ON CONFLICT(key) DO UPDATE SET value = :value, updated_at = :now");
                    upsert.bind(":value", next).bind(":now", nowMs());
                    upsert.exec();
                    result["printerStationId"] = request.payload["printerStationId"];
                }
                idempotency.complete(key, result, "menu_item",
                                     result.value("id", ""));
                txn.commit();
            }
            return result;
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogArchiveCategory),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            return services::CatalogAdminService(*ctx).archiveCategory(
                getOr<std::string>(request.payload, "categoryId", ""));
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogArchiveProduct),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            return services::CatalogAdminService(*ctx).archiveProduct(
                getOr<std::string>(request.payload, "productId", ""));
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogUpsertModifierGroup),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            services::Idempotency idempotency(*ctx);
            Json result;
            {
                db::Transaction txn(ctx->db());
                if (auto replay = idempotency.begin(
                        request.idempotencyKey,
                        std::string(protocol::method::kCatalogUpsertModifierGroup),
                        request.payload)) {
                    txn.commit();
                    return *replay;
                }
                result = services::CatalogAdminService(*ctx).upsertModifierGroup(request.payload);
                idempotency.complete(request.idempotencyKey, result, "modifier_group",
                                     result.value("id", ""));
                txn.commit();
            }
            return result;
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogUpsertModifier),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            services::Idempotency idempotency(*ctx);
            Json result;
            {
                db::Transaction txn(ctx->db());
                if (auto replay = idempotency.begin(
                        request.idempotencyKey, std::string(protocol::method::kCatalogUpsertModifier),
                        request.payload)) {
                    txn.commit();
                    return *replay;
                }
                result = services::CatalogAdminService(*ctx).upsertModifier(request.payload);
                idempotency.complete(request.idempotencyKey, result, "modifier",
                                     result.value("id", ""));
                txn.commit();
            }
            return result;
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogArchiveModifier),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            return services::CatalogAdminService(*ctx).archiveModifier(
                getOr<std::string>(request.payload, "modifierId", ""));
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogSetProductModifierGroups),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            services::Idempotency idempotency(*ctx);
            Json result;
            {
                db::Transaction txn(ctx->db());
                if (auto replay = idempotency.begin(
                        request.idempotencyKey,
                        std::string(protocol::method::kCatalogSetProductModifierGroups),
                        request.payload)) {
                    txn.commit();
                    return *replay;
                }
                const auto productId = getOr<std::string>(request.payload, "productId", "");
                require(!productId.empty(), "productId is required");
                const Json groups = request.payload.contains("groupIds")
                                        ? request.payload["groupIds"]
                                        : Json::array();
                result = services::CatalogAdminService(*ctx).setProductModifierGroups(productId,
                                                                                      groups);
                idempotency.complete(request.idempotencyKey, result, "menu_item", productId);
                txn.commit();
            }
            return result;
        });

    // Half portion of one product: halfPriceMinor > 0 offers "Yarım porsiya" at that price
    // (stock takes half the recipe); 0 stops offering it. Old bills keep their lines.
    server.registerHandler(
        std::string(protocol::method::kCatalogSetPortions),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            services::Idempotency idempotency(*ctx);
            Json result;
            {
                db::Transaction txn(ctx->db());
                if (auto replay = idempotency.begin(request.idempotencyKey,
                                                    std::string(protocol::method::kCatalogSetPortions),
                                                    request.payload)) {
                    txn.commit();
                    return *replay;
                }
                const auto productId = getOr<std::string>(request.payload, "productId", "");
                const Money half = getOr<Money>(request.payload, "halfPriceMinor", 0);
                auto product = ctx->db().prepare(
                    "SELECT price_minor FROM menu_items WHERE id = :id AND archived = 0");
                product.bind(":id", productId);
                if (productId.empty() || !product.step()) throw PosError::of(protocol::err::kNotFound);
                const Money full = product.columnInt(0);
                require(half >= 0 && half <= Money{100000000}, "Yarım porsiyanın qiyməti düzgün deyil");
                const std::string group = "portion:" + productId, option = group + ":half";
                if (half > 0) {
                    auto g = ctx->db().prepare(
                        "INSERT INTO modifier_groups (id, name_az, name_tr, name_en, min_select, max_select, "
                        "required, multi_select, sort_order) VALUES (:id, 'Porsiya', 'Porsiyon', 'Portion', 0, 1, 0, 0, -100) "
                        "ON CONFLICT(id) DO NOTHING");
                    g.bind(":id", group).exec();
                    auto m = ctx->db().prepare(
                        "INSERT INTO modifiers (id, group_id, name_az, name_tr, name_en, price_delta_minor, "
                        "is_default, available, sort_order, portion_milli) VALUES (:id, :group, 'Yarım porsiya', "
                        "'Yarım porsiyon', 'Half portion', :delta, 0, 1, 0, 500) "
                        "ON CONFLICT(id) DO UPDATE SET price_delta_minor = excluded.price_delta_minor, available = 1, "
                        "portion_milli = 500");
                    m.bind(":id", option).bind(":group", group).bind(":delta", half - full).exec();
                    auto link = ctx->db().prepare(
                        "INSERT OR IGNORE INTO menu_item_modifier_groups (item_id, group_id, sort_order) "
                        "VALUES (:item, :group, -100)");
                    link.bind(":item", productId).bind(":group", group).exec();
                } else {
                    auto unlink = ctx->db().prepare(
                        "DELETE FROM menu_item_modifier_groups WHERE item_id = :item AND group_id = :group");
                    unlink.bind(":item", productId).bind(":group", group).exec();
                }
                ctx->auditRequired("catalog.setPortions", "menu_item", productId,
                                   Json{{"halfPriceMinor", half}, {"priceMinor", full}});
                result = Json{{"productId", productId}, {"halfPriceMinor", half}};
                idempotency.complete(request.idempotencyKey, result, "menu_item", productId);
                txn.commit();
            }
            return result;
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogPriceHistory),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.manage");
            return services::CatalogAdminService(*ctx).priceHistory(
                getOr<std::string>(request.payload, "productId", ""));
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogImportPreview),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.import");
            return services::CatalogAdminService(*ctx).importPreview(
                getOr<std::string>(request.payload, "csvText", ""),
                getOr<std::string>(request.payload, "filename", "import.csv"));
        });

    server.registerHandler(
        std::string(protocol::method::kCatalogImportCommit),
        [ctx](const ipc::Request& request) {
            ctx->requirePermission("catalog.import");
            services::Idempotency idempotency(*ctx);
            Json result;
            {
                db::Transaction txn(ctx->db());
                if (auto replay = idempotency.begin(request.idempotencyKey,
                                                    std::string(protocol::method::kCatalogImportCommit),
                                                    request.payload)) {
                    txn.commit();
                    return *replay;
                }
                result = services::CatalogAdminService(*ctx).importCommit(
                    getOr<std::string>(request.payload, "batchId", ""));
                idempotency.complete(request.idempotencyKey, result, "catalog_import",
                                     result.value("batchId", ""));
                txn.commit();
            }
            return result;
        });

    server.registerHandler(std::string(protocol::method::kCatalogExport),
                           [ctx](const ipc::Request&) {
                               ctx->requirePermission("catalog.import");
                               return services::CatalogAdminService(*ctx).exportCatalog();
                           });
}

}  // namespace pos::handlers

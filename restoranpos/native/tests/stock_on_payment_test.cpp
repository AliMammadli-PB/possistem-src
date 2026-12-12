#include "catch_amalgamated.hpp"

#include "ServiceFixture.hpp"
#include "pos/Common.hpp"
#include "pos/Crypto.hpp"
#include "pos/handlers/Handlers.hpp"
#include "pos/services/InventoryService.hpp"

/**
 * A paid dish leaves the store.
 *
 * Depletion lived only in `orders.close`, but a bill that is paid in full is
 * closed by the payment itself, and `orders.close` then returns early on an
 * already-closed order. So the ordinary path - take the money, table frees -
 * never touched stock. These cases pin both roads and that neither doubles up.
 */
namespace {

class StockFixture {
public:
    StockFixture() { fixture_.openTill();
        pos::handlers::registerPayments(fixture_.contextPtr());
        pos::handlers::registerOrders(fixture_.contextPtr());
    }

    pos::Json call(const std::string& method, pos::Json payload, const std::string& terminal = "") {
        pos::ipc::Request request;
        request.terminalId = terminal;
        request.requestId = pos::crypto::uuid4();
        request.method = method;
        request.payload = std::move(payload);
        request.idempotencyKey = pos::crypto::uuid4();
        return fixture_.server().callHandler(request);
    }

    /** The store depletion draws from: the first active one. */
    std::string store() {
        auto row = fixture_.db().prepare(
            "SELECT id FROM warehouses WHERE active = 1 ORDER BY sort_order, id LIMIT 1");
        if (row.step()) return row.columnText(0);
        const std::string id = pos::crypto::uuid4();
        auto insert = fixture_.db().prepare(
            "INSERT INTO warehouses (id, name, kind, active, sort_order, created_at, updated_at) "
            "VALUES (:id, :name, 'store', 1, 0, :now, :now)");
        insert.bind(":id", id).bind(":name", "Anbar " + id.substr(0, 6)).bind(":now", pos::nowMs());
        insert.exec();
        return id;
    }

    /** A burger with 150 g of meat in its recipe, sold `qty` times on one open bill. */
    std::pair<std::string, std::string> burgerOrder(std::int64_t qty) {
        const auto now = pos::nowMs();
        const std::string meat = pos::crypto::uuid4();
        auto ing = fixture_.db().prepare(
            "INSERT INTO ingredients (id, sku, name, unit, cost_minor, created_at, updated_at) "
            "VALUES (:id, :sku, 'Ət', 'kg', 1800, :now, :now)");
        ing.bind(":id", meat).bind(":sku", "ING-" + meat.substr(0, 8)).bind(":now", now);
        ing.exec();

        auto category = fixture_.db().prepare("SELECT id FROM menu_categories LIMIT 1");
        REQUIRE(category.step());
        const std::string dish = pos::crypto::uuid4();
        auto item = fixture_.db().prepare(
            "INSERT INTO menu_items (id, category_id, sku, name_az, price_minor, active, "
            "  created_at, updated_at) VALUES (:id, :cat, :sku, 'Burger', 700, 1, :now, :now)");
        item.bind(":id", dish).bind(":cat", category.columnText(0))
            .bind(":sku", "M-" + dish.substr(0, 8)).bind(":now", now);
        item.exec();

        auto recipe = fixture_.db().prepare(
            "INSERT INTO menu_item_ingredients (menu_item_id, ingredient_id, qty_milli) "
            "VALUES (:dish, :ing, 150)");
        recipe.bind(":dish", dish).bind(":ing", meat);
        recipe.exec();

        const std::string orderId = pos::crypto::uuid4();
        const pos::Money total = 700 * qty;
        auto order = fixture_.db().prepare(
            "INSERT INTO orders (id, order_number, user_id, status, guest_count, subtotal_minor, "
            "  discount_minor, tax_minor, service_minor, total_minor, paid_minor, tip_minor, "
            "  opened_at, updated_at, row_version) "
            "VALUES (:id, :no, 'usr-admin', 'open', 1, :total, 0, 0, 0, :total, 0, 0, :now, :now, 1)");
        order.bind(":id", orderId).bind(":no", "STK-" + orderId.substr(0, 8))
            .bind(":total", total).bind(":now", now);
        order.exec();

        auto line = fixture_.db().prepare(
            "INSERT INTO order_items (id, order_id, product_id, line_seq, name_snapshot, "
            "  unit_price_minor, quantity, modifier_total_minor, line_total_minor, status, "
            "  created_at, updated_at, row_version) "
            "VALUES (:id, :order, :dish, 1, 'Burger', 700, :qty, 0, :total, 'served', :now, :now, 1)");
        line.bind(":id", pos::crypto::uuid4()).bind(":order", orderId).bind(":dish", dish)
            .bind(":qty", qty).bind(":total", total).bind(":now", now);
        line.exec();
        return {orderId, meat};
    }

    std::int64_t level(const std::string& ingredient, const std::string& warehouse) {
        return pos::services::InventoryService(fixture_.ctx()).levelOf(ingredient, warehouse);
    }

    ServiceFixture& fixture() { return fixture_; }

private:
    ServiceFixture fixture_;
};

}  // namespace

TEST_CASE("paying a bill in full takes its dishes out of the store", "[stock]") {
    StockFixture f;
    const auto store = f.store();
    const auto [orderId, meat] = f.burgerOrder(2);

    f.call("payments.createCash", pos::Json{{"orderId", orderId},
                                            {"amountMinor", 1400},
                                            {"tenderedMinor", 1400}});

    // Two burgers at 150 g each.
    REQUIRE(f.level(meat, store) == -300);
}

TEST_CASE("closing by hand after payment does not take the stock twice", "[stock]") {
    StockFixture f;
    const auto store = f.store();
    const auto [orderId, meat] = f.burgerOrder(1);

    f.call("payments.createCash", pos::Json{{"orderId", orderId},
                                            {"amountMinor", 700},
                                            {"tenderedMinor", 700}});
    f.call("orders.close", pos::Json{{"orderId", orderId}});
    pos::services::InventoryService(f.fixture().ctx()).consumeOnClose(orderId);

    REQUIRE(f.level(meat, store) == -150);
}

TEST_CASE("a part payment leaves the store alone", "[stock]") {
    StockFixture f;
    const auto store = f.store();
    const auto [orderId, meat] = f.burgerOrder(1);

    f.call("payments.createCash", pos::Json{{"orderId", orderId},
                                            {"amountMinor", 300},
                                            {"tenderedMinor", 300}});

    // The guest may still send the dish back; nothing has left yet.
    REQUIRE(f.level(meat, store) == 0);
}

TEST_CASE("a sale at a branch's till takes stock from that branch's store", "[stock]") {
    StockFixture f;
    const auto main = f.store();
    const auto now = pos::nowMs();
    auto& db = f.fixture().db();
    auto wh = db.prepare("INSERT INTO warehouses (id, name, kind, active, sort_order, created_at, updated_at) "
                         "VALUES ('wh-may', '28 May', 'store', 1, 100, :now, :now)");
    wh.bind(":now", now);
    wh.exec();
    auto obj = db.prepare("INSERT INTO cash_objects (id, name, warehouse_id, created_at) VALUES ('obj-may', '28 May', 'wh-may', :now)");
    obj.bind(":now", now);
    obj.exec();
    auto till = db.prepare("INSERT INTO cash_accounts (id, name, kind, object_id, terminal_id, created_at) "
                           "VALUES ('acc-may', 'Kassa 1', 'till', 'obj-may', 'pc-may', :now)");
    till.bind(":now", now);
    till.exec();

    const auto [orderId, meat] = f.burgerOrder(1);
    f.call("payments.createCash", pos::Json{{"orderId", orderId}, {"amountMinor", 700}, {"tenderedMinor", 700}}, "pc-may");
    REQUIRE(f.level(meat, "wh-may") == -150);
    REQUIRE(f.level(meat, main) == 0);
}

TEST_CASE("a paid dish draws its ingredients from the store's lots", "[stock][lots]") {
    StockFixture f;
    const auto store = f.store();
    const auto [orderId, meat] = f.burgerOrder(2);
    pos::services::InventoryService(f.fixture().ctx()).move(meat, store, 1000, "receipt", "", "test");
    f.call("payments.createCash", pos::Json{{"orderId", orderId}, {"amountMinor", 1400}, {"tenderedMinor", 1400}});
    auto lot = f.fixture().db().prepare(
        "SELECT l.qty_milli, (SELECT COUNT(*) FROM stock_lot_moves m JOIN stock_movements s ON s.id = m.movement_id "
        "  WHERE m.lot_id = l.id AND s.kind = 'sale' AND s.reference_id = :order) FROM stock_lots l "
        "WHERE l.ingredient_id = :meat AND l.warehouse_id = :store");
    lot.bind(":meat", meat).bind(":store", store).bind(":order", orderId);
    REQUIRE(lot.step());
    REQUIRE(lot.columnInt(0) == 700);
    REQUIRE(lot.columnInt(1) == 1);
}

TEST_CASE("SUNMI source snapshot commits with payment, preserves amounts and is replay safe", "[sunmi]") {
 StockFixture f;pos::handlers::registerSunmi(f.fixture().contextPtr());
 const auto [orderId, meat]=f.burgerOrder(2);
 f.call("payments.createCash",pos::Json{{"orderId",orderId},{"amountMinor",1400},{"tenderedMinor",2000}});
 auto pending=f.call("sunmi.pending",pos::Json{{"since",0}});
 REQUIRE(pending.size()==1);
 REQUIRE(pending[0]["totalMinor"]==1400);
 REQUIRE(pending[0]["payment"]["cashMinor"]==1400);
 REQUIRE(pending[0]["payment"]["cashChangeMinor"]==600);
 REQUIRE(pending[0]["items"][0]["quantityMilli"]==2000);
 REQUIRE(pending[0]["items"][0]["name"].is_string());
 REQUIRE_THROWS(f.call("payments.createCash",pos::Json{{"orderId",orderId},{"amountMinor",1400}}));
 REQUIRE(f.call("sunmi.pending",pos::Json{{"since",0}}).size()==1);
 const auto id=pending[0]["id"].get<std::string>();
 f.call("sunmi.finish",pos::Json{{"id",id},{"status","success"},{"result",pos::Json{{"fiscalReceiptId","device-result"}}}});
 REQUIRE(f.call("sunmi.pending",pos::Json{{"since",0}}).empty());
}
TEST_CASE("refused payment never commits a SUNMI source document", "[sunmi]") {
 StockFixture f;pos::handlers::registerSunmi(f.fixture().contextPtr());const auto [orderId, meat]=f.burgerOrder(1);
 REQUIRE_THROWS(f.call("payments.createCash",pos::Json{{"orderId",orderId},{"amountMinor",999999},{"tenderedMinor",999999}}));
 REQUIRE(f.call("sunmi.pending",pos::Json{{"since",0}}).empty());
}

TEST_CASE("stock movement pages preserve warehouse and tie order", "[inventory][movements]") {
    StockFixture f;
    pos::handlers::registerInventory(f.fixture().contextPtr());
    const auto warehouse = f.store();
    const auto ingredient = f.burgerOrder(1).second;
    auto& db = f.fixture().db();
    pos::services::InventoryService(f.fixture().ctx()).move(ingredient, warehouse, 1000, "receipt", "first", "first receipt");
    pos::services::InventoryService(f.fixture().ctx()).move(ingredient, warehouse, -100, "waste", "second", "second movement");
    pos::services::InventoryService(f.fixture().ctx()).move(ingredient, warehouse, 150, "adjustment", "third", "third movement");
    auto sameTime = db.prepare("UPDATE stock_movements SET created_at=2000 WHERE ingredient_id=:id");
    sameTime.bind(":id", ingredient).exec();
    const pos::Json filter{{"warehouseId", warehouse}, {"ingredientId", ingredient}, {"from", 1000}, {"to", 3000}, {"limit", 2}};
    const auto first = f.call("inventory.movements", filter);
    REQUIRE(first.at("movements").size() == 2);
    const auto cursor = first.at("next");
    REQUIRE(cursor.at("beforeAt") == 2000);
    auto nextFilter = filter;
    nextFilter.update(cursor);
    const auto second = f.call("inventory.movements", nextFilter);
    REQUIRE(second.at("movements").size() == 1);
    REQUIRE(second.at("next").is_null());
    for (const auto& row : first.at("movements")) {
        REQUIRE(row.at("warehouseId") == warehouse);
        REQUIRE(row.at("id") != second.at("movements").front().at("id"));
    }
    REQUIRE(f.call("inventory.movements", {{"warehouseId", "other"}}).at("movements").empty());
}

TEST_CASE("staff audit distinguishes the operator from approval and keeps order coordinates", "[audit][staff]") {
    StockFixture f;
    auto& fixture = f.fixture();
    pos::handlers::registerSystem(fixture.contextPtr());
    const auto orderId = f.burgerOrder(1).first;
    auto table = fixture.db().prepare("UPDATE orders SET table_id='tbl-01' WHERE id=:id");
    table.bind(":id", orderId).exec();
    fixture.db().exec("INSERT INTO users(id,code,full_name,pin_hash,primary_role_id,created_at,updated_at) "
                      "SELECT 'fixture-audit-waiter','AUDIT-WAITER','Test Waiter',pin_hash,'role-waiter',0,0 "
                      "FROM users WHERE id='usr-admin'");
    const auto reader = fixture.ctx().session();
    fixture.ctx().session().userId = "fixture-audit-waiter";
    fixture.ctx().session().fullName = "Test Waiter";
    fixture.ctx().session().role = "waiter";
    fixture.ctx().auditRequired("order.void", "order", orderId, {{"reason", "guest left"}}, "usr-admin");
    fixture.ctx().session() = reader;
    fixture.ctx().auditRequired("payment.cash", "payment", "fixture-payment", {{"orderId", orderId}, {"amountMinor", 700}, {"tenderedMinor", 1000}, {"changeMinor", 300}});
    fixture.ctx().auditRequired("settings.change", "settings", "unrelated");
    auto raw = f.call("audit.list", {{"action", "order.void"}});
    REQUIRE(raw.at("entries").size() == 1);
    const auto tracked = pos::Json::parse(raw.at("entries").front().at("data").get<std::string>());
    REQUIRE(tracked.at("_operatorName") == "Test Waiter");
    REQUIRE(tracked.at("_operatorRole") == "waiter");
    REQUIRE(tracked.at("_approverId") == "usr-admin");
    REQUIRE(tracked.at("_approverName") == raw.at("entries").front().at("actorName"));
    REQUIRE(tracked.at("_orderNumber").is_string());
    REQUIRE(tracked.at("_tableLabel") == "1");
    auto risk = f.call("audit.list", {{"scope", "staff"}, {"riskOnly", true}, {"orderSearch", tracked.at("_orderNumber")}});
    REQUIRE(risk.at("total") == 1);
    REQUIRE(risk.at("entries").front().at("action") == "order.void");
    REQUIRE(f.call("audit.list", {{"scope", "staff"}, {"actor", "Test Waiter"}}).at("total") == 1);
    auto staff = f.call("audit.list", {{"scope", "staff"}, {"action", "payment.cash"}});
    REQUIRE(staff.at("total") == 1);
    auto detail = pos::Json::parse(staff.at("entries").front().at("data").get<std::string>());
    REQUIRE(detail.at("changeMinor") == 300);
    fixture.ctx().session().permissions.erase("audit.view");
    REQUIRE_THROWS(f.call("audit.list", {{"scope", "staff"}}));
}

TEST_CASE("removing an order item rolls back when its audit write fails", "[audit][staff]") {
    StockFixture f;
    const auto orderId = f.burgerOrder(1).first;
    auto& db = f.fixture().db();
    auto setup = db.prepare("UPDATE order_items SET status='draft' WHERE order_id=:id");
    setup.bind(":id", orderId).exec();
    auto line = db.prepare("SELECT id FROM order_items WHERE order_id=:id");
    line.bind(":id", orderId);
    REQUIRE(line.step());
    const auto itemId = line.columnText(0);
    db.exec("CREATE TRIGGER fixture_fail_house_audit BEFORE INSERT ON audit_logs "
            "WHEN NEW.action = 'order.removeItem' BEGIN SELECT RAISE(ABORT, 'fixture audit failure'); END;");
    REQUIRE_THROWS_WITH(f.call("orders.removeItem", {{"orderId", orderId}, {"itemId", itemId}}),
                        "Audit trail write failed; the operation was aborted");
    auto left = db.prepare("SELECT COUNT(*) FROM order_items WHERE id=:id");
    left.bind(":id", itemId);
    REQUIRE(left.step());
    REQUIRE(left.columnInt(0) == 1);
}

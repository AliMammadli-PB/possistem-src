#include "catch_amalgamated.hpp"

#include "ServiceFixture.hpp"
#include "pos/Common.hpp"
#include "pos/Crypto.hpp"
#include "pos/Error.hpp"
#include "pos/handlers/Handlers.hpp"
#include "pos/printing/ReceiptBuilder.hpp"
#include "pos/printing/ReceiptFormatter.hpp"
#include "pos/services/CashService.hpp"
#include "pos/services/Idempotency.hpp"
#include "pos/services/OrderService.hpp"
#include "pos/services/PaymentService.hpp"
#include "pos/services/RefundService.hpp"

namespace {

/**
 * Drives the real request handlers, not the services underneath them.
 *
 * The tip and refund arithmetic lives in the handler layer, so exercising
 * `PaymentService` alone would have kept missing it.
 */
class PaymentFixture {
public:
    explicit PaymentFixture(bool paymentSimulation = true) : fixture_(paymentSimulation) { fixture_.openTill();
        pos::handlers::registerPayments(fixture_.contextPtr());
        pos::handlers::registerOrders(fixture_.contextPtr());
    }

    pos::Json call(const std::string& method, pos::Json payload,
                   const std::string& idempotencyKey = "") {
        pos::ipc::Request request;
        request.requestId = pos::crypto::uuid4();
        request.method = method;
        request.payload = std::move(payload);
        request.idempotencyKey = idempotencyKey.empty() ? pos::crypto::uuid4() : idempotencyKey;
        return fixture_.server().callHandler(request);
    }

    /** An open order worth `totalMinor`, with one line so totals survive a recalc. */
    std::string makeOrder(pos::Money totalMinor, const char* number) {
        const auto now = pos::nowMs();
        const std::string orderId = pos::crypto::uuid4();

        auto order = fixture_.db().prepare(
            "INSERT INTO orders (id, order_number, user_id, status, guest_count, "
            "  subtotal_minor, discount_minor, tax_minor, service_minor, total_minor, paid_minor, "
            "  tip_minor, opened_at, updated_at, row_version) "
            "VALUES (:id, :number, 'usr-admin', 'open', 1, :total, 0, 0, 0, :total, 0, 0, "
            "        :now, :now, 1)");
        order.bind(":id", orderId)
            .bind(":number", std::string(number))
            .bind(":total", totalMinor)
            .bind(":now", now);
        order.exec();

        auto anyItem = fixture_.db().prepare("SELECT id FROM menu_items WHERE active = 1 LIMIT 1");
        REQUIRE(anyItem.step());
        auto item = fixture_.db().prepare(
            "INSERT INTO order_items (id, order_id, product_id, line_seq, name_snapshot, "
            "  unit_price_minor, quantity, modifier_total_minor, line_total_minor, status, "
            "  created_at, updated_at, row_version) "
            "VALUES (:id, :order, :product, 1, 'Item', :price, 1, 0, :price, 'sent', :now, :now, 1)");
        item.bind(":id", pos::crypto::uuid4())
            .bind(":order", orderId)
            .bind(":product", anyItem.columnText(0))
            .bind(":price", totalMinor)
            .bind(":now", now);
        item.exec();

        return orderId;
    }

    ServiceFixture& fixture() { return fixture_; }

private:
    ServiceFixture fixture_;
};

TEST_CASE("a live card payment goes through without an RRN", "[payments][rrn-optional]") {
    PaymentFixture f(false);
    const auto plain = f.call("payments.createCard",
        {{"orderId", f.makeOrder(900, "NO-RRN")}, {"amountMinor", 900}}, "no-rrn-card");
    CHECK(plain.at("payment").at("status") == "approved");
    auto none = f.fixture().db().prepare("SELECT bank_rrn IS NULL FROM payments WHERE id=:id");
    none.bind(":id", plain.at("payment").at("id").get<std::string>());
    REQUIRE(none.step());
    CHECK(none.columnInt(0) == 1);
    // A second RRN-less card payment must not trip the duplicate-RRN guard.
    CHECK(f.call("payments.createCard", {{"orderId", f.makeOrder(500, "NO-RRN-2")}, {"amountMinor", 500}},
                 "no-rrn-card-2").at("payment").at("status") == "approved");
    const auto mixed = f.call("payments.createMixed", {{"orderId", f.makeOrder(1000, "NO-RRN-MIX")},
        {"tenders", pos::Json::array({{{"method", "cash"}, {"amountMinor", 400}, {"tenderedMinor", 400}},
                                      {{"method", "card"}, {"amountMinor", 600}}})}}, "no-rrn-mixed");
    CHECK(mixed.at("payment").at("status") == "approved");
    // A typed RRN is still validated.
    REQUIRE_THROWS_AS(f.call("payments.createCard",
        {{"orderId", f.makeOrder(900, "BAD-RRN")}, {"amountMinor", 900}, {"rrn", "12345"}}), pos::PosError);
}

TEST_CASE("a live card payment binds a typed bank receipt to the payment", "[payments][1045]") {
    PaymentFixture f(false);
    const auto order = f.makeOrder(900, "LIVE-1");
    const pos::Json base{{"orderId", order}, {"amountMinor", 900}};
    const auto rrn = "123456780045";
    auto confirmed = base;
    confirmed["rrn"] = rrn;
    const auto first = f.call("payments.createCard", confirmed, "1045-card");
    const auto replay = f.call("payments.createCard", confirmed, "1045-card");
    CHECK(first.at("payment").at("id") == replay.at("payment").at("id"));
    CHECK(first.at("payment").at("status") == "approved");
    auto proof = f.fixture().db().prepare("SELECT bank_rrn FROM payments WHERE id=:id");
    proof.bind(":id", first.at("payment").at("id").get<std::string>());
    REQUIRE(proof.step());
    CHECK(proof.columnText(0) == rrn);
    confirmed["orderId"] = f.makeOrder(900, "LIVE-2");
    REQUIRE_THROWS_AS(f.call("payments.createCard", confirmed), pos::PosError);
    REQUIRE_THROWS_AS(f.call("payments.simulate", {{"mode", "approve"}}), pos::PosError);

    auto& ctx = f.fixture().ctx();
    const auto paymentId = first.at("payment").at("id").get<std::string>();
    const auto refundRrn = "123456780046";
    {
        pos::db::Transaction txn(ctx.db());
        pos::services::RefundService(ctx).createRefund(paymentId, 100, "Bank refund", "usr-admin",
                                                       "refund-1045-1", {}, refundRrn);
        txn.commit();
    }
    {
        pos::db::Transaction txn(ctx.db());
        REQUIRE_THROWS_AS(pos::services::RefundService(ctx).createRefund(
            paymentId, 100, "Repeated bank receipt", "usr-admin", "refund-1045-2", {}, refundRrn), pos::PosError);
    }
}

TEST_CASE("a mixed live payment stores bank proof and can replay a previously completed request", "[payments][1045]") {
    PaymentFixture f(false);
    const auto order = f.makeOrder(1000, "MIX-1");
    pos::Json body{{"orderId", order}, {"tenders", pos::Json::array({
        {{"method", "cash"}, {"amountMinor", 400}, {"tenderedMinor", 400}},
        {{"method", "card"}, {"amountMinor", 600}},
    })}};
    {
        auto& ctx = f.fixture().ctx();
        pos::db::Transaction txn(ctx.db());
        pos::services::Idempotency idem(ctx);
        REQUIRE_FALSE(idem.begin("legacy-mixed-1044", "payments.createMixed", body).has_value());
        idem.complete("legacy-mixed-1044", {{"legacy", true}}, "payment", "historic-payment");
        txn.commit();
    }
    CHECK(f.call("payments.createMixed", body, "legacy-mixed-1044").at("legacy") == true);
    body["rrn"] = "730000000045";
    f.call("payments.createMixed", body, "live-mixed-1045");
    auto q = f.fixture().db().prepare("SELECT status, bank_rrn FROM payments WHERE order_id=:order");
    q.bind(":order", order);
    REQUIRE(q.step());
    CHECK(q.columnText(0) == "approved");
    CHECK(q.columnText(1) == "730000000045");
    CHECK_FALSE(q.step());
}

}  // namespace

TEST_CASE("cash change is the tender minus the bill AND the tip", "[payment][cash][tip]") {
    PaymentFixture f;
    const std::string orderId = f.makeOrder(10000, "C-1");

    // 100.00 bill, 10.00 tip, 120.00 handed over: the guest gets 10.00 back,
    // not 20.00 - the tip is not the cashier's to give away.
    const auto result = f.call("payments.createCash", pos::Json{{"orderId", orderId},
                                                                {"amountMinor", 10000},
                                                                {"tipMinor", 1000},
                                                                {"tenderedMinor", 12000}});
    REQUIRE(result.at("changeMinor") == 1000);
    REQUIRE(result.at("payment").at("status") == "approved");
    REQUIRE(pos::services::PaymentService(f.fixture().ctx()).outstanding(orderId) == 0);
}

TEST_CASE("cash that does not cover bill plus tip is rejected", "[payment][cash][tip]") {
    PaymentFixture f;
    const std::string orderId = f.makeOrder(10000, "C-2");

    REQUIRE_THROWS_AS(f.call("payments.createCash", pos::Json{{"orderId", orderId},
                                                              {"amountMinor", 10000},
                                                              {"tipMinor", 1000},
                                                              {"tenderedMinor", 10500}}),
                      pos::PosError);
}

TEST_CASE("cash tips are part of the expected drawer", "[payment][cash][tip]") {
    PaymentFixture f;
    const std::string orderId = f.makeOrder(5000, "C-3");

    f.call("payments.createCash", pos::Json{{"orderId", orderId},
                                            {"amountMinor", 5000},
                                            {"tipMinor", 700},
                                            {"tenderedMinor", 6000}});

    auto day = f.fixture().db().prepare(
        "SELECT id, opening_float_minor FROM business_days WHERE status = 'open' LIMIT 1");
    REQUIRE(day.step());
    const std::string dayId = day.columnText(0);
    const pos::Money openingFloat = day.columnInt(1);

    // Float + the 50.00 sale + the 7.00 tip that is physically in the drawer.
    REQUIRE(pos::services::CashService(f.fixture().ctx()).expectedCash(dayId) ==
            openingFloat + 5000 + 700);
}

TEST_CASE("overpaying an order is refused", "[payment][cash]") {
    PaymentFixture f;
    const std::string orderId = f.makeOrder(5000, "C-4");

    REQUIRE_THROWS_AS(f.call("payments.createCash", pos::Json{{"orderId", orderId},
                                                              {"amountMinor", 6000},
                                                              {"tenderedMinor", 6000}}),
                      pos::PosError);
}

TEST_CASE("deposit is a minimum and its remainder appears in the canonical receipt", "[payment][deposit]") {
    PaymentFixture f;
    const std::string orderId = f.makeOrder(3400, "D-1");

    // 34 eaten on a 40 deposit: the bill is 40, of which 6 is "Depozitdən qalan".
    const auto changed = f.call("orders.setDeposit",
                                pos::Json{{"orderId", orderId}, {"depositMinor", 4000}});
    REQUIRE(changed.at("depositMinor") == 4000);
    REQUIRE(changed.at("minimumTableMinor") == 600);
    REQUIRE(changed.at("subtotalMinor") == 3400);
    REQUIRE(changed.at("totalMinor") == 4000);
    REQUIRE(pos::services::PaymentService(f.fixture().ctx()).outstanding(orderId) == 4000);

    const auto doc = pos::printing::ReceiptBuilder(f.fixture().ctx())
                         .customerDocument(orderId,
                                           pos::printing::ReceiptBuilder(f.fixture().ctx()).settings());
    REQUIRE(doc.depositTotal == 600);
    REQUIRE(doc.grandTotal == 4000);
    REQUIRE(pos::printing::renderPlainText(doc).find("Depozit") != std::string::npos);
}

TEST_CASE("replaying an idempotency key does not take the money twice",
          "[payment][cash][idempotency]") {
    PaymentFixture f;
    const std::string orderId = f.makeOrder(5000, "C-5");
    const std::string key = "idem-replay-1";

    const auto first = f.call("payments.createCash",
                              pos::Json{{"orderId", orderId},
                                        {"amountMinor", 2000},
                                        {"tenderedMinor", 2000}},
                              key);
    const auto second = f.call("payments.createCash",
                               pos::Json{{"orderId", orderId},
                                         {"amountMinor", 2000},
                                         {"tenderedMinor", 2000}},
                               key);

    REQUIRE(first.at("payment").at("id") == second.at("payment").at("id"));

    auto count = f.fixture().db().prepare(
        "SELECT COUNT(*) FROM payments WHERE order_id = :orderId");
    count.bind(":orderId", orderId);
    REQUIRE(count.step());
    REQUIRE(count.columnInt(0) == 1);
    REQUIRE(pos::services::PaymentService(f.fixture().ctx()).outstanding(orderId) == 3000);
}

TEST_CASE("paid and outstanding still add up after a refund", "[payment][refund]") {
    PaymentFixture f;
    const std::string orderId = f.makeOrder(10000, "C-6");

    const auto first = f.call("payments.createCash", pos::Json{{"orderId", orderId},
                                                               {"amountMinor", 6000},
                                                               {"tenderedMinor", 6000}});
    const auto second = f.call("payments.createCash", pos::Json{{"orderId", orderId},
                                                                {"amountMinor", 4000},
                                                                {"tenderedMinor", 4000}});
    const std::string secondId = second.at("payment").at("id");

    pos::services::OrderService orders(f.fixture().ctx());
    pos::services::PaymentService payments(f.fixture().ctx());
    REQUIRE(payments.outstanding(orderId) == 0);
    REQUIRE(orders.load(orderId).at("paidMinor") == 10000);

    // Full refund of the second payment: 60.00 is still collected, 40.00 owing.
    {
        pos::db::Transaction txn(f.fixture().db());
        pos::services::RefundService(f.fixture().ctx())
            .createRefund(secondId, 4000, "guest left", "usr-admin");
        txn.commit();
    }
    orders.recalculate(orderId);

    const pos::Money paid = orders.load(orderId).at("paidMinor");
    const pos::Money owing = payments.outstanding(orderId);
    REQUIRE(paid == 6000);
    REQUIRE(owing == 4000);
    // The screen shows both figures side by side; they have to reconcile.
    REQUIRE(paid + owing == 10000);

    // A partial refund of the remaining payment behaves the same way.
    const std::string firstId = first.at("payment").at("id");
    {
        pos::db::Transaction txn(f.fixture().db());
        pos::services::RefundService(f.fixture().ctx())
            .createRefund(firstId, 2000, "one course returned", "usr-admin");
        txn.commit();
    }
    orders.recalculate(orderId);
    REQUIRE(orders.load(orderId).at("paidMinor").get<pos::Money>() +
                payments.outstanding(orderId) ==
            10000);
}

TEST_CASE("item note, seat, course and hold round-trip", "[orders][items]") {
    PaymentFixture f;
    const std::string orderId = f.makeOrder(5000, "C-7");

    auto itemStmt = f.fixture().db().prepare(
        "SELECT id FROM order_items WHERE order_id = :orderId LIMIT 1");
    itemStmt.bind(":orderId", orderId);
    REQUIRE(itemStmt.step());
    const std::string itemId = itemStmt.columnText(0);

    f.call("orders.setItemNote",
           pos::Json{{"orderId", orderId}, {"itemId", itemId}, {"note", "az duzlu"}});
    f.call("orders.setItemSeat", pos::Json{{"orderId", orderId}, {"itemId", itemId}, {"seat", 3}});
    f.call("orders.setItemCourse",
           pos::Json{{"orderId", orderId}, {"itemId", itemId}, {"course", "main"}});
    f.call("orders.holdItem",
           pos::Json{{"orderId", orderId}, {"itemId", itemId}, {"held", true}});

    auto row = f.fixture().db().prepare(
        "SELECT note, seat, course, held FROM order_items WHERE id = :id");
    row.bind(":id", itemId);
    REQUIRE(row.step());
    REQUIRE(row.columnText(0) == "az duzlu");
    REQUIRE(row.columnInt(1) == 3);
    REQUIRE(row.columnText(2) == "main");
    REQUIRE(row.columnInt(3) == 1);
}

TEST_CASE("managed subscription expiry blocks direct order and payment calls while preserving reads", "[billing]") {
    ServiceFixture fixture; fixture.openTill();
    pos::handlers::registerOrders(fixture.contextPtr());
    pos::handlers::registerPayments(fixture.contextPtr());
    auto& db=fixture.db();
    db.exec("UPDATE license_state SET status='active',features_json='{\"billingManaged\":true}',expires_at=1 WHERE id='local'");
    pos::ipc::Request request;
    request.requestId=pos::crypto::uuid4();request.idempotencyKey=pos::crypto::uuid4();
    request.method="orders.create";request.payload={{"tableId","tbl-01"},{"guestCount",1}};
    REQUIRE_THROWS_AS(fixture.server().callHandler(request),pos::PosError);
    auto query=db.prepare("SELECT COUNT(*) FROM orders");REQUIRE(query.step());REQUIRE(query.columnInt(0)==0);
    request.method="orders.list";request.payload=pos::Json::object();
    REQUIRE_NOTHROW(fixture.server().callHandler(request));
    // No new business day is needed for this gate: even an already open
    // application and a direct core IPC payment reach the expiry check.
    request.method="payments.createCash";request.payload={{"orderId","missing"},{"amountMinor",100}};
    REQUIRE_THROWS_AS(fixture.server().callHandler(request),pos::PosError);
    db.exec("UPDATE license_state SET expires_at=4102444800000 WHERE id='local'");
    request.method="orders.create";request.payload={{"tableId","tbl-01"},{"guestCount",1}};
    REQUIRE_NOTHROW(fixture.server().callHandler(request));
}

TEST_CASE("prepaid table deposit is recorded once and covers the minimum without closing the table",
          "[payment][deposit][1103]") {
    PaymentFixture f;
    const pos::Money subtotal = GENERATE(800, 1000, 1500);
    const std::string method = GENERATE("cash", "card");
    const auto orderId = f.makeOrder(subtotal,"D-1103");
    auto assign = f.fixture().db().prepare("UPDATE orders SET table_id=(SELECT id FROM restaurant_tables LIMIT 1) WHERE id=:id");
    assign.bind(":id",orderId).exec();
    f.call("orders.setDeposit",{{"orderId",orderId},{"depositMinor",1000}});
    REQUIRE(f.call("payments.list",{{"orderId",orderId}}).at("outstandingMinor")==std::max<pos::Money>(subtotal,1000));
    pos::Json deposit{{"orderId",orderId},{"amountMinor",1000},{"isDeposit",true}};
    const auto route = "payments.create"+std::string(method=="cash"?"Cash":"Card");
    if(method=="card") {  // RRN is optional, but a typed one must be 12 digits
        auto bad=deposit; bad["rrn"]="123";
        REQUIRE_THROWS_AS(f.call(route,bad),pos::PosError);
    }
    const auto saved = f.call(route,deposit,"deposit-once");
    REQUIRE(saved.at("order").at("status")=="open");
    REQUIRE(saved.at("order").at("depositMinor")==0);
    REQUIRE(saved.at("order").at("prepaidDepositMinor")==1000);
    REQUIRE(saved.at("order").at("minimumTableMinor")==std::max<pos::Money>(0,1000-subtotal));
    REQUIRE(f.call(route,deposit,"deposit-once").at("payment").at("id")==saved.at("payment").at("id"));
    REQUIRE_THROWS_AS(f.call(route,deposit),pos::PosError);
    const auto remaining=std::max<pos::Money>(0,subtotal-1000);
    REQUIRE(f.call("payments.list",{{"orderId",orderId}}).at("outstandingMinor")==remaining);
    if(remaining>0) {
        f.call("payments.createCash",{{"orderId",orderId},{"amountMinor",remaining}});
    } else {
        f.call("orders.close",{{"orderId",orderId}});
    }
    const auto order = pos::services::OrderService(f.fixture().ctx()).load(orderId);
    REQUIRE(order.at("status")=="closed");
    REQUIRE(order.at("paidMinor")==std::max<pos::Money>(subtotal,1000));
    REQUIRE(order.at("payments").size()==(remaining>0?2:1));
    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto doc=builder.customerDocument(orderId,builder.settings());
    REQUIRE(doc.grandTotal==std::max<pos::Money>(subtotal,1000));
    REQUIRE(doc.remainingAmount==0);
    REQUIRE(doc.depositTotal==std::max<pos::Money>(0,1000-subtotal));
    REQUIRE(doc.payments.front().label.find("Depozit")!=std::string::npos);
    auto fiscal=f.fixture().db().prepare("SELECT payload_json FROM sunmi_outbox WHERE id=:id");
    fiscal.bind(":id","sale:"+orderId);
    REQUIRE(fiscal.step());
    const auto payload=pos::Json::parse(fiscal.columnText(0));
    REQUIRE(payload.at("totalMinor")==doc.grandTotal);
    REQUIRE(payload.at("payment").at("cardMinor")== (method=="card"?1000:0));
    REQUIRE(payload.at("payment").at("cashMinor")== (method=="cash"?1000:0)+remaining);
}

TEST_CASE("a payment written before a crash is never written again by its retry", "[payments][idempotency][prodlog]") {
    // The claim is left in_progress when the core stops between writing the
    // payment and answering. After 30 s the claim used to be retaken.
    PaymentFixture f;
    const std::string orderId = f.makeOrder(5000, "CRASH-1");
    f.call("payments.createCash", pos::Json{{"orderId", orderId}, {"amountMinor", 2000}, {"tenderedMinor", 2000}},
           "pay-key-crash");
    f.fixture().db().exec("UPDATE idempotency_keys SET status='in_progress', response_json=NULL, "
                          "created_at=created_at-60000 WHERE key='pay-key-crash'");
    try {
        f.call("payments.createCash", pos::Json{{"orderId", orderId}, {"amountMinor", 2000}, {"tenderedMinor", 2000}},
               "pay-key-crash");
        FAIL("the retry wrote a second payment");
    } catch (const pos::PosError& err) {
        CHECK(err.code() == "E_PAYMENT_UNKNOWN_PENDING");
    }
    auto count = f.fixture().db().prepare("SELECT COUNT(*) FROM payments WHERE order_id=:id");
    count.bind(":id", orderId);
    REQUIRE(count.step());
    CHECK(count.columnInt(0) == 1);
}

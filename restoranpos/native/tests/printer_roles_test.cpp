#include "catch_amalgamated.hpp"

#include "ServiceFixture.hpp"
#include "pos/Common.hpp"
#include "pos/Crypto.hpp"
#include "pos/Error.hpp"
#include "pos/handlers/Handlers.hpp"
#include "pos/printing/ReceiptBuilder.hpp"
#include "pos/printing/EscPos.hpp"
#include "pos/printing/KitchenStations.hpp"
#include <chrono>
#include <algorithm>

/**
 * Three printers, and which document goes to which.
 *
 * A restaurant runs a ticket printer in the kitchen, a receipt printer at the
 * till, and - where deliveries are taken in - one in the store room. The core
 * knew two roles and the settings screen wrote only one, so a third machine
 * could be cabled to the switch and have nothing addressed to it at all.
 *
 * These cases pin the two halves that would rot quietly: the routing table
 * (which kind lands on which printer) and the goods-receipt note, which is the
 * only reason the third role is not decoration.
 */
namespace {

class PrinterRoleFixture {
public:
    PrinterRoleFixture() { fixture_.openTill();
        pos::handlers::registerPrinting(fixture_.contextPtr());
        pos::handlers::registerSystem(fixture_.contextPtr());
        pos::handlers::registerOrders(fixture_.contextPtr());
        pos::handlers::registerInventory(fixture_.contextPtr());
    }

    pos::Json call(const std::string& method, pos::Json payload) {
        pos::ipc::Request request;
        request.requestId = pos::crypto::uuid4();
        request.method = method;
        request.payload = std::move(payload);
        request.idempotencyKey = pos::crypto::uuid4();
        return fixture_.server().callHandler(request);
    }

    std::string setting(const std::string& key) {
        return fixture_.ctx().setting(key, "auto");
    }

    /** A received delivery: supplier, store room, two lines, real money. */
    std::string makeReceivedPurchase() {
        const auto now = pos::nowMs();
        const std::string supplierId = pos::crypto::uuid4();
        const std::string purchaseId = pos::crypto::uuid4();

        auto supplier = fixture_.db().prepare(
            "INSERT INTO suppliers (id, name, contact, phone, created_at, updated_at) "
            "VALUES (:id, :name, 'Elçin', '0501112233', :now, :now)");
        supplier.bind(":id", supplierId)
            .bind(":name", "Zəfər Ticarət " + supplierId.substr(0, 4))
            .bind(":now", now);
        supplier.exec();

        // The store room the seed already ships, or one of our own. Names are
        // unique, so a fixture that always inserts collides the second time it
        // is used in the same database.
        std::string warehouseId;
        auto existing = fixture_.db().prepare("SELECT id FROM warehouses LIMIT 1");
        if (existing.step()) {
            warehouseId = existing.columnText(0);
        } else {
            warehouseId = pos::crypto::uuid4();
            auto warehouse = fixture_.db().prepare(
                "INSERT INTO warehouses (id, name, kind, created_at, updated_at) "
                "VALUES (:id, 'Test anbarı', 'store', :now, :now)");
            warehouse.bind(":id", warehouseId).bind(":now", now);
            warehouse.exec();
        }

        const std::string ingredientId = pos::crypto::uuid4();
        auto ingredient = fixture_.db().prepare(
            "INSERT INTO ingredients (id, sku, name, unit, cost_minor, created_at, updated_at) "
            "VALUES (:id, :sku, 'Un', 'kg', 1800, :now, :now)");
        ingredient.bind(":id", ingredientId)
            .bind(":sku", "ING-" + ingredientId.substr(0, 8))
            .bind(":now", now);
        ingredient.exec();

        auto order = fixture_.db().prepare(
            "INSERT INTO purchase_orders (id, number, supplier_id, warehouse_id, status, "
            "  total_minor, due_minor, created_at, received_at) "
            "VALUES (:id, :number, :supplier, :warehouse, 'received', 4500, 4500, :now, :now)");
        order.bind(":id", purchaseId).bind(":number", "AL-" + purchaseId.substr(0, 8))
            .bind(":supplier", supplierId)
            .bind(":warehouse", warehouseId).bind(":now", now);
        order.exec();

        auto line = fixture_.db().prepare(
            "INSERT INTO purchase_order_items (id, purchase_id, ingredient_id, qty_milli, "
            "  unit_cost_minor, line_total_minor) "
            "VALUES (:id, :purchase, :ingredient, 2500, 1800, 4500)");
        line.bind(":id", pos::crypto::uuid4()).bind(":purchase", purchaseId)
            .bind(":ingredient", ingredientId);
        line.exec();

        return purchaseId;
    }

    ServiceFixture& fixture() { return fixture_; }

private:
    ServiceFixture fixture_;
};

}  // namespace

TEST_CASE("each role can be assigned its own printer", "[printer][roles]") {
    PrinterRoleFixture f;

    // What the settings screen does when the operator presses Test, sees paper
    // come out of one machine, and labels that row.
    f.call("print.setPrinter", pos::Json{{"target", "receipt"}, {"printerName", "usbraw:till"}});
    f.call("print.setPrinter", pos::Json{{"target", "kitchen"}, {"printerName", "tcp:192.168.1.51:9100"}});
    f.call("print.setPrinter", pos::Json{{"target", "warehouse"}, {"printerName", "tcp:192.168.1.52:9100"}});

    REQUIRE(f.setting("printer.receipt") == "usbraw:till");
    REQUIRE(f.setting("printer.kitchen") == "tcp:192.168.1.51:9100");
    REQUIRE(f.setting("printer.warehouse") == "tcp:192.168.1.52:9100");

    // And the screen reads all three back, or the operator cannot see what they
    // assigned and starts pressing Test again.
    const auto listed = f.call("print.printers", pos::Json::object());
    REQUIRE(listed.at("receipt") == "usbraw:till");
    REQUIRE(listed.at("kitchen") == "tcp:192.168.1.51:9100");
    REQUIRE(listed.at("warehouse") == "tcp:192.168.1.52:9100");
}

TEST_CASE("a role nobody defined does not overwrite the till", "[printer][roles]") {
    PrinterRoleFixture f;
    f.call("print.setPrinter", pos::Json{{"target", "receipt"}, {"printerName", "usbraw:till"}});

    // A role the core does not know is refused rather than falling through to
    // the receipt printer, which is the one machine that must not move by
    // accident. Either answer is safe; what matters is where it did not land.
    try {
        f.call("print.setPrinter", pos::Json{{"target", "bar"}, {"printerName", "tcp:10.0.0.9:9100"}});
    } catch (const pos::PosError&) {
        // refused outright, which is the stricter of the two safe answers
    }
    REQUIRE(f.setting("printer.receipt") == "usbraw:till");
    REQUIRE(f.setting("printer.bar") == "auto");
}

TEST_CASE("documents go to the printer their job belongs on", "[printer][roles]") {
    PrinterRoleFixture f;
    f.call("print.setPrinter", pos::Json{{"target", "receipt"}, {"printerName", "usbraw:till"}});
    f.call("print.setPrinter", pos::Json{{"target", "kitchen"}, {"printerName", "tcp:kitchen:9100"}});
    f.call("print.setPrinter", pos::Json{{"target", "warehouse"}, {"printerName", "tcp:store:9100"}});

    const std::string purchaseId = f.makeReceivedPurchase();

    // The job records the printer it was addressed to when it was queued, so
    // the routing is observable without a printer attached.
    const auto slip = f.call("print.enqueue",
                             pos::Json{{"kind", "warehouse_slip"},
                                       {"options", pos::Json{{"purchaseId", purchaseId}}}});
    auto stored = f.fixture().db().prepare(
        "SELECT target_printer FROM print_jobs WHERE id = :id");
    stored.bind(":id", slip.at("id").get<std::string>());
    REQUIRE(stored.step());
    REQUIRE(stored.columnText(0) == "tcp:store:9100");

    // An X report is not a kitchen ticket and not a delivery note, so it lands
    // at the till - the rule everything that is neither still follows.
    const auto report = f.call("print.enqueue", pos::Json{{"kind", "x_report"}});
    auto reportJob = f.fixture().db().prepare(
        "SELECT target_printer FROM print_jobs WHERE id = :id");
    reportJob.bind(":id", report.at("id").get<std::string>());
    REQUIRE(reportJob.step());
    REQUIRE(reportJob.columnText(0) == "usbraw:till");
}

TEST_CASE("a delivery note says what came in and who signs for it", "[printer][warehouse]") {
    PrinterRoleFixture f;
    const std::string purchaseId = f.makeReceivedPurchase();

    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto slip = builder.warehouseSlip(purchaseId);

    REQUIRE(slip.text.find("MAL QƏBULU") != std::string::npos);
    REQUIRE(slip.text.find(purchaseId.substr(0, 8)) != std::string::npos);
    REQUIRE(slip.text.find("Zəfər Ticarət") != std::string::npos);
    REQUIRE(slip.totalMinor == 4500);
    // A delivery nobody signed for settles no argument with a supplier later.
    REQUIRE(slip.text.find("Təhvil aldı") != std::string::npos);
    REQUIRE(slip.data.at("items").size() == 1);
}

TEST_CASE("a delivery note needs a delivery", "[printer][warehouse]") {
    PrinterRoleFixture f;

    // Queued without one it would fail at render, after the operator had been
    // told it was printing.
    REQUIRE_THROWS_AS(f.call("print.enqueue", pos::Json{{"kind", "warehouse_slip"}}),
                      pos::PosError);

    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    REQUIRE_THROWS_AS(builder.warehouseSlip(pos::crypto::uuid4()), pos::PosError);
}

TEST_CASE("automatic drawer belongs to original financial receipts only", "[printer][drawer]") {
    using pos::printing::receiptOpensCashDrawer;
    CHECK(receiptOpensCashDrawer("customer_receipt"));
    CHECK(receiptOpensCashDrawer("refund_receipt"));
    for (const auto* kind : {"customer_receipt", "refund_receipt"})
        CHECK_FALSE(receiptOpensCashDrawer(kind, true));
    for (const auto* kind : {"customer_bill", "test_page", "kitchen_ticket", "warehouse_slip", "x_report", "z_report", "period_report", "unknown"})
        CHECK_FALSE(receiptOpensCashDrawer(kind));
}

TEST_CASE("drawer pulse follows receipt and cutter once in text and raster", "[printer][drawer]") {
    const std::vector<std::uint8_t> pulse{0x1b,0x70,0,0x19,0xfa};
    const std::vector<std::uint8_t> cut{0x1d,0x56,0};
    for (auto mode : {pos::printing::RenderMode::Text, pos::printing::RenderMode::Raster}) {
        pos::printing::EscPosOptions opts;
        opts.renderMode=mode; opts.qr=false; opts.openCashDrawer=true;
        auto bytes=pos::printing::buildEscPosText("SALE 10.00",opts).bytes;
        auto drawer=std::search(bytes.begin(),bytes.end(),pulse.begin(),pulse.end());
        auto cutter=std::search(bytes.begin(),bytes.end(),cut.begin(),cut.end());
        REQUIRE(drawer!=bytes.end()); REQUIRE(cutter!=bytes.end()); CHECK(drawer>cutter);
        CHECK(std::search(drawer+1,bytes.end(),pulse.begin(),pulse.end())==bytes.end());
        opts.openCashDrawer=false;
        bytes=pos::printing::buildEscPosText("SALE 10.00",opts).bytes;
        CHECK(std::search(bytes.begin(),bytes.end(),pulse.begin(),pulse.end())==bytes.end());
    }
    PrinterRoleFixture f;
    CHECK(f.setting("printer.openCashDrawer")=="1");
}

TEST_CASE("an unassigned till never prints a payment at an available kitchen destination", "[printer][routing1924]") {
    PrinterRoleFixture f;
    f.call("print.setPrinter",{{"target","kitchen"},{"printerName","tcp:127.0.0.1:9100"}});
    const auto started=std::chrono::steady_clock::now();
    const auto order=f.call("orders.create",{{"tableId","tbl-01"},{"guestCount",1}});
    const auto job=f.call("print.enqueue",{{"kind","customer_receipt"},{"orderId",order.at("id")}});
    REQUIRE(job.at("status")=="retrying");
    REQUIRE(job.at("lastError").get<std::string>().find("E_PRINTER_NOT_CONFIGURED")!=std::string::npos);
    REQUIRE(job.at("printer")=="auto");
    REQUIRE(f.setting("printer.receipt")=="auto");
    REQUIRE(f.setting("printer.kitchen")=="tcp:127.0.0.1:9100");
    REQUIRE(std::chrono::steady_clock::now()-started<std::chrono::seconds(1));
}
TEST_CASE("pending receipts follow an explicit role reassignment and completed paper is not repeated", "[printer][routing1924]") {
    PrinterRoleFixture f;
    const auto order=f.call("orders.create",{{"tableId","tbl-01"},{"guestCount",1}});
    auto job=f.call("print.enqueue",{{"kind","customer_receipt"},{"orderId",order.at("id")}});const auto id=job.at("id").get<std::string>();
    f.call("print.setPrinter",{{"target","receipt"},{"printerName","virtual"}});
    auto retried=f.call("print.retry",{{"jobId",id}});
    REQUIRE(retried.at("status")=="completed");REQUIRE(retried.at("printer")=="virtual");
    auto read=f.call("print.jobs",pos::Json::object());REQUIRE(read.at("pendingCount")==0);
    auto count=f.fixture().db().prepare("SELECT COUNT(*) FROM print_jobs");REQUIRE(count.step());REQUIRE(count.columnInt(0)==1);
}
TEST_CASE("printer purposes and saved station labels commit atomically", "[printer][routing1924]") {
    PrinterRoleFixture f;
    const auto saved=pos::Json::array({{{"id","shared"},{"name","Kassa və dönər"},{"printer","tcp:127.0.0.1:61001"},{"kind","kitchen"},{"main",false},{"roles",{"receipt"}},{"itemIds",{"doner"}}},{{"id","main"},{"name","Mətbəx"},{"printer","tcp:127.0.0.1:61002"},{"kind","kitchen"},{"main",true},{"roles",{"kitchen"}}}});
    f.call("settings.set",{{"key","kitchen.stations"},{"value",saved.dump()}});
    REQUIRE(f.setting("printer.receipt")=="tcp:127.0.0.1:61001");REQUIRE(f.setting("printer.kitchen")=="tcp:127.0.0.1:61002");
    const auto stations=pos::printing::parseKitchenStations(f.setting("kitchen.stations"));
    REQUIRE(stations.size()==1);const auto* doner=pos::printing::stationFor(stations,"doner","");REQUIRE(doner);REQUIRE(doner->printer==f.setting("printer.receipt"));
    auto invalid=saved;invalid[1]["roles"].push_back("receipt");
    REQUIRE_THROWS_AS(f.call("settings.set",{{"key","kitchen.stations"},{"value",invalid.dump()}}),pos::PosError);
    REQUIRE(f.setting("printer.receipt")=="tcp:127.0.0.1:61001");REQUIRE(pos::Json::parse(f.setting("kitchen.stations"))[0]["name"]=="Kassa və dönər");
    auto combined=pos::Json::array({{{"id","shared"},{"name","Hamısı"},{"printer","tcp:127.0.0.1:61001"},{"kind","kitchen"},{"roles",{"receipt","kitchen","warehouse"}}}});
    f.call("settings.set",{{"key","kitchen.stations"},{"value",combined.dump()}});
    REQUIRE(f.setting("printer.receipt")==f.setting("printer.kitchen"));REQUIRE(f.setting("printer.warehouse")==f.setting("printer.receipt"));
}
TEST_CASE("saved printer configuration survives fresh database and handler instances", "[printer][routing1924]") {
    PrinterRoleFixture f;
    f.call("settings.set",{{"key","kitchen.stations"},{"value",pos::Json::array({{{"id","saved"},{"name","Kassa və mətbəx"},{"printer","usbraw:saved-device"},{"kind","kitchen"},{"roles",{"receipt","kitchen"}}}}).dump()}});
    std::string filename;{auto location=f.fixture().db().prepare("PRAGMA database_list");REQUIRE(location.step());filename=location.columnText(2);}
    pos::db::Database fresh;fresh.open(filename);pos::ipc::StdioServer server;auto ctx=std::make_shared<pos::handlers::Context>(server,fresh);ctx->session().authenticated=true;ctx->session().userId="usr-admin";ctx->session().role="administrator";ctx->loadPermissions(ctx->session(),"role-administrator");pos::handlers::registerPrinting(ctx);pos::handlers::registerSystem(ctx);
    pos::ipc::Request req;req.requestId=pos::crypto::uuid4();req.method="print.printers";req.payload=pos::Json::object();auto printers=server.callHandler(req);
    REQUIRE(printers.at("receipt")=="usbraw:saved-device");REQUIRE(printers.at("kitchen")=="usbraw:saved-device");
    req.method="settings.getAll";req.requestId=pos::crypto::uuid4();auto settings=server.callHandler(req);auto rows=pos::Json::parse(settings.at("settings").at("kitchen.stations").get<std::string>());REQUIRE(rows.at(0).at("name")=="Kassa və mətbəx");REQUIRE(rows.at(0).at("roles").size()==2);
}

TEST_CASE("startup repairs a historic implicit kitchen fallback but preserves deliberate sharing", "[printer][routing1924]") {
    PrinterRoleFixture f;
    const bool legacy=GENERATE(false,true);
    auto stations=pos::Json::array({{{"id","main"},{"name","Mətbəx"},{"printer","tcp:127.0.0.1:61002"},{"kind","kitchen"},{"main",true}}});
    if(!legacy)stations[0]["roles"]=pos::Json::array({"kitchen"});
    f.call("settings.set",{{"key","kitchen.stations"},{"value",stations.dump()}});
    // Model the old internal rememberPrinter write: it wrote the setting
    // without an operator-confirmation audit. Audit history remains immutable.
    f.fixture().db().exec("UPDATE app_settings SET value='tcp:127.0.0.1:61002' WHERE key='printer.receipt'");
    pos::ipc::StdioServer fresh;auto ctx=std::make_shared<pos::handlers::Context>(fresh,f.fixture().db());pos::handlers::registerPrinting(ctx);
    REQUIRE(f.setting("printer.receipt")=="auto");REQUIRE(f.setting("printer.kitchen")=="tcp:127.0.0.1:61002");
    REQUIRE_FALSE(f.fixture().ctx().setting("printer.routingNotice","").empty());
    f.call("print.setPrinter",{{"target","receipt"},{"printerName","tcp:127.0.0.1:61002"}});
    pos::ipc::StdioServer shared;auto sharedCtx=std::make_shared<pos::handlers::Context>(shared,f.fixture().db());pos::handlers::registerPrinting(sharedCtx);
    REQUIRE(f.setting("printer.receipt")=="tcp:127.0.0.1:61002");
}

TEST_CASE("legacy dish-mapping saves preserve the separately configured receipt destination", "[printer][routing1924]") {
    PrinterRoleFixture f;
    f.call("print.setPrinter",{{"target","receipt"},{"printerName","usbraw:cash-desk"}});
    auto legacy=pos::Json::array({{{"id","doner"},{"name","Dönər"},{"printer","usbraw:kitchen"},{"kind","kitchen"},{"main",false},{"itemIds",{"menu-doner"}}}});
    for(int i=0;i<2;++i)f.call("settings.set",{{"key","kitchen.stations"},{"value",legacy.dump()}});
    REQUIRE(f.setting("printer.receipt")=="usbraw:cash-desk");
    REQUIRE(f.setting("printer.kitchen")=="auto");
    f.call("settings.set",{{"key","kitchen.stations"},{"value","[]"}});
    REQUIRE(f.setting("printer.receipt")=="auto");
}

TEST_CASE("logo and QR go only on the guest's paper", "[printing][roles]") {
    using pos::printing::receiptShowsBrand;
    for (const auto* kind : {"customer_receipt", "customer_bill", "refund_receipt", "test_page"}) {
        CHECK(receiptShowsBrand(kind));
    }
    for (const auto* kind : {"kitchen_ticket", "warehouse_slip", "x_report", "z_report", "shift_report",
                             "period_report"}) {
        CHECK_FALSE(receiptShowsBrand(kind));
    }
}

TEST_CASE("a paper waits for its printer and does not give up after five tries", "[printer][queue1105]") {
    PrinterRoleFixture f;
    f.call("print.setPrinter",{{"target","receipt"},{"printerName","tcp:127.0.0.1:9"}});
    const auto order=f.call("orders.create",{{"tableId","tbl-01"},{"guestCount",1}});
    const auto job=f.call("print.enqueue",{{"kind","customer_receipt"},{"orderId",order.at("id")}});
    const auto id=job.at("id").get<std::string>();
    const auto status=[&]{auto q=f.fixture().db().prepare("SELECT status FROM print_jobs WHERE id=:id");q.bind(":id",id);q.step();return q.columnText(0);};
    const auto rewind=[&](int attempts,pos::Timestamp age){
        auto q=f.fixture().db().prepare("UPDATE print_jobs SET attempts=:a,next_attempt_at=0,created_at=:at WHERE id=:id");
        q.bind(":a",attempts).bind(":at",pos::nowMs()-age).bind(":id",id).exec();};
    rewind(40,60*60*1000);
    REQUIRE(f.call("print.drain",pos::Json::object()).at("processed")==1);
    REQUIRE(status()=="retrying");
    rewind(40,2*60*60*1000);
    f.call("print.drain",pos::Json::object());
    REQUIRE(status()=="failed");
    REQUIRE(f.call("print.drain",pos::Json::object()).at("processed")==0);

    const auto page=f.call("print.enqueue",{{"kind","test_page"}});
    auto q=f.fixture().db().prepare("UPDATE print_jobs SET attempts=9,next_attempt_at=0 WHERE id=:id");q.bind(":id",page.at("id").get<std::string>()).exec();
    f.call("print.drain",pos::Json::object());
    auto t=f.fixture().db().prepare("SELECT status FROM print_jobs WHERE id=:id");t.bind(":id",page.at("id").get<std::string>());t.step();
    REQUIRE(t.columnText(0)=="failed");
}

TEST_CASE("an unassigned kitchen ticket waits for configuration without repeated attempts", "[printer][queue1045]") {
    PrinterRoleFixture f;
    const auto order = f.call("orders.create", {{"tableId", "tbl-01"}, {"guestCount", 1}});
    const auto id = f.call("print.enqueue", {{"kind", "kitchen_ticket"}, {"orderId", order.at("id")}}).at("id").get<std::string>();
    const auto row = [&] {
        auto q = f.fixture().db().prepare("SELECT status, attempts FROM print_jobs WHERE id=:id");
        q.bind(":id", id);
        REQUIRE(q.step());
        return q.row();
    };
    const auto attempts = row().at("attempts");
    f.fixture().db().exec("UPDATE print_jobs SET next_attempt_at=0");
    CHECK(f.call("print.drain", pos::Json::object()).at("processed") == 0);
    CHECK(row().at("attempts") == attempts);
    CHECK(row().at("status") == "retrying");
    f.call("print.setPrinter", {{"target", "kitchen"}, {"printerName", "virtual"}});
    f.call("print.drain", pos::Json::object());
    CHECK(row().at("status") == "completed");
    CHECK(f.call("print.drain", pos::Json::object()).at("processed") == 0);
}

TEST_CASE("a failed printer neither strands nor hides the other papers", "[printer][queue1043]") {
    PrinterRoleFixture f;  // receipt printer left on `auto`: every attempt fails at once
    std::vector<std::string> ids;
    for (int i = 0; i < 3; ++i) {
        const auto order = f.call("orders.create", {{"tableId", "tbl-0" + std::to_string(i + 1)}, {"guestCount", 1}});
        ids.push_back(f.call("print.enqueue", {{"kind", "customer_receipt"}, {"orderId", order.at("id")}}).at("id"));
    }
    f.fixture().db().exec("UPDATE print_jobs SET next_attempt_at = 0");
    f.call("print.drain", pos::Json::object());
    const auto row = [&](const std::string& id) {
        auto q = f.fixture().db().prepare("SELECT status, next_attempt_at FROM print_jobs WHERE id = :id");
        q.bind(":id", id);
        REQUIRE(q.step());
        return std::pair{q.columnText(0), q.columnInt(1)};
    };
    // Skipped after the first failure: still waiting, and out of the due window with it.
    for (const auto& id : ids) {
        CHECK(row(id).first == "retrying");
        CHECK(row(id).second > pos::nowMs());
    }

    // A core killed mid-print left a job `processing`: the next pass takes it back.
    auto stuck = f.fixture().db().prepare("UPDATE print_jobs SET status = 'processing' WHERE id = :id");
    stuck.bind(":id", ids[0]).exec();
    f.call("print.drain", pos::Json::object());
    CHECK(row(ids[0]).first == "retrying");
}

TEST_CASE("a paper stranded weeks ago is not printed after an update", "[printer][queue1043]") {
    PrinterRoleFixture f;  // Pizza Home: a bill left `processing` on 5 Nov printed itself after 1.10.43
    const auto order = f.call("orders.create", {{"tableId", "tbl-05"}, {"guestCount", 1}});
    const auto fresh = f.call("orders.create", {{"tableId", "tbl-06"}, {"guestCount", 1}});
    const std::string oldId = f.call("print.enqueue", {{"kind", "customer_bill"}, {"orderId", order.at("id")}}).at("id");
    const std::string newId = f.call("print.enqueue", {{"kind", "customer_bill"}, {"orderId", fresh.at("id")}}).at("id");
    auto stuck = f.fixture().db().prepare(
        "UPDATE print_jobs SET status = 'processing', attempts = 0, created_at = :at WHERE id = :id");
    stuck.bind(":at", pos::nowMs() - pos::Timestamp{25} * 24 * 60 * 60 * 1000).bind(":id", oldId).exec();
    auto recent = f.fixture().db().prepare("UPDATE print_jobs SET status = 'processing' WHERE id = :id");
    recent.bind(":id", newId).exec();
    f.call("print.drain", pos::Json::object());
    const auto row = [&](const std::string& id) {
        auto q = f.fixture().db().prepare("SELECT status, attempts FROM print_jobs WHERE id = :id");
        q.bind(":id", id);
        REQUIRE(q.step());
        return std::pair{q.columnText(0), q.columnInt(1)};
    };
    CHECK(row(oldId).first == "failed");
    CHECK(row(oldId).second == 0);  // never sent to a printer
    CHECK(row(newId).first == "retrying");  // a recent one is still tried
    // Asked for by hand from the print screen, the old one is tried again.
    f.call("print.retry", {{"jobId", oldId}});
    CHECK(row(oldId).second == 1);
}

TEST_CASE("a dead printer is retried with growing gaps, not once a minute", "[printer][queue][prodlog]") {
    // Yanar Dönər: 13 kitchen tickets tried 123 times each, one minute apart.
    PrinterRoleFixture f;
    f.call("print.setPrinter",{{"target","receipt"},{"printerName","tcp:127.0.0.1:9"}});
    const auto order=f.call("orders.create",{{"tableId","tbl-01"},{"guestCount",1}});
    const auto id=f.call("print.enqueue",{{"kind","customer_receipt"},{"orderId",order.at("id")}}).at("id").get<std::string>();
    const auto gap=[&](int attempts){
        auto q=f.fixture().db().prepare("UPDATE print_jobs SET attempts=:a,next_attempt_at=0,status='retrying' WHERE id=:id");
        q.bind(":a",attempts).bind(":id",id).exec();
        f.call("print.drain",pos::Json::object());
        auto r=f.fixture().db().prepare("SELECT next_attempt_at-updated_at,status FROM print_jobs WHERE id=:id");
        r.bind(":id",id);r.step();
        REQUIRE(r.columnText(1)=="retrying");
        return r.columnInt(0);};
    const auto near=[](std::int64_t got,std::int64_t want){return got<=want&&got>=want-50;};
    CHECK(near(gap(0),2000));
    CHECK(near(gap(1),4000));
    CHECK(near(gap(3),16000));
    CHECK(near(gap(20),5*60*1000));
}

#include <cstdint>
#include "catch_amalgamated.hpp"

#include "ServiceFixture.hpp"
#include "pos/Common.hpp"
#include "pos/Crypto.hpp"
#include "pos/handlers/Handlers.hpp"
#include "pos/printing/KitchenStations.hpp"
#include "pos/printing/ReceiptBuilder.hpp"
#include "pos/protocol_generated.hpp"

/**
 * Extra kitchen printers: a venue adds "Kababçı" with its own printer and the
 * kebab category, and from then on kebabs print there - only there - while the
 * rest of the order stays on the main kitchen printer.
 */
namespace {

class StationFixture {
public:
    StationFixture() { fixture_.openTill();
        pos::handlers::registerOrders(fixture_.contextPtr());
        pos::handlers::registerTables(fixture_.contextPtr());
    }

    pos::Json call(std::string_view method, pos::Json payload) {
        pos::ipc::Request request;
        request.requestId = pos::crypto::uuid4();
        request.method = std::string(method);
        request.payload = std::move(payload);
        request.idempotencyKey = pos::crypto::uuid4();
        return fixture_.server().callHandler(request);
    }

    /** A category with one dish in it; returns {categoryId, dishId}. */
    std::pair<std::string, std::string> dish(const std::string& name) {
        const auto now = pos::nowMs();
        const std::string category = "cat-" + pos::crypto::uuid4().substr(0, 8);
        auto cat = fixture_.db().prepare(
            "INSERT INTO menu_categories (id, name_az, sort_order, active) VALUES (:id, :name, 99, 1)");
        cat.bind(":id", category).bind(":name", name);
        cat.exec();
        const std::string id = pos::crypto::uuid4();
        auto item = fixture_.db().prepare(
            "INSERT INTO menu_items (id, category_id, sku, name_az, price_minor, active, created_at, updated_at) "
            "VALUES (:id, :cat, :sku, :name, 900, 1, :now, :now)");
        item.bind(":id", id).bind(":cat", category).bind(":sku", "S-" + id.substr(0, 8))
            .bind(":name", name).bind(":now", now);
        item.exec();
        return {category, id};
    }

    void setting(const std::string& key, const std::string& value) {
        auto upsert = fixture_.db().prepare(
            "INSERT INTO app_settings (key, value, value_type, updated_at) VALUES (:k, :v, 'string', 0) "
            "ON CONFLICT(key) DO UPDATE SET value = :v");
        upsert.bind(":k", key).bind(":v", value);
        upsert.exec();
    }

    ServiceFixture& fixture() { return fixture_; }

private:
    ServiceFixture fixture_;
};

struct Job {
    std::string printer;
    pos::Json options;
    std::string status;
};

std::vector<Job> kitchenJobs(ServiceFixture& fixture, const std::string& orderId) {
    std::vector<Job> jobs;
    auto rows = fixture.db().prepare(
        "SELECT target_printer, COALESCE(payload, ''), status FROM print_jobs "
        "WHERE order_id = :o AND kind = 'kitchen_ticket' ORDER BY created_at");
    rows.bind(":o", orderId);
    while (rows.step()) {
        const std::string payload = rows.columnText(1);
        jobs.push_back({rows.columnText(0), payload.empty() ? pos::Json::object() : pos::Json::parse(payload),
                        rows.columnText(2)});
    }
    return jobs;
}

}  // namespace

TEST_CASE("station config skips incomplete rows", "[printing][stations]") {
    const auto stations = pos::printing::parseKitchenStations(
        R"([{"id":"st-1","name":"Kababçı","printer":"tcp:127.0.0.1:1","categoryIds":["cat-k"]},
            {"id":"st-2","name":"Boş","printer":"","categoryIds":["cat-x"]},
            "junk"])");
    REQUIRE(stations.size() == 1);
    REQUIRE(pos::printing::stationForCategory(stations, "cat-k") == &stations[0]);
    REQUIRE(pos::printing::stationForCategory(stations, "cat-other") == nullptr);
    REQUIRE(pos::printing::parseKitchenStations("not json").empty());
}

TEST_CASE("kebabs print on the kebab printer, the rest in the kitchen", "[printing][stations]") {
    StationFixture f;
    const auto [kebabCategory, kebab] = f.dish("Lülə kabab");
    const auto [saladCategory, salad] = f.dish("Çoban salatı");
    (void)saladCategory;
    f.setting("printer.kitchen", "virtual");
    f.setting("kitchen.stations",
              pos::Json::array({{{"id", "st-kabab"}, {"name", "KABABÇI"},
                                 {"printer", "tcp:127.0.0.1:1"}, {"categoryIds", {kebabCategory}}}})
                  .dump());

    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-01"}, {"guestCount", 2}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", kebab}, {"quantity", 2}});
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", salad}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});

    auto jobs = kitchenJobs(f.fixture(), orderId);
    REQUIRE(jobs.size() == 2);
    const auto& kebabJob = jobs[0].printer == "virtual" ? jobs[1] : jobs[0];
    const auto& mainJob = jobs[0].printer == "virtual" ? jobs[0] : jobs[1];
    REQUIRE(mainJob.printer == "virtual");  // main kitchen
    REQUIRE_FALSE(mainJob.options.contains("station"));
    // Sending to the kitchen prints at once, not when the next bill is paid.
    REQUIRE(mainJob.status == "completed");
    REQUIRE(kebabJob.printer == "tcp:127.0.0.1:1");  // kebab station
    REQUIRE(kebabJob.options.value("station", "") == "st-kabab");
    REQUIRE(kebabJob.options["itemIds"].size() == 1);
    REQUIRE(kebabJob.status != "queued");  // tried already (no printer listens there)

    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto kitchen = builder.kitchenTicket(orderId);
    REQUIRE(kitchen.text.find("Çoban salatı") != std::string::npos);
    REQUIRE(kitchen.text.find("Lülə kabab") == std::string::npos);

    const auto kebabTicket = builder.kitchenTicket(orderId, kebabJob.options);
    REQUIRE(kebabTicket.text.find("KABABÇI") != std::string::npos);
    REQUIRE(kebabTicket.text.find("Lülə kabab") != std::string::npos);
    REQUIRE(kebabTicket.text.find("Çoban salatı") == std::string::npos);
}

TEST_CASE("a round of kebabs only queues no main kitchen ticket", "[printing][stations]") {
    StationFixture f;
    const auto [kebabCategory, kebab] = f.dish("Tikə kabab");
    f.setting("kitchen.stations",
              pos::Json::array({{{"id", "st-kabab"}, {"name", "KABABÇI"},
                                 {"printer", "tcp:127.0.0.1:1"}, {"categoryIds", {kebabCategory}}}})
                  .dump());
    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-02"}, {"guestCount", 1}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", kebab}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});

    const auto jobs = kitchenJobs(f.fixture(), orderId);
    REQUIRE(jobs.size() == 1);
    REQUIRE(jobs[0].printer == "tcp:127.0.0.1:1");
}

TEST_CASE("without extra printers the kitchen ticket is unchanged", "[printing][stations]") {
    StationFixture f;
    const auto [category, dish] = f.dish("Dolma");
    (void)category;
    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-03"}, {"guestCount", 1}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", dish}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});

    const auto jobs = kitchenJobs(f.fixture(), orderId);
    REQUIRE(jobs.size() == 1);
    REQUIRE_FALSE(jobs[0].options.contains("station"));
    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    REQUIRE(builder.kitchenTicket(orderId).text.find("Dolma") != std::string::npos);
}

TEST_CASE("bar dishes print on the cashier printer, food stays in the kitchen", "[printing][stations]") {
    StationFixture f;
    const auto [foodCat, food] = f.dish("Dolma");
    const auto [teaCat, tea] = f.dish("Çay");
    (void)foodCat;
    (void)teaCat;
    f.fixture().db().exec("UPDATE app_settings SET value='kitchen-printer' WHERE key='printer.kitchen'");
    // The cashier printer keeps the receipt role and also the dishes assigned to it.
    f.setting("kitchen.stations",
              pos::Json::array({{{"id", "st-kassa"}, {"name", "KASSA"}, {"kind", "receipt"}, {"main", false},
                                 {"roles", pos::Json::array({"receipt"})}, {"printer", "till-printer"},
                                 {"itemIds", pos::Json::array({tea})}}})
                  .dump());

    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-08"}, {"guestCount", 2}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", food}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", tea}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});

    const auto jobs = kitchenJobs(f.fixture(), orderId);
    REQUIRE(jobs.size() == 2);
    REQUIRE(jobs[0].printer == "kitchen-printer");
    REQUIRE(jobs[1].printer == "till-printer");
    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto kitchen = builder.kitchenTicket(orderId, jobs[0].options).text;
    const auto till = builder.kitchenTicket(orderId, jobs[1].options).text;
    REQUIRE(kitchen.find("Dolma") != std::string::npos);
    REQUIRE(kitchen.find("Çay") == std::string::npos);
    REQUIRE(till.find("Çay") != std::string::npos);
    REQUIRE(till.find("Dolma") == std::string::npos);
    REQUIRE(till.find("KASSA") != std::string::npos);
}

TEST_CASE("a dish picked for the kebab printer prints there, whatever its category", "[printing][stations]") {
    StationFixture f;
    const auto [category, adana] = f.dish("Adana kabab");
    (void)category;
    const auto [category2, soup] = f.dish("Mərci şorbası");
    (void)category2;
    f.setting("printer.kitchen", "virtual");
    // The settings screen saved the printer; the dish editor then moved one dish to it.
    std::string stations = pos::Json::array({{{"id", "st-kabab"}, {"name", "KABABÇI"}, {"printer", "tcp:127.0.0.1:1"},
                                             {"roles", pos::Json::array()}}}).dump();
    stations = pos::printing::assignItemToStation(stations, adana, "st-kabab");
    REQUIRE(pos::printing::parseKitchenStations(stations).at(0).itemIds == std::vector<std::string>{adana});
    f.setting("kitchen.stations", stations);

    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-04"}, {"guestCount", 2}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", adana}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", soup}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});

    const auto jobs = kitchenJobs(f.fixture(), orderId);
    REQUIRE(jobs.size() == 2);
    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto main = builder.kitchenTicket(orderId);
    REQUIRE(main.text.find("Mərci şorbası") != std::string::npos);
    REQUIRE(main.text.find("Adana kabab") == std::string::npos);

    // Moving it back to the main kitchen keeps the printer and drops the dish.
    const auto back = pos::printing::assignItemToStation(stations, adana, "");
    REQUIRE(pos::Json::parse(back).at(0).value("name", "") == "KABABÇI");
    REQUIRE(pos::printing::parseKitchenStations(back).empty());
}

TEST_CASE("the live floor sync can carry what is on each table", "[tables][live]") {
    StationFixture f;
    const auto [category, dish] = f.dish("Toyuq şiş");
    (void)category;
    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-05"}, {"guestCount", 3}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", dish}, {"quantity", 2}});

    const auto find = [](const pos::Json& list, const std::string& id) {
        for (const auto& row : list["tables"]) if (row.value("id", "") == id) return row;
        return pos::Json();
    };
    // The floor map's own call stays lean.
    REQUIRE_FALSE(find(f.call(pos::protocol::method::kTablesList, pos::Json::object()), "tbl-05").contains("items"));
    const auto row = find(f.call(pos::protocol::method::kTablesList, {{"includeItems", true}}), "tbl-05");
    REQUIRE(row["items"].size() == 1);
    REQUIRE(row["items"][0].value("name", "") == "Toyuq şiş");
    REQUIRE(row["items"][0].value("quantity", 0) == 2);
    // Each line carries its total, so the owner sees what the table costs line by line.
    REQUIRE(row["items"][0]["totalMinor"].get<std::int64_t>() == 2 * 900);  // fixture price 900
    REQUIRE_FALSE(find(f.call(pos::protocol::method::kTablesList, {{"includeItems", true}}), "tbl-06").contains("items"));
}

TEST_CASE("a set menu prints each part on that part's printer", "[printing][stations][menu]") {
    StationFixture f;
    const auto [barCategory, cola] = f.dish("Kola");
    const auto [foodCategory, doner] = f.dish("Dönər");
    const auto [menuCategory, lunch] = f.dish("Biznes lanç");
    (void)foodCategory;
    (void)menuCategory;
    f.setting("printer.kitchen", "virtual");
    f.setting("kitchen.stations",
              pos::Json::array({{{"id", "st-bar"}, {"name", "BAR"}, {"printer", "tcp:127.0.0.1:1"}, {"categoryIds", {barCategory}}}})
                  .dump());
    auto& db = f.fixture().db();
    for (const auto& part : {cola, doner}) {
        auto add = db.prepare("INSERT INTO menu_item_components (menu_item_id, component_menu_item_id, qty_milli) VALUES (:m, :p, 1000)");
        add.bind(":m", lunch).bind(":p", part).exec();
    }

    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-01"}, {"guestCount", 1}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", lunch}, {"quantity", 2}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});

    auto jobs = kitchenJobs(f.fixture(), orderId);
    REQUIRE(jobs.size() == 2);
    const auto& barJob = jobs[0].printer == "virtual" ? jobs[1] : jobs[0];
    REQUIRE(barJob.options.value("station", "") == "st-bar");

    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto kitchen = builder.kitchenTicket(orderId);
    REQUIRE(kitchen.text.find("2 x Dönər") != std::string::npos);
    REQUIRE(kitchen.text.find("Kola") == std::string::npos);
    REQUIRE(kitchen.text.find("Biznes lanç") != std::string::npos);

    const auto bar = builder.kitchenTicket(orderId, barJob.options);
    REQUIRE(bar.text.find("BAR") != std::string::npos);
    REQUIRE(bar.text.find("2 x Kola") != std::string::npos);
    REQUIRE(bar.text.find("Dönər") == std::string::npos);
    REQUIRE(bar.text.find("Biznes lanç") != std::string::npos);
}

TEST_CASE("a second send prints only the new dishes", "[printing][stations]") {
    StationFixture f;
    const auto [firstCategory, first] = f.dish("Dolma");
    (void)firstCategory;
    const auto [secondCategory, second] = f.dish("Piti");
    (void)secondCategory;
    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-07"}, {"guestCount", 2}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", first}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", second}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});

    const auto jobs = kitchenJobs(f.fixture(), orderId);
    REQUIRE(jobs.size() == 2);
    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto again = builder.kitchenTicket(orderId, jobs[1].options);
    REQUIRE(again.text.find("Piti") != std::string::npos);
    REQUIRE(again.text.find("Dolma") == std::string::npos);
    const auto firstTicket = builder.kitchenTicket(orderId, jobs[0].options);
    REQUIRE(firstTicket.text.find("Dolma") != std::string::npos);
    REQUIRE(firstTicket.text.find("Piti") == std::string::npos);
}

TEST_CASE("voiding 2 of 3 sent kebabs prints a LƏĞV ticket where the kebabs went", "[printing][stations][void]") {
    StationFixture f;
    const auto [kebabCategory, kebab] = f.dish("Tikə kabab");
    const auto [saladCategory, salad] = f.dish("Çoban salatı");
    (void)saladCategory;
    f.setting("printer.kitchen", "virtual");
    f.setting("kitchen.stations",
              pos::Json::array({{{"id", "st-kabab"}, {"name", "KABABÇI"},
                                 {"printer", "tcp:127.0.0.1:1"}, {"categoryIds", {kebabCategory}}}})
                  .dump());
    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-05"}, {"guestCount", 2}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", kebab}, {"quantity", 3}});
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", salad}, {"quantity", 1}});
    const auto sent = f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});
    std::string kebabLine;
    for (const auto& item : sent["items"]) if (item.value("productId", "") == kebab) kebabLine = item.value("id", "");
    REQUIRE_FALSE(kebabLine.empty());
    const auto before = kitchenJobs(f.fixture(), orderId).size();

    f.call(pos::protocol::method::kOrdersVoidItem,
           {{"orderId", orderId}, {"itemId", kebabLine}, {"reason", "Müştəri imtina etdi"}, {"quantity", 2}});

    const auto jobs = kitchenJobs(f.fixture(), orderId);
    REQUIRE(jobs.size() == before + 1);  // only the kebab printer: the salad was not touched
    const auto& voidJob = jobs.back();
    REQUIRE(voidJob.printer == "tcp:127.0.0.1:1");
    REQUIRE(voidJob.options.value("void", false));
    REQUIRE(voidJob.options.value("voidQuantity", 0) == 2);
    REQUIRE(voidJob.options.value("keepQuantity", 0) == 1);

    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto text = builder.kitchenTicket(orderId, voidJob.options).text;
    REQUIRE(text.find("*** LƏĞV ***") != std::string::npos);
    REQUIRE(text.find("KABABÇI") != std::string::npos);
    REQUIRE(text.find("Masa:") != std::string::npos);
    REQUIRE(text.find("LƏĞV: 2 x Tikə kabab") != std::string::npos);
    REQUIRE(text.find("Səbəb: Müştəri imtina etdi") != std::string::npos);
    REQUIRE(text.find("Masada qalır: 1 x Tikə kabab") != std::string::npos);
    REQUIRE(text.find("Çoban salatı") == std::string::npos);

    // Voiding the whole salad goes to the main kitchen and says nothing stays.
    std::string saladLine;
    for (const auto& item : sent["items"]) if (item.value("productId", "") == salad) saladLine = item.value("id", "");
    f.call(pos::protocol::method::kOrdersVoidItem, {{"orderId", orderId}, {"itemId", saladLine}, {"reason", "Səhv sifariş"}});
    const auto all = kitchenJobs(f.fixture(), orderId);
    REQUIRE(all.size() == before + 2);
    REQUIRE(all.back().printer == "virtual");
    const auto main = builder.kitchenTicket(orderId, all.back().options).text;
    REQUIRE(main.find("LƏĞV: 1 x Çoban salatı") != std::string::npos);
    REQUIRE(main.find("Hamısı ləğv olundu") != std::string::npos);
    REQUIRE(main.find("Tikə kabab") == std::string::npos);
}

TEST_CASE("a dish that never reached the kitchen prints no void ticket", "[printing][stations][void]") {
    StationFixture f;
    const auto [category, dish] = f.dish("Dolma");
    (void)category;
    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-06"}, {"guestCount", 1}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", dish}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});
    const auto withDraft = f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", dish}, {"quantity", 1}});
    std::string draftLine;
    for (const auto& item : withDraft["items"]) if (item.value("status", "") == "draft") draftLine = item.value("id", "");
    REQUIRE_FALSE(draftLine.empty());
    const auto before = kitchenJobs(f.fixture(), orderId).size();
    f.call(pos::protocol::method::kOrdersVoidItem, {{"orderId", orderId}, {"itemId", draftLine}, {"reason", "Səhv"}});
    REQUIRE(kitchenJobs(f.fixture(), orderId).size() == before);
}

TEST_CASE("voiding 5 kebabs that went as five lines prints ONE ticket saying 5", "[printing][stations][void]") {
    StationFixture f;
    const auto [category, kebab] = f.dish("Tikə kabab");
    (void)category;
    f.setting("printer.kitchen", "virtual");
    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-07"}, {"guestCount", 4}});
    const std::string orderId = order["id"];
    pos::Json sent;
    for (int i = 0; i < 6; ++i) {  // six taps, each sent on its own: six lines of one kebab
        f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", kebab}, {"quantity", 1}});
        sent = f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});
    }
    pos::Json lines = pos::Json::array();
    for (const auto& item : sent["items"])
        if (item.value("productId", "") == kebab && lines.size() < 5) lines.push_back({{"itemId", item.value("id", "")}, {"quantity", 0}});
    REQUIRE(lines.size() == 5);
    const auto before = kitchenJobs(f.fixture(), orderId).size();

    const auto after = f.call(pos::protocol::method::kOrdersVoidItem,
                              {{"orderId", orderId}, {"lines", lines}, {"reason", "Müştəri imtina etdi"}});

    int voided = 0;
    for (const auto& item : after["items"]) if (item.value("status", "") == "voided") ++voided;
    REQUIRE(voided == 5);
    const auto jobs = kitchenJobs(f.fixture(), orderId);
    REQUIRE(jobs.size() == before + 1);
    REQUIRE(jobs.back().options.value("voidQuantity", 0) == 5);
    REQUIRE(jobs.back().options.value("keepQuantity", 0) == 1);
    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto text = builder.kitchenTicket(orderId, jobs.back().options).text;
    REQUIRE(text.find("LƏĞV: 5 x Tikə kabab") != std::string::npos);
    REQUIRE(text.find("Masada qalır: 1 x Tikə kabab") != std::string::npos);
}

TEST_CASE("an oven printer with ticked dishes and no main kitchen prints only those", "[printing][stations][oven1043]") {
    StationFixture f;  // Yanar Dönər: "Fırın" prints the oven dishes; drinks print nowhere
    const auto [ovenCategory, lavash] = f.dish("Qarışıq duble lavaş");
    const auto [drinkCategory, fanta] = f.dish("Fanta 0.3");
    (void)ovenCategory; (void)drinkCategory;
    f.setting("kitchen.stations",
              pos::Json::array({{{"id", "st-firin"}, {"name", "FIRIN"}, {"printer", "tcp:127.0.0.1:1"},
                                 {"kind", "kitchen"}, {"roles", pos::Json::array()}, {"itemIds", {lavash}}}})
                  .dump());
    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-04"}, {"guestCount", 1}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", lavash}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", fanta}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});

    const auto jobs = kitchenJobs(f.fixture(), orderId);
    REQUIRE(jobs.size() == 1);
    REQUIRE(jobs[0].options.value("station", "") == "st-firin");
    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto ticket = builder.kitchenTicket(orderId, jobs[0].options).text;
    REQUIRE(ticket.find("FIRIN") != std::string::npos);
    REQUIRE(ticket.find("lavaş") != std::string::npos);
    REQUIRE(ticket.find("Fanta") == std::string::npos);
}

TEST_CASE("a kitchen ticket that waited for its printer says it is late, not a new order", "[printing][stations][prodlog]") {
    // Yanar Dönər: printer .110 was off the Wi-Fi, the ticket printed minutes later next to
    // the dish the waiter had sent again, and the kitchen made it twice.
    StationFixture f;
    const auto [category, dish] = f.dish("Dönər");
    (void)category;
    const auto order = f.call(pos::protocol::method::kOrdersCreate, {{"tableId", "tbl-03"}, {"guestCount", 1}});
    const std::string orderId = order["id"];
    f.call(pos::protocol::method::kOrdersAddItem, {{"orderId", orderId}, {"productId", dish}, {"quantity", 1}});
    f.call(pos::protocol::method::kOrdersSubmit, {{"orderId", orderId}});

    pos::printing::ReceiptBuilder builder(f.fixture().ctx());
    const auto onTime = builder.kitchenTicket(orderId).text;
    CHECK(onTime.find("GECİKMİŞ") == std::string::npos);

    const auto late = builder.kitchenTicket(orderId, {{"queuedAt", pos::nowMs() - 7 * 60000}}).text;
    CHECK(late.find("*** GECİKMİŞ ÇEK ***") != std::string::npos);
    CHECK(late.find("7 dəq gecikib") != std::string::npos);
    CHECK(late.find("YENİ SİFARİŞ DEYİL") != std::string::npos);
    CHECK(late.find("1 x Dönər") != std::string::npos);
}

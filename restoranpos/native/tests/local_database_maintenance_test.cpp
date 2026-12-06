#include <filesystem>
#include <fstream>

#include "catch_amalgamated.hpp"
#include "ServiceFixture.hpp"
#include "pos/Error.hpp"
#include "pos/handlers/Handlers.hpp"
#include "pos/services/ReportService.hpp"
#include "pos/services/Idempotency.hpp"

namespace {
pos::Json maintenance(ServiceFixture& f, const std::string& action, pos::Json payload = pos::Json::object(),
                      bool scoped = false) {
    pos::ipc::Request request;
    request.method = "database.localMaintenance";
    request.payload = std::move(payload);
    request.payload["action"] = action;
    request.scoped = scoped;
    return f.server().callHandler(request);
}

pos::Json selectRows(ServiceFixture& f, const std::string& table, const std::string& search = "") {
    auto page = maintenance(f, "rows", {{"table", table}, {"search", search}});
    pos::Json result = pos::Json::array();
    for (const auto& row : page.at("rows")) {
        result.push_back({{"table", table}, {"rowId", row.at("rowId")}});
    }
    return result;
}

std::int64_t scalar(ServiceFixture& f, const std::string& sql) {
    auto q = f.db().prepare(sql);
    REQUIRE(q.step());
    return q.columnInt(0);
}
}

TEST_CASE("local database maintenance requires a grant, a matching preview and explicit confirmation",
          "[local-database]") {
    ServiceFixture f;
    pos::handlers::registerSystem(f.contextPtr());
    f.db().exec("INSERT INTO app_settings(key,value,updated_at) VALUES"
               "('qa-selected','UNLISTED-PRIVATE-VALUE',12),('qa-kept','sample',13)");

    auto& session = f.ctx().session();
    session.userId = "qa-cashier";
    f.ctx().loadPermissions(session, "role-cashier");
    REQUIRE_THROWS_AS(maintenance(f, "tables"), pos::PosError);
    session.userId = "usr-admin";
    f.ctx().loadPermissions(session, "role-administrator");
    REQUIRE(maintenance(f, "tables").at("tables").size() > 10);
    REQUIRE_THROWS_AS(maintenance(f, "tables", pos::Json::object(), true), pos::PosError);
    REQUIRE_THROWS_AS(maintenance(f, "rows", {{"table", "sqlite_schema"}}), pos::PosError);

    const auto found = maintenance(f, "rows", {{"table", "app_settings"}, {"search", "qa-selected"}});
    REQUIRE(found.at("rows").size() == 1);
    REQUIRE(found.dump().find("UNLISTED-PRIVATE-VALUE") == std::string::npos);
    const auto selected = selectRows(f, "app_settings", "qa-selected");
    const auto preview = maintenance(f, "preview", {{"selected", selected}});
    const auto token = preview.at("token");
    REQUIRE(preview.at("deleted").at("app_settings") == 1);
    REQUIRE(scalar(f, "SELECT COUNT(*) FROM app_settings WHERE key LIKE 'qa-%'") == 2);
    REQUIRE_THROWS_AS(maintenance(f, "delete", {{"token", token}, {"confirmation", "wrong"}}), pos::PosError);

    f.db().exec("UPDATE app_settings SET value='new data' WHERE key='qa-selected'");
    REQUIRE_THROWS_AS(maintenance(f, "delete", {{"token", token}, {"confirmation", "SİL"}}), pos::PosError);
    const auto fresh = maintenance(f, "preview", {{"selected", selected}}).at("token");
    REQUIRE(maintenance(f, "delete", {{"token", fresh}, {"confirmation", "SİL"}}).at("removed") == 1);
    REQUIRE(scalar(f, "SELECT COUNT(*) FROM app_settings WHERE key='qa-selected'") == 0);
    REQUIRE(scalar(f, "SELECT COUNT(*) FROM app_settings WHERE key='qa-kept'") == 1);
    REQUIRE_THROWS_AS(maintenance(f, "delete", {{"token", fresh}, {"confirmation", "SİL"}}), pos::PosError);
}

TEST_CASE("maintenance previews cascades and requires selection of restricted dependent rows",
          "[local-database]") {
    ServiceFixture f;
    pos::handlers::registerSystem(f.contextPtr());
    f.db().exec("CREATE TABLE qa_parent(id TEXT PRIMARY KEY);"
                "CREATE TABLE qa_child(id TEXT PRIMARY KEY, parent TEXT REFERENCES qa_parent(id) ON DELETE CASCADE);"
                "CREATE TABLE qa_reference(id TEXT PRIMARY KEY, parent TEXT REFERENCES qa_parent(id));"
                "INSERT INTO qa_parent VALUES('choose'),('keep');"
                "INSERT INTO qa_child VALUES('cascade','choose');"
                "INSERT INTO qa_reference VALUES('manual','choose');");
    auto selected = selectRows(f, "qa_parent", "choose");
    const auto blocked = maintenance(f, "preview", {{"selected", selected}});
    REQUIRE(blocked.at("blockers").at(0).at("table") == "qa_reference");
    REQUIRE_FALSE(blocked.contains("token"));
    REQUIRE(scalar(f, "SELECT COUNT(*) FROM qa_parent") == 2);

    for (const auto& row : selectRows(f, "qa_reference", "manual")) selected.push_back(row);
    const auto preview = maintenance(f, "preview", {{"selected", selected}});
    REQUIRE(preview.at("deleted").at("qa_child") == 1);
    REQUIRE(scalar(f, "SELECT COUNT(*) FROM qa_child") == 1);
    REQUIRE(maintenance(f, "delete", {{"token", preview.at("token")}, {"confirmation", "SİL"}}).at("removed") == 3);
    REQUIRE(scalar(f, "SELECT COUNT(*) FROM qa_parent WHERE id='keep'") == 1);
    REQUIRE(scalar(f, "SELECT COUNT(*) FROM qa_child") == 0);
}

TEST_CASE("X reports are removed with their snapshots through the report operation",
          "[local-database]") {
    ServiceFixture f;
    pos::handlers::registerSystem(f.contextPtr());
    f.openTill();
    const auto day = pos::services::BusinessDayService(f.ctx()).requireOpenTill();
    const auto first = pos::services::ReportService(f.ctx()).createXReport(day);
    pos::services::ReportService(f.ctx()).createXReport(day);
    const auto selected = selectRows(f, "report_snapshots", first.at("snapshotId").get<std::string>());
    REQUIRE_THROWS_AS(maintenance(f, "preview", {{"selected", selected}}), pos::PosError);
    const auto preview = maintenance(f, "previewCurrentX");
    REQUIRE(preview.at("deleted").at("report_snapshots") == 2);
    REQUIRE(preview.at("deleted").at("x_reports") == 2);
    maintenance(f, "delete", {{"token", preview.at("token")}, {"confirmation", "SİL"}});
    REQUIRE(scalar(f, "SELECT count(*) FROM report_snapshots") == 0);
    REQUIRE(pos::services::BusinessDayService(f.ctx()).requireOpenTill() == day);
}

TEST_CASE("a database operator can remove a menu item and a user without disabling the administrator",
          "[local-database]") {
    ServiceFixture f;
    pos::handlers::registerSystem(f.contextPtr());
    f.db().exec("INSERT INTO menu_categories(id,name_az) VALUES('qa-menu','Test menu');"
               "INSERT INTO menu_items(id,category_id,sku,name_az,price_minor,created_at,updated_at)"
               " VALUES('qa-item','qa-menu','QA','Sınaq yeməyi',300,100,100);"
               "INSERT INTO users(id,code,full_name,pin_hash,primary_role_id,created_at,updated_at)"
               " VALUES('qa-user','2991','Sınaq işçisi','SECRET-PIN-HASH','role-waiter',150,150);");
    const auto users = maintenance(f, "rows", {{"table", "users"}, {"search", "2991"}, {"from", 120}, {"to", 200}});
    REQUIRE(users.at("rows").size() == 1);
    REQUIRE(users.dump().find("SECRET-PIN-HASH") == std::string::npos);
    auto selected = selectRows(f, "menu_items", "qa-item");
    selected.push_back({{"table", "users"}, {"rowId", users.at("rows").at(0).at("rowId")}});
    const auto blocked = maintenance(f, "preview", {{"selected", selected}});
    INFO(blocked.dump());
    REQUIRE(blocked.at("blockers").at(0).at("table") == "customers");
    selected.push_back({{"table", "customers"}, {"rowId", blocked.at("blockers").at(0).at("rowId")}});
    const auto preview = maintenance(f, "preview", {{"selected", selected}});
    INFO(preview.dump());
    REQUIRE(preview.at("selected").size() == 3);
    REQUIRE(maintenance(f, "delete", {{"token", preview.at("token")}, {"confirmation", "SİL"}}).at("removed") == 3);
    REQUIRE(scalar(f, "SELECT COUNT(*) FROM menu_items WHERE id='qa-item'") == 0);
    REQUIRE(scalar(f, "SELECT COUNT(*) FROM users WHERE id='qa-user'") == 0);
    REQUIRE_THROWS_AS(maintenance(f, "preview", {{"selected", selectRows(f, "users", "usr-admin")}}), pos::PosError);
}

TEST_CASE("the site cannot grant or revoke the desktop database permission",
          "[local-database]") {
    ServiceFixture f;
    pos::handlers::registerAuth(f.contextPtr());
    const auto call = [&](const std::string& method, pos::Json payload) {
        pos::ipc::Request request;
        request.method = method;
        request.payload = std::move(payload);
        return f.server().callHandler(request);
    };
    const auto role = call("roles.save", {{"name", "QA database operator"},
        {"permissions", pos::Json::array({"database.maintainLocal"})}}).at("id");
    REQUIRE(call("roles.list", pos::Json::object()).dump().find("database.maintainLocal") != std::string::npos);

    auto& session = f.ctx().session();
    session.role = "manager";
    f.ctx().loadPermissions(session, "role-manager");
    call("roles.save", {{"name", "QA untrusted operator"},
                        {"permissions", pos::Json::array({"database.maintainLocal"})}});
    REQUIRE(scalar(f, "SELECT count(*) FROM role_permissions WHERE permission_id='perm-db-maintain-local'") == 2);
    call("roles.save", {{"roleId", role}, {"name", "QA renamed operator"}, {"permissions", pos::Json::array()}});
    REQUIRE(scalar(f, "SELECT count(*) FROM role_permissions WHERE permission_id='perm-db-maintain-local'") == 2);

    call("roles.applyPolicy", {{"version", 42}, {"roles", pos::Json::array({
        {{"id", role}, {"name", "QA renamed operator"}, {"permissions", pos::Json::array()}},
        {{"id", "role-cashier"}, {"name", "cashier"}, {"permissions", pos::Json::array({"database.maintainLocal"})}}
    })}});
    REQUIRE(scalar(f, "SELECT count(*) FROM role_permissions WHERE permission_id='perm-db-maintain-local'") == 2);
}

TEST_CASE("assistant report deletion previews the inclusive period and deletes only confirmed report rows",
          "[assistant-report-delete][local-database]") {
    ServiceFixture f;
    pos::handlers::registerSystem(f.contextPtr());
    f.db().exec("INSERT INTO business_days(id,business_date,status,opened_at,created_at,updated_at) VALUES"
               "('december-first','2026-12-01','closed',1,1,1),"
               "('december-30','2026-12-30','closed',1,1,1),"
               "('december-31','2026-12-31','closed',1,1,1),('january-first','2027-01-01','closed',1,1,1);"
               "INSERT INTO report_snapshots(id,business_day_id,kind,canonical_json,content_sha256,created_at) VALUES"
               "('inside-x','december-first','x','{}','x',1),"
               "('inside-z','december-30','z','{}','z',1),"
               "('outside-x','december-31','x','{}','outside',1);"
               "INSERT INTO x_reports(id,business_day_id,snapshot_id,sequence_no,created_at) VALUES"
               "('x1','december-first','inside-x',1,1),('x2','december-31','outside-x',1,1);"
               "INSERT INTO z_reports(id,business_day_id,snapshot_id,created_at) VALUES('z1','december-30','inside-z',1);"
               "INSERT INTO receipts(id,kind,number,report_snapshot_id,created_at) VALUES"
               "('inside-print','z_report','Z-1','inside-z',1),"
               "('outside-print','x_report','X-2','outside-x',1),"
               "('saved-customer','customer_receipt','C-1',NULL,1);"
               "INSERT INTO print_jobs(id,receipt_id,kind,created_at,updated_at) VALUES"
               "('abcd-1111','inside-print','z_report',1,1),"
               "('customer-job','saved-customer','customer_receipt',1,1);"
               "INSERT INTO receipts(id,kind,number,content_json,created_at) VALUES("
               "'period-copy','period_report','P-1',json_object('from',unixepoch('2026-12-02','utc')*1000,"
               "'to',unixepoch('2026-12-05','utc')*1000),1)");
    pos::services::Idempotency commands(f.ctx());
    const auto zPayload = pos::Json::object();
    REQUIRE_FALSE(commands.begin("qa-z-retry", "reports.z", zPayload).has_value());
    commands.complete("qa-z-retry", {{"zReport", {{"snapshotId", "inside-z"}}}}, "business_day", "december-30");
    const auto spool = std::filesystem::path(f.db().path()).parent_path() / "receipts" / "abcd-1111.txt";
    std::filesystem::create_directories(spool.parent_path());
    std::ofstream(spool) << "Saved printer output";
    const pos::Json dates{{"from", "2026-12-01"}, {"through", "2026-12-30"}};
    const auto onlyX = maintenance(f, "previewReports", {{"from", "2026-12-01"}, {"through", "2026-12-30"}, {"kind", "x"}});
    REQUIRE(onlyX.at("deleted").at("report_snapshots") == 1);
    REQUIRE_FALSE(onlyX.at("deleted").contains("z_reports"));
    REQUIRE_THROWS_AS(maintenance(f, "previewDemoSales"), pos::PosError);
    REQUIRE_THROWS_AS(maintenance(f, "previewReports", dates, true), pos::PosError);
    REQUIRE_THROWS_AS(maintenance(f, "previewReports", {{"from", "2026-02-30"}, {"through", "2026-12-30"}}), pos::PosError);
    const auto preview = maintenance(f, "previewReports", dates);
    REQUIRE(preview.at("deleted").at("report_snapshots") == 2);
    REQUIRE(preview.at("deleted").at("receipts") == 2);
    REQUIRE(scalar(f, "SELECT count(*) FROM report_snapshots") == 3);
    REQUIRE(std::filesystem::exists(spool));
    REQUIRE_THROWS_AS(maintenance(f, "delete", {{"token", preview.at("token")}}), pos::PosError);

    // A new report in the selected interval requires a new preview.
    f.db().exec("INSERT INTO report_snapshots(id,business_day_id,kind,sequence_no,canonical_json,content_sha256,created_at) "
                "VALUES('new-x','december-first','x',2,'{}','new',2)");
    REQUIRE_THROWS_AS(maintenance(f, "delete", {{"token", preview.at("token")}, {"confirmation", "SİL"}}), pos::PosError);
    REQUIRE(scalar(f, "SELECT count(*) FROM report_snapshots") == 4);
    const auto fresh = maintenance(f, "previewReports", dates);
    const auto removed = maintenance(f, "delete", {{"token", fresh.at("token")}, {"confirmation", "SİL"}});
    REQUIRE(removed.at("deleted").at("report_snapshots") == 3);
    REQUIRE_THROWS_MATCHES(commands.begin("qa-z-retry", "reports.z", zPayload), pos::PosError,
        Catch::Matchers::Predicate<pos::PosError>([](const auto& error) {
            return error.code() == "E_NOT_FOUND";
        }));
    REQUIRE(removed.at("spoolCleared") == true);
    REQUIRE_FALSE(std::filesystem::exists(spool));
    REQUIRE(scalar(f, "SELECT count(*) FROM report_snapshots WHERE id='outside-x'") == 1);
    REQUIRE(scalar(f, "SELECT count(*) FROM receipts WHERE id IN ('saved-customer','outside-print')") == 2);
    REQUIRE(scalar(f, "SELECT count(*) FROM print_jobs WHERE id='customer-job'") == 1);
    REQUIRE(scalar(f, "SELECT count(*) FROM print_jobs WHERE id='abcd-1111'") == 0);
    REQUIRE(scalar(f, "SELECT count(*) FROM business_days") == 4);

    f.db().exec("INSERT INTO report_snapshots(id,business_day_id,kind,canonical_json,content_sha256,created_at) "
                "VALUES('january-x','january-first','x','{}','april',1);"
                "INSERT INTO idempotency_keys(key,method,request_hash,status,response_json,entity_type,entity_id,created_at,expires_at)"
                " VALUES('qa-cache','reports.x','qa-hash','completed',json_object('snapshotId','outside-x'),"
                "'report_snapshot','outside-x',1,9999999999999);");
    pos::ipc::Request history;
    history.method = "reports.list";
    history.payload = {{"from", "2026-12-01"}, {"through", "2026-12-31"}};
    const auto archive = f.server().callHandler(history).at("snapshots");
    REQUIRE(archive.size() == 1);
    REQUIRE(archive.at(0).at("businessDate") == "2026-12-31");
    const auto endOfMonth = maintenance(f, "previewReports", {{"from", "2026-12-01"}, {"through", "2026-12-31"}});
    REQUIRE(endOfMonth.at("deleted").at("report_snapshots") == 1);
    REQUIRE(endOfMonth.at("updated").at("idempotency_keys") == 1);
    maintenance(f, "delete", {{"token", endOfMonth.at("token")}, {"confirmation", "SİL"}});
    REQUIRE(scalar(f, "SELECT count(*) FROM report_snapshots WHERE id='outside-x'") == 0);
    REQUIRE(scalar(f, "SELECT count(*) FROM report_snapshots WHERE id='january-x'") == 1);
    REQUIRE(f.server().callHandler(history).at("snapshots").empty());
    REQUIRE(scalar(f, "SELECT json_extract(response_json,'$.deletedReport') FROM idempotency_keys WHERE key='qa-cache'") == 1);
    REQUIRE(scalar(f, "SELECT count(*) FROM audit_logs WHERE action='database.localDelete' "
                      "AND json_extract(data,'$.through')='2026-12-31' "
                      "AND json_array_length(json_extract(data,'$.snapshotIds'))=1") == 1);
    REQUIRE_THROWS_AS(maintenance(f, "preview", {{"selected", selectRows(f, "audit_logs")}}), pos::PosError);
    REQUIRE(scalar(f, "SELECT count(*) FROM audit_logs WHERE action='database.localDelete' "
                      "AND json_extract(data,'$.backup') LIKE '%-before-report-maintenance-%.db'") >= 1);


}

#include "pos/handlers/Handlers.hpp"

#include <algorithm>
#include <filesystem>
#include <limits>
#include <optional>
#include <set>
#include <tuple>
#include <vector>

#include <sqlite3.h>

#include "pos/Crypto.hpp"
#include "pos/Error.hpp"
#include "pos/protocol_generated.hpp"
#include "pos/services/BusinessDayService.hpp"

namespace pos::handlers {
namespace {

constexpr std::string_view kPermission = "database.maintainLocal";
constexpr std::size_t kSelectionLimit = 200;
constexpr Timestamp kPreviewLifetime = 5 * 60 * 1000;

bool allowsIndividualDeletion(const std::string& table) {
    static const std::set<std::string> protectedTables = {
        "audit_logs", "business_days", "shifts", "orders", "order_items", "payments", "payment_tenders",
        "refunds", "refund_items", "receipts", "payment_events", "cash_movements", "cash_account_moves",
        "cash_transfer_documents", "document_cash_links", "external_sales", "qr_payment_sessions",
        "qr_order_imports", "report_snapshots", "x_reports", "z_reports", "stock_levels", "stock_movements",
        "stock_lots", "stock_lot_moves", "loyalty_ledger", "customer_ledger", "supplier_ledger",
        "sunmi_outbox", "sync_outbox", "idempotency_keys",
        "roles", "role_permissions", "user_roles", "permissions"
    };
    return !protectedTables.contains(table);
}

std::string identifier(const std::string& name) {
    std::string quoted = "\"";
    for (const char c : name) {
        if (c == '"') quoted += '"';
        quoted += c;
    }
    return quoted + '"';
}

Json tables(db::Database& db) {
    // SQLite's schema bookkeeping and virtual-table internals have no independent
    // business rows. A rowid is available in every operational table we ship.
    return db.prepare(
        "SELECT name FROM pragma_table_list WHERE schema='main' AND type='table' AND wr=0 "
        "AND name NOT LIKE 'sqlite_%' AND name <> 'database_migrations' ORDER BY name").rows();
}

void requireTable(db::Database& db, const std::string& table) {
    auto q = db.prepare(
        "SELECT 1 FROM pragma_table_list WHERE schema='main' AND type='table' AND wr=0 "
        "AND name=:table AND name NOT LIKE 'sqlite_%' AND name <> 'database_migrations'");
    q.bind(":table", table);
    require(q.step(), "Yerli baza cədvəli tanınmadı.");
}

Json columns(db::Database& db, const std::string& table) {
    return db.prepare("PRAGMA main.table_info(" + identifier(table) + ")").rows();
}

bool displayColumn(const std::string& column) {
    static constexpr std::string_view names[] = {
        "id", "key", "code", "sku", "name", "name_az", "full_name", "label", "title", "number",
        "order_number", "order_id", "product_id", "menu_item_id", "category_id", "snapshot_id",
        "business_day_id", "user_id", "entity_id", "entity_type", "kind", "status", "action", "method",
        "created_at", "opened_at", "closed_at", "updated_at", "doc_at", "received_at",
        "total_minor", "amount_minor", "qty_milli", "quantity"
    };
    return std::find(std::begin(names), std::end(names), column) != std::end(names);
}

Json listRows(db::Database& db, const Json& request) {
    const auto table = getOr<std::string>(request, "table", "");
    requireTable(db, table);
    const auto search = getOr<std::string>(request, "search", "");
    const auto offset = getOr<std::int64_t>(request, "offset", 0);
    const auto from = getOr<Timestamp>(request, "from", 0);
    const auto to = getOr<Timestamp>(request, "to", 0);
    require(offset >= 0 && search.size() <= 240 && from >= 0 && to >= 0 && (!to || from < to),
            "Axtarış və tarix aralığını yoxlayın.");

    std::string select = "SELECT CAST(_rowid_ AS TEXT) AS rowId";
    std::string searchTerms = "instr(CAST(_rowid_ AS TEXT), :search)>0";
    std::set<std::string> names;
    for (const auto& col : columns(db, table)) {
        const auto name = col.at("name").get<std::string>();
        names.insert(name);
        if (!displayColumn(name)) continue;
        select += ", CASE WHEN typeof(" + identifier(name) + ")='blob' THEN NULL ELSE "
                  "substr(CAST(" + identifier(name) + " AS TEXT),1,180) END AS " + identifier(name);
        searchTerms += " OR instr(lower(CAST(" + identifier(name) + " AS TEXT)),lower(:search))>0";
    }

    std::string dateColumn;
    for (const char* field : {"closed_at", "doc_at", "created_at", "opened_at", "updated_at", "received_at"}) {
        if (names.contains(field)) {
            dateColumn = identifier(field);
            break;
        }
    }
    std::string sql = select + " FROM " + identifier(table) + " WHERE (:search='' OR " + searchTerms + ")";
    if (!dateColumn.empty()) {
        sql += " AND (:from=0 OR " + dateColumn + ">=:from) AND (:to=0 OR " + dateColumn + "<:to)";
    }
    auto q = db.prepare(sql + " ORDER BY _rowid_ DESC LIMIT 51 OFFSET :offset");
    q.bind(":search", search).bind(":offset", offset);
    if (!dateColumn.empty()) q.bind(":from", from).bind(":to", to);
    auto rows = q.rows();
    const bool hasMore = rows.size() == 51;
    if (hasMore) rows.erase(rows.end() - 1);
    return {{"rows", rows}, {"hasMore", hasMore}, {"dateFilter", !dateColumn.empty()}, {"canDelete", allowsIndividualDeletion(table)}};
}

using Row = std::pair<std::string, std::int64_t>;

std::set<Row> parseSelection(db::Database& db, const Json& payload) {
    const auto selected = payload.value("selected", Json::array());
    require(selected.is_array() && !selected.empty() && selected.size() <= kSelectionLimit,
            "Bir dəfədə 1–200 sətir seçin.");
    std::set<Row> rows;
    std::set<std::string> checkedTables;
    for (const auto& row : selected) {
        const auto table = getOr<std::string>(row, "table", "");
        const auto key = getOr<std::string>(row, "rowId", "");
        std::int64_t rowId = 0;
        try {
            std::size_t end = 0;
            rowId = std::stoll(key, &end);
            require(end == key.size() && std::to_string(rowId) == key, "Sətir nömrəsi düzgün deyil.");
        } catch (const std::logic_error&) {
            throw PosError(std::string(protocol::err::kValidation), "Sətir nömrəsi düzgün deyil.");
        }
        if (checkedTables.insert(table).second) {
            requireTable(db, table);
            require(allowsIndividualDeletion(table), "Bu qeyd öz bölməsindən idarə olunur.");
        }
        if (table == "app_settings") {
            auto setting = db.prepare("SELECT key FROM app_settings WHERE rowid=:row");
            setting.bind(":row", rowId);
            if (setting.step()) {
                const auto key = setting.columnText(0);
                require(!key.starts_with("audit.") && !key.starts_with("security."),
                        "Audit və təhlükəsizlik ayarları bu paneldən silinmir.");
            }
        }
        rows.emplace(table, rowId);
    }
    return rows;
}

struct ReportRange {
    std::string from;
    std::string through;
    std::string kind;
    std::string businessDayId;
    bool demoSales = false;
};

ReportRange reportRange(db::Database& db, const Json& request) {
    const ReportRange range{getOr<std::string>(request, "from", ""),
                            getOr<std::string>(request, "through", ""),
                            getOr<std::string>(request, "kind", ""), "", false};
    require(range.kind.empty() || range.kind == "x" || range.kind == "z", "Hesabat növünü yoxlayın.");
    auto valid = db.prepare(
        "SELECT length(:from)=10 AND length(:through)=10 AND substr(:from,1,4)>='1900' "
        "AND date(:from,'+0 days')=:from AND date(:through,'+0 days')=:through "
        "AND :from<=:through AND date(:through,'+1 day') IS NOT NULL");
    valid.bind(":from", range.from).bind(":through", range.through);
    require(valid.step() && valid.columnInt(0) == 1, "Hesabat üçün düzgün tarix aralığı seçin.");
    return range;
}

ReportRange openDayXRange(Context& ctx, bool demoSales) {
    const auto id = services::BusinessDayService(ctx).openBusinessDayId();
    require(id.has_value(), "Açıq kassa günü yoxdur.");
    auto q = ctx.db().prepare("SELECT business_date FROM business_days WHERE id=:day AND status='open'");
    q.bind(":day", *id);
    require(q.step(), "Açıq kassa günü yoxdur.");
    return {q.columnText(0), q.columnText(0), "x", *id, demoSales};
}

std::set<Row> reportSelection(db::Database& db, const ReportRange& range) {
    // Snapshots use the business date, even when issued after midnight.
    // An independently printed period report belongs here only when its whole
    // interval fits. Older print copies use their canonical day or print date.
    auto q = db.prepare(R"SQL(
WITH
 bounds AS (
   SELECT unixepoch(:from,'utc')*1000 AS first_ms,
          unixepoch(date(:through,'+1 day'),'utc')*1000 AS next_ms
 ),
 snapshots AS (
   SELECT s.rowid, s.id FROM report_snapshots s
   JOIN business_days d ON d.id=s.business_day_id
   WHERE d.business_date BETWEEN :from AND :through
     AND (:day='' OR d.id=:day) AND (:kind='' OR s.kind=:kind)
 ),
 demo_orders AS (
   SELECT rowid FROM orders
   WHERE :demo=1 AND business_day_id=:day
     AND EXISTS(SELECT 1 FROM business_days WHERE id=:day AND status='open')
     AND status IN ('paid','closed') AND (total_minor>0 OR paid_minor>0)
 ),
 report_receipts AS (
   SELECT r.rowid, r.id, r.kind, r.report_snapshot_id, r.created_at, r.business_day_id, d.business_date,
          CASE WHEN json_valid(r.content_json) THEN r.content_json ELSE '{}' END AS body
   FROM receipts r LEFT JOIN business_days d ON d.id=r.business_day_id
   WHERE r.kind IN ('x_report','z_report','shift_report','period_report')
     AND (:kind='' OR r.kind=:kind||'_report')
 ),
 documents AS (
   SELECT r.rowid, r.id FROM report_receipts r CROSS JOIN bounds b
   WHERE r.report_snapshot_id IN (SELECT id FROM snapshots)
      OR (r.report_snapshot_id IS NULL
          AND (:day='' OR COALESCE(r.business_day_id,json_extract(r.body,'$.canonical.businessDayId'),:day)=:day) AND (
          (r.kind='period_report' AND json_extract(r.body,'$.from')>=b.first_ms
             AND json_extract(r.body,'$.to')<=b.next_ms
             AND json_extract(r.body,'$.to')>json_extract(r.body,'$.from'))
          OR (r.kind<>'period_report' AND COALESCE(r.business_date,
              json_extract(r.body,'$.canonical.businessDate'),
              date(r.created_at/1000,'unixepoch','localtime')) BETWEEN :from AND :through)
      ))
 ),
 report_jobs AS (
   SELECT rowid,id,receipt_id,kind,created_at,
          CASE WHEN json_valid(payload) THEN payload ELSE '{}' END AS body
   FROM print_jobs WHERE kind IN ('x_report','z_report','shift_report','period_report')
     AND (:kind='' OR kind=:kind||'_report')
 ),
 jobs AS (
   SELECT j.rowid,j.id FROM report_jobs j CROSS JOIN bounds b
   WHERE j.receipt_id IN (SELECT id FROM documents)
      OR (NOT EXISTS(SELECT 1 FROM receipts r WHERE r.id=j.receipt_id)
          AND (:day='' OR COALESCE(json_extract(j.body,'$.canonical.businessDayId'),:day)=:day) AND (
          (j.kind='period_report' AND json_extract(j.body,'$.from')>=b.first_ms
             AND json_extract(j.body,'$.to')<=b.next_ms
             AND json_extract(j.body,'$.to')>json_extract(j.body,'$.from'))
          OR (j.kind<>'period_report' AND COALESCE(json_extract(j.body,'$.canonical.businessDate'),
              date(j.created_at/1000,'unixepoch','localtime')) BETWEEN :from AND :through)
      ))
 )
SELECT 'report_snapshots', rowid FROM snapshots
UNION ALL SELECT 'x_reports', rowid FROM x_reports WHERE snapshot_id IN (SELECT id FROM snapshots)
UNION ALL SELECT 'z_reports', rowid FROM z_reports WHERE snapshot_id IN (SELECT id FROM snapshots)
UNION ALL SELECT 'orders', rowid FROM demo_orders
UNION ALL SELECT 'receipts', rowid FROM documents
UNION ALL SELECT 'print_jobs', rowid FROM jobs
UNION ALL SELECT 'idempotency_keys', rowid FROM idempotency_keys
          WHERE (entity_type='print_job' AND entity_id IN (SELECT id FROM jobs))
             OR (entity_type='report_snapshot' AND entity_id IN (SELECT id FROM snapshots))
             OR (entity_type='business_day' AND method IN ('reports.z','businessDay.close')
                 AND json_extract(CASE WHEN json_valid(response_json) THEN response_json ELSE '{}' END,
                                  '$.zReport.snapshotId') IN (SELECT id FROM snapshots))
)SQL");
    q.bind(":from", range.from).bind(":through", range.through)
        .bind(":kind", range.kind).bind(":day", range.businessDayId).bind(":demo", range.demoSales);
    std::set<Row> rows;
    while (q.step()) rows.emplace(q.columnText(0), q.columnInt(1));
    return rows;
}

std::vector<std::filesystem::path> reportSpoolFiles(db::Database& db, const std::set<Row>& rows) {
    const auto directory = std::filesystem::path(db.path()).parent_path() / "receipts";
    std::vector<std::filesystem::path> files;
    for (const auto& [table, rowId] : rows) {
        if (table != "print_jobs") continue;
        auto row = db.prepare("SELECT id FROM print_jobs WHERE _rowid_=:id");
        row.bind(":id", rowId);
        if (!row.step()) continue;
        const auto id = row.columnText(0);
        if (!id.empty() && id.find_first_not_of("0123456789abcdef-") == std::string::npos) {
            files.push_back(directory / (id + ".txt"));
        }
    }
    return files;
}

std::string fingerprint(db::Database& db, const std::set<Row>& rows, Json* details = nullptr) {
    std::string state;
    std::string previous, sql;
    for (const auto& [table, rowId] : rows) {
        if (table != previous) {
            requireTable(db, table);
            std::string projection;
            std::set<std::string> names;
            for (const auto& col : columns(db, table)) {
                const auto field = col.at("name").get<std::string>();
                const auto name = identifier(field);
                names.insert(field);
                projection += "typeof(" + name + ")||':'||hex(CAST(" + name + " AS BLOB)) AS " + name + ",";
            }
            std::string display = "COALESCE(";
            for (const char* field : {"order_number", "number", "full_name", "name_az", "name", "label", "title", "key", "id"}) {
                if (names.contains(field)) {
                    display += "NULLIF(substr(CAST(" + identifier(field) + " AS TEXT),1,180),''),";
                }
            }
            sql = "SELECT " + projection + display + "'#'||_rowid_) AS __maintenance_label FROM " +
                identifier(table) + " WHERE _rowid_=:row";
            previous = table;
        }
        auto q = db.prepare(sql);
        q.bind(":row", rowId);
        if (!q.step()) {
            throw PosError(std::string(protocol::err::kConflict), "Seçilən sətir dəyişib. Siyahını yeniləyin.");
        }
        const auto content = q.row();
        if (details) {
            details->push_back({{"table", table}, {"rowId", std::to_string(rowId)},
                                {"label", content.at("__maintenance_label")}});
        }
        state += crypto::sha256Hex(serialize(Json::array({table, rowId, content})));
    }
    return crypto::sha256Hex(state);
}

class Changes {
public:
    explicit Changes(sqlite3* db) : db_(db) {
        sqlite3_update_hook(db_, &Changes::onChange, this);
    }
    ~Changes() { stop(); }
    Changes(const Changes&) = delete;
    Changes& operator=(const Changes&) = delete;

    void stop() {
        if (db_) sqlite3_update_hook(db_, nullptr, nullptr);
        db_ = nullptr;
    }

    Json summary() {
        require(!failed_, "Silmənin təsirini hesablamaq mümkün olmadı.");
        Json deleted = Json::object();
        Json updated = Json::object();
        std::int64_t removed = 0;
        for (const auto& [operation, table, row] : events_) {
            auto& counts = operation == SQLITE_DELETE ? deleted : updated;
            counts[table] = counts.value(table, 0LL) + 1;
            if (operation == SQLITE_DELETE) ++removed;
        }
        return {{"deleted", deleted}, {"updated", updated}, {"removed", removed}};
    }

    std::string fingerprint() {
        std::sort(events_.begin(), events_.end());
        return crypto::sha256Hex(serialize(events_));
    }

private:
    static void onChange(void* opaque, int operation, const char* schema, const char* table,
                         sqlite3_int64 row) noexcept {
        auto& self = *static_cast<Changes*>(opaque);
        if (std::string_view(schema) != "main" || std::string_view(table).starts_with("sqlite_")) return;
        try {
            self.events_.emplace_back(operation, table, row);
        } catch (...) {
            self.failed_ = true;
        }
    }

    sqlite3* db_;
    bool failed_ = false;
    std::vector<std::tuple<int, std::string, std::int64_t>> events_;
};

Json deleteSelection(Context& ctx, const std::set<Row>& rows, std::string& effects, const ReportRange* reports) {
    auto& db = ctx.db();
    db.exec("PRAGMA defer_foreign_keys=ON");
    std::vector<std::pair<std::string, std::string>> triggers;
    static constexpr std::pair<std::string_view, std::string_view> protectedTables[] = {
        {"report_snapshots", "report_snapshots_no_delete"},
        {"x_reports", "x_reports_no_delete"}, {"z_reports", "z_reports_no_delete"}
    };
    for (const auto& [table, name] : protectedTables) {
        const auto match = rows.lower_bound({std::string(table), std::numeric_limits<std::int64_t>::min()});
        if (match == rows.end() || match->first != table) continue;
        auto q = db.prepare("SELECT sql FROM sqlite_schema WHERE type='trigger' AND tbl_name=:table AND name=:name");
        q.bind(":table", std::string(table)).bind(":name", std::string(name));
        if (q.step()) triggers.emplace_back(name, q.columnText(0));
    }
    for (const auto& [name, sql] : triggers) db.exec("DROP TRIGGER " + identifier(name));

    Changes changes(db.handle());
    for (const auto& [table, row] : rows) {
#if defined(__EMSCRIPTEN__)
        if (reports && reports->demoSales && table == "orders") {
            auto sale = db.prepare("SELECT id,COALESCE(table_id,'') FROM orders WHERE rowid=:row");
            sale.bind(":row", row);
            require(sale.step(), "Demo qaiməsi tapılmadı.");
            const auto id = sale.columnText(0);
            const auto tableId = sale.columnText(1);
            auto relatedRefund = db.prepare("SELECT 1 FROM refunds WHERE order_id=:id");
            relatedRefund.bind(":id", id);
            require(!relatedRefund.step(), "Qaytarması olan demo qaiməsi ayrıca yoxlanmalıdır.");
            eraseLocalClosedSaleRows(ctx, id, tableId);
            continue;
        }
#endif
        // Keep the original request key so a retry cannot recreate a deleted
        // report or close a different business day using the same key.
        const std::string sql = reports && table == "idempotency_keys"
            ? "UPDATE idempotency_keys SET response_json='{\"deletedReport\":true}' WHERE _rowid_=:row"
            : "DELETE FROM " + identifier(table) + " WHERE _rowid_=:row";
        auto change = db.prepare(sql);
        change.bind(":row", row).exec();
    }
    changes.stop();
    for (const auto& [name, sql] : triggers) db.exec(sql);

    const auto actor = ctx.session().userId;
    auto currentUser = db.prepare("SELECT 1 FROM users WHERE id=:id AND active=1");
    currentUser.bind(":id", actor);
    require(currentUser.step(), "Açıq hesabı başqa səlahiyyətli hesabdan silin.");
    require(db.prepare("SELECT 1 FROM users WHERE primary_role_id='role-administrator' "
                       "AND active=1 AND id<>'possistem-admin' LIMIT 1").step(),
            "Giriş üçün ən azı bir aktiv administrator saxlayın.");

    auto result = changes.summary();
    effects = changes.fingerprint();
    auto constraints = db.prepare("PRAGMA main.foreign_key_check");
    Json blockers = Json::array();
    while (blockers.size() < kSelectionLimit && constraints.step()) {
        blockers.push_back({{"table", constraints.columnText(0)}, {"rowId", constraints.columnText(1)},
                            {"parent", constraints.columnText(2)}});
    }
    result["blockers"] = std::move(blockers);
    return result;
}

struct Preview {
    std::set<Row> rows;
    std::string user;
    std::string token;
    std::string content;
    std::string effects;
    Timestamp loginAt = 0;
    Timestamp expiresAt = 0;
    std::optional<ReportRange> reports;
};

void requireLocalGrant(Context& ctx, const ipc::Request& request) {
    require(!request.scoped, "Yerli baza yalnız əsas Restoran POS kompüterində idarə olunur.");
#if defined(__EMSCRIPTEN__)
    // This build runs against a fresh in-memory demo database inside the browser.
    ctx.requirePermission("reports.z");
#else
    ctx.requirePermission(kPermission);
    auto grant = ctx.db().prepare(
        "SELECT 1 FROM users u JOIN role_permissions rp ON rp.role_id=u.primary_role_id "
        "OR rp.role_id IN (SELECT role_id FROM user_roles WHERE user_id=u.id) "
        "JOIN permissions p ON p.id=rp.permission_id WHERE u.id=:user AND u.active=1 AND p.key=:key LIMIT 1");
    grant.bind(":user", ctx.session().userId).bind(":key", std::string(kPermission));
    if (!grant.step()) throw PosError::of(protocol::err::kForbidden);
#endif
}

}  // namespace

void registerLocalDatabaseMaintenance(const ContextPtr& ctx) {
    auto pending = std::make_shared<std::optional<Preview>>();
    ctx->server().registerHandler("database.localMaintenance", [ctx, pending](const ipc::Request& request) -> Json {
        requireLocalGrant(*ctx, request);
        auto& db = ctx->db();
        const auto& payload = request.payload;
        const auto action = getOr<std::string>(payload, "action", "");
#if defined(__EMSCRIPTEN__)
        require(action == "previewReports" || action == "previewCurrentX" ||
                action == "previewDemoSales" || action == "delete", "Demo bu əməliyyatı dəstəkləmir.");
#else
        require(action != "previewDemoSales", "Bu əməliyyat yalnız demo kassasındadır.");
#endif
        if (action == "tables") return {{"tables", tables(db)}};
        if (action == "rows") return listRows(db, payload);
        if (action == "preview" || action == "previewReports" ||
            action == "previewCurrentX" || action == "previewDemoSales") {
            pending->reset();
            db::Transaction transaction(db);
            std::optional<ReportRange> reports;
            if (action == "previewReports") reports = reportRange(db, payload);
            else if (action != "preview") reports = openDayXRange(*ctx, action == "previewDemoSales");
            auto rows = reports ? reportSelection(db, *reports) : parseSelection(db, payload);
            if (rows.empty()) return {{"removed", 0}, {"deleted", Json::object()}, {"blockers", Json::array()}};
            Json details = Json::array();
            const auto before = fingerprint(db, rows, reports ? nullptr : &details);
            std::string effects;
            auto result = deleteSelection(*ctx, rows, effects, reports ? &*reports : nullptr);
            if (reports) {
                result["from"] = reports->from;
                result["through"] = reports->through;
            } else {
                result["selected"] = std::move(details);
            }
            if (result.at("blockers").empty()) {
                const auto token = crypto::uuid4();
                *pending = Preview{std::move(rows), ctx->session().userId, token, before, effects,
                                   ctx->session().loginAt, nowMs() + kPreviewLifetime, reports};
                result["token"] = token;
            }
            // The transaction deliberately rolls back after measuring real SQLite cascades.
            return result;
        }
        require(action == "delete", "Yerli baza əməliyyatı tanınmadı.");
        require(getOr<std::string>(payload, "confirmation", "") == "SİL", "Təsdiq üçün SİL yazın.");
        require(*pending && (*pending)->user == ctx->session().userId &&
                (*pending)->loginAt == ctx->session().loginAt && (*pending)->expiresAt >= nowMs() &&
                (*pending)->token == getOr<std::string>(payload, "token", ""),
                "Silmədən əvvəl seçilmiş sətirlərə yenidən baxın.");

        const auto approved = std::move(**pending);
        pending->reset();
        const auto requireCurrentPreview = [&] {
            if ((approved.reports && reportSelection(db, *approved.reports) != approved.rows) ||
                fingerprint(db, approved.rows) != approved.content) {
                throw PosError(std::string(protocol::err::kConflict), "Seçilmiş qeydlər dəyişib. Yenidən yoxlayın.");
            }
        };
        Json audit;
#if !defined(__EMSCRIPTEN__)
        requireCurrentPreview();
        const auto source = std::filesystem::path(db.path());
        const auto backup = source.parent_path() / "backups" /
            (source.stem().string() + "-before-report-maintenance-" + approved.token + ".db");
        db.backupTo(backup.string());
        audit["backup"] = backup.filename().string();
#endif
        db::Transaction transaction(db);
        requireCurrentPreview();
        if (approved.reports) {
            audit["from"] = approved.reports->from;
            audit["through"] = approved.reports->through;
            audit["kind"] = approved.reports->kind;
            audit["snapshotIds"] = Json::array();
            for (const auto& [table, row] : approved.rows) {
                if (table != "report_snapshots") continue;
                auto snapshot = db.prepare("SELECT id FROM report_snapshots WHERE rowid=:row");
                snapshot.bind(":row", row);
                if (snapshot.step()) audit["snapshotIds"].push_back(snapshot.columnText(0));
            }
        } else {
            audit["selected"] = Json::array();
            for (const auto& [table, row] : approved.rows) {
                audit["selected"].push_back({{"table", table}, {"rowId", row}});
            }
        }
        const auto spool = approved.reports ? reportSpoolFiles(db, approved.rows) : std::vector<std::filesystem::path>{};
        std::string effects;
        auto result = deleteSelection(*ctx, approved.rows, effects, approved.reports ? &*approved.reports : nullptr);
        if (!result.at("blockers").empty() || effects != approved.effects) {
            throw PosError(std::string(protocol::err::kConflict), "Bağlı qeydlər dəyişib. Yenidən yoxlayın.");
        }
        audit["removed"] = result.at("removed");
        audit["deleted"] = result.at("deleted");
        ctx->auditRequired("database.localDelete", "database", approved.token, std::move(audit));
        transaction.commit();
        bool spoolCleared = true;
        for (const auto& file : spool) {
            std::error_code error;
            std::filesystem::remove(file, error);
            if (error) spoolCleared = false;
        }
        if (approved.reports) result["spoolCleared"] = spoolCleared;
        return result;
    });
}

}  // namespace pos::handlers

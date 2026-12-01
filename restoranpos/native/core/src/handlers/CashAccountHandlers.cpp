/**
 * Kassalar: named tills, the treasury and the bank, grouped by branch.
 *
 * A till is tied to one sales point (the PC that rang the sale up, see
 * payments.terminal_id), so "how much did the second till take today" has an
 * answer. Balances are never stored: they are the sales since the kassa was
 * opened plus its moves (opening balance, transfers, salaries, debts...).
 */
#include <algorithm>
#include <map>
#include <utility>
#include <vector>

#include <algorithm>
#include <vector>

#include "pos/Crypto.hpp"
#include "pos/Error.hpp"
#include "pos/db/Database.hpp"
#include "pos/handlers/Handlers.hpp"
#include "pos/protocol_generated.hpp"
#include "pos/services/CashService.hpp"
#include "pos/services/Idempotency.hpp"

namespace pos::handlers {
namespace {

/** Read-only unified ledger. Sales are projected, never posted a second time. */
Json accountActivity(Context& ctx, const std::string& id, const Json& payload) {
    auto account = ctx.db().prepare("SELECT kind,terminal_id,COALESCE(object_id,''),created_at FROM cash_accounts WHERE id=:id");
    account.bind(":id",id); require(account.step(),"Kassa tapılmadı");
    const auto kind=account.columnText(0), terminal=account.columnText(1), object=account.columnText(2);
    const auto since=account.columnInt(3);
    const auto from=getOr<std::int64_t>(payload,"from",0),to=getOr<std::int64_t>(payload,"to",nowMs()+86400000LL);
    require(from>=0&&to>from,"Tarix aralığı düzgün deyil");
    const auto method=kind=="bank"?std::string{"card"}:std::string{"cash"};
    const auto scope=kind=="till"&&!terminal.empty()?std::string{"p.terminal_id = :terminal"}:kind=="bank"?services::CashService::bankScope(object):std::string{"0=1"};
    auto refundScope=scope;
    for(auto at=refundScope.find("p.terminal_id");at!=std::string::npos;at=refundScope.find("p.terminal_id",at+1))refundScope.replace(at,13,"r.terminal_id");
    const std::string cte=R"SQL(WITH activity AS (
      SELECT m.id,m.amount_minor AS amountMinor,m.kind,m.ref_type AS refType,m.ref_id AS refId,
             COALESCE(m.note,'') AS note,COALESCE(u.full_name,'') AS actorName,m.created_at AS createdAt,'' AS method
      FROM cash_account_moves m LEFT JOIN users u ON u.id=m.actor_user_id WHERE m.account_id=:id AND m.created_at<:to
      UNION ALL
      SELECT 'payment:'||p.id,
        CASE WHEN p.method=:method THEN p.amount_minor+p.tip_minor WHEN p.method='mixed' THEN
          COALESCE((SELECT SUM(t.amount_minor+t.tip_minor) FROM payment_tenders t WHERE t.payment_id=p.id AND t.method=:method),0) ELSE 0 END,
        'sale','order',p.order_id,'Satış · '||COALESCE(o.order_number,p.id),COALESCE(u.full_name,''),p.created_at,:method
      FROM payments p LEFT JOIN orders o ON o.id=p.order_id LEFT JOIN users u ON u.id=p.user_id
      WHERE p.status='approved' AND p.created_at>=:since AND p.created_at<:to AND )SQL"+scope+R"SQL(
      UNION ALL
      SELECT 'refund:'||r.id,-r.amount_minor,'refund','order',r.order_id,
        'Qaytarma · '||COALESCE(o.order_number,r.id)||CASE WHEN r.reason!='' THEN ' · '||r.reason ELSE '' END,
        COALESCE(u.full_name,''),r.created_at,:method
      FROM refunds r LEFT JOIN orders o ON o.id=r.order_id LEFT JOIN users u ON u.id=r.actor_user_id
      WHERE r.status='completed' AND r.method=:method AND r.created_at>=:since AND r.created_at<:to AND )SQL"+refundScope+R"SQL(
    ))SQL";
    const auto bind=[&](auto& stmt){stmt.bind(":id",id).bind(":method",method).bind(":since",since).bind(":to",to).bind(":from",from);if(scope.find(":terminal")!=std::string::npos)stmt.bind(":terminal",kind=="till"?terminal:object);};
    auto totals=ctx.db().prepare(cte+R"SQL( SELECT
      COALESCE(SUM(CASE WHEN createdAt<:from THEN amountMinor ELSE 0 END),0) AS openingMinor,
      COALESCE(SUM(CASE WHEN createdAt>=:from AND amountMinor>0 THEN amountMinor ELSE 0 END),0) AS inMinor,
      COALESCE(SUM(CASE WHEN createdAt>=:from AND amountMinor<0 THEN -amountMinor ELSE 0 END),0) AS outMinor,
      COALESCE(SUM(amountMinor),0) AS closingMinor,
      COUNT(CASE WHEN createdAt>=:from AND amountMinor!=0 THEN 1 END) AS totalCount FROM activity)SQL");
    bind(totals); require(totals.step(),"Kassa cəmləri alınmadı");
    const auto search=getOr<std::string>(payload,"search",""),filter=getOr<std::string>(payload,"kind","");
    const std::string where=" WHERE createdAt>=:from AND amountMinor!=0 AND (:kind='' OR kind=:kind) AND (:q='' OR note LIKE :like OR actorName LIKE :like OR kind LIKE :like)";
    const auto bindFilter=[&](auto& stmt){bind(stmt);stmt.bind(":kind",filter).bind(":q",search).bind(":like","%"+search+"%");};
    auto count=ctx.db().prepare(cte+" SELECT COUNT(*) FROM activity"+where);bindFilter(count);count.step();const auto filtered=count.columnInt(0);
    auto rows=ctx.db().prepare(cte+" SELECT * FROM activity"+where+" ORDER BY createdAt DESC,id DESC LIMIT 5000");bindFilter(rows);
    return Json{{"accountId",id},{"includesSales",true},{"balanceMinor",services::CashService(ctx).accountBalance(id)},
        {"openingMinor",totals.columnInt(0)},{"inMinor",totals.columnInt(1)},{"outMinor",totals.columnInt(2)},
        {"closingMinor",totals.columnInt(3)},{"totalCount",totals.columnInt(4)},{"filteredCount",filtered},{"limited",filtered>5000},{"moves",rows.rows()}};
}

/** The branch's own warehouse, created (or an existing one of that name reused) on first need. */
std::string ensureObjectWarehouse(Context& ctx, const std::string& objectId) {
    auto row = ctx.db().prepare("SELECT name, COALESCE(warehouse_id, '') FROM cash_objects WHERE id = :id");
    row.bind(":id", objectId);
    if (!row.step()) return {};
    const std::string name = row.columnText(0);
    std::string warehouseId = row.columnText(1);
    if (!warehouseId.empty()) return warehouseId;
    auto existing = ctx.db().prepare("SELECT id FROM warehouses WHERE name = :name");
    existing.bind(":name", name);
    if (existing.step()) {
        warehouseId = existing.columnText(0);
    } else {
        warehouseId = "wh-" + crypto::uuid4().substr(0, 8);
        const auto now = nowMs();
        // After the main store, which stays the default for everything else.
        auto insert = ctx.db().prepare(
            "INSERT INTO warehouses (id, name, kind, active, sort_order, created_at, updated_at) "
            "VALUES (:id, :name, 'store', 1, 100, :now, :now)");
        insert.bind(":id", warehouseId).bind(":name", name).bind(":now", now);
        insert.exec();
    }
    auto link = ctx.db().prepare("UPDATE cash_objects SET warehouse_id = :wh WHERE id = :id");
    link.bind(":wh", warehouseId).bind(":id", objectId);
    link.exec();
    return warehouseId;
}

}  // namespace

namespace {

/**
 * True when anything still points at this object or warehouse. Every text column of every table,
 * because operational references are not all foreign keys. Logs do not count, nor do the rows
 * tying the pair to itself, nor a stock row at zero.
 */
bool hasReferences(Context& ctx, const std::string& objectId, const std::string& warehouseId) {
    const auto quoted = [](std::string name) {
        for (std::size_t at = 0; (at = name.find('"', at)) != std::string::npos; at += 2) name.insert(at, 1, '"');
        return '"' + name + '"';
    };
    const auto first = objectId.empty() ? warehouseId : objectId;
    const auto second = warehouseId.empty() ? objectId : warehouseId;
    auto tables = ctx.db().prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' "
        "AND name NOT IN ('audit_logs','sync_outbox','sync_inbox')");
    for (const auto& tableRow : tables.rows()) {
        const auto table = tableRow.at("name").get<std::string>();
        auto columns = ctx.db().prepare("PRAGMA table_info(" + quoted(table) + ")");
        for (const auto& columnRow : columns.rows()) {
            const auto column = columnRow.at("name").get<std::string>();
            const auto type = columnRow.at("type").get<std::string>();
            if (type.find("INT") != std::string::npos || type == "REAL") continue;
            if (column == "id" && (table == "cash_objects" || table == "warehouses")) continue;
            std::string extra;
            if (table == "cash_objects" && column == "warehouse_id") extra = " AND id<>:object";
            if (table == "stock_levels" && column == "warehouse_id") extra = " AND qty_milli<>0";
            auto count = ctx.db().prepare("SELECT 1 FROM " + quoted(table) + " WHERE " + quoted(column) +
                                          " IN (:first,:second)" + extra + " LIMIT 1");
            count.bind(":first", first).bind(":second", second);
            if (!extra.empty() && extra.find(":object") != std::string::npos) count.bind(":object", objectId);
            if (count.step()) return true;
        }
    }
    return false;
}

/** Moves empty namesakes of a branch out of the way. False when one holds data, which is never touched. */
bool clearEmptyNamesakes(Context& ctx, const std::string& name, const std::string& keepId, const std::string& keepWarehouse) {
    std::vector<std::pair<std::string, std::string>> namesakes;
    auto objects = ctx.db().prepare(
        "SELECT id,COALESCE(warehouse_id,'') AS warehouseId FROM cash_objects WHERE name=:name AND id!=:id");
    objects.bind(":name", name).bind(":id", keepId);
    for (const auto& row : objects.rows()) {
        const auto warehouse = row.at("warehouseId").get<std::string>();
        if (warehouse == keepWarehouse) return false;
        namesakes.emplace_back(row.at("id").get<std::string>(), warehouse);
    }
    auto warehouses = ctx.db().prepare("SELECT id FROM warehouses WHERE name=:name AND id!=:warehouse");
    warehouses.bind(":name", name).bind(":warehouse", keepWarehouse);
    for (const auto& row : warehouses.rows()) {
        const auto id = row.at("id").get<std::string>();
        if (std::none_of(namesakes.begin(), namesakes.end(), [&](const auto& pair) { return pair.second == id; }))
            namesakes.emplace_back(std::string{}, id);
    }
    for (const auto& [objectId, warehouseId] : namesakes) {
        if (hasReferences(ctx, objectId, warehouseId)) return false;
    }
    for (const auto& [objectId, warehouseId] : namesakes) {
        const auto archived = name + " [arxiv " + (objectId.empty() ? warehouseId : objectId) + "]";
        if (!objectId.empty()) {
            auto object = ctx.db().prepare("UPDATE cash_objects SET name=:name,active=0 WHERE id=:id");
            object.bind(":name", archived).bind(":id", objectId).exec();
        }
        if (!warehouseId.empty()) {
            auto warehouse = ctx.db().prepare("UPDATE warehouses SET name=:name,active=0,updated_at=:at WHERE id=:id");
            warehouse.bind(":name", archived).bind(":at", nowMs()).bind(":id", warehouseId).exec();
        }
        ctx.auditRequired("cash.object.archiveDuplicate", "cash_object", objectId.empty() ? warehouseId : objectId,
                          Json{{"name", name}, {"keptObject", keepId}});
    }
    return true;
}

void rememberBranchConflict(Context& ctx, const std::string& message) {
    auto save = ctx.db().prepare(
        "INSERT INTO app_settings(key,value,updated_at) VALUES('branch.cloudConflict',:value,:at) "
        "ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");
    save.bind(":value", message).bind(":at", nowMs()).exec();
}

}  // namespace

void registerCashAccounts(const ContextPtr& ctx) {
    auto& server = ctx->server();

    // The Electron main process supplies the verified branch and this device's terminal.
    server.registerHandler("cashObjects.syncRestaurantBranch",[ctx](const ipc::Request& r){
        ctx->requirePermission("cash.accounts");
        const auto branch=r.payload.value("branchId",std::string{});
        const auto name=r.payload.value("name",std::string{});
        const auto terminal=ctx->saleTerminalId();
        require(!branch.empty()&&branch.size()<=100&&!name.empty()&&name.size()<=240&&!terminal.empty(),
                "Filial məlumatı natamamdır");
        db::Transaction tx(ctx->db());
        const auto key="restaurant.cloudObject."+branch;
        std::string id=ctx->setting(key,"");
        if(id.empty()) {
            auto current=ctx->db().prepare(
                "SELECT DISTINCT o.id FROM cash_accounts a JOIN cash_objects o ON o.id=a.object_id "
                "WHERE a.terminal_id=:terminal AND a.kind='till' AND a.active=1 AND o.active=1 "
                "AND NOT EXISTS(SELECT 1 FROM app_settings s WHERE s.key LIKE 'restaurant.cloudObject.%' AND s.value=o.id)");
            current.bind(":terminal",terminal);
            const auto candidates=current.rows();
            require(candidates.size()<=1,"Bu satış nöqtəsinə birdən çox obyekt bağlıdır");
            if(!candidates.empty())id=candidates.front().at("id").get<std::string>();
            else {
                auto exact=ctx->db().prepare(
                    "SELECT o.id FROM cash_objects o WHERE o.active=1 AND (o.id=:branch OR o.name=:name) "
                    "AND NOT EXISTS(SELECT 1 FROM app_settings s WHERE s.key LIKE 'restaurant.cloudObject.%' AND s.value=o.id)");
                exact.bind(":branch",branch).bind(":name",name);
                const auto matches=exact.rows();
                require(matches.size()<=1,"Filialın yerli obyektini dəqiqləşdirin");
                if(!matches.empty())id=matches.front().at("id").get<std::string>();
            }
            if(id.empty()) {
                id=branch;
                auto insert=ctx->db().prepare("INSERT INTO cash_objects(id,name,created_at) VALUES(:id,:name,:at)");
                insert.bind(":id",id).bind(":name",name).bind(":at",nowMs()).exec();
                ensureObjectWarehouse(*ctx,id);
            }
            auto link=ctx->db().prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(:key,:id,:at)");
            link.bind(":key",key).bind(":id",id).bind(":at",nowMs()).exec();
            ctx->auditRequired("cash.object.cloudLink","cash_object",id,Json{{"branchId",branch}});
        }
        auto object=ctx->db().prepare("SELECT name,COALESCE(warehouse_id,'') FROM cash_objects WHERE id=:id AND active=1");
        object.bind(":id",id);
        require(object.step(),"Filialın bağlı obyekti aktiv deyil");
        const auto oldName=object.columnText(0);
        const auto warehouseId=object.columnText(1);
        if(oldName!=name) {
            auto conflict=ctx->db().prepare(
                "SELECT 1 FROM cash_objects WHERE name=:name AND id!=:id "
                "UNION ALL SELECT 1 FROM warehouses WHERE name=:name AND id!=:warehouse");
            conflict.bind(":name",name).bind(":id",id).bind(":warehouse",warehouseId);
            if(conflict.step()) {
                // ponytail: this runs every 30 s and scans the whole database, so a namesake holding
                // data is looked at again every 10 minutes. Restarting the till rechecks at once.
                static std::map<std::string,Timestamp> lastScan;
                auto& scanned=lastScan[branch+"/"+name];
                const auto message="“"+name+"” adlı başqa obyektdə məlumat var, ona görə “"+oldName+"” obyektinin adı dəyişmədi. Dəstək ilə əlaqə saxlayın.";
                if(nowMs()-scanned<600000 || !clearEmptyNamesakes(*ctx,name,id,warehouseId)) {
                    if(scanned==0||nowMs()-scanned>=600000) scanned=nowMs();
                    rememberBranchConflict(*ctx,message);
                    tx.commit();
                    return Json{{"id",id},{"conflict",true},{"oldName",oldName},{"name",name},{"message",message}};
                }
            }
            auto rename=ctx->db().prepare("UPDATE cash_objects SET name=:name WHERE id=:id");
            rename.bind(":name",name).bind(":id",id).exec();
            auto warehouse=ctx->db().prepare(
                "UPDATE warehouses SET name=:name,updated_at=:at WHERE id=:warehouse "
                "AND NOT EXISTS(SELECT 1 FROM cash_objects WHERE warehouse_id=:warehouse AND id!=:id AND active=1)");
            warehouse.bind(":name",name).bind(":at",nowMs()).bind(":warehouse",warehouseId).bind(":id",id).exec();
            ctx->auditRequired("cash.object.cloudRename","cash_object",id,Json{{"branchId",branch},{"before",oldName},{"name",name}});
        }
        auto attach=ctx->db().prepare(
            "UPDATE cash_accounts SET object_id=:id WHERE terminal_id=:terminal AND kind='till' AND active=1 "
            "AND (object_id IS NULL OR object_id='')");
        attach.bind(":id",id).bind(":terminal",terminal).exec();
        if(!ctx->setting("branch.cloudConflict","").empty()) rememberBranchConflict(*ctx,"");
        tx.commit();
        return Json{{"id",id},{"warehouseId",warehouseId},{"name",name}};
    });

    // Owner metadata is mirrored locally; this creates no cloud branch and never moves stock.
    // Not in the public/remote method list: only the trusted Market bridge invokes it.
    server.registerHandler("cashObjects.ensureMarket",[ctx](const ipc::Request& r){
        ctx->requirePermission("cash.accounts");
        const auto branch=r.payload.value("branchId",std::string{}),name=r.payload.value("name",std::string{}),terminal=r.payload.value("terminalId",std::string{}),warehouse=r.payload.value("warehouseId",std::string{});
        require(!branch.empty()&&!name.empty(),"Obyekt məlumatı natamamdır");
        db::Transaction tx(ctx->db());
        const auto key="market.cloudObject."+branch;
        std::string id=ctx->setting(key,"");
        auto valid=[&](const std::string& value){auto q=ctx->db().prepare("SELECT 1 FROM cash_objects WHERE id=:id AND active=1");q.bind(":id",value);return q.step();};
        if(!valid(id))id.clear();
        if(id.empty()&&valid(branch))id=branch;
        if(id.empty()){
            auto q=ctx->db().prepare("SELECT id FROM cash_objects WHERE active=1 AND name=:name");q.bind(":name",name);auto rows=q.rows();if(rows.size()==1)id=rows[0].at("id").get<std::string>();
        }
        if(id.empty()){
            auto current=ctx->db().prepare("SELECT o.id FROM cash_accounts a JOIN cash_objects o ON o.id=a.object_id AND o.active=1 WHERE a.terminal_id=:t AND NOT EXISTS(SELECT 1 FROM app_settings WHERE key LIKE 'market.cloudObject.%' AND value=o.id) LIMIT 1");current.bind(":t",terminal);if(current.step())id=current.columnText(0);
        }
        if(id.empty()){
            auto wh=ctx->db().prepare("SELECT 1 FROM warehouses WHERE id=:id AND active=1");wh.bind(":id",warehouse);require(wh.step(),"Əsas anbar tapılmadı");
            id=branch;auto insert=ctx->db().prepare("INSERT INTO cash_objects(id,name,warehouse_id,created_at) VALUES(:id,:name,:wh,:at)");insert.bind(":id",id).bind(":name",name).bind(":wh",warehouse).bind(":at",nowMs());insert.exec();
        }
        auto rename=ctx->db().prepare("UPDATE cash_objects SET name=:name WHERE id=:id AND name!=:name");rename.bind(":id",id).bind(":name",name);rename.exec();
        auto link=ctx->db().prepare("INSERT INTO app_settings(key,value,updated_at) VALUES(:key,:id,:at) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at");link.bind(":key",key).bind(":id",id).bind(":at",nowMs());link.exec();
        auto account=ctx->db().prepare("UPDATE cash_accounts SET object_id=:id WHERE kind='till' AND terminal_id=:t AND active=1 AND (object_id IS NULL OR object_id='')");account.bind(":id",id).bind(":t",terminal);account.exec();
        tx.commit();return Json{{"id",id},{"branchId",branch},{"name",name}};
    });

    // Private desktop bridge. A physical Market register has one stable terminal
    // identity in the warehouse ledger; only newly-created accounts include the
    // full imported history. Existing opening balances and cutoffs stay intact.
    server.registerHandler("cashAccounts.syncMarket", [ctx](const ipc::Request& request) {
        ctx->requirePermission("cash.accounts");
        db::Transaction txn(ctx->db());
        bool changed = false;
        auto move = [&](const std::string& id, const std::string& account, Money amount,
                        const std::string& kind, const std::string& ref, const std::string& note,
                        std::int64_t at) {
            if (amount == 0 && kind != "opening") return;
            auto seen = ctx->db().prepare("SELECT account_id, amount_minor FROM cash_account_moves WHERE id=:id");
            seen.bind(":id", id);
            if (seen.step()) {
                require(seen.columnInt(1) == amount, "Kassa hərəkəti uyğun gəlmir");
                return;
            }
            auto insert = ctx->db().prepare(
                "INSERT INTO cash_account_moves(id,account_id,amount_minor,kind,ref_type,ref_id,note,actor_user_id,created_at) "
                "VALUES(:id,:account,:amount,:kind,'market_cash',:ref,:note,:actor,:at)");
            insert.bind(":id", id).bind(":account", account).bind(":amount", amount).bind(":kind", kind)
                .bind(":ref", ref).bind(":note", note).bindOptional(":actor", ctx->session().userId).bind(":at", at);
            insert.exec();
            changed = true;
        };
        for (const auto& r : request.payload.value("registers", Json::array())) {
            const auto id = r.value("id", std::string{});
            const auto name = r.value("name", std::string{});
            require(!id.empty() && !name.empty(), "Kassa məlumatı natamamdır");
            const auto terminal = "market-" + id;
            auto found = ctx->db().prepare(
                "SELECT id, name, created_at FROM cash_accounts WHERE kind='till' AND terminal_id=:terminal ORDER BY active DESC LIMIT 1");
            found.bind(":terminal", terminal);
            std::string account;
            bool fresh = false;
            if (found.step()) {
                account = found.columnText(0);
                fresh = found.columnInt(2) == 0;
                auto revive = ctx->db().prepare("UPDATE cash_accounts SET active=1 WHERE id=:id AND active=0");
                revive.bind(":id", account); revive.exec();
                if (ctx->db().changes() > 0) changed = true;
                if (found.columnText(1) != name) {
                    auto update = ctx->db().prepare("UPDATE cash_accounts SET name=:name WHERE id=:id");
                    update.bind(":name", name).bind(":id", account); update.exec(); changed = true;
                }
            } else {
                account = r.value("accountId", std::string{});
                if (!account.empty()) {
                    auto old = ctx->db().prepare(
                        "SELECT terminal_id FROM cash_accounts WHERE id=:id AND kind='till' AND active=1");
                    old.bind(":id", account);
                    require(old.step() && old.columnText(0).empty(), "Kassa artıq başqa satış nöqtəsinə bağlıdır");
                    auto link = ctx->db().prepare("UPDATE cash_accounts SET terminal_id=:terminal WHERE id=:id");
                    link.bind(":terminal", terminal).bind(":id", account); link.exec();
                } else {
                    account = "kas-" + crypto::uuid4().substr(0, 8);
                    auto insert = ctx->db().prepare(
                        "INSERT INTO cash_accounts(id,name,kind,terminal_id,created_at) VALUES(:id,:name,'till',:terminal,0)");
                    insert.bind(":id", account).bind(":name", name).bind(":terminal", terminal); insert.exec();
                    fresh = true;
                }
                changed = true;
            }
            auto terminalRow = ctx->db().prepare(
                "INSERT INTO pos_terminals(id,name,last_seen_at) VALUES(:id,:name,0) "
                "ON CONFLICT(id) DO UPDATE SET name=excluded.name WHERE name != excluded.name");
            terminalRow.bind(":id", terminal).bind(":name", name); terminalRow.exec();
            if (fresh) {
                const auto opening = r.value("firstOpeningMinor", Money{0});
                require(opening >= 0, "İlkin qalıq mənfi ola bilməz");
                auto seeded = ctx->db().prepare("SELECT 1 FROM cash_account_moves WHERE id=:id");
                seeded.bind(":id", "market-opening-" + id);
                if (!seeded.step()) move("market-opening-" + id, account, opening, "opening", id, "Market ilkin qalıq", 0);
            }
        }
        // Card takings need a bank ledger too. Do not duplicate an existing bank.
        auto bank = ctx->db().prepare("SELECT id FROM cash_accounts WHERE active=1 AND kind='bank' LIMIT 1");
        if (!bank.step()) {
            auto insert = ctx->db().prepare(
                "INSERT INTO cash_accounts(id,name,kind,terminal_id,created_at) VALUES(:id,'Market · Bank','bank','',0)");
            insert.bind(":id", "kas-" + crypto::uuid4().substr(0, 8)); insert.exec(); changed = true;
        }
        for (const auto& m : request.payload.value("movements", Json::array())) {
            const auto id = m.value("id", std::string{});
            const auto registerId = m.value("registerId", std::string{});
            const auto kind = m.value("kind", std::string{});
            const auto amount = m.value("amountMinor", Money{0});
            require(!id.empty() && amount > 0 && (kind == "cash_in" || kind == "cash_out" || kind == "safe_drop"), "Kassa hərəkəti düzgün deyil");
            auto booked = ctx->db().prepare("SELECT amount_minor FROM cash_account_moves WHERE id=:id");
            booked.bind(":id", "market-cash-" + id);
            if (booked.step()) {
                require(booked.columnInt(0) == (kind == "cash_in" ? amount : -amount), "Kassa hərəkəti uyğun gəlmir");
                continue;
            }
            auto account = ctx->db().prepare(
                "SELECT id, COALESCE(object_id,''), created_at FROM cash_accounts "
                "WHERE active=1 AND kind='till' AND terminal_id=:terminal");
            account.bind(":terminal", "market-" + registerId);
            require(account.step(), "Satış kassası anbara bağlanmayıb");
            const auto at = m.value("createdAt", std::int64_t{0});
            if (at < account.columnInt(2)) continue; // included in this existing account's opening balance
            const auto accountId = account.columnText(0);
            const auto objectId = account.columnText(1);
            const auto note = m.value("reason", std::string{});
            move("market-cash-" + id, accountId, kind == "cash_in" ? amount : -amount, kind, id, note, at);
            if (kind == "safe_drop") {
                auto safe = ctx->db().prepare(
                    "SELECT id FROM cash_accounts WHERE active=1 AND kind='treasury' AND COALESCE(object_id,'')=:object ORDER BY id LIMIT 1");
                safe.bind(":object", objectId);
                std::string safeId;
                if (safe.step()) safeId = safe.columnText(0);
                else {
                    safeId = "kas-" + crypto::uuid4().substr(0, 8);
                    auto insert = ctx->db().prepare(
                        "INSERT INTO cash_accounts(id,name,kind,object_id,terminal_id,created_at) VALUES(:id,'Market · Seyf','treasury',:object,'',0)");
                    insert.bind(":id", safeId).bindOptional(":object", objectId); insert.exec(); changed = true;
                }
                move("market-safe-" + id, safeId, amount, "transfer_in", id, note, at);
            }
        }
        if (changed) ctx->auditRequired("market.cash.sync", "cash_account", "market", Json::object());
        auto external = ctx->db().prepare(
            "SELECT m.id, substr(a.terminal_id,8) AS registerId, m.amount_minor AS amountMinor, "
            "COALESCE(m.note,'') AS reason, m.created_at AS createdAt FROM cash_account_moves m "
            "JOIN cash_accounts a ON a.id=m.account_id WHERE a.active=1 AND a.kind='till' "
            "AND a.terminal_id GLOB 'market-*' AND m.ref_type!='market_cash' AND m.kind!='opening' "
            "ORDER BY m.created_at,m.id");
        auto movements = external.rows();
        auto linked = ctx->db().prepare(
            "SELECT id AS accountId, substr(terminal_id,8) AS registerId FROM cash_accounts "
            "WHERE active=1 AND kind='till' AND terminal_id GLOB 'market-*' ORDER BY terminal_id,id");
        auto balances = linked.rows();
        services::CashService cash(*ctx);
        for (auto& row : balances) row["balanceMinor"] = cash.accountBalance(row.value("accountId", std::string{}));
        txn.commit();
        return Json{{"ok", true}, {"movements", movements}, {"balances", balances}};
    });

    server.registerHandler(
        std::string(protocol::method::kCashAccountsList), [ctx](const ipc::Request& request) {
            ctx->requirePermission("cash.manage");
            ctx->touchTerminal();
            // The day the screen asks about (local midnight to midnight).
            const auto from = getOr<std::int64_t>(request.payload, "from", 0);
            const auto to = getOr<std::int64_t>(request.payload, "to", nowMs() + 1);
            services::CashService cash(*ctx);

            auto stmt = ctx->db().prepare(
                "SELECT a.id, a.name, a.kind, COALESCE(a.object_id, '') AS objectId, "
                "       COALESCE(o.name, '') AS objectName, a.terminal_id AS terminalId, "
                "       COALESCE(t.name, '') AS terminalName, a.created_at AS createdAt "
                "FROM cash_accounts a "
                "LEFT JOIN cash_objects o ON o.id = a.object_id "
                "LEFT JOIN pos_terminals t ON t.id = a.terminal_id "
                "WHERE a.active = 1 "
                "ORDER BY COALESCE(o.name, ''), CASE a.kind WHEN 'till' THEN 0 WHEN 'bank' THEN 1 ELSE 2 END, a.name");
            auto accounts = stmt.rows();
            for (auto& row : accounts) {
                const auto id = row.value("id", std::string{});
                const auto kind = row.value("kind", std::string{});
                const auto terminal = row.value("terminalId", std::string{});
                row["balanceMinor"] = cash.accountBalance(id);
                Money todayCash = 0;
                Money todayCard = 0;
                if (kind == "till" && !terminal.empty()) {
                    todayCash = cash.takingsFor("cash", "p.terminal_id = :terminal", terminal, from, to);
                    todayCard = cash.takingsFor("card", "p.terminal_id = :terminal", terminal, from, to);
                } else if (kind == "bank") {
                    const auto object = row.value("objectId", std::string{});
                    todayCard = cash.takingsFor("card", services::CashService::bankScope(object), object, from, to);
                }
                Money totalCash=0,totalCard=0;
                const auto since=row.value("createdAt",std::int64_t{0});
                if(kind=="till"&&!terminal.empty()){
                    totalCash=cash.takingsFor("cash","p.terminal_id = :terminal",terminal,since,nowMs()+1);
                    totalCard=cash.takingsFor("card","p.terminal_id = :terminal",terminal,since,nowMs()+1);
                }else if(kind=="bank"){
                    const auto object=row.value("objectId",std::string{});
                    totalCard=cash.takingsFor("card",services::CashService::bankScope(object),object,since,nowMs()+1);
                }
                row["totalCashMinor"]=totalCash; row["totalCardMinor"]=totalCard;
                if(kind=="treasury"){
                    auto flow=ctx->db().prepare("SELECT COALESCE(SUM(CASE WHEN created_at>=:from AND created_at<:to AND amount_minor>0 THEN amount_minor ELSE 0 END),0),COALESCE(SUM(CASE WHEN created_at>=:from AND created_at<:to AND amount_minor<0 THEN -amount_minor ELSE 0 END),0),COALESCE(SUM(CASE WHEN kind!='opening' AND amount_minor>0 THEN amount_minor ELSE 0 END),0) FROM cash_account_moves WHERE account_id=:id");
                    flow.bind(":id",id).bind(":from",from).bind(":to",to);flow.step();
                    row["todayInMinor"]=flow.columnInt(0);row["todayOutMinor"]=flow.columnInt(1);row["totalInMinor"]=flow.columnInt(2);
                }
                row["todayCashMinor"] = todayCash;
                row["todayCardMinor"] = todayCard;
            }

            {
                // Branches made before 1.7.26 get their store room here.
                auto bare = ctx->db().prepare(
                    "SELECT id FROM cash_objects WHERE active = 1 AND warehouse_id IS NULL");
                std::vector<std::string> ids;
                while (bare.step()) ids.push_back(bare.columnText(0));
                for (const auto& objectId : ids) ensureObjectWarehouse(*ctx, objectId);
            }
            auto objects = ctx->db().prepare(
                "SELECT id, name, COALESCE(warehouse_id, '') AS warehouseId FROM cash_objects "
                "WHERE active = 1 ORDER BY name");
            auto terminals = ctx->db().prepare(
                "SELECT id, name, last_seen_at AS lastSeenAt FROM pos_terminals "
                "WHERE id NOT LIKE 'phone-%' ORDER BY name"); // waiter phones (<=1.10.37) are not sales points
            auto terminalRows = terminals.rows();
            const auto current = ctx->saleTerminalId();
            for (auto& t : terminalRows) t["current"] = t.value("id", std::string{}) == current;

            // Sales points that took money today but feed no till: the owner
            // would otherwise never see that money in any kassa.
            auto loose = ctx->db().prepare(
                "SELECT p.terminal_id AS terminalId, COALESCE(t.name, p.terminal_id) AS name, "
                "  COALESCE(SUM(CASE WHEN p.method = 'cash' THEN p.amount_minor ELSE 0 END), 0) AS cashMinor, "
                "  COALESCE(SUM(CASE WHEN p.method = 'card' THEN p.amount_minor ELSE 0 END), 0) AS cardMinor "
                "FROM payments p LEFT JOIN pos_terminals t ON t.id = p.terminal_id "
                "WHERE p.status = 'approved' AND p.created_at >= :from AND p.created_at < :to "
                "  AND p.terminal_id != '' AND p.terminal_id NOT IN (SELECT terminal_id FROM cash_accounts "
                "                            WHERE active = 1 AND kind = 'till') "
                "GROUP BY p.terminal_id");
            loose.bind(":from", from).bind(":to", to);

            return Json{{"accounts", accounts},
                        {"objects", objects.rows()},
                        {"terminals", terminalRows},
                        {"currentTerminalId", current},
                        {"unassigned", loose.rows()}};
        });

    server.registerHandler(
        std::string(protocol::method::kCashAccountsSave), [ctx](const ipc::Request& request) {
            ctx->requirePermission("cash.accounts");
            auto id = getOr<std::string>(request.payload, "id", "");
            const auto name = getOr<std::string>(request.payload, "name", "");
            const auto kind = getOr<std::string>(request.payload, "kind", "till");
            const auto objectId = getOr<std::string>(request.payload, "objectId", "");
            const auto terminalId = kind == "till" ? getOr<std::string>(request.payload, "terminalId", "") : std::string{};
            const auto opening = getOr<Money>(request.payload, "openingMinor", 0);
            require(!name.empty(), "Kassanın adını yazın");
            require(kind == "till" || kind == "treasury" || kind == "bank", "Kassanın növü tanınmadı");
            require(opening >= 0, "İlkin qalıq mənfi ola bilməz");

            db::Transaction txn(ctx->db());
            services::Idempotency idem(*ctx);
            if (auto replay = idem.begin(request.idempotencyKey, "cashAccounts.save", request.payload)) return *replay;
            if (!objectId.empty()) {
                auto object = ctx->db().prepare("SELECT 1 FROM cash_objects WHERE id = :id AND active = 1");
                object.bind(":id", objectId);
                require(object.step(), "Obyekt tapılmadı");
            }
            if (!id.empty()) {
                auto old = ctx->db().prepare("SELECT terminal_id FROM cash_accounts WHERE id=:id AND active=1");
                old.bind(":id", id);
                if (old.step() && old.columnText(0).rfind("market-", 0) == 0)
                    require(terminalId == old.columnText(0), "Satış kassasının əlaqəsini dəyişmək olmaz; adını və filialını dəyişə bilərsiniz");
            }
            if (!terminalId.empty()) {
                auto taken = ctx->db().prepare(
                    "SELECT name FROM cash_accounts WHERE terminal_id = :terminal AND kind = 'till' "
                    "AND active = 1 AND id != :id");
                taken.bind(":terminal", terminalId).bind(":id", id);
                if (taken.step()) {
                    throw PosError(std::string(protocol::err::kValidation),
                                   "Bu satış nöqtəsi artıq \"" + taken.columnText(0) + "\" kassasına bağlıdır");
                }
            }
            const auto now = nowMs();
            if (id.empty()) {
                id = "kas-" + crypto::uuid4().substr(0, 8);
                auto insert = ctx->db().prepare(
                    "INSERT INTO cash_accounts (id, name, kind, object_id, terminal_id, created_at) "
                    "VALUES (:id, :name, :kind, :object, :terminal, :now)");
                insert.bind(":id", id).bind(":name", name).bind(":kind", kind)
                    .bindOptional(":object", objectId).bind(":terminal", terminalId).bind(":now", now);
                insert.exec();
                // What was in the drawer the day the program went in.
                services::CashService(*ctx).accountMove(id, opening, "opening", "", "", "İlkin qalıq");
            } else {
                auto update = ctx->db().prepare(
                    "UPDATE cash_accounts SET name = :name, object_id = :object, terminal_id = :terminal "
                    "WHERE id = :id AND active = 1");
                update.bind(":name", name).bindOptional(":object", objectId).bind(":terminal", terminalId)
                    .bind(":id", id);
                update.exec();
                require(ctx->db().changes() == 1, "Kassa tapılmadı");
            }
            ctx->auditRequired("cash.account.save", "cash_account", id,
                               Json{{"name", name}, {"kind", kind}, {"terminalId", terminalId}});
            Json response{{"id", id}, {"name", name}, {"kind", kind}};
            idem.complete(request.idempotencyKey, response, "cash_account", id);
            txn.commit();
            return response;
        });

    server.registerHandler(
        std::string(protocol::method::kCashAccountsDeactivate), [ctx](const ipc::Request& request) {
            ctx->requirePermission("cash.accounts");
            const auto id = getOr<std::string>(request.payload, "accountId", "");
            require(!id.empty(), "accountId is required");
            db::Transaction txn(ctx->db());
            services::Idempotency idem(*ctx);
            const Json identity{{"accountId", id}};
            if (auto replay = idem.begin(request.idempotencyKey, "cashAccounts.deactivate", identity)) return *replay;
            auto linked = ctx->db().prepare("SELECT terminal_id FROM cash_accounts WHERE id=:id");
            linked.bind(":id", id);
            require(linked.step(), "Kassa tapılmadı");
            const auto terminal = linked.columnText(0);
            require(terminal.rfind("market-", 0) != 0 || getOr<bool>(request.payload, "marketArchived", false),
                    "Satış kassasını əlaqəli POS vasitəsilə silin");
            if (!terminal.empty()) {
                auto shift = ctx->db().prepare("SELECT 1 FROM shifts WHERE terminal_id=:terminal AND status='open'");
                shift.bind(":terminal", terminal);
                require(!shift.step(), "Kassanın açıq növbəsi var — əvvəlcə növbəni bağlayın");
            }
            const Money balance = services::CashService(*ctx).accountBalance(id);
            require(balance == 0, "Kassada pul var — əvvəlcə transfer edin");
            auto update = ctx->db().prepare("UPDATE cash_accounts SET active = 0 WHERE id = :id AND active = 1");
            update.bind(":id", id);
            update.exec();
            require(ctx->db().changes() == 1, "Kassa tapılmadı");
            ctx->auditRequired("cash.account.deactivate", "cash_account", id, Json::object());
            const Json response{{"ok", true}};
            idem.complete(request.idempotencyKey, response, "cash_account", id);
            txn.commit();
            return response;
        });

    server.registerHandler(
        std::string(protocol::method::kCashAccountsMoves), [ctx](const ipc::Request& request) {
            ctx->requirePermission("cash.manage");
            const auto id = getOr<std::string>(request.payload, "accountId", "");
            require(!id.empty(), "accountId is required");
            if(getOr<bool>(request.payload,"includeSales",false))return accountActivity(*ctx,id,request.payload);
            auto stmt = ctx->db().prepare(
                "SELECT m.id, m.amount_minor AS amountMinor, m.kind, m.ref_type AS refType, m.note, "
                "       u.full_name AS actorName, m.created_at AS createdAt "
                "FROM cash_account_moves m LEFT JOIN users u ON u.id = m.actor_user_id "
                "WHERE m.account_id = :id AND m.created_at >= :from AND m.created_at < :to "
                "  AND (:kind = '' OR m.kind = :kind) AND (:q = '' OR m.note LIKE :like OR m.kind LIKE :like) "
                "ORDER BY m.created_at DESC LIMIT 5000");
            const auto q = getOr<std::string>(request.payload, "search", "");
            stmt.bind(":id", id).bind(":from", getOr<std::int64_t>(request.payload, "from", 0))
                .bind(":to", getOr<std::int64_t>(request.payload, "to", nowMs() + 86400000LL))
                .bind(":kind", getOr<std::string>(request.payload, "kind", "")).bind(":q", q).bind(":like", "%" + q + "%");
            return Json{{"accountId", id},
                        {"balanceMinor", services::CashService(*ctx).accountBalance(id)},
                        {"moves", stmt.rows()}};
        });

    server.registerHandler(
        std::string(protocol::method::kCashAccountsTransfer), [ctx](const ipc::Request& request) {
            ctx->requirePermission("cash.accounts");
            const auto fromId = getOr<std::string>(request.payload, "fromId", "");
            const auto toId = getOr<std::string>(request.payload, "toId", "");
            const auto amount = getOr<Money>(request.payload, "amountMinor", 0);
            const auto note = getOr<std::string>(request.payload, "note", "");
            require(!fromId.empty() && !toId.empty() && fromId != toId, "İki fərqli kassa seçin");
            require(amount > 0, "Məbləğ sıfırdan böyük olmalıdır");

            db::Transaction txn(ctx->db());
            services::Idempotency idem(*ctx);
            if (auto replay = idem.begin(request.idempotencyKey, "cashAccounts.transfer", request.payload)) return *replay;
            services::CashService cash(*ctx);
            require(cash.accountBalance(fromId) >= amount, "Kassada bu qədər pul yoxdur");
            const auto ref = crypto::uuid4();
            cash.accountMove(fromId, -amount, "transfer", "transfer", ref, note);
            cash.accountMove(toId, amount, "transfer", "transfer", ref, note);
            auto document = ctx->db().prepare(
                "INSERT INTO cash_transfer_documents(id,from_id,to_id,amount_minor,note,created_at,actor_user_id) "
                "VALUES(:id,:from,:to,:amount,:note,:at,:actor)");
            document.bind(":id",ref).bind(":from",fromId).bind(":to",toId).bind(":amount",amount).bind(":note",note)
                .bind(":at",nowMs()).bindOptional(":actor",ctx->session().userId).exec();
            ctx->auditRequired("cash.account.transfer", "cash_account", fromId,
                               Json{{"toId", toId}, {"amountMinor", amount}});
            Json response{{"ok", true}, {"transferId", ref},
                          {"fromBalanceMinor", cash.accountBalance(fromId)},
                          {"toBalanceMinor", cash.accountBalance(toId)}};
            idem.complete(request.idempotencyKey, response, "cash_account", fromId);
            txn.commit();
            return response;
        });

    server.registerHandler(
        std::string(protocol::method::kCashObjectsSave), [ctx](const ipc::Request& request) {
            ctx->requirePermission("cash.accounts");
            auto id = getOr<std::string>(request.payload, "id", "");
            const auto name = getOr<std::string>(request.payload, "name", "");
            const bool active = getOr<bool>(request.payload, "active", true);
            require(!active || !name.empty(), "Obyektin adını yazın");
            require(active || !id.empty(), "Obyekt seçilməyib");
            db::Transaction txn(ctx->db());
            services::Idempotency idem(*ctx);
            if (auto replay = idem.begin(request.idempotencyKey, "cashObjects.save", request.payload)) return *replay;
            if (!active) {
                auto current = ctx->db().prepare("SELECT COALESCE(warehouse_id,'') FROM cash_objects WHERE id=:id AND active=1");
                current.bind(":id", id);
                require(current.step(), "Obyekt tapılmadı");
                const auto warehouse = current.columnText(0);
                auto accounts = ctx->db().prepare("SELECT 1 FROM cash_accounts WHERE object_id=:id AND active=1 LIMIT 1");
                accounts.bind(":id", id);
                require(!accounts.step(), "Obyektə bağlı kassalar var — əvvəlcə onları köçürün və ya silin");
                auto stock = ctx->db().prepare("SELECT 1 FROM stock_levels WHERE warehouse_id=:id AND qty_milli!=0 LIMIT 1");
                stock.bind(":id", warehouse);
                require(!stock.step(), "Obyektin anbarında qalıq var — əvvəlcə qalığı köçürün");
                auto lots = ctx->db().prepare("SELECT 1 FROM stock_lots WHERE warehouse_id=:id AND qty_milli!=0 LIMIT 1");
                lots.bind(":id", warehouse);
                require(!lots.step(), "Obyektin anbarında partiya qalığı var");
                auto close = ctx->db().prepare("UPDATE cash_objects SET active=0 WHERE id=:id");
                close.bind(":id", id); close.exec();
                ctx->auditRequired("cash.object.deactivate", "cash_object", id, Json::object());
                Json response{{"id", id}, {"active", false}};
                idem.complete(request.idempotencyKey, response, "cash_object", id);
                txn.commit();
                return response;
            }
            if (id.empty()) {
                id = "obj-" + crypto::uuid4().substr(0, 8);
                auto insert = ctx->db().prepare(
                    "INSERT INTO cash_objects (id, name, created_at) VALUES (:id, :name, :now)");
                insert.bind(":id", id).bind(":name", name).bind(":now", nowMs());
                insert.exec();
                ensureObjectWarehouse(*ctx, id);
            } else {
                auto update = ctx->db().prepare("UPDATE cash_objects SET name = :name WHERE id = :id AND active=1");
                update.bind(":name", name).bind(":id", id);
                update.exec();
                require(ctx->db().changes() == 1, "Obyekt tapılmadı");
                auto warehouse = ctx->db().prepare(
                    "UPDATE warehouses SET name=:name,updated_at=:now WHERE id=(SELECT warehouse_id FROM cash_objects WHERE id=:id) "
                    "AND NOT EXISTS(SELECT 1 FROM cash_objects o WHERE o.warehouse_id=warehouses.id AND o.id!=:id AND o.active=1)");
                warehouse.bind(":name", name).bind(":now", nowMs()).bind(":id", id); warehouse.exec();
            }
            ctx->auditRequired("cash.object.save", "cash_object", id, Json{{"name", name}});
            auto wh = ctx->db().prepare("SELECT COALESCE(warehouse_id, '') FROM cash_objects WHERE id = :id");
            wh.bind(":id", id);
            Json response{{"id", id}, {"name", name}, {"warehouseId", wh.step() ? wh.columnText(0) : std::string{}}};
            idem.complete(request.idempotencyKey, response, "cash_object", id);
            txn.commit();
            return response;
        });
}

}  // namespace pos::handlers

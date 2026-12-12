#include "StaffAudit.hpp"
#include <map>
#include "pos/handlers/Context.hpp"

#include <algorithm>

#include "pos/Crypto.hpp"
#include "pos/Error.hpp"
#include "pos/Logging.hpp"
#include "pos/db/Migrator.hpp"
#include "pos/protocol_generated.hpp"

namespace pos::handlers {
namespace {

std::shared_ptr<spdlog::logger> logger() {
    static auto log = logging::get("core");
    return log;
}

}  // namespace

const Session& Context::requireAuth() const {
    if (!session_.authenticated) {
        throw PosError::of(protocol::err::kUnauthorized);
    }
    return session_;
}

void Context::requirePermission(std::string_view permission) const {
    requireAuth();
    if (session_.permissions.count(std::string(permission)) == 0) {
        throw PosError(std::string(protocol::err::kForbidden),
                       "Your role does not allow this action (" + std::string(permission) + ")");
    }
}

std::string Context::requireManagerApproval(std::string_view permission,
                                            const std::string& managerPin,
                                            std::string_view action) {
    requireAuth();

    // Already privileged: no second authentication needed.
    if (session_.permissions.count(std::string(permission)) > 0) {
        return session_.userId;
    }

    if (managerPin.empty()) {
        throw PosError(std::string(protocol::err::kManagerApprovalRequired),
                       "This action requires manager approval");
    }

    // Every PIN is a guess against every manager at once, so the till - not an
    // account - is what gets locked.
    const auto now = nowMs();
    if (approvalLockedUntil_ > now) {
        throw PosError(std::string(protocol::err::kPinLocked),
                       "Menecer PIN-i " + std::to_string((approvalLockedUntil_ - now) / 1000 + 1) +
                           " saniyə bloklanıb");
    }

    // Look for an active user holding the permission (primary or secondary role)
    // whose PIN matches.
    auto stmt = database_.prepare(
        "SELECT DISTINCT u.id, u.full_name, u.pin_hash FROM users u "
        "JOIN ("
        "  SELECT user_id AS uid, role_id FROM user_roles "
        "  UNION "
        "  SELECT id AS uid, primary_role_id AS role_id FROM users"
        ") roles ON roles.uid = u.id "
        "JOIN role_permissions rp ON rp.role_id = roles.role_id "
        "JOIN permissions p ON p.id = rp.permission_id "
        "WHERE p.key = :permission AND u.active = 1");
    stmt.bind(":permission", std::string(permission));

    while (stmt.step()) {
        const std::string userId = stmt.columnText(0);
        const std::string name = stmt.columnText(1);
        const std::string hash = stmt.columnText(2);
        if (db::isShippedDefaultPin(userId, hash)) continue;

        if (crypto::verifyPin(managerPin, hash)) {
            approvalFailures_ = 0;
            approvalLockMs_ = 30'000;
            audit("manager_override", "permission", std::string(permission),
                  Json{{"action", std::string(action)},
                       {"approvedBy", name},
                       {"requestedBy", session_.fullName}},
                  userId);
            logger()->info("manager override for {} approved by {}", action, name);
            return userId;
        }
    }

    if (++approvalFailures_ >= 5) {
        approvalFailures_ = 0;
        approvalLockedUntil_ = now + approvalLockMs_;
        approvalLockMs_ = std::min<Timestamp>(approvalLockMs_ * 2, 15 * 60'000);
        audit("manager_override_locked", "permission", std::string(permission),
              Json{{"action", std::string(action)}, {"requestedBy", session_.fullName}});
        throw PosError(std::string(protocol::err::kPinLocked),
                       "Çox sayda səhv menecer PIN-i. Təsdiq müvəqqəti bloklandı.");
    }
    throw PosError(std::string(protocol::err::kInvalidPin), "Manager PIN was not recognised");
}

void Context::appendAudit(std::string_view action, std::string_view entityType,
                          std::string_view entityId, Json data, const std::string& actorOverride) {
    const bool staff = staff_audit::tracks(action);
    if (staff && data.is_object()) {
        for (const auto key : {"_approverId", "_approverName", "_orderNumber", "_tableLabel", "_afterBill"}) data.erase(key);
        data["_operatorId"] = session_.userId;
        data["_operatorName"] = session_.fullName;
        data["_operatorRole"] = session_.role;
        data["_terminalName"] = saleTerminalName();
        const std::string approver = actorOverride.empty() ? getOr<std::string>(data, "approvedBy", "") : actorOverride;
        if (!approver.empty()) {
            auto user = database_.prepare("SELECT full_name FROM users WHERE id=:id");
            user.bind(":id", approver);
            data["_approverId"] = approver;
            if (user.step()) data["_approverName"] = user.columnText(0);
        }

        auto orderId = entityType == "order" ? std::string(entityId) : getOr<std::string>(data, "orderId", "");
        if (orderId.empty() && entityType == "payment") {
            auto payment = database_.prepare("SELECT order_id FROM payments WHERE id=:id");
            payment.bind(":id", std::string(entityId));
            if (payment.step()) orderId = payment.columnText(0);
        }
        if (!orderId.empty()) {
            auto order = database_.prepare(
                "SELECT o.order_number, t.label FROM orders o LEFT JOIN restaurant_tables t ON t.id=o.table_id WHERE o.id=:id");
            order.bind(":id", orderId);
            if (order.step()) {
                data["orderId"] = orderId;
                data["_orderNumber"] = order.columnText(0);
                if (!order.columnIsNull(1)) data["_tableLabel"] = order.columnText(1);
            }
            if (action == "order.void" || action == "order.void_item" || action == "order.discount" || action == "order.set_item_price") {
                auto bill = database_.prepare("SELECT 1 FROM print_jobs WHERE order_id=:id "
                                              "AND kind='customer_bill' AND status IN ('sent','completed') LIMIT 1");
                bill.bind(":id", orderId);
                data["_afterBill"] = bill.step();
            }
        }
    }
    const std::string actor = actorOverride.empty() ? session_.userId : actorOverride;
    auto stmt = database_.prepare(
        "INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, data,"
        "                        terminal_id, created_at) "
        "VALUES (:id, :actor, :action, :entityType, :entityId, :data, :terminal, :now)");
    stmt.bind(":id", crypto::uuid4())
        .bindOptional(":actor", actor)
        .bind(":action", std::string(action))
        .bind(":entityType", std::string(entityType))
        .bind(":entityId", std::string(entityId))
        .bind(":data", serialize(data))
        .bind(":terminal", staff ? saleTerminalId() : terminalId())
        .bind(":now", nowMs());
    stmt.exec();
}

void Context::audit(std::string_view action, std::string_view entityType,
                    std::string_view entityId, Json data, const std::string& actorOverride) {
    try {
        appendAudit(action, entityType, entityId, std::move(data), actorOverride);
    } catch (const std::exception& err) {
        logger()->error("audit write failed for {}: {}", action, err.what());
    }
}

void Context::auditRequired(std::string_view action, std::string_view entityType,
                            std::string_view entityId, Json data, const std::string& actorOverride) {
    try {
        appendAudit(action, entityType, entityId, std::move(data), actorOverride);
    } catch (const std::exception& err) {
        logger()->error("required audit write failed for {}: {}", action, err.what());
        throw PosError(std::string(protocol::err::kInternal),
                       "Audit trail write failed; the operation was aborted");
    }
}

std::string Context::setting(std::string_view key, const std::string& fallback) {
    auto stmt = database_.prepare("SELECT value FROM app_settings WHERE key = :key");
    stmt.bind(":key", std::string(key));
    return stmt.step() ? stmt.columnText(0) : fallback;
}

std::int64_t Context::settingInt(std::string_view key, std::int64_t fallback) {
    const std::string raw = setting(key);
    if (raw.empty()) return fallback;
    try {
        return std::stoll(raw);
    } catch (...) {
        return fallback;
    }
}

std::string Context::terminalId() {
    static std::string cached;
    if (cached.empty()) cached = setting("terminal.id", "TERM-01");
    return cached;
}

std::string Context::saleTerminalId() {
    const auto& fromCall = server_.currentTerminalId();
    return fromCall.empty() ? terminalId() : fromCall;
}

std::string Context::saleTerminalName() {
    const auto& fromCall = server_.currentTerminalName();
    if (!fromCall.empty()) return fromCall;
    return server_.currentTerminalId().empty() ? std::string("Bu kompüter") : server_.currentTerminalId();
}

void Context::touchTerminal() {
    static std::map<std::string, Timestamp> seen;
    const auto id = saleTerminalId();
    const auto now = nowMs();
    auto& last = seen[id];
    if (now - last < 60000) return;
    last = now;
    auto upsert = database_.prepare(
        "INSERT INTO pos_terminals (id, name, last_seen_at) VALUES (:id, :name, :now) "
        "ON CONFLICT(id) DO UPDATE SET name = excluded.name, last_seen_at = excluded.last_seen_at");
    upsert.bind(":id", id).bind(":name", saleTerminalName()).bind(":now", now);
    upsert.exec();
}

void Context::loadPermissions(Session& session, const std::string& roleId) {
    session.permissions.clear();

    auto stmt = database_.prepare(
        "SELECT DISTINCT p.key FROM permissions p "
        "JOIN role_permissions rp ON rp.permission_id = p.id "
        "JOIN ("
        "  SELECT :role AS role_id "
        "  UNION "
        "  SELECT ur.role_id FROM user_roles ur WHERE ur.user_id = :userId"
        ") roles ON roles.role_id = rp.role_id");
    stmt.bind(":role", roleId).bind(":userId", session.userId);

    while (stmt.step()) session.permissions.insert(stmt.columnText(0));
}

void Context::enqueueSync(std::string_view entityType, std::string_view entityId,
                          std::string_view operation, Json payload) {
    auto stmt = database_.prepare(
        "INSERT INTO sync_outbox (id, entity_type, entity_id, operation, payload, created_at) "
        "VALUES (:id, :entityType, :entityId, :operation, :payload, :now)");
    stmt.bind(":id", crypto::uuid4())
        .bind(":entityType", std::string(entityType))
        .bind(":entityId", std::string(entityId))
        .bind(":operation", std::string(operation))
        .bind(":payload", serialize(payload))
        .bind(":now", nowMs());
    stmt.exec();
}

}  // namespace pos::handlers

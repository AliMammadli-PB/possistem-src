#pragma once

#include <array>
#include <string>
#include <string_view>

namespace pos::handlers::staff_audit {

inline constexpr std::array prefixes{
    "order.", "table.", "payment.", "sale.", "shift.", "cash.", "print.", "receipt.", "document."};
inline constexpr std::array actions{"database.localDelete", "data.resetOperations"};
inline constexpr std::array riskActions{
    "order.void", "order.void_item", "order.removeItem", "order.set_item_price", "order.discount",
    "order.toAccount", "payment.refund", "payment.reconcile", "payment.cancel", "payment.card_unknown",
    "payment.mixed_unsettled", "print.reprint", "print.cancel", "document.correct",
    "database.localDelete", "data.resetOperations"};

inline bool tracks(std::string_view action) {
    for (const auto prefix : prefixes) if (action.starts_with(prefix)) return true;
    for (const auto exact : actions) if (action == exact) return true;
    return false;
}

inline std::string filter(bool riskOnly) {
    if (riskOnly) {
        std::string sql = "a.action IN (";
        for (const auto action : riskActions) sql += std::string("'") + action + "',";
        sql.back() = ')';
        return sql + " OR (a.action = 'order.updateItemQuantity' AND CASE WHEN json_valid(a.data) "
                     "THEN COALESCE(json_extract(a.data, '$.from'),0) > COALESCE(json_extract(a.data, '$.to'),0) ELSE 0 END)"
                     " OR (a.action = 'shift.close' AND CASE WHEN json_valid(a.data) "
                     "THEN COALESCE(json_extract(a.data, '$.varianceMinor'),0) != 0 ELSE 0 END)"
                     " OR (a.action = 'cash.movement' AND CASE WHEN json_valid(a.data) "
                     "THEN json_extract(a.data, '$.kind') IN ('out','cash_out','withdraw','safe_drop') ELSE 0 END)";
    }
    std::string sql = "0";
    for (const auto prefix : prefixes) sql += std::string(" OR a.action LIKE '") + prefix + "%'";
    for (const auto action : actions) sql += std::string(" OR a.action = '") + action + "'";
    return sql;
}

}  // namespace pos::handlers::staff_audit

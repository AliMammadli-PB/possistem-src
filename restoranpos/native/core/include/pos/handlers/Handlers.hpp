#pragma once

#include "pos/handlers/Context.hpp"

namespace pos::db {
class Database;
}

namespace pos::ipc {
class StdioServer;
}

namespace pos::handlers {

/** Wires every request handler onto the server. */
/** Lets a LAN terminal's call run as its own staff member (see Request::scoped). */
void installRequestScope(const std::shared_ptr<Context>& ctx);

void registerAll(ipc::StdioServer& server, db::Database& database);

/**
 * Resolves payments left mid-flight by a crash or power loss.
 *
 * Anything still in waiting_for_terminal/processing past its deadline is
 * promoted to `unknown` - never auto-declined, because the card may well have
 * been charged. Runs before the UI opens.
 */
void sweepPendingPayments(ipc::StdioServer& server, db::Database& database);

// Per-domain registration, called by registerAll.
void registerAuth(const ContextPtr& ctx);
void registerCatalog(const ContextPtr& ctx);
void registerTables(const ContextPtr& ctx);
void registerOrders(const ContextPtr& ctx);
void registerQrOrders(const ContextPtr& ctx);
void registerKitchen(const ContextPtr& ctx);
void registerPayments(const ContextPtr& ctx);
void registerSunmi(const ContextPtr& ctx);
void registerPrinting(const ContextPtr& ctx);
/** Stock, recipes, suppliers and purchasing. */
void registerInventory(const ContextPtr& ctx);
/** Customers, house accounts, loyalty and table bookings. */
void registerGuests(const ContextPtr& ctx);
/** Kassalar: tills, treasury, bank, branches, transfers (CashAccountHandlers.cpp). */
void registerCashAccounts(const ContextPtr& ctx);
void registerBusiness(const ContextPtr& ctx);
void registerSales(const ContextPtr& ctx);
// Reverses the derived balances for a verified closed sale inside the caller's transaction.
Json eraseLocalClosedSaleRows(Context& ctx, const std::string& orderId, const std::string& tableId);
/** Alışlar (purchase orders, receiving, returns); registered by registerInventory. */
void registerPurchases(const ContextPtr& ctx);
/** Mallar, Kateqoriyalar, İnventarizasiya import, Qazanc; registered by registerInventory. */
void registerErp(const ContextPtr& ctx);
/** Replenishment, lots, locations and stock reports; registered by registerInventory. */
void registerStockControl(const ContextPtr& ctx);
/** Recomputes a purchase's stage, supplier charge and what is still due. */
void refreshPurchase(Context& ctx, const std::string& purchaseId);
/** Delivery tables whose bill is closed leave the floor plan (DeliveryHandlers). */
void sweepDeliveryTables(Context& ctx);
/** Deliveries, couriers, the staff rota and attendance. */
void registerDelivery(const ContextPtr& ctx);
/** Reports as CSV, which is what a spreadsheet opens. */
void registerExport(const ContextPtr& ctx);
void registerSystem(const ContextPtr& ctx);
void registerLocalDatabaseMaintenance(const ContextPtr& ctx);

/** Advances queued/retrying print jobs (TCP ESC/POS or virtual spool). */
int drainPrintQueue(Context& ctx);

}  // namespace pos::handlers

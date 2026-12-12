#!/usr/bin/env node
import fs from 'node:fs';

const file = new URL('../index-DAmHwBc4.js', import.meta.url);
const marker = '/* POS_STOCK_MOVEMENT_HISTORY */';
let bundle = fs.readFileSync(file, 'utf8');
if (bundle.includes(marker)) process.exit(0);

function replaceOnce(anchor, replacement) {
  if (bundle.split(anchor).length !== 2) throw new Error('Stock movement renderer anchor missing or repeated: ' + anchor.slice(0, 90));
  bundle = bundle.replace(anchor, () => replacement);
}

const component = String.raw`
${marker}
function PsStockMovements({ warehouseId }) {
  const h = psH;
  const range = usePsRange("all");
  const [search, setSearch] = reactExports.useState("");
  const [result, setResult] = reactExports.useState({ rows: [], next: null, loading: true, error: "" });
  const latest = reactExports.useRef(0);
  const load = reactExports.useCallback(async (cursor = null) => {
    const request = ++latest.current;
    setResult((previous) => ({ rows: cursor ? previous.rows : [], next: previous.next, loading: true, error: "" }));
    try {
      const period = range.period === "all" ? {} : { from: range.from, to: range.to };
      const response = await window.pos.inventory.movements({ warehouseId, ...period, search: search.trim(), limit: 100, ...cursor });
      if (request !== latest.current) return;
      if (!response.success) throw new Error(response.error?.message || psText("Anbar məlumatları alınmadı"));
      setResult((previous) => ({
        rows: cursor ? [...previous.rows, ...(response.data.movements ?? [])] : (response.data.movements ?? []),
        next: response.data.next ?? null, loading: false, error: ""
      }));
    } catch (error) {
      if (request === latest.current) setResult((previous) => ({ ...previous, loading: false, error: error?.message || psText("Bağlantı xətası") }));
    }
  }, [warehouseId, range.period, range.from, range.to, search]);
  const refresh = reactExports.useCallback(() => { void load(); }, [load]);
  reactExports.useEffect(() => { refresh(); return () => { ++latest.current; }; }, [refresh]);
  usePsCatalogRefresh(refresh);

  const names = {
    sale: psAdminText("Satış", "Satış", "Sale"), receipt: psAdminText("Mal qəbulu", "Mal kabulü", "Receipt"),
    transfer_in: psAdminText("Transfer girişi", "Transfer girişi", "Transfer in"),
    transfer_out: psAdminText("Transfer çıxışı", "Transfer çıkışı", "Transfer out"),
    adjustment: psAdminText("Düzəliş", "Düzeltme", "Adjustment"), waste: psAdminText("İtki", "Fire", "Waste"),
    refund: psAdminText("Qaytarma", "İade", "Refund"), production: psAdminText("İstehsal", "Üretim", "Production")
  };
  return h("section", { className: "space-y-3", "aria-label": psText("Hərəkətlər") },
    h("div", { className: "flex flex-wrap items-center gap-2" },
      h("button", { type: "button", "aria-pressed": range.period === "all", className: "ps-period-chip" + (range.period === "all" ? " is-on" : ""), onClick: () => range.setPeriod("all") }, psAdminText("Bütün tarixlər", "Tüm tarihler", "All dates")),
      ...psRangeBar(range),
      psSearchBox(search, setSearch, psAdminText("Məhsul, barkod və ya səbəb", "Ürün, barkod veya neden", "Product, barcode or reason")),
      jsxRuntimeExports.jsx(OpsButton, { tone: "quiet", disabled: result.loading, onClick: refresh, children: psText("Yenilə") })),
    result.error ? jsxRuntimeExports.jsx(PsOpsLoadState, { error: result.error, retry: () => void load(result.rows.length ? result.next : null) }) : null,
    result.loading && !result.rows.length ? h("p", { role: "status", className: "text-sm text-muted" }, psText("Yüklənir…")) : null,
    result.rows.length || (!result.loading && !result.error) ? jsxRuntimeExports.jsx(OpsTable, {
      head: [psText("Tarix"), psText("Məhsul"), psText("Anbar"), psText("Növ"), psText("Miqdar"), psText("Səbəb"), psAdminText("İstifadəçi", "Kullanıcı", "Operator")],
      empty: psAdminText("Bu seçim üzrə anbar hərəkəti yoxdur", "Bu seçimde stok hareketi yok", "No stock movements match these filters"),
      rows: result.rows.map((row) => [opsWhen(row.createdAt), row.ingredientName, row.warehouseName,
        names[row.kind] || row.kind, (row.qtyDeltaMilli > 0 ? "+" : "") + opsQty(row.qtyDeltaMilli) + (row.unit ? " " + row.unit : ""), row.reason || "—", row.actorName || "—"])
    }) : null,
    result.next && !result.error ? jsxRuntimeExports.jsx(OpsButton, { disabled: result.loading, onClick: () => void load(result.next), children: psAdminText("Daha köhnə hərəkətlər", "Daha eski hareketler", "Older movements") }) : null);
}

`;

replaceOnce('["levels", psText("Qalıqlar")], ["lots", psText("Partiyalar")]', '["levels", psText("Qalıqlar")], ["movements", psText("Hərəkətlər")], ["lots", psText("Partiyalar")]');
replaceOnce('function PsStockViews({ view, warehouseId, onChanged }) {', component + 'function PsStockViews({ view, warehouseId, onChanged }) {');
replaceOnce('  if (view === "lots") return jsxRuntimeExports.jsx(PsStockLots', '  if (view === "movements") return jsxRuntimeExports.jsx(PsStockMovements, { warehouseId }, "movements-" + warehouseId);\n  if (view === "lots") return jsxRuntimeExports.jsx(PsStockLots');
fs.writeFileSync(file, bundle);

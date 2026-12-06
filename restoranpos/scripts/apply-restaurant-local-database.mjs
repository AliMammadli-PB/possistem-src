#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function patch(relativePath, marker, apply) {
  const file = path.join(root, relativePath);
  const source = fs.readFileSync(file, 'utf8');
  if (!source.includes(marker)) fs.writeFileSync(file, apply(source));
}
function replaceOnce(source, target, replacement) {
  if (source.split(target).length !== 2) throw new Error('Local database panel: anchor must match once');
  return source.replace(target, replacement);
}

patch('index.js', '"database.localMaintenance":', (source) =>
  replaceOnce(source, 'Cn={', 'Cn={"database.localMaintenance":{auth:!0,perm:"database.maintainLocal",timeout:12e4,idempotent:!1},'));
patch('out/preload/index.js', '"possistemLocalDatabase"', (source) => source + `
if (typeof process !== "undefined" && process.versions?.electron) {
  electron.contextBridge.exposeInMainWorld("possistemLocalDatabase", {
    run: (payload) => call("database.localMaintenance", payload, { timeoutMs: 120000 })
  });
}
`);

const panel = String.raw`/* POS_LOCAL_DATABASE_MAINTENANCE */
const PS_LOCAL_DATABASE_NAMES = {
  orders: "Satış qaimələri", order_items: "Qaimə sətirləri", payments: "Ödənişlər",
  receipts: "Çeklər", report_snapshots: "Saxlanmış hesabatlar", x_reports: "X hesabatları", z_reports: "Z hesabatları",
  app_settings: "Kassa ayarları", users: "İstifadəçilər", roles: "Rollar",
  menu_items: "Menyu məhsulları", menu_categories: "Menyu kateqoriyaları", customers: "Müştərilər və partnyorlar",
  stock_levels: "Anbar qalıqları", stock_movements: "Anbar hərəkətləri", audit_logs: "Texniki audit"
};
function psLocalTableName(name) {
  return PS_LOCAL_DATABASE_NAMES[name] || name;
}
function psLocalRowLabel(row) {
  return row.order_number || row.number || row.full_name || row.name_az || row.name ||
    row.label || row.title || row.key || row.id || "#" + row.rowId;
}
function PsLocalDatabasePanel() {
  const h = psH;
  const [tables, setTables] = reactExports.useState([]);
  const [filters, setFilters] = reactExports.useState({ table: "orders", search: "", start: "", end: "" });
  const [query, setQuery] = reactExports.useState(filters);
  const [offset, setOffset] = reactExports.useState(0);
  const [page, setPage] = reactExports.useState(null);
  const [selected, setSelected] = reactExports.useState([]);
  const [review, setReview] = reactExports.useState(null);
  const [confirmation, setConfirmation] = reactExports.useState("");
  const [version, setVersion] = reactExports.useState(0);
  const [busy, setBusy] = reactExports.useState(false);
  const [error, setError] = reactExports.useState("");
  const run = (payload) => window.possistemLocalDatabase.run(payload);

  reactExports.useEffect(() => {
    let live = true;
    void run({ action: "tables" }).then((response) => {
      if (!live) return;
      if (response.success) setTables(response.data.tables);
      else setError(response.error.message);
    });
    return () => { live = false; };
  }, []);
  reactExports.useEffect(() => {
    let live = true;
    setPage(null);
    setError("");
    const from = query.start ? new Date(query.start + "T00:00:00").getTime() : 0;
    const end = query.end ? new Date(query.end + "T00:00:00") : null;
    if (end) end.setDate(end.getDate() + 1);
    void run({ action: "rows", table: query.table, search: query.search, offset, from, to: end ? end.getTime() : 0 }).then((response) => {
      if (!live) return;
      if (response.success) setPage(response.data);
      else setError(response.error.message);
    });
    return () => { live = false; };
  }, [query, offset, version]);

  const isSelected = (table, rowId) => selected.some((row) => row.table === table && row.rowId === rowId);
  const choose = (row) => {
    const ref = { table: query.table, rowId: row.rowId, label: psLocalRowLabel(row) };
    if (isSelected(ref.table, ref.rowId)) {
      setSelected(selected.filter((item) => item.table !== ref.table || item.rowId !== ref.rowId));
    } else if (selected.length < 200) {
      setSelected([...selected, ref]);
    }
  };
  const perform = async (action) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const payload = action === "preview"
        ? { action, selected: selected.map(({ table, rowId }) => ({ table, rowId })) }
        : { action, token: review.token, confirmation };
      const result = await run(payload);
      if (!result.success) {
        setError(result.error.message);
        return;
      }
      if (action === "preview") {
        setReview(result.data);
        setConfirmation("");
      } else {
        toast(result.data.removed + " sətir yerli bazadan silindi", "success");
        setReview(null);
        setSelected([]);
        setVersion(version + 1);
      }
    } finally { setBusy(false); }
  };

  const control = "w-full rounded-lg border border-hairline bg-elevated px-3 py-2 text-sm text-cream";
  const field = (label, child) => h("label", { className: "grid gap-1 text-sm" }, label, child);
  const button = (label, props) => jsxRuntimeExports.jsx(OpsButton, { ...props, children: label });
  const change = (key) => (event) => setFilters({ ...filters, [key]: event.target.value });
  const affected = review && Object.entries(review.deleted).map(([table, count]) =>
    h("li", { key: table }, psLocalTableName(table) + " — " + count));
  const updated = review && Object.entries(review.updated).map(([table, count]) =>
    h("li", { key: table }, psLocalTableName(table) + " — " + count + " bağlı sətir yenilənəcək"));

  return h("div", { className: "space-y-4" },
    h("form", { className: "grid gap-3 md:grid-cols-3", onSubmit: (event) => {
      event.preventDefault();
      setOffset(0);
      setQuery({ ...filters });
    } },
      field("Yerli cədvəl", h("select", { className: control, value: filters.table, onChange: (event) => {
        const next = { ...filters, table: event.target.value, search: "", start: "", end: "" };
        setFilters(next);
        setOffset(0);
        setQuery(next);
      } }, tables.map(({ name }) => h("option", { key: name, value: name },
        psLocalTableName(name) + (PS_LOCAL_DATABASE_NAMES[name] ? " (" + name + ")" : ""))))),
      field("Axtarış", h("input", { className: control, value: filters.search, onChange: change("search"), maxLength: 120 })),
      page?.dateFilter ? field("Başlanğıc tarix", h("input", { className: control, type: "date", value: filters.start, onChange: change("start") })) : null,
      page?.dateFilter ? field("Son tarix", h("input", { className: control, type: "date", value: filters.end, onChange: change("end") })) : null,
      h("div", { className: "self-end" }, h("button", { type: "submit", className: "btn primary", disabled: busy }, "Axtar"))),
    error && !review ? h("p", { role: "alert", className: "text-sm text-danger" }, error) : null,
    page?.canDelete === false ? h("p", { className: "text-sm text-muted" }, "Bu qeydlər öz bölməsindən idarə olunur.") : null,
    page ? jsxRuntimeExports.jsx(OpsTable, {
      head: ["Seç", "Qeyd", "Məbləğ", "Sətir №", "Tarix"],
      empty: "Bu axtarış üzrə qeyd yoxdur",
      rows: page.rows.map((row) => [
        h("input", { type: "checkbox", checked: isSelected(query.table, row.rowId),
          disabled: busy || page.canDelete === false || (selected.length >= 200 && !isSelected(query.table, row.rowId)),
          "aria-label": "Seç " + psLocalRowLabel(row), onChange: () => choose(row) }),
        h("span", { title: [row.id, row.order_id].filter(Boolean).join(" · ") }, psLocalRowLabel(row), row.status ? " · " + row.status : ""),
        row.total_minor != null || row.amount_minor != null ? formatMoney(Number(row.total_minor ?? row.amount_minor)) : "—",
        row.rowId,
        row.closed_at || row.doc_at || row.created_at ? opsWhen(Number(row.closed_at || row.doc_at || row.created_at)) : "—"
      ])
    }) : null,
    h("div", { className: "flex flex-wrap items-center gap-2" },
      button("Əvvəlki", { disabled: busy || offset === 0, onClick: () => setOffset(offset - 50) }),
      button("Sonrakı", { disabled: busy || !page?.hasMore, onClick: () => setOffset(offset + 50) }),
      h("span", { className: "text-sm text-muted" }, selected.length + " sətir seçilib"),
      button("Seçimi təmizlə", { disabled: busy || !selected.length, onClick: () => setSelected([]) }),
      button("Silməyə bax", { tone: "danger", disabled: busy || !selected.length, onClick: () => void perform("preview") })),
    review ? jsxRuntimeExports.jsx(PsAdminDialog, { title: "Yerli bazadan həmişəlik sil", busy,
      onClose: () => { setReview(null); setError(""); },
      children: h("div", { className: "space-y-3" },
        h("p", null, selected.length + " seçilmiş qeyd"),
        h("ul", { className: "max-h-28 overflow-auto text-sm" },
          (review.selected || selected).map(({ table, rowId, label }) =>
            h("li", { key: JSON.stringify([table, rowId]) }, psLocalTableName(table) + " · " + (label || "#" + rowId)))),
        h("ul", { className: "max-h-36 overflow-auto text-sm" }, affected, updated),
        review.blockers.length ? h("div", { className: "space-y-2", role: "alert" },
          h("p", null, "Silmək üçün aşağıdakı bağlı qeydləri də seçin."),
          h("ul", { className: "max-h-36 overflow-auto text-sm" }, review.blockers.map(({ table, rowId, parent }, index) =>
            h("li", { key: index }, psLocalTableName(table) + " #" + rowId + " → " + psLocalTableName(parent)))),
          button("Bağlı qeydləri seçimə əlavə et", { disabled: busy, onClick: () => {
            const rows = [...selected];
            for (const { table, rowId } of review.blockers) {
              if (rowId && rows.length < 200 && !rows.some((row) => row.table === table && row.rowId === rowId)) {
                rows.push({ table, rowId, label: "#" + rowId });
              }
            }
            setSelected(rows);
            setReview(null);
          } })) : null,
        error ? h("p", { role: "alert", className: "text-sm text-danger" }, error) : null,
        review.token ? h("div", { className: "space-y-2" },
          field("Daimi silməni təsdiqləmək üçün SİL yazın", h("input", {
            className: control, value: confirmation, onChange: (event) => setConfirmation(event.target.value.trim().toLocaleUpperCase("az")),
            autoComplete: "off"
          })),
          button("Həmişəlik sil", { tone: "danger", disabled: busy || confirmation !== "SİL", onClick: () => void perform("delete") })) : null)
    }) : null);
}
`;

patch('index-DAmHwBc4.js', '/* POS_LOCAL_DATABASE_MAINTENANCE */', (source) => {
  const settings = 'function settingsSections(t) {\n  return [';
  let output = replaceOnce(source, settings, 'function settingsSections(t) {\n' +
    '  const canManageLocalDatabase = Boolean(window.possistemLocalDatabase) && useAuthStore.getState().hasPermission("database.maintainLocal");\n  return [\n' +
    '    ...(canManageLocalDatabase ? [{ id: "local-database", label: "Yerli baza", hint: "Qeydləri seç və sil", icon: HardDrive, tone: "red" }] : []),');
  output = replaceOnce(output, 'function PsManagementSettingsContent() {\n  const { t, lang, setLang } = useI18n();',
    panel + 'function PsManagementSettingsContent() {\n  const { t, lang, setLang } = useI18n();\n' +
    '  const canManageLocalDatabase = useAuthStore((state) => Boolean(window.possistemLocalDatabase) && state.hasPermission("database.maintainLocal"));');
  const danger = '      hasPermission("system.reset") || hasPermission("settings.manage") ? /* @__PURE__ */ jsxRuntimeExports.jsxs(SettingsAccordion, { id: "danger",';
  output = replaceOnce(output, danger, '      canManageLocalDatabase ? jsxRuntimeExports.jsx(SettingsAccordion, { id: "local-database", title: "Yerli baza", hint: "Qeydləri seç və sil", danger: true, children: jsxRuntimeExports.jsx(PsLocalDatabasePanel, {}) }) : null,\n' + danger);
  return replaceOnce(output, 'function _psPermGroupAz(group) {',
    'Object.assign(_PS_PERM_AZ, { "database.maintainLocal": ["Yerli bazadan daimi silmək", "Yerli baza cədvəllərindən seçilmiş qeydləri həmişəlik silmək"] });\n_PS_PERM_GROUP_AZ.database = "Yerli baza";\nfunction _psPermGroupAz(group) {');
});

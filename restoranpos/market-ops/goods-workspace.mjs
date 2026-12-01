/** Recompose the Market goods screen around its existing search, list and actions. */
export function patchMarketGoodsWorkspace(source) {
  const start = source.indexOf('function OpsGoods() {');
  const end = source.indexOf('// -------------------------------------------------------------- stocktake', start);
  if (start < 0 || end <= start) throw new Error('Market goods workspace missing');
  let goods = source.slice(start, end);

  const layout = goods.indexOf('  return h("div", { className: "space-y-4" },\n    h("div", { className: "ps-stock-metrics" },');
  const summaryStart = goods.indexOf('    h("div", { className: "ps-stock-metrics" },', layout);
  const controls = goods.indexOf('    h("div", { className: "flex flex-wrap items-center gap-2" },\n      psSearchBox(', summaryStart);
  const actions = goods.indexOf('    h("div", { className: "flex flex-wrap items-center gap-2" },\n      jsxRuntimeExports.jsx(OpsButton', controls);
  const list = goods.indexOf('    goodsTable,\n    pager,', actions);
  const dialog = goods.indexOf('    form ? jsxRuntimeExports.jsx(PsGoodDialog', list);
  if ([layout, summaryStart, controls, actions, list, dialog].some(index => index < 0)) {
    throw new Error('Market goods search, totals or actions missing');
  }
  const summary = goods.slice(summaryStart, controls).trim().replace(/,$/, '');
  const filters = goods.slice(controls, actions)
    .replace('className: "flex flex-wrap items-center gap-2"', 'className: "mp-goods-filters"')
    .replace('      psSearchBox(query, setQuery, "Axtar: barkod / ad / qiymət / PLU"),\n','')
    .trim().replace(/,$/, '');
  const actionRows = goods.slice(actions, list).trim();
  const actionEnd = actionRows.indexOf('\n');
  const firstActionEnd = actionRows.indexOf('\n', actionEnd + 1);
  const create = actionRows.slice(actionEnd + 1, firstActionEnd).trim().replace(/,$/, '');
  const more = actionRows.slice(firstActionEnd + 1).replace(/\),\s*$/, '');
  if (!create.includes('setForm(psGoodForm') || !more.includes('exportExcel')) throw Error('Market goods command row changed');

  goods = goods.slice(0, layout) + `  return h("div", {
    className: "mp-goods-workspace", "data-financial": showFinancial ? "yes" : "no"
  },
    h("div", { className: "mp-goods-controls" },
      h("div", { className: "mp-goods-command" },
        psSearchBox(query, setQuery, psMarketWords("Ad, barkod və ya PLU", "Название, штрихкод или PLU", "Name, barcode or PLU")),
        ${create},
        h("details", { className: "mp-goods-menu" },
          h("summary", null, psMarketWords("Fayl və tərəzi", "Файл и весы", "Files and scale")),
          h("div", null, ${more},
            jsxRuntimeExports.jsx(OpsButton, { tone:"quiet", onClick:()=>void reload(), children:psMarketWords("Yenilə","Обновить","Refresh") })))),
      ${filters}),
    h("section", { className: "mp-goods-list" },
      h("header", { className: "mp-goods-list-head" }, h("h2", null, psMarketWords("Məhsul siyahısı","Товары","Product list")),
        h("span", null, String(t.count ?? goods.length))),
      goods.length ? goodsTable : h("div", { className: "mp-goods-empty", role: "status" },
        h("span", { className: "mp-goods-empty-photo", "aria-hidden": "true" }),
        h("p", null, (needle || categoryId || objectId || warehouseId)
          ? psMarketWords("Məhsul tapılmadı","Товар не найден","No products found")
          : psMarketWords("Hələ məhsul əlavə edilməyib","Товары ещё не добавлены","No products yet"))),
      pager),
    goods.length > 0 && h("details", { className: "mp-goods-summary" },
      h("summary", null, psMarketWords("Dəyər və marja","Стоимость и маржа","Value and margin")),
      ${summary},
      h("label", { className: "mp-goods-financial" },
        h("input", { type: "checkbox", checked: showFinancial, onChange: event => setShowFinancial(event.target.checked) }),
        psMarketWords("Maliyyə sütunlarını göstər","Показать финансовые столбцы","Show financial columns"))),
` + goods.slice(dialog);
  const refresh = '  usePsCatalogRefresh(reload);';
  if (!goods.includes(refresh)) throw new Error('Market goods refresh hook missing');
  goods = goods.replace('  const seq = reactExports.useRef(0);', '  const seq = reactExports.useRef(0);\n  const lastGoodsRequest = reactExports.useRef(0);')
    .replace('    const n = ++seq.current;', '    lastGoodsRequest.current = Date.now();\n    const n = ++seq.current;')
    .replace(refresh, `  const [showFinancial, setShowFinancial] = reactExports.useState(false);
  reactExports.useEffect(() => {
    const changed = () => void reload();
    const focused = () => { if (Date.now() - lastGoodsRequest.current >= 30000) changed(); };
    window.addEventListener("possistem-catalog-changed", changed);
    window.addEventListener("focus", focused);
    return () => {
      window.removeEventListener("possistem-catalog-changed", changed);
      window.removeEventListener("focus", focused);
    };
  }, [reload]);`);
  return source.slice(0, start) + goods + source.slice(end);
}

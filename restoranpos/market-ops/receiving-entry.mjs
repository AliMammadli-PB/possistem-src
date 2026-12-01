// Route directly to the existing purchase form for users entitled to receive.
export function patchReceivingEntry(source) {
  const receiptStart = source.indexOf('function OpsPurchases()');
  const receiptEnd = source.indexOf('\nfunction ', receiptStart + 1);
  const receiptBody = source.slice(receiptStart, receiptEnd);
  const receiptAnchor = '  const [busy, run] = useOpsAction(reload);';
  if (receiptStart < 0 || !receiptBody.includes(receiptAnchor)) throw new Error('Market receipt entry missing');
  const openReceipt = `
    const receiptRequested = reactExports.useRef(new URLSearchParams(location.search).get("receive") === "1");
    reactExports.useEffect(() => {
      if (!receiptRequested.current || !data || !canManage || !hasPermission("suppliers.receive") || !window.__psMarketRights?.canDocsCreate) return;
      receiptRequested.current = false;
      setInvoice({ supplierId: "", newSupplier: "", warehouseId: data.homeWarehouse || "", lines: [{ ingredientId: "", qty: "", price: "" }], paid: "", accountId: undefined, note: "" });
    }, [data, canManage, hasPermission]);
  `;
  return source.slice(0, receiptStart) + receiptBody.replace(receiptAnchor, receiptAnchor + openReceipt) + source.slice(receiptEnd);
}

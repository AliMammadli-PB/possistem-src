function PsReportsWorkspace({ businessDate, revision, controls }) {
  const { lang, t } = useI18n();
  const say = (az, tr, en) => lang === "en" ? en : lang === "tr" ? tr : az;
  const canPrint = useAuthStore((state) => state.hasPermission("receipt.print"));
  const today = toDateInput(new Date());
  const [draft, setDraft] = reactExports.useState(() => ({ from: today, through: today }));
  const [range, setRange] = reactExports.useState(draft);
  const [reload, setReload] = reactExports.useState(0);
  const [data, setData] = reactExports.useState(null);
  const [error, setError] = reactExports.useState("");
  const [status, setStatus] = reactExports.useState("");
  const [kind, setKind] = reactExports.useState("");
  const [busy, setBusy] = reactExports.useState(false);
  const [detail, setDetail] = reactExports.useState(null);
  const modal = reactExports.useRef(null);
  const activeRange = draft.from === range.from && draft.through === range.through;

  reactExports.useEffect(() => {
    let current = true;
    setData(null);
    setError("");
    const get = async () => {
      try {
        const [sales, history] = await Promise.all([
          window.pos.reports.period({ from: dayRange(range.from).from, to: dayRange(range.through).to }),
          window.pos.reports.list(range)
        ]);
        if (!sales.success || !history.success) throw new Error(sales.error?.message || history.error?.message);
        if (current) setData({ sales: sales.data, items: history.data.snapshots, truncated: history.data.truncated });
      } catch (failure) {
        if (current) setError(failure.message);
      }
    };
    void get();
    return () => { current = false; };
  }, [range, revision, reload]);

  reactExports.useEffect(() => {
    if (detail && !modal.current?.open) modal.current?.showModal();
    else if (!detail) modal.current?.close();
  }, [detail]);

  function applyRange(event) {
    event.preventDefault();
    if (!draft.from || !draft.through || draft.from > draft.through) {
      setStatus(say("Tarix aralığını yoxlayın.", "Tarih aralığını kontrol edin.", "Check the date range."));
      return;
    }
    setStatus("");
    setRange({ ...draft });
  }
  function preset(month) {
    const now = new Date();
    const next = month
      ? { from: toDateInput(new Date(now.getFullYear(), now.getMonth(), 1)), through: toDateInput(new Date(now.getFullYear(), now.getMonth() + 1, 0)) }
      : { from: today, through: today };
    setDraft(next);
    setRange(next);
    setStatus("");
  }
  async function printPeriod() {
    setBusy(true);
    try {
      const response = await window.pos.print.enqueue(
        { kind: "period_report", from: dayRange(range.from).from, to: dayRange(range.through).to },
        { idempotencyKey: newIdempotencyKey() }
      );
      if (!response.success) throw new Error(response.error?.message);
      setStatus(t.reportsAdmin.periodQueued);
    } catch (failure) {
      setStatus(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function showRecord(row) {
    setStatus("");
    try {
      const result = await window.pos.reports.getSnapshot(row.id);
      if (!result.success) throw new Error(result.error?.message);
      setDetail({ row, report: JSON.parse(result.data.canonicalJson) });
    } catch (failure) {
      setStatus(failure.message);
    }
  }

  const sales = data?.sales?.sales ?? {};
  const visible = (data?.items ?? []).filter((item) => !kind || item.kind === kind);
  const amounts = new Intl.NumberFormat(say("az-AZ", "tr-TR", "en-GB"), {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  });
  const money = (minor) => amounts.formatToParts((minor ?? 0) / 100).map(({ type, value }) => {
    if (type === "decimal" && lang !== "en") return ",";
    if (type === "group" && lang === "az") return "\u00a0";
    return value;
  }).join("") + " ₼";
  const payType = (method) => ({ cash: t.reportsAdmin.cash, card: t.reportsAdmin.card,
    account: say("Nisyə", "Veresiye", "On account"), qr: "QR",
    transfer: say("Köçürmə", "Havale", "Transfer") })[method] ?? say("Digər", "Diğer", "Other");
  const reportLabel = (row) => `${row.kind.toUpperCase()}${row.sequenceNo ? " №" + row.sequenceNo : ""}`;
  const shortDate = (value) => value ? value.split("-").reverse().join(".") : "—";
  const actions = [
    [t.reportsAdmin.totalSales, sales.grossMinor],
    [say("Qaytarma", "İade", "Refunds"), sales.refundMinor],
    [say("Orta çek", "Ortalama fiş", "Average receipt"), data?.sales?.orders?.averageMinor]
  ];
  const cancel = () => setDetail(null);

  return <div className="ps-reports">
    <form className="ps-reports-filter" onSubmit={applyRange}>
      <label>{say("Başlanğıc tarixi", "Başlangıç tarihi", "Start date")}
        <input type="date" value={draft.from} max={draft.through || undefined} required onChange={(event) => setDraft({ ...draft, from: event.target.value })} />
      </label>
      <label>{say("Son tarix", "Bitiş tarihi", "End date")}
        <input type="date" value={draft.through} min={draft.from || undefined} required onChange={(event) => setDraft({ ...draft, through: event.target.value })} />
      </label>
      <button className="ps-reports-primary" type="submit">{say("Göstər", "Göster", "Apply")}</button>
      <div className="ps-reports-presets">
        <button type="button" onClick={() => preset(false)}>{say("Bu gün", "Bugün", "Today")}</button>
        <button type="button" onClick={() => preset(true)}>{say("Bu ay", "Bu ay", "This month")}</button>
      </div>
    </form>

    {error ? <p role="alert" className="ps-reports-message">{error} <button type="button" onClick={() => setReload((value) => value + 1)}>{say("Yenidən yoxla", "Tekrar dene", "Retry")}</button></p>
      : !data ? <p role="status">{t.common.loading}</p>
      : <section className="ps-reports-summary" aria-label={say("Satış yekunu", "Satış özeti", "Sales summary")}>
          <div className="ps-reports-net">
            <span>{say("Xalis satış", "Net satış", "Net sales")}</span>
            <strong>{money(sales.netMinor)}</strong>
            <small>{data.sales.orders?.count ?? 0} {say("ödənişli sifariş", "ödenen sipariş", "paid orders")}</small>
          </div>
          <dl className="ps-reports-metrics">{actions.map(([label, minor]) =>
            <div key={label}><dt>{label}</dt><dd>{money(minor)}</dd></div>)}</dl>
          <div className="ps-reports-methods">
            <h2>{say("Ödəniş növləri", "Ödeme türleri", "Payment methods")}</h2>
            {sales.byMethod?.length ? <dl>{sales.byMethod.map((row) =>
              <div key={row.method}><dt>{payType(row.method)}</dt><dd>{money(row.totalMinor)}</dd></div>)}</dl>
              : <p>{say("Seçilmiş aralıqda ödəniş yoxdur.", "Seçili aralıkta ödeme yok.", "No payments in the selected range.")}</p>}
          </div>
        </section>}

    <section className="ps-reports-archive">
      <div className="ps-reports-section-heading">
        <div><h2>{say("Hesabat tarixçəsi", "Rapor geçmişi", "Report history")}</h2>
          <p>{shortDate(range.from)} – {shortDate(range.through)}</p></div>
        <div className="ps-reports-select">
          <select aria-label={say("Hesabat növü", "Rapor türü", "Report type")} value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="">{say("Bütün hesabatlar", "Tüm raporlar", "All reports")}</option><option value="x">X</option><option value="z">Z</option>
          </select>
          {canPrint && <button type="button" disabled={!activeRange || busy || !data} onClick={printPeriod}>
            {say("Aralıq hesabatını çap et", "Aralık raporunu yazdır", "Print period report")}
          </button>}

        </div>
      </div>
      {status && <p role="status" className="ps-reports-message">{status}</p>}
      {visible.length > 0 ? <div className="ps-reports-scroll"><table>
        <thead><tr><th>{t.reportsAdmin.title}</th><th>{t.reportsAdmin.day}</th><th>{t.reportsAdmin.time}</th><th>{say("Aç", "Aç", "Open")}</th></tr></thead>
        <tbody>{visible.map((row) => <tr key={row.id}><th scope="row">{reportLabel(row)}</th>
          <td>{shortDate(row.businessDate)}</td><td>{new Date(row.createdAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</td>
          <td><button type="button" onClick={() => showRecord(row)}>{say("Bax", "Görüntüle", "View")}</button></td></tr>)}</tbody>
      </table></div> : data && <p className="ps-reports-empty">{say("Bu aralıqda saxlanmış X/Z hesabatı yoxdur.", "Bu aralıkta kayıtlı X/Z raporu yok.", "No saved X/Z reports in this range.")}</p>}
      {data?.truncated && <p className="ps-reports-empty">{say("Son 100 hesabat göstərilir. Qalanları görmək üçün aralığı daraldın.", "Son 100 rapor gösteriliyor. Diğerleri için aralığı daraltın.", "Showing the latest 100 reports. Narrow the date range to see older reports.")}</p>}
    </section>

    <section className="ps-reports-operations">
      <div><h2>{say("Kassa günü", "Kasa günü", "Business day")}</h2>
        <p>{businessDate ? shortDate(businessDate) + " · " + say("Açıqdır", "Açık", "Open") : t.reportsAdmin.noBusinessDay}</p></div>
      <div>{controls}</div>
    </section>

    <dialog className="ps-reports-dialog" ref={modal} aria-labelledby="ps-report-dialog-title" onCancel={(event) => { event.preventDefault(); cancel(); }}>
      {detail && <>
        <h2 id="ps-report-dialog-title">{reportLabel(detail.row)}</h2><p>{shortDate(detail.row.businessDate)}</p>
        <dl><div><dt>{t.reportsAdmin.totalSales}</dt><dd>{money(detail.report.sales?.grossMinor)}</dd></div>
          <div><dt>{say("Xalis satış", "Net satış", "Net sales")}</dt><dd>{money(detail.report.sales?.netMinor)}</dd></div>
          {detail.report.sales?.byMethod?.map((row) => <div key={row.method}><dt>{payType(row.method)}</dt><dd>{money(row.totalMinor)}</dd></div>)}
        </dl>
        <button type="button" onClick={cancel}>{t.reportsAdmin.closePreview}</button>
      </>}
    </dialog>
  </div>;
}

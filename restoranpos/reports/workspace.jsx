function PsReportsWorkspace({ businessDate, revision, controls }) {
  const { lang, t } = useI18n();
  const say = (az, tr, en) => lang === "en" ? en : lang === "tr" ? tr : az;
  const canDeleteDemo = useAuthStore((state) => state.hasPermission("reports.z"));
  const canDeleteLocal = useAuthStore((state) => state.hasPermission("database.maintainLocal"));
  const canPrint = useAuthStore((state) => state.hasPermission("receipt.print"));
  const demo = window.possistemDemoReportMaintenance;
  const removal = demo && canDeleteDemo ? demo : canDeleteLocal ? window.possistemLocalDatabase : null;
  const today = toDateInput(new Date());
  const [draft, setDraft] = reactExports.useState(() => ({ from: today, through: today }));
  const [range, setRange] = reactExports.useState(draft);
  const [reload, setReload] = reactExports.useState(0);
  const [data, setData] = reactExports.useState(null);
  const [error, setError] = reactExports.useState("");
  const [status, setStatus] = reactExports.useState("");
  const [kind, setKind] = reactExports.useState("");
  const [preview, setPreview] = reactExports.useState(null);
  const [busy, setBusy] = reactExports.useState(false);
  const [confirmation, setConfirmation] = reactExports.useState("");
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
    if ((preview || detail) && !modal.current?.open) modal.current?.showModal();
    else if (!preview && !detail) modal.current?.close();
  }, [preview, detail]);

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
  async function removeReports() {
    if (!removal || busy) return;
    const deleting = Boolean(preview);
    setBusy(true);
    setStatus("");
    try {
      const result = await removal.run(deleting
        ? { action: "delete", token: preview.token, confirmation }
        : { action: "previewReports", ...range, kind });
      if (!result.success) throw new Error(result.error?.message);
      if (deleting) {
        setPreview(null);
        setReload((value) => value + 1);
        setStatus(result.data.spoolCleared === false
          ? say("Hesabatlar silindi. Çap faylını yoxlayın.", "Raporlar silindi. Yazdırma dosyasını kontrol edin.", "Reports deleted. Check the print file.")
          : say("Seçilmiş hesabatlar yerli bazadan silindi.", "Seçili raporlar yerel veritabanından silindi.", "Selected reports deleted from the local database."));
      } else if (result.data.token) {
        setConfirmation("");
        setPreview(result.data);
      } else {
        setStatus(result.data.blockers?.length
          ? say("Bağlı qeydlər silməyə mane olur.", "Bağlı kayıtlar silmeyi engelliyor.", "Linked records prevent deletion.")
          : say("Bu aralıqda silinəcək hesabat yoxdur.", "Bu aralıkta silinecek rapor yok.", "There are no reports to delete in this range."));
      }
    } catch (failure) {
      setPreview(null);
      setStatus(failure.message);
    } finally {
      setBusy(false);
    }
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
  const previewLabels = {
    x_reports: say("X hesabatları", "X raporları", "X reports"),
    z_reports: say("Z hesabatları", "Z raporları", "Z reports"),
    receipts: say("Hesabat çekləri", "Rapor fişleri", "Report print copies"),
    print_jobs: say("Çap qeydləri", "Yazdırma kayıtları", "Print records")
  };
  const cancel = () => { if (!busy) { setPreview(null); setDetail(null); } };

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
          {removal && <button className="ps-reports-danger" type="button" disabled={!activeRange || busy || !data} onClick={removeReports}>
            {say("Aralıqdakı hesabatları sil", "Aralıktaki raporları sil", "Delete reports in range")}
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
      {preview && <>
        <h2 id="ps-report-dialog-title">{say("Hesabatları sil", "Raporları sil", "Delete reports")}</h2>
        <p>{shortDate(range.from)} – {shortDate(range.through)}{kind && " · " + kind.toUpperCase()}</p>
        <dl>{Object.entries(previewLabels).filter(([key]) => preview.deleted?.[key]).map(([key, label]) =>
          <div key={key}><dt>{label}</dt><dd>{preview.deleted[key]}</dd></div>)}</dl>
        <p>{say("Satışlar və ödənişlər saxlanır. Davam etmək üçün SİL yazın.", "Satışlar ve ödemeler saklanır. Devam etmek için SİL yazın.", "Sales and payments are kept. Enter SİL to continue.")}</p>
        <form onSubmit={(event) => { event.preventDefault(); if (confirmation === "SİL") void removeReports(); }}>
          <label>{say("Təsdiq", "Onay", "Confirmation")}<input autoFocus value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
          <div className="ps-reports-dialog-actions">
            <button type="button" onClick={cancel} disabled={busy}>{t.order.cancel}</button>
            <button type="submit" className="ps-reports-danger" disabled={confirmation !== "SİL" || busy}>{say("Hesabatları sil", "Raporları sil", "Delete reports")}</button>
          </div>
        </form>
      </>}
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

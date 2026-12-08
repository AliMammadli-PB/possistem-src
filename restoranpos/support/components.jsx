function PsAssistantReplyBody({ body, animate, onProgress, showFullLabel }) {
 const text = String(body || '');
 const timeline = reactExports.useMemo(() => PsStockAssistant.makeReplyTimeline(text), [text]);
 const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const [visible,setVisible] = reactExports.useState(0);
 const [skipped,setSkipped] = reactExports.useState(false);
 const replyText=reactExports.useRef(null);
 const typing = animate && !reduced && !skipped && visible < timeline.segments.length;
 reactExports.useEffect(() => {
  if (!animate || reduced || skipped) return;
  let frame, previous = 0;
  const start = performance.now();
  const tick = now => {
   const length = timeline.at(now - start);
   if (length !== previous) { previous = length; setVisible(length); }
   if (length < timeline.segments.length) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
 }, [animate, timeline, reduced, skipped]);
 reactExports.useLayoutEffect(() => { if (animate) onProgress?.(); }, [animate, onProgress, visible, skipped]);
 return <div className="ps-support-reply-content">
  <p ref={replyText} tabIndex={-1}>{typing
   ? <span aria-hidden="true">{timeline.segments.slice(0,visible).join('')}<i className="ps-support-caret"/></span>
   : text}</p>
  {typing&&timeline.segments.length>=40&&<button type="button" className="ps-support-reveal" onClick={()=>{setSkipped(true);replyText.current?.focus({preventScroll:true});}}>{showFullLabel}</button>}
 </div>;
}

function SupportPage(){
 const {lang='az'}=useI18n(),t=(az,tr,en)=>lang==='tr'?tr:lang==='en'?en:az;
 const [mode,setMode]=reactExports.useState('assistant'),[messages,setMessages]=reactExports.useState([]),[local,setLocal]=reactExports.useState([]),[draft,setDraft]=reactExports.useState(''),[busy,setBusy]=reactExports.useState(false),[thinking,setThinking]=reactExports.useState(false),[error,setError]=reactExports.useState('');
 const [failedInput,setFailedInput]=reactExports.useState(''),[online,setOnline]=reactExports.useState(navigator.onLine!==false);
 reactExports.useEffect(()=>{const on=()=>setOnline(true),off=()=>setOnline(false);window.addEventListener('online',on);window.addEventListener('offline',off);return()=>{window.removeEventListener('online',on);window.removeEventListener('offline',off);};},[]);
 // Assistant PDFs live in Sənədlər\Possistem\Köməkçi; the main process opens only files from there.
 const openFile=async(file,action)=>{const r=await window.pos?.files?.assistantOpen?.(file.path,action);if(!r)setError(t('Faylı açmaq üçün Restoran POS-u yeniləyin.','Dosyayı açmak için güncelleyin.','Update Restaurant POS to open the file.'));else if(!r.success)setError(r.error?.message||t('Fayl açılmadı.','Dosya açılamadı.','The file could not be opened.'));};
 const [copied,setCopied]=reactExports.useState(''),[copying,setCopying]=reactExports.useState(false),copyTimer=reactExports.useRef(null),copyLock=reactExports.useRef(false);
 const session=useAuthStore(s=>s.session),owner=session?.userId,has=useAuthStore(s=>s.hasPermission)||(()=>false),rights=['inventory.view','inventory.manage','inventory.adjust','catalog.manage','reports.view','cash.accounts','order.view','recipes.manage','tables.layout','receipt.print','printer.manage','reports.x','suppliers.view','delivery.view','suppliers.manage','suppliers.receive','reports.z'].map(key=>has(key)).join(',');
 const demoReports=Boolean(window.possistemDemoReportMaintenance);
 const canDeleteReports=demoReports?has('reports.z'):has('database.maintainLocal');
 const [pickDates,setPickDates]=reactExports.useState(null);
 const [accessBusy,setAccessBusy]=reactExports.useState(false),[accessUntil,setAccessUntil]=reactExports.useState(0);
 const [reportOffer,setReportOffer]=reactExports.useState(null),[animatedId,setAnimatedId]=reactExports.useState(null);
 const accessOn=accessUntil>Date.now();
 const offeredRange=reportOffer?.request;
 reactExports.useEffect(()=>{
  if(!demoReports||!offeredRange?.from||!offeredRange.through)return;
  let current=true;
  void window.pos.businessDay.current().then(result=>{
   const day=result.success?result.data?.businessDay:null;
   if(!current||day?.status!=='open'||day.businessDate<offeredRange.from||day.businessDate>offeredRange.through)return;
   setReportOffer(offer=>offer?.request===offeredRange?{...offer,demoDay:day}:offer);
  }).catch(()=>{});
  return()=>{current=false;};
 },[demoReports,offeredRange]);

 const submitAccess=payload=>window.pos.support.assistant(payload);
 const needsAccess=t('Buna icazə yoxdur.','Buna izin yok.','This action is not permitted.');
 const localReply=(input,reply)=>{
  if(chat.current?.valid())chat.current.replyLocal(input,reply);
  else {setReportNotice(reply);editDraft('');}
 };
 // Special access is unlocked by typing "/rules <code>" in the chat — no button, no card.
 const unlockAccess=async code=>{
  if(!code||accessBusy)return;
  const current=epoch.current;
  setAccessBusy(true);
  try{
   const response=await submitAccess({action:'access:unlock',code});
   if(current!==epoch.current)return;
   if(!response.success)throw Error(response.error?.message||needsAccess);
   setAccessUntil(response.data.expiresAt);
   localReply(t('Xüsusi giriş','Özel erişim','Special access'),t('İcazə aktivləşdi. İndi hansı əməliyyatı etmək istədiyinizi yazın.','Yetki etkin. Şimdi yapmak istediğiniz işlemi yazın.','Access is active. Type the action you want to perform.'));
  }catch(e){if(current===epoch.current)localReply(t('Xüsusi giriş','Özel erişim','Special access'),e.message||needsAccess);}
  finally{if(current===epoch.current)setAccessBusy(false);}
 };
 reactExports.useEffect(()=>{
  if(!accessUntil)return;
  // setTimeout fires at once past ~24.8 days, so a long-lived grant gets no timer.
  const wait=accessUntil-Date.now();if(wait>2**31-1)return;
  const timer=setTimeout(()=>{setAccessUntil(0);setReportOffer(null);setReportDates(null);setReportReview(null);},Math.max(0,wait));
  return ()=>clearTimeout(timer);
 },[accessUntil]);
 const [reportReview,setReportReview]=reactExports.useState(null),[reportDates,setReportDates]=reactExports.useState(null),[reportBusy,setReportBusy]=reactExports.useState(false);
 const [reportOutcome,setReportOutcome]=reactExports.useState(''),[reportNotice,setReportNotice]=reactExports.useState('');
 const cancelReportReview=()=>{setReportReview(null);setReportOutcome('cancelled');};
 const reportLock=reactExports.useRef(false);
 const reportError=(message,input='')=>{setFailedInput(input);setError(message);};
 const localReportAction=async(payload,dateRange)=>{
  if(reportLock.current)return;
  if(!canDeleteReports||!accessOn){setReportOffer(null);setReportNotice(needsAccess);return;}
  const current=epoch.current,previewing=payload.action!=='delete';
  reportLock.current=true;setReportBusy(true);setError('');
  if(previewing)setReportDates(null);
  try{
   const response=await submitAccess({action:'access:reports',request:payload});
   if(current!==epoch.current||modeRef.current!=='assistant')return;
   if(!response.success&&response.error?.code==='E_ACCESS_DENIED')setAccessUntil(0);
   if(!response.success)throw Error(response.error?.message||t('Yerli əməliyyat alınmadı.','Yerel işlem başarısız oldu.','The local operation failed.'));
   const result=response.data;
   if(previewing&&result.token){
    setReportReview({...dateRange,...result,demoSales:payload.action==='previewDemoSales'});
    editDraft('');
   }else if(previewing&&result.blockers?.length){
    localReply('',t('Bağlı qeydlər silməyə mane olur.','Bağlı kayıtlar silmeyi engelliyor.','Linked records prevent deletion.'));
   }else if(previewing){
    localReply('',t('Bu aralıqda saxlanmış hesabat yoxdur. Satış cəmləri satış əməliyyatlarından hesablanır.','Bu aralıkta kayıtlı rapor yok. Satış toplamları işlemlerden hesaplanır.','There are no saved reports in this range. Sales totals are calculated from transactions.'));
   }else{
    const removedDemo=reportReview?.demoSales;
    setReportOutcome(removedDemo?'demoSales':'removed');
    setReportReview(null);
    setReportOffer(!removedDemo&&reportOffer?.demoDay?{demoSales:true,demoDay:reportOffer.demoDay}:null);
    localReply('',removedDemo
      ? t('Bugünkü demo satışları və cari X hesabatları silindi. Kassa günü açıqdır.','Bugünkü demo satışları ve X raporları silindi. İş günü açık.','Today’s demo sales and X reports were deleted. The business day is open.')
      : t('Hesabatlar yerli bazadan silindi. Satış məbləği ödənilmiş qaimələrdən hesablanır.','Raporlar silindi. Satış toplamı ödenmiş fişlerden hesaplanır.','Reports were deleted. Sales totals are calculated from paid orders.'));
    if(result.spoolCleared===false)toast(t('Qalan çap faylını yoxlayın.','Kalan baskı dosyasını kontrol edin.','Check the remaining print file.'),'warning');
   }
  }catch(e){
   if(current===epoch.current){if(!previewing)setReportReview(null);reportError(e.message||String(e));}
  }finally{if(current===epoch.current){reportLock.current=false;setReportBusy(false);}}
 };
 const chat=reactExports.useRef(null),[loading,setLoading]=reactExports.useState(true),[askClear,setAskClear]=reactExports.useState(false),[choicesActive,setChoicesActive]=reactExports.useState(false),[reported,setReported]=reactExports.useState([]);
 const locked=reactExports.useRef(false),list=reactExports.useRef(null),composer=reactExports.useRef(null),epoch=reactExports.useRef(0),modeRef=reactExports.useRef(mode);modeRef.current=mode;
 const pull=async()=>{const current=epoch.current;try{const r=await window.pos.support.thread();if(current!==epoch.current)return;if(!r.success)throw Error(r.error?.message||t('Dəstək açıla bilmədi','Destek açılamadı','Support could not open'));const next=r.data.messages||[];setMessages(old=>old.length===next.length&&old.at(-1)?.id===next.at(-1)?.id?old:next);}catch(e){if(current===epoch.current&&modeRef.current==='agent')setError(e.message||String(e))}};
 reactExports.useEffect(()=>{const current=++epoch.current;let unsubscribe;chat.current=null;setLoading(true);setLocal([]);setDraft('');setError('');setMessages([]);setBusy(false);setThinking(false);setAskClear(false);setReportReview(null);setReportDates(null);setReportBusy(false);setReportOutcome('');setReportNotice('');reportLock.current=false;setCopied('');setCopying(false);copyLock.current=false;locked.current=false;
  setAccessBusy(false);setAccessUntil(0);setReportOffer(null);setAnimatedId(null);
  // A saved special-code grant (till + staff) shows as active again after a restart or PIN login.
  if(!demoReports)void submitAccess({action:'access:status'}).then(r=>{if(current===epoch.current&&r?.success&&r.data?.expiresAt>Date.now())setAccessUntil(r.data.expiresAt);}).catch(()=>{});
  let previousReply=null,historyLoaded=false;
  // Same user + same rights = same chat. A policy heartbeat re-sends an equal session object; that must not reset the chat.
  const valid=()=>useAuthStore.getState?.()?.session?.userId===owner&&['inventory.view','inventory.manage','inventory.adjust','catalog.manage','reports.view','cash.accounts','order.view','recipes.manage','tables.layout','receipt.print','printer.manage','reports.x','suppliers.view','delivery.view','suppliers.manage','suppliers.receive','reports.z'].map(k=>useAuthStore.getState?.()?.hasPermission?.(k)??has(k)).join(',')===rights;
  void PsStockAssistant.openLocalConversation({language:lang,api:window.pos,has:key=>useAuthStore.getState?.()?.hasPermission?.(key)??has(key),billing:window.possistemBilling,transport:payload=>window.pos.support.assistant(payload),
  // The server applies the admin's rule for this action (free / code / off) for this restaurant.
  authorizeWrite:async task=>{const r=await window.pos.support.assistant({action:'access:check',task});if(!r.success){throw Object.assign(Error(r.error?.message||needsAccess),{code:'E_ACCESS_DENIED'});}},valid}).then(controller=>{if(current!==epoch.current)return;chat.current=controller;unsubscribe=controller.subscribe(state=>{const newest=state.messages.at(-1);if(historyLoaded&&newest?.author==='helper'&&newest.id!==previousReply)setAnimatedId(newest.id);historyLoaded=true;previousReply=newest?.id;setLocal(state.messages);setDraft(state.draft);setMode(state.mode);setBusy(state.busy);setThinking(state.thinking);setError(state.error);setFailedInput(state.failedInput);setChoicesActive(state.choicesActive);setReported(state.reported||[]);});setLoading(false);}).catch(e=>{if(current===epoch.current){setError(e.message||String(e));setLoading(false);}});
  void pull();const timer=setInterval(()=>{if(!document.hidden)void pull()},5000);return()=>{epoch.current++;unsubscribe?.();clearInterval(timer);clearTimeout(copyTimer.current);};
 },[owner,rights,lang]);
 const editDraft=value=>{
  // A "/rules …" draft (demo or real access) stays local — the code is never persisted or sent.
  if(PsStockAssistant.isDemoRulesDraft(value)){setDraft(value);return;}
  setDraft(value);chat.current?.setDraft(value);
 };
 const activateDemo=async code=>{
  if(accessBusy)return;
  const current=epoch.current;
  editDraft('');setAccessBusy(true);
  try{
   const response=await submitAccess({action:'access:demoRules',code});
   if(current!==epoch.current)return;
   if(response.success){
    setAccessUntil(response.data.expiresAt);
    localReply(t('Demo icazəsi','Demo erişimi','Demo access'),t('İcazə aktivləşdi.','Yetki etkin.','Access is active.'));
   } else localReply(t('Demo icazəsi','Demo erişimi','Demo access'),needsAccess);
  }catch{
   if(current===epoch.current)localReply(t('Demo icazəsi','Demo erişimi','Demo access'),needsAccess);
  }finally{if(current===epoch.current)setAccessBusy(false);}
 };
 const switchMode=value=>{setPickDates(null);setReportReview(null);setReportDates(null);setReportOffer(null);chat.current?.setMode(value);setMode(value);setError('');setCopied('');if(value==='agent')void pull();};
 const clearChat=async()=>{const current=epoch.current;try{await chat.current?.clear();if(current===epoch.current){setAskClear(false);setReportOffer(null);setReportOutcome('');}}catch(e){if(current===epoch.current)setError(e.message||String(e));}};
 reactExports.useEffect(()=>{list.current?.scrollTo({top:list.current.scrollHeight,behavior:'auto'})},[messages,local,mode,busy,error,reportOffer]);
 const send=(input=draft,display=input,fromComposer=false)=>{
  const value=input.trim();if(!value||locked.current||busy||reportLock.current||reportReview||reportDates)return;
  if(mode==='assistant'&&fromComposer){
   // "/rules <code>" unlocks access: demo in-memory, real restaurant via the server.
   const rulesCode=PsStockAssistant.demoRulesCode(value);
   if(rulesCode!==null){
    editDraft('');
    if(!rulesCode)localReply(value,t('İcazə üçün kodu da yazın: /rules kod','Erişim için kodu da yazın: /rules kod','For access type the code too: /rules code'));
    else if(demoReports)void activateDemo(rulesCode);
    else void unlockAccess(rulesCode);
    return;
   }
   const intent=PsStockAssistant.assistantAccessIntent(value);
   if(intent==='activate'){editDraft('');localReply(value,t('Xüsusi giriş üçün çatda yazın: /rules kod','Özel erişim için sohbete yazın: /rules kod','For special access, type in the chat: /rules code'));return;}
   if(intent==='demoSales'&&demoReports){
    if(!canDeleteReports||!accessOn){localReply(value,needsAccess);}
    else{localReply(value,t('Demo satışlarına baxmaq və silməni təsdiqləmək üçün kartı açın.','Satışlara bakmak ve silmeyi onaylamak için kartı açın.','Open the card to review and confirm demo sales deletion.'));setReportOffer({demoSales:true});}
    return;
   }

   const lastReply=local.at(-1)?.author==='helper'?local.at(-1).body:'';
   if(PsStockAssistant.isReportStatusQuestion(value,lastReply,reportOutcome)){
    if(!reportOutcome)setReportOutcome('unconfirmed');
    const reply=reportOutcome==='demoSales'
      ? t('Bugünkü demo satışları və saxlanmış X hesabatları silinib. Kassa günü açıqdır.','Bugünkü demo satışları ve X raporları silindi. İş günü açık.','Current demo sales and saved X reports were deleted. The business day is open.')
      : reportOutcome==='removed'
        ? t('Saxlanmış hesabat silinib. Satış və ödənişlər ayrıca qeyd olduğu üçün yeni X hesabatı cəmi yenidən hesablayır.','Kayıtlı rapor silindi. Yeni X raporu toplamı satış ve ödemelerden tekrar hesaplar.','The saved report was deleted. A new X report recalculates totals from sales and payments.')
        : t('Bu söhbətdə hesabatın silinməsi təsdiqlənməyib. X hesabatını silmək üçün «X hesabatını sil» yazın.','Bu sohbette rapor silme işlemi onaylanmadı. «X raporunu sil» yazın.','Report deletion has not been confirmed in this conversation. Type “delete the X report”.');
    if(chat.current?.valid())chat.current.replyLocal(value,reply);
    else {setReportNotice(reply);editDraft('');}
    return;
   }
   const request=PsStockAssistant.parseReportDeletion(value);
   if(request){
    if(!canDeleteReports||!accessOn){localReply(value,needsAccess);}
    else{
     localReply(value,t('Tarix aralığını yoxlayıb silməyə baxmaq üçün kartı açın.','Tarih aralığını kontrol edip silmeyi önizlemek için kartı açın.','Open the card to review the dates and preview deletion.'));
     setReportOutcome('');setReportOffer({request});
    }
    return;
   }
  }
  // The staff (Əməkdaş) chat must not depend on the assistant conversation having opened.
  if(mode==='assistant'&&(loading||!chat.current))return;
  setReportNotice('');
  if(mode==='assistant'&&!/^(live agent|operator|canli destek|emekdas)$/i.test(PsStockAssistant.normalize(value))){void chat.current.send(value,display);return;}
  locked.current=true;setBusy(true);setError('');const current=epoch.current;
  void(async()=>{try{const transcript=mode==='assistant'?local.slice(-12).map(m=>(m.author==='me'?'Müştəri: ':'Köməkçi: ')+m.body).join('\n'):'';
   const body=transcript?('POS köməkçisindən yönləndirmə\n'+transcript+'\nMüştəri: '+value).slice(-4000):value;
   const r=await window.pos.support.request(body);if(current!==epoch.current)return;if(!r.success)throw Error(r.error?.message||t('Mesaj göndərilmədi','Mesaj gönderilemedi','Message was not sent'));switchMode('agent');editDraft('');await pull();
  }catch(e){if(current===epoch.current){setFailedInput(value);setError(e.message||String(e));}}finally{if(current===epoch.current){locked.current=false;setBusy(false);}}})();
 };

 const copy=async(text,key)=>{if(copyLock.current)return;const current=epoch.current,copyMode=mode;copyLock.current=true;setCopying(true);setError('');try{await PsStockAssistant.copyChatText(text);if(current!==epoch.current||modeRef.current!==copyMode)return;clearTimeout(copyTimer.current);setCopied(key);copyTimer.current=setTimeout(()=>setCopied(''),2200);}catch{if(current===epoch.current&&modeRef.current===copyMode)setError(t('Kopyalanmadı. Mətni seçib Ctrl+C ilə kopyalaya bilərsiniz.','Kopyalanamadı. Metni seçip Ctrl+C ile kopyalayabilirsiniz.','Copy failed. Select the text and press Ctrl+C.'));}finally{if(current===epoch.current){copyLock.current=false;setCopying(false);}}};
 const followReply=reactExports.useCallback(()=>{
  const panel=list.current;
  if(panel&&panel.scrollHeight-panel.scrollTop-panel.clientHeight<130)panel.scrollTop=panel.scrollHeight;
 },[]);
 const offline=!online&&mode==='assistant',scopeValid=chat.current?.valid()??false,rows=!scopeValid?[]:mode==='agent'?messages:local,lastAdmin=messages.filter(m=>m.authorKind==='admin').at(-1);
 reactExports.useEffect(()=>{if(!busy&&local.length)composer.current?.focus({preventScroll:true})},[busy,local.length]);
 return <section className="ps-support-page"><header><div><h1>{t('Köməkçi','Yardımcı','Assistant')}</h1><p className="ps-support-caption">{t('Anbar, satış və kassa barədə soruşun. İcazəli məlumatlarınıza baxım.','Stok, satış ve kasa hakkında sorun. Yetkili verilerinizi kontrol edeyim.','Ask about inventory, sales and cash. I can check your permitted data.')}</p></div><div className="ps-support-header-actions">
 <button type="button" className="ps-support-copy-all" disabled={copying||!rows.length} onClick={()=>copy(PsStockAssistant.chatTranscript(rows,lang),'all')}>{copied==='all'?t('Kopyalandı','Kopyalandı','Copied'):t('Söhbəti kopyala','Sohbeti kopyala','Copy conversation')}</button>{mode==='assistant'&&<button type="button" className="ps-support-clear" disabled={busy||loading||!scopeValid||!local.length} onClick={()=>setAskClear(true)}>{t('Söhbəti sil','Sohbeti sil','Delete conversation')}</button>}<div role="tablist" aria-label={t('Dəstək növü','Destek türü','Support type')}><button role="tab" disabled={busy} aria-selected={mode==='assistant'} onClick={()=>switchMode('assistant')}>{t('Köməkçi','Yardımcı','Assistant')}</button><button role="tab" disabled={busy} aria-selected={mode==='agent'} onClick={()=>switchMode('agent')}>{t('Əməkdaş','Temsilci','Agent')}{lastAdmin&&<span> · {t('Cavab var','Yanıt var','New reply')}</span>}</button></div></div></header>
 {reportNotice&&mode==='assistant'&&<p role="status">{reportNotice}</p>}
 {reportDates&&canDeleteReports&&accessOn&&mode==='assistant'&&<PsAdminDialog title={t('Hesabat üçün tarix aralığını seç','Rapor tarih aralığını seç','Select the report date range')} busy={reportBusy} onClose={()=>setReportDates(null)}>
  <form onSubmit={event=>{
   event.preventDefault();
   const range=PsStockAssistant.reportDateRange(reportDates.from,reportDates.through);
   if(range){
    const query=reportDates.kind?{...range,kind:reportDates.kind}:range;
    void localReportAction({action:'previewReports',...query},query);
   }
  }} className="grid gap-3">
   <label>{t('İlk gün','İlk gün','First day')}<input required type="date" value={reportDates.from} onChange={event=>setReportDates({...reportDates,from:event.target.value})}/></label>
   <label>{t('Son gün (daxil)','Son gün (dahil)','Last day (inclusive)')}<input required type="date" min={reportDates.from||undefined} value={reportDates.through} onChange={event=>setReportDates({...reportDates,through:event.target.value})}/></label>
   <button type="submit" className="btn primary" disabled={reportBusy||!PsStockAssistant.reportDateRange(reportDates.from,reportDates.through)}>{t('Ön baxış','Önizle','Preview')}</button>
  </form>
 </PsAdminDialog>}
 {reportReview&&canDeleteReports&&accessOn&&mode==='assistant'&&<PsAdminDialog title={reportReview.demoSales?t('Demo satışlarının silinməsini təsdiqlə','Demo satışlarının silinmesini onayla','Confirm demo sales deletion'):t('Hesabatların silinməsini təsdiqlə','Raporların silinmesini onayla','Confirm report deletion')} busy={reportBusy} onClose={cancelReportReview}>
  <div className="space-y-3">
   <p>{reportReview.from} – {reportReview.through}</p>
   {demoReports&&<p>{t('Yalnız bu brauzer sessiyasının sınaq qeydləri silinəcək.','Yalnızca bu tarayıcı oturumunun deneme kayıtları silinecek.','Only sample records in this browser session will be deleted.')}</p>}
   <p>{t('Yerli bazadan silinəcək qeydlər','Yerel veritabanından silinecek kayıtlar','Records to delete from the local database')} · {reportReview.removed}</p>
   <ul>{Object.entries(reportReview.deleted||{}).map(([table,count])=><li key={table}>{({
    report_snapshots:t('Saxlanmış hesabatlar','Kayıtlı raporlar','Saved reports'),
    x_reports:t('X hesabatları','X raporları','X reports'),z_reports:t('Z hesabatları','Z raporları','Z reports'),
    receipts:t('Çap nüsxələri','Baskı kopyaları','Saved print copies'),
    orders:t('Ödənilmiş qaimələr','Ödenmiş fişler','Paid orders'),payments:t('Ödənişlər','Ödemeler','Payments'),
    print_jobs:t('Çap qeydləri','Baskı kayıtları','Print jobs'),
    idempotency_keys:t('Çap sorğusu qeydləri','Baskı istek kayıtları','Print request records')
   })[table]||table} · {count}</li>)}</ul>
   <p>{reportReview.demoSales?t('Bağlanmış demo qaimələri, ödənişlər və cari X hesabatları silinəcək. Açıq masalarda iş davam edəcək.','Kapanmış demo fişleri, ödemeler ve X raporları silinecek. Açık masalar çalışmaya devam edecek.','Closed demo sales, payments and current X reports will be deleted. Open tables stay available.'):t('Satış və ödəniş qeydləri saxlanılır.','Satış ve ödeme kayıtları korunur.','Sales and payment records are kept.')}</p>
   <OpsButton tone="danger" disabled={reportBusy} onClick={()=>void localReportAction({action:'delete',token:reportReview.token,confirmation:'SİL'})}>{reportReview.demoSales?t('Demo satışlarını həmişəlik sil','Demo satışlarını kalıcı olarak sil','Permanently delete demo sales'):t('Hesabatları həmişəlik sil','Raporları kalıcı olarak sil','Permanently delete reports')}</OpsButton>{' '}
   {!reportReview.demoSales&&<OpsButton tone="quiet" disabled={reportBusy} onClick={()=>{setReportDates({from:reportReview.from,through:reportReview.through,kind:reportReview.kind});setReportReview(null);}}>{t('Tarixləri dəyiş','Tarihleri değiştir','Change dates')}</OpsButton>}{' '}
   <OpsButton tone="quiet" disabled={reportBusy} onClick={cancelReportReview}>{t('İmtina','İptal','Cancel')}</OpsButton>
  </div>
 </PsAdminDialog>}
 {offline&&<div role="status" className="ps-support-offline">{t('İnternet yoxdur. Köməkçi yalnız internet olanda işləyir; internet qayıdanda yaza bilərsiniz.','İnternet yok. Yardımcı yalnızca internet varken çalışır.','No internet. The assistant works only online; you can write again when it is back.')}</div>}
{askClear&&<div className="ps-support-delete-confirm" role="alertdialog" aria-label={t('Söhbəti sil','Sohbeti sil','Delete conversation')}><p>{t('Bu kompüterdə saxlanan köməkçi söhbəti silinsin?','Bu bilgisayardaki yardımcı sohbeti silinsin mi?','Delete the assistant conversation saved on this computer?')}</p><button type="button" disabled={busy} onClick={()=>void clearChat()}>{t('Sil','Sil','Delete')}</button><button type="button" disabled={busy} onClick={()=>setAskClear(false)}>{t('Ləğv et','İptal','Cancel')}</button></div>}
 <div className="ps-support-messages" ref={list} role="log" aria-live="polite" aria-busy={loading}>{loading&&<p role="status">{t('Söhbət açılır…','Sohbet açılıyor…','Loading conversation…')}</p>}{!loading&&!rows.length&&<div className="ps-support-welcome"><p>{mode==='assistant'?t('Salam! Sizə necə kömək edə bilərəm?','Merhaba! Nasıl yardımcı olabilirim?','Hello! How can I help?'):t('Dəstək əməkdaşına mesajınızı yazın.','Destek temsilcisine mesajınızı yazın.','Write your message to the support team.')}</p>{mode==='assistant'&&<div className="ps-support-chat-choices">{['Anbarımda nə var?','Bugünkü satış','Kassada nə qədər pul var?'].map(value=><button key={value} disabled={busy||offline} onClick={()=>send(value)}>{value}</button>)}</div>}</div>}
 {rows.map((m,i)=><article key={m.id||i} className={(m.author==='me'||m.authorKind==='customer')?'is-me':'is-helper'}><small>{m.author==='me'||m.authorKind==='customer'?t('Siz','Siz','You'):m.authorKind==='admin'?t('Dəstək əməkdaşı','Destek temsilcisi','Support agent'):t('Köməkçi','Yardımcı','Assistant')}{m.ai&&<span className="ps-support-ai" title={t('Bu sualı süni intellekt (Groq) oxudu','Bu soruyu yapay zekâ (Groq) okudu','This question was read by AI (Groq)')}>AI</span>}</small>{mode==='assistant'&&m.author==='helper'?<PsAssistantReplyBody body={m.body} animate={animatedId===m.id} onProgress={followReply} showFullLabel={t('Cavabı tam göstər','Yanıtın tamamını göster','Show full answer')}/>:<p>{m.body}</p>}{m.files?.length>0&&<div className="ps-chat-files">{m.files.map(f=><div key={f.path} className="ps-chat-file"><svg className="ps-chat-file-icon" viewBox="0 0 32 40" aria-hidden="true"><path d="M4 1.5h16l8.5 8.5v26.5a2 2 0 0 1-2 2h-22.5a2 2 0 0 1-2-2v-33a2 2 0 0 1 2-2z" fill="#fff" stroke="#c8362e" strokeWidth="1.5"/><path d="M20 1.5v8.5h8.5" fill="none" stroke="#c8362e" strokeWidth="1.5"/><rect x="2" y="22" width="22" height="10" rx="2" fill="#c8362e"/><text x="13" y="29.6" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#fff" fontFamily="Arial,sans-serif">PDF</text></svg><span className="ps-chat-file-meta"><strong title={f.name}>{f.name}</strong><small>{f.bytes>=1048576?(f.bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.round((f.bytes||0)/1024))+' KB'} · {t('Sənədlər → Possistem → Köməkçi','Belgeler → Possistem → Köməkçi','Documents → Possistem → Köməkçi')}</small></span><span className="ps-chat-file-actions"><button type="button" className="is-primary" onClick={()=>void openFile(f,'open')}>{t('Aç','Aç','Open')}</button><button type="button" onClick={()=>void openFile(f,'folder')}>{t('Qovluqda göstər','Klasörde göster','Show in folder')}</button><button type="button" onClick={()=>void openFile(f,'saveAs')}>{t('Başqa yerə saxla','Başka yere kaydet','Save a copy')}</button></span></div>)}</div>}{m.cards?.length>0&&<div className="ps-chat-cards">{m.cards.map(card=><button key={card.value+card.title} type="button" className={'ps-chat-card'+(card.tone?' is-'+card.tone:'')} disabled={!card.value.startsWith('nav:')&&(busy||offline)} onClick={()=>card.value.startsWith('nav:')?void(window.location.hash='#'+card.value.slice(4)):send(card.value,card.title)}><strong>{card.title}</strong>{card.meta&&<small>{card.meta}</small>}</button>)}</div>}{m.meta?.attachment&&<p>{t('Əlavə fayl','Ek dosya','Attachment')}: {m.meta.attachment.fileName}</p>}{m.createdAt&&<time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString(lang==='en'?'en-GB':lang==='tr'?'tr-TR':'az-AZ')}</time>}{mode==='assistant'&&m.choices?.length>0&&<div className="ps-support-chat-choices">{m.choices.map(choice=><button key={choice.value} type="button" disabled={busy||offline||!choicesActive||i!==local.length-1} onClick={()=>choice.value.startsWith('nav:')?void(window.location.hash='#'+choice.value.slice(4)):send(choice.value,choice.label)}>{choice.label}</button>)}</div>}{mode==='assistant'&&m.author==='helper'&&m.id&&<button type="button" className="ps-support-report" disabled={busy||offline||reported.includes(m.id)} aria-label={t('Bu cavabı səhv kimi bildir','Bu yanıtı hatalı olarak bildir','Report this answer as wrong')} onClick={()=>void chat.current?.report(m.id)}>{reported.includes(m.id)?t('Bildirildi ✓','Bildirildi ✓','Reported ✓'):t('👎 Səhv cavab','👎 Hatalı yanıt','👎 Wrong answer')}</button>}<button type="button" className="ps-support-copy-message" aria-label={t('Mesajı kopyala','Mesajı kopyala','Copy message')} disabled={copying} onClick={()=>copy(PsStockAssistant.chatTranscript([m],lang,false),'message:'+i)}>{copied==='message:'+i?t('Kopyalandı','Kopyalandı','Copied'):t('Kopyala','Kopyala','Copy')}</button></article>)}
 {(mode==='assistant'?thinking:busy)&&<div role="status" className="ps-support-thinking">
  <span className="ps-support-thinking-dots" aria-hidden="true"><i/><i/><i/></span>
  <span>{mode==='assistant'?t('Düşünürəm…','Düşünüyorum…','Thinking…'):t('Göndərilir…','Gönderiliyor…','Sending…')}</span>
 </div>}
 </div><span role="status" className="ps-support-copy-status">{copied?t('Kopyalandı','Kopyalandı','Copied'):''}</span>{error&&<div role="alert" className="ps-support-error">{error}<button type="button" disabled={busy} onClick={()=>{editDraft(failedInput);setError('');composer.current?.focus()}}>{t('Yenidən yoxla','Yeniden dene','Try again')}</button></div>}
 {mode==='assistant'&&reportOffer&&accessOn&&<aside className="ps-support-access-card ps-support-report-offer" aria-label={t('Silmə sorğusu','Silme isteği','Deletion request')}>
  {!reportOffer.demoSales&&<button type="button" disabled={busy||reportBusy||!!reportReview||!!reportDates} onClick={()=>{
   const {request}=reportOffer;
   if(request.current)void localReportAction({action:'previewCurrentX'},request);
   else setReportDates({from:request.from||'',through:request.through||'',kind:request.kind});
  }}>{t('Tarix aralığını aç','Tarih aralığını aç','Open date range')}</button>}
  {(reportOffer.demoSales||reportOffer.demoDay)&&<button type="button" disabled={busy||reportBusy||!!reportReview||!!reportDates}
   onClick={()=>void localReportAction({action:'previewDemoSales',...(reportOffer.demoDay?{expectedBusinessDay:reportOffer.demoDay.id}:{})})}>
   {t('Demo satışlarına bax','Demo satışlarını incele','Review demo sales')}
  </button>}
  <p>{reportOffer.demoSales?t('Bu demo sessiyasının ödənilmiş satışları','Bu demo oturumunun ödenmiş satışları','Paid sales in this demo session')
    :t('Tarix üzrə silmə saxlanmış hesabatlara aiddir.','Tarih aralığı kayıtlı raporları kapsar.','Date range deletion applies to saved reports.')}</p>
 </aside>}
 {pickDates&&<div className="ps-support-dates"><label>{t('Başlanğıc','Başlangıç','From')}<input type="date" value={pickDates.from} max={pickDates.to||undefined} onChange={e=>setPickDates(d=>({...d,from:e.target.value}))}/></label><label>{t('Son','Bitiş','To')}<input type="date" value={pickDates.to} min={pickDates.from||undefined} onChange={e=>setPickDates(d=>({...d,to:e.target.value}))}/></label><button type="button" disabled={!pickDates.from} onClick={()=>{const az=v=>v.split('-').reverse().join('.'),to=pickDates.to||pickDates.from,range=to===pickDates.from?az(to):az(pickDates.from)+' - '+az(to);editDraft((draft.trim()+' '+range).trim());setPickDates(null);composer.current?.focus();}}>{t('Suala əlavə et','Soruya ekle','Add to question')}</button><button type="button" onClick={()=>setPickDates(null)}>{t('Bağla','Kapat','Close')}</button></div>}
 <form onSubmit={e=>{e.preventDefault();send(draft,draft,true)}}>{mode==='assistant'&&<button type="button" className="ps-support-date-toggle" aria-expanded={!!pickDates} disabled={busy||reportBusy||!!reportReview||!!reportDates} onClick={()=>setPickDates(d=>d?null:{from:'',to:''})}>{t('Tarix','Tarih','Date')}</button>}<textarea ref={composer} aria-label={t('Mesaj','Mesaj','Message')} rows="2" maxLength="4000" value={draft} disabled={busy||reportBusy||!!reportReview||!!reportDates||(mode==='assistant'&&!canDeleteReports&&(loading||offline||!chat.current))} onChange={e=>editDraft(e.target.value)} placeholder={t('Mesajınızı yazın…','Mesajınızı yazın…','Write a message…')} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send(draft,draft,true)}}}/><button type="submit" disabled={busy||reportBusy||!!reportReview||!!reportDates||(mode==='assistant'&&!canDeleteReports&&(loading||offline||!chat.current))||!draft.trim()}>{busy?'…':t('Göndər','Gönder','Send')}</button></form></section>;
}

import {useEffect, useMemo, useRef, useState} from 'react';
import {Check, ChevronLeft, ChevronRight, ReceiptText, RotateCcw, ScanBarcode, X} from 'lucide-react';
import {marketCoreClient} from './core/client';
import {money} from './format';
import {Modal} from './forms';
import {tr} from './i18n';
import type {CartLine, Lang, PersistedState, Sale, StaffProfile} from './types';
import './returns1560.css';

/** A lookup hint, not a unique sale identity: always confirm the date and amount. */
export const receiptLookupCode = (receiptNo: string): string => receiptNo.match(/\d+$/)?.[0] || receiptNo;
export const normalizeReceiptSearch = (query: string): string => query.replace(/[\s-]+/g,'').toLowerCase();
const PAGE_SIZE=50;
const remaining = (sale:Sale) => Math.max(0,sale.totalMinor-(sale.refunds ?? []).flatMap(r=>r.lines).reduce((sum,l)=>sum+l.amountMinor,0));

export function ReturnsPage({state,staff,lang,coreReady,onRefund}:{state:PersistedState;staff:StaffProfile[];lang:Lang;coreReady:boolean;onRefund:(sale:Sale)=>Promise<void>}) {
 const t=(az:string,ru:string,en:string)=>lang==='ru'?ru:lang==='en'?en:az;
 const [query,setQuery]=useState(''),[date,setDate]=useState(''),[page,setPage]=useState(0),[tick,setTick]=useState(0);
 const [rows,setRows]=useState<Sale[]>([]),[hasMore,setHasMore]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [selected,setSelected]=useState<Sale|null>(null),[busy,setBusy]=useState(false),[refundError,setRefundError]=useState('');
 const lock=useRef(false),searchRef=useRef<HTMLInputElement>(null);
 const products=useMemo(()=>new Map(state.products.map(p=>[p.id,p])),[state.products]);
 const when=(at:number)=>new Date(at).toLocaleString(lang==='ru'?'ru-RU':lang==='en'?'en-GB':'az-AZ');
 useEffect(()=>{
  let live=true;setLoading(true);setError('');
  const timer=window.setTimeout(()=>void(async()=>{
   try{
    const since=date?new Date(date+'T00:00:00').getTime():0;
    const end=date?new Date(date+'T00:00:00'):null;if(end)end.setDate(end.getDate()+1);
    const before=end?.getTime();
    const result=coreReady&&marketCoreClient.available()
     ?await marketCoreClient.sales.list({query:query.trim(),since,before,offset:page*PAGE_SIZE,limit:PAGE_SIZE+1})
     :state.sales.filter(s=>(!query||normalizeReceiptSearch(s.receiptNo).includes(normalizeReceiptSearch(query)))&&s.createdAt>=since&&(!before||s.createdAt<before)).sort((a,b)=>b.createdAt-a.createdAt).slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE+1);
    if(live){setRows(result.slice(0,PAGE_SIZE));setHasMore(result.length>PAGE_SIZE);}
   }catch(e){if(live)setError(e instanceof Error?e.message:String(e));}
   finally{if(live)setLoading(false);}
  })(),query?200:0);
  return()=>{live=false;window.clearTimeout(timer)};
 },[query,date,page,tick,state.sales,coreReady]);
 useEffect(()=>{if(!selected)return;const close=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!lock.current){setSelected(null);searchRef.current?.focus();}};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[selected]);
 const open=(sale:Sale)=>{setSelected(sale);setRefundError('')};
 const close=()=>{if(!lock.current){setSelected(null);searchRef.current?.focus()}};
 const confirm=async()=>{
  if(!selected||selected.refunded||lock.current)return;
  lock.current=true;setBusy(true);setRefundError('');
  try{await onRefund(selected);setSelected(null);setTick(n=>n+1);searchRef.current?.focus();}
  catch(e){setRefundError(e instanceof Error?e.message:String(e));}
  finally{lock.current=false;setBusy(false);}
 };
 return <div className="module-page market-returns">
  <section className="returns-find" aria-labelledby="receipt-search-heading">
    <div className="returns-find-content">
      <h2 id="receipt-search-heading">{t('Çeki tapın','Найдите чек','Find a receipt')}</h2>
      <div className="returns-filters">
        <div className="returns-query">
          <label htmlFor="return-receipt-query">{t('Çek nömrəsi və ya kod','Номер или код чека','Receipt number or code')}</label>
          <div className="returns-input">
            <ScanBarcode size={22} aria-hidden="true"/>
            <input id="return-receipt-query" ref={searchRef} autoFocus value={query} maxLength={120}
              onChange={e=>{setQuery(e.target.value);setPage(0)}}
              placeholder={t('Skan edin və ya son rəqəmləri yazın','Сканируйте или введите последние цифры','Scan or type the last digits')}/>
            {query&&<button type="button" aria-label={t('Axtarışı təmizlə','Очистить поиск','Clear search')}
              onClick={()=>{setQuery('');setPage(0);searchRef.current?.focus()}}><X size={18}/></button>}
          </div>
        </div>
        <div className="returns-date">
          <div className="returns-date-label"><label htmlFor="return-sale-date">{t('Satış tarixi','Дата продажи','Sale date')}</label>
            {date && <button type="button" onClick={()=>{setDate('');setPage(0)}}>
              {t('Tarixi sil','Сбросить дату','Clear date')}
            </button>}
          </div>
          <input id="return-sale-date" type="date" value={date} onChange={e=>{setDate(e.target.value);setPage(0)}}/>
        </div>
        <button type="button" className="returns-refresh" aria-label={t('Yenilə','Обновить','Refresh')}
          title={t('Yenilə','Обновить','Refresh')} disabled={loading} onClick={()=>setTick(n=>n+1)}>
          <RotateCcw size={18} aria-hidden="true"/>
        </button>
      </div>
    </div>
    <img className="returns-photo" src="./assets/modules/market-manage-returns.webp" width="132" height="132" alt=""/>
  </section>
  {loading&&<p className="returns-status" role="status">{t('Çeklər axtarılır…','Поиск чеков…','Finding receipts…')}</p>}
  {error&&<div className="returns-error" role="alert">{error}<button type="button" onClick={()=>setTick(n=>n+1)}>{tr(lang,'retry')}</button></div>}
  {!loading&&!error&&!rows.length&&<div className="returns-empty" role="status">
    <ReceiptText size={24} aria-hidden="true"/>
    <div><h3>{t('Çek tapılmadı','Чек не найден','No receipts found')}</h3>
      <p>{query || date ? t('Kodu və ya tarixi yoxlayın','Проверьте код или дату','Check the code or date')
        : t('Bu kassada hələ satış görünmür','На этой кассе пока нет продаж','No sales at this till yet')}</p>
    </div>
    {(query || date) && <button type="button" onClick={()=>{setQuery('');setDate('');setPage(0);searchRef.current?.focus()}}>
      {t('Filtrləri təmizlə','Сбросить фильтры','Clear filters')}
    </button>}
  </div>}
  {!error&&<div className="returns-receipts" aria-busy={loading}>{rows.map(sale=><article key={sale.id} className={sale.refunded?'is-returned':''}>
   <div className="returns-code"><small>{t('Qaytarma kodu','Код возврата','Return code')}</small><strong>{receiptLookupCode(sale.receiptNo)}</strong></div>
   <div className="returns-receipt-copy"><h3>{sale.receiptNo}</h3><time>{when(sale.createdAt)}</time><p>{sale.customerName||state.registers.find(r=>r.id===sale.registerId)?.name||'—'} · {sale.items.length} {t('sətir','строк','lines')}</p></div>
   <div className="returns-amount"><strong>{money(sale.refunded?sale.totalMinor:remaining(sale),lang)}</strong><span>{sale.refunded?t('Qaytarılıb','Возвращён','Returned'):sale.refunds?.length?t('Qalan məbləğ','Остаток','Remaining'):tr(lang,sale.payment.method)}</span></div>
   <button type="button" disabled={loading} onClick={()=>open(sale)}><ReceiptText size={18} aria-hidden="true"/>{t('Çeki aç','Открыть чек','Open receipt')}</button>
  </article>)}</div>}
  {(page > 0 || hasMore) && <nav className="returns-pages" aria-label={t('Çek səhifələri','Страницы чеков','Receipt pages')}><button type="button" disabled={loading||page===0} onClick={()=>setPage(p=>Math.max(0,p-1))}><ChevronLeft/>{t('Əvvəlki','Назад','Previous')}</button><span>{page+1}</span><button type="button" disabled={loading||!hasMore} onClick={()=>setPage(p=>p+1)}>{t('Sonrakı','Далее','Next')}<ChevronRight/></button></nav>}
  {selected&&<Modal title={t('Geri qaytarmanı yoxlayın','Проверьте возврат','Review the return')} subtitle={selected.receiptNo} wide onClose={close}>
   <div className="returns-review"><div className="returns-review-code"><span>{t('Qaytarma kodu','Код возврата','Return code')}</span><b>{receiptLookupCode(selected.receiptNo)}</b><time>{when(selected.createdAt)}</time></div>
   <dl><div><dt>{t('Kassa','Касса','Till')}</dt><dd>{state.registers.find(r=>r.id===selected.registerId)?.name||selected.registerId}</dd></div><div><dt>{t('Kassir','Кассир','Cashier')}</dt><dd>{staff.find(s=>s.id===selected.cashierId)?.name||'—'}</dd></div><div><dt>{t('Ödəniş','Оплата','Payment')}</dt><dd>{tr(lang,selected.payment.method)}</dd></div></dl>
   <div className="returns-review-items">{selected.items.map((line,index)=>{const original=line as CartLine&{lineTotalMinor?:number};return <div key={line.saleItemId??index}><span>{products.get(line.productId)?.name[lang]||products.get(line.productId)?.name.az||t('Məhsul','Товар','Product')}<small>× {line.qtyMilli?line.qtyMilli/1000:line.qty}</small></span><b>{original.lineTotalMinor==null?'—':money(original.lineTotalMinor,lang)}</b></div>})}</div>
   <div className="returns-review-total"><span>{selected.refunded?t('Qaytarılmış çek','Возвращённый чек','Returned receipt'):t('Qaytarılacaq məbləğ','Сумма возврата','Return amount')}</span><strong>{money(selected.refunded?0:remaining(selected),lang)}</strong></div>
   {!selected.refunded&&<p className="returns-review-note">{t('Qalan mallar anbara qayıdır. Müdir təsdiqi tələb olunur.','Оставшиеся товары вернутся на склад. Нужно подтверждение руководителя.','Remaining items return to stock. Manager approval is required.')}</p>}
   {refundError&&<p role="alert" className="returns-error">{refundError}</p>}
   <div className="returns-review-actions"><button type="button" disabled={busy} onClick={close}>{t('Bağla','Закрыть','Close')}</button>{!selected.refunded&&<button type="button" className="returns-confirm" disabled={busy} onClick={()=>void confirm()}><Check/>{busy?t('Təsdiqlənir…','Подтверждение…','Confirming…'):t('Qaytarmanı təsdiqlə','Подтвердить возврат','Confirm return')}</button>}</div>
   </div>
  </Modal>}
 </div>;
}

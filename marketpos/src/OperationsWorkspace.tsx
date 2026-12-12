import { BakeryCosting } from './bakery/BakeryCosting';
import './operations1570.css';
import { LayoutGrid, X, PanelTopClose, PanelTopOpen, Settings } from 'lucide-react';
import './workflow1535.css';
import { useEffect, useState, useRef, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { MarketDirectory, SectionVisual } from './MarketDirectory';
import { marketOperations } from './MarketOperations';
import { OpsFrame } from './OpsFrame';
import { ProfitSummary } from './ProfitSummary';
import { TransfersPage } from './TransfersPage';
import { DocumentsPage } from './DocumentsPage';
import { BranchStockView, BranchRegisters, type BranchStockMode } from './BranchStockView';
import { Modal } from './forms';
import { opsText } from './opsApi';
import type { Lang, Product, SessionUser } from './types';

export type RemoteObject = { objectId: string; deviceId: string; name: string; product: 'market' | 'restaurant' };

/**
 * Əməliyyatlar (1.5.32): one row of tabs under the top bar - the warehouse
 * frame's pages (#/operations?tab=) and Market's own pages side by side, with
 * no second header. With `remote`, the frame shows another object's till over
 * the internet and Market's local pages are left out.
 */
export function OperationsWorkspace({session,lang,notify,products=[],initial='warehouse',registers,users,canUsers,remote=null,stockView=null,can=()=>true,objectSwitch=null,onSettings,onTabChange}:{products?:Product[];onTabChange?:(tab:string)=>void;onSettings?:()=>void;stockView?:BranchStockMode|null;session:SessionUser;lang:Lang;notify:(text:string)=>void;initial?:string;registers:ReactNode;users:ReactNode;canUsers:boolean;remote?:RemoteObject|null;can?:(keys:string[])=>boolean;objectSwitch?:ReactNode}) {
 const first=initial==='registers'?'kassa':initial==='warehouse'||initial==='catalog'?'':initial;
 const [tab,setTab]=useState(first),[opened,setOpened]=useState<string[]>(first?[first]:[]),[tabsHidden,setTabsHidden]=useState(false);
 const openTab=(id:string)=>{setOpened(old=>old.includes(id)?old:[...old,id]);setTab(id);};
 const closeTab=(id:string)=>{setOpened(old=>old.filter(x=>x!==id));if(tab===id)setTab('');};
 useEffect(()=>{const open=()=>openTab('documents');window.addEventListener('market:document-open',open);return()=>window.removeEventListener('market:document-open',open);},[]);
 const [shiftRegister,setShiftRegister]=useState(''),[cashRevision,setCashRevision]=useState(0);
 useEffect(()=>{const open=(e:Event)=>{const id=(e as CustomEvent<string>).detail;if(typeof id==='string'&&id){openTab('kassa');setShiftRegister(id);}};window.addEventListener('market:register-open',open);return()=>window.removeEventListener('market:register-open',open);},[]);
 useEffect(()=>{const close=(e:Event)=>{const id=(e as CustomEvent<string>).detail;if(typeof id==='string')closeTab(id);};window.addEventListener('market:work-close',close);return()=>window.removeEventListener('market:work-close',close);},[tab]);
 const t=(a:string,r:string,e:string)=>opsText(lang,a,r,e);
 // frame: a page of the warehouse frame; otherwise Market's own page (local only).
 // rights: the Market rights that open the tab (any one) - a tab the user may not use is not shown.
 const tabs = marketOperations(lang).filter(item =>
  can(item.rights) && (item.id !== 'users' || canUsers) &&
  (stockView ? ['goods','stock','kassa'].includes(item.id)
    : remote ? item.frame || ['receiving', 'transfers'].includes(item.id) && remote.product === 'market' : true));
 useEffect(()=>{
  if (first) openTab(first);
  else setTab('');
 },[first]);
 const current = tabs.find(x => x.id === tab);
 useEffect(() => onTabChange?.(current?.id ?? ''), [current?.id]);
 const remoteFrame=useRef<HTMLIFrameElement>(null),previousTab=useRef(tab);
 useEffect(()=>{if(remote&&previousTab.current==='transfers'&&tab!=='transfers'){
  const child=remoteFrame.current?.contentWindow as (Window&{__psBranchCache?:{refresh:()=>void}})|null;
  child?.__psBranchCache?.refresh();
 }previousTab.current=tab;},[tab,remote?.deviceId]);
 const openedTabs = opened.map(id => tabs.find(item => item.id === id)).filter(item => item != null);
 const workNav = <div className="ops-workbar">
   <button type="button" className={'ops-catalog-button ' + (!current ? 'active' : '')} onClick={() => setTab('')}>
     <LayoutGrid size={18} aria-hidden="true"/> {t('Kataloq','Разделы','Sections')}
   </button>
   {!!openedTabs.length && !tabsHidden && <div className="ops-open-tabs" role="tablist" aria-label={t('Açıq bölmələr','Открытые разделы','Open sections')}>
     {openedTabs.map(item => <div className={'ops-work-tab ' + (tab === item.id ? 'active' : '')} key={item.id}>
       <button role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}>
         <item.icon size={16} aria-hidden="true"/>{item.name}
       </button>
       <button type="button" className="ops-tab-close" onClick={() => closeTab(item.id)}
         aria-label={t(`${item.name} vərəqini bağla`, `Закрыть: ${item.name}`, `Close ${item.name}`)}><X size={16}/></button>
     </div>)}
   </div>}
   <div className="ops-workbar-end">
     {objectSwitch}
     {onSettings && <button type="button" onClick={onSettings} title={t('Parametrlər','Настройки','Settings')}
       aria-label={t('Parametrlər','Настройки','Settings')}><Settings size={18}/></button>}
     {!!openedTabs.length && <button type="button" aria-expanded={!tabsHidden} onClick={() => setTabsHidden(!tabsHidden)}
       aria-label={tabsHidden ? t('Vərəqləri göstər','Показать вкладки','Show tabs') : t('Vərəqləri gizlət','Скрыть вкладки','Hide tabs')}>
       {tabsHidden ? <PanelTopOpen size={18}/> : <PanelTopClose size={18}/>}
     </button>}
   </div>
 </div>;

 const renderPage=(current:typeof tabs[number])=>{
  if (stockView) return current.id === 'kassa'
    ? <BranchRegisters lang={lang} token={session.sessionToken} mode={stockView}/>
    : <BranchStockView lang={lang} token={session.sessionToken} mode={stockView} canEdit={can(['EDIT_STOCK','STOCK_ADJUSTMENT'])}/>;
  if (remote) {
    if (current.id === 'transfers') return <TransfersPage session={session} lang={lang} remote={remote}/>;
    const receiving = current.id === 'receiving';
    const query = new URLSearchParams({ device: remote.deviceId, product: remote.product, lang });
    if (receiving) query.set('receive', '1');
    return <iframe ref={tab === current.id ? remoteFrame : undefined} className="ops-frame" title={remote.name + ' · ' + current.name}
      src={`./cloud-branches/${remote.product === 'market' ? 'remote-market' : 'remote'}/index.html?${query}#/operations?tab=${receiving ? 'purchases' : current.id}`}/>;
  }
  if (current.id==='costing') return <BakeryCosting products={products} lang={lang}/>;
  if (current.id==='receiving') return <OpsFrame session={session} lang={lang} notify={notify} initialTab="purchases" startReceipt/>;
   return <>
   {current.id==='income'&&<ProfitSummary lang={lang}/>}
   {current.frame?<OpsFrame key={`${current.id}-${cashRevision}`} lang={lang} session={session} notify={notify} initialTab={current.id}/>:current.id==='transfers'?<TransfersPage session={session} lang={lang}/>:current.id==='documents'?<DocumentsPage session={session} lang={lang}/>:users}
  </>;
 };
 return <div className={'operations-workspace'+(remote?' is-remote':'')+(!current?' ops-catalog-page':'')}>
 {workNav}
 {current && <header className="ops-module-heading">
   <SectionVisual name={current.image} icon={current.icon}/><h2>{current.name}</h2>
 </header>}
 <div hidden={Boolean(current)}><MarketDirectory title={t('Əməliyyatlar','Операции','Operations')}
  description={t('Mal qəbulundan satışa qədər mağazanın gündəlik işi','Ежедневная работа от приёмки до продажи','Daily work from receiving to sales')}
  lang={lang} entries={tabs.map(item => ({...item, open: () => openTab(item.id)}))}/></div>
 {opened.map(id=>{const item=tabs.find(x=>x.id===id);return item?<section className="ops-tab-page" key={id} hidden={tab!==id} role="tabpanel" aria-label={item.name}>{renderPage(item)}</section>:null;})}
 {!remote&&!stockView&&shiftRegister&&isValidElement(registers)&&<Modal subtitle="Seçilmiş kassanın növbəsi və hesabatları" title="Kassa · Növbə və X/Z" onClose={()=>{setShiftRegister('');setCashRevision(r=>r+1);}} wide>{cloneElement(registers as ReactElement<{focusRegisterId?:string;compact?:boolean}>,{focusRegisterId:shiftRegister,compact:true})}</Modal>}
 </div>;
}

import {useEffect,useState} from 'react';
import {CreditCard,RefreshCw,ArrowLeft,LogOut} from 'lucide-react';
import type {ActivationStatus,Lang} from './types';
import './market-billing.css';

export type PaymentMode='manual'|'automatic';
type BillingStatus={activationMode?:ActivationStatus['mode'];subscriptions:{monthlyAmountMinor:number;paidUntil:string|null;state:string;hasAccess?:boolean;accessStatus?:string;accessUntil?:string|null;hasPaidSubscription?:boolean;autoRenew?:boolean;renewalNotice?:{title:string;body:string}|null;lastPaymentStatus?:string|null}[];billingOnly:boolean;paymentsAvailable:boolean;recurringAvailable?:boolean;enforcementEnabled?:boolean};
/** The till's own warning from its signed licence date (1.5.74): shown when the server is out of reach. */
export function offlineNotice(a:{validUntil?:number;now?:number;billingManaged?:boolean;billingAccessMode?:string}|null|undefined){
 if(!a?.billingManaged||a.billingAccessMode==='free'||!(Number(a.validUntil)>0))return null;
 const left=Number(a.validUntil)-Number(a.now||Date.now());
 return left<=0?{expired:true,left:0}:left<=3*86400000?{expired:false,left}:null;
}
export function MarketBilling({compact=false,lang='az',onManage}:{compact?:boolean;lang?:Lang;onManage?:()=>void}){
 const [data,setData]=useState<BillingStatus|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[mode]=useState<PaymentMode>('automatic'),[local,setLocal]=useState<ActivationStatus|null>(null);
 const t=(az:string,ru:string,en:string)=>lang==='ru'?ru:lang==='en'?en:az;
 useEffect(()=>{if(!window.marketSystem?.billing)return;let alive=true;
  const load=()=>{void window.marketSystem!.activation?.status().then(a=>{if(alive)setLocal(a);}).catch(()=>undefined);void window.marketSystem!.billing.status().then(d=>{if(alive){setData(d);setError('');}}).catch(()=>{if(alive)setError(t('İcazə məlumatı alınmadı. Bağlantını yoxlayın.','Не удалось загрузить подписку. Проверьте соединение.','Could not load billing. Check your connection.'));});};
  load();const timer=setInterval(()=>{if(document.visibilityState==='visible')load();},15000);window.addEventListener('focus',load);return()=>{alive=false;clearInterval(timer);window.removeEventListener('focus',load);};
 },[lang]);
 const sub=data?.subscriptions[0];
 async function open(){if(busy)return;if(onManage){onManage();return;}setBusy(true);setError('');try{await window.marketSystem?.billing.open(mode);}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}}
 if (data?.activationMode === 'revoked' || local?.mode === 'revoked') {
  return compact ? null : <section className="mp-billing"><p role="status">{t('Cihaz deaktivdir.', 'Устройство отключено.', 'This device is deactivated.')}</p></section>;
 }
 if (sub?.accessStatus === 'free' || (!sub && local?.billingAccessMode === 'free' && local.mode === 'active')) {
  return compact ? null : <section className="mp-billing"><h2>Market POS</h2><p role="status">{t('Pulsuz istifadə aktivdir.', 'Бесплатный доступ активен.', 'Free access is active.')}</p></section>;
 }
 if (!sub && local?.billingAccessMode === 'free' && local.mode === 'expired') {
  return <section className={compact ? 'mp-billing-banner' : 'mp-billing'}><span role="status">{t('Pulsuz icazəni yeniləmək üçün internetə qoşulun.', 'Подключитесь к интернету, чтобы обновить бесплатный доступ.', 'Connect to the internet to refresh free access.')}</span></section>;
 }
 const warn=offlineNotice(local);
 if(!sub&&compact&&warn){const until=new Date(Number(local!.validUntil)).toLocaleString(lang==='ru'?'ru-RU':lang==='en'?'en-GB':'az-AZ',{timeZone:'Asia/Baku'}),days=Math.max(1,Math.ceil(warn.left/86400000));
  return <aside className="mp-billing-banner" role="status"><CreditCard size={20}/><strong>Market POS</strong><span>{warn.expired?t('İcazəni yeniləmək üçün internetə qoşulun. Məlumatlara baxmaq mümkündür.','Подключитесь к интернету, чтобы обновить доступ. Просмотр данных доступен.','Connect to the internet to refresh access. You can still view data.'):t(`İcazə ${until} tarixində bitir (${days} gün qalıb).`,`Доступ истекает ${until} (дней: ${days}).`,`Access ends on ${until} (${days} day(s) left).`)}</span></aside>;}
 if(!sub)return compact?null:<section className="mp-billing"><p role={error?'alert':'status'}>{error||(!data?t('Abunəlik yoxlanılır…','Проверка подписки…','Checking subscription…'):t('Bu hesaba Market POS abunəliyi təyin edilməyib. İdarəçi ilə əlaqə saxlayın.','Подписка Market POS не назначена. Обратитесь к администратору.','No Market POS subscription assigned. Contact your administrator.'))}</p></section>;
 if(sub.accessStatus==='trial')return compact?null:<section className="mp-billing"><h2>Market POS</h2><p role="status">{t('Pulsuz istifadə müddəti: ','Бесплатный доступ до: ','Free access until: ')+(sub.accessUntil?new Date(sub.accessUntil).toLocaleString('az-AZ'):'—')}</p></section>;
 if(compact&&sub.state==='active'&&sub.hasPaidSubscription&&!sub.renewalNotice)return null;
 const amount=(sub.monthlyAmountMinor/100).toFixed(2)+' ₼';
 if(compact)return <aside className="mp-billing-banner"><CreditCard size={20}/><strong>Market POS · {amount}/{t('ay','мес.','month')}</strong><span>{sub.state==='expired'?t('Müddət bitib. Yeni satış üçün ödəniş edin.','Подписка истекла. Оплатите для новых продаж.','Subscription expired. Pay to resume sales.'):(sub.renewalNotice?.body||t('Aylıq avtomatik abunə','Автоматическая подписка','Automatic monthly subscription'))}</span><button type="button" disabled={busy} onClick={()=>void open()}>{t('Abunəliyi idarə et','Управление подпиской','Manage subscription')}</button>{error&&<small role="alert">{error}</small>}</aside>;
 return <section className="mp-billing"><header><CreditCard/><div><h2>Market POS</h2><p>{amount} / {t('təqvim ayı','календарный месяц','calendar month')}</p></div></header>
  <p className="mp-billing-state">{sub.state==='active'?t('Ödənilmiş son tarix: ','Оплачено до: ','Paid through: ')+(sub.paidUntil?new Date(sub.paidUntil).toLocaleString(lang==='ru'?'ru-RU':lang==='en'?'en-GB':'az-AZ'):'—'):sub.state==='expired'?t('Abunəliyin müddəti bitib. Ödəniş edin.','Подписка истекла. Необходима оплата.','Subscription expired. Payment required.'):t('Ödənilmiş abunəliyiniz yoxdur. Ödəniş üsulunu seçin.','Нет оплаченной подписки. Выберите способ оплаты.','No paid subscription. Choose a payment method.')}</p>
  {sub.lastPaymentStatus==='failed'&&sub.state!=='active'&&<p className="mp-billing-error" role="alert">{t('Son ödəniş alınmayıb. Kartı yeniləyə və ya bir aylıq ödəniş edə bilərsiniz.','Последний платёж не прошёл. Обновите карту или оплатите один месяц.','The last payment failed. Update your card or pay for one month.')}</p>}
  <div className="mp-billing-note"><strong>Aylıq avtomatik abunə</strong><p>Kartınızı bank səhifəsində bir dəfə bağlayın. Hər ay razılığınızla yenilənir. Yenilənməyə 3 gün qalmış məlumat veriləcək.</p></div>
  {sub.renewalNotice&&<p className="mp-billing-note" role="status">{sub.renewalNotice.body}</p>}
  {!data?.paymentsAvailable&&<p className="mp-billing-note">{t('Epoint API aktivləşməsi gözlənilir. Hazırlıq dövründə istifadə davam edir; təsdiqsiz ödəniş yazılmır.','Ожидается активация API Epoint. Доступ пока сохраняется; неподтверждённая оплата не засчитывается.','Epoint API activation is pending. Setup access continues; unverified payments are not credited.')}</p>}
  <button className="mp-billing-pay" type="button" disabled={busy} onClick={()=>void open()}>{busy?t('Açılır…','Открывается…','Opening…'):t('Ödənişə keç','Перейти к оплате','Continue to payment')}</button>
  <p className="mp-billing-note">{t('Bank təsdiqindən sonra bir ay açılır. Ödənilmiş müddət bitəndə yeni satışlar bağlanır. Baxış və ixrac saxlanılır.','Месяц доступа открывается после подтверждения банка. По окончании оплаты новые продажи блокируются; просмотр и экспорт доступны.','One month unlocks after bank confirmation. Both methods block new sales at expiry; viewing and export remain available.')}</p>
  {data?.billingOnly&&sub.state==='active'&&<p role="status">{t('Ödəniş təsdiqləndi. Davam etmək üçün hesabınıza yenidən daxil olun.','Оплата подтверждена. Войдите в аккаунт снова.','Payment confirmed. Sign in again to continue.')}</p>}{error&&<p className="mp-billing-error" role="alert">{error}</p>}
 </section>;
}
export function SubscriptionPaymentScreen({lang,onClose,onCheck,onSwitch,closeLabel}:{lang:Lang;closeLabel?:string;onClose?:()=>void;onCheck:()=>void;onSwitch?:()=>void}){
 const t=(az:string,ru:string,en:string)=>lang==='ru'?ru:lang==='en'?en:az;
 const [checking,setChecking]=useState(false),[result,setResult]=useState('');
 async function check() {
  if (checking) return;
  setChecking(true);
  setResult('');
  try {
    const data = await window.marketSystem?.billing.status(true);
    const sub = data?.subscriptions[0];
    if (data?.activationMode === 'revoked') {
      setResult(t('Cihaz deaktivdir.', 'Устройство отключено.', 'This device is deactivated.'));
    } else if (sub?.accessStatus === 'free') {
      setResult(t('Pulsuz istifadə aktivdir.', 'Бесплатный доступ активен.', 'Free access is active.'));
    } else if (sub?.hasAccess ?? sub?.hasPaidSubscription) {
      setResult(t('İstifadə icazəsi təsdiqləndi.', 'Доступ подтверждён.', 'Access confirmed.'));
    } else {
      setResult(t('Ödəniş tələb olunur.', 'Требуется оплата.', 'Payment is required.'));
    }
    onCheck();
  } catch {
    setResult(t('İcazəni yoxlamaq alınmadı. Bağlantını yoxlayın.', 'Не удалось проверить доступ. Проверьте соединение.', 'Could not check access. Check your connection.'));
  } finally {
    setChecking(false);
  }
 }
 return <div className="mp-subscription-screen" role="dialog" aria-modal="true" aria-label={t('Market POS abunəliyi','Подписка Market POS','Market POS subscription')}><div className="mp-subscription-card"><div className="mp-subscription-brand"><img src="./assets/brand-mark.png" alt="Possistem"/><span>POSSİSTEM / MARKET POS</span></div><h1>{t('Abunəlik və ödəniş','Подписка и оплата','Subscription and payment')}</h1><MarketBilling lang={lang}/>{result&&<p role="status">{result}</p>}<footer><button type="button" disabled={checking} onClick={()=>void check()}><RefreshCw size={18}/>{checking?t('Yoxlanılır…','Проверка…','Checking…'):t('İcazəni yenilə','Обновить доступ','Refresh access')}</button>{onClose&&<button type="button" onClick={onClose}><ArrowLeft size={18}/>{closeLabel||t('Məlumatlara bax','Просмотр данных','View data')}</button>}{onSwitch&&<button type="button" onClick={onSwitch}><LogOut size={18}/>{t('Hesaba yenidən giriş','Войти снова','Sign in again')}</button>}</footer></div></div>;
}

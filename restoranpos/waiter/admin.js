/* POS_WAITER_PHONES_1124 */
// Parametrlər → Personal telefonları: APK download QR, the pairing QR the staff app scans,
// per employee (any role) the 6-digit PIN and tables, and the sign-in journal (who, which phone, when).
const PS_ROLE_AZ={administrator:"Administrator",manager:"Menecer",supervisor:"Zal rəhbəri",cashier:"Kassir",waiter:"Ofisiant",kitchen:"Mətbəx",storekeeper:"Anbardar"};
const psRoleName=r=>PS_ROLE_AZ[r]||r||"";
async function psPhonesCall(payload){const r=await window.possistemPhones?.call(payload);if(!r?.success)throw Error(r?.error?.message||psAdminText("Personal telefonları açılmadı","Personel telefonları açılamadı","Staff phones unavailable"));return r.data;}
function PsWaiterStaffRow({w,data,busy,save,remove}){
 const h=psH,t=psAdminText,mine=data.staff?.[w.id],[pin,setPin]=reactExports.useState(""),[tables,setTables]=reactExports.useState(mine?.tables||[]);
 const payNow=mine?.pay??w.role!=="waiter",[pay,setPay]=reactExports.useState(payNow);
 reactExports.useEffect(()=>{if(mine){setTables(mine.tables||[])}},[JSON.stringify(mine?.tables||[])]);
 reactExports.useEffect(()=>setPay(payNow),[payNow]);
 const owner=id=>Object.entries(data.staff||{}).find(([uid,s])=>uid!==w.id&&(s.tables||[]).includes(id));
 const areas=[...new Set(data.tables.map(x=>x.areaName))];
 const toggle=id=>setTables(list=>list.includes(id)?list.filter(x=>x!==id):[...list,id]);
 const hasPin=!!mine?.hasPin,pinOk=/^\d{6}$/.test(pin);
 const dirty=pinOk||(hasPin&&(pay!==payNow||JSON.stringify([...tables].sort())!==JSON.stringify([...(mine.tables||[])].sort())));
 const random=()=>{let p="";do{p=String(Math.floor(100000+Math.random()*900000))}while(/^(\d)\1{5}$/.test(p)||"01234567890".includes(p)||"09876543210".includes(p));setPin(p)};
 return h("article",{className:"ps-phones-staff"},
  h("header",null,h("span",{className:"ps-phones-avatar",style:{background:w.color||"#253c77"}},String(w.fullName||"?").split(/\s+/).map(x=>x[0]).slice(0,2).join("")),h("strong",null,w.fullName,h("small",{className:"ps-phones-role"},psRoleName(w.role))),mine?.online?h("span",{className:"ps-qr-state",title:(mine.phones||[]).map(p=>p.model+" · "+(p.via==="internet"?"internet":"Wi-Fi")).join(", ")},t("Telefonda","Telefonda","On phone"),mine.phones?.[0]?" · "+mine.phones[0].model:""):hasPin?h("span",{className:"ps-phones-muted"},t("PIN verilib","PIN verildi","Has PIN")):h("span",{className:"ps-phones-muted"},t("PIN yoxdur","PIN yok","No PIN"))),
  h("div",{className:"ps-phones-cred"},
   h("label",{className:"ps-qr-field"},hasPin?t("Yeni PIN (dəyişmək üçün)","Yeni PIN","New PIN"):t("PIN (6 rəqəm)","PIN (6 hane)","PIN (6 digits)"),h("input",{type:"text",inputMode:"numeric",maxLength:6,value:pin,autoComplete:"off",spellCheck:false,placeholder:hasPin?"••••••":"",className:"ps-phones-pin",onChange:e=>setPin(e.target.value.replace(/\D/g,"").slice(0,6))})),
   h("button",{type:"button",className:"ps-phones-random",disabled:busy,onClick:random},t("Təsadüfi PIN","Rastgele PIN","Random PIN"))),
  h("p",{className:"ps-qr-help"},t("İşçi telefonda yalnız bu 6 rəqəmi yazır. Telefonda nə edə biləcəyini onun rolu həll edir (İşçilər → Rollar). Hər işçinin PIN-i fərqli olmalıdır.","Personel telefonda sadece bu 6 haneyi yazar.","The employee types only these 6 digits; their role decides what the phone allows.")),
  h("label",{className:"ps-phones-pay"},h("input",{type:"checkbox",checked:pay,onChange:e=>setPay(e.target.checked)}),h("span",null,t("Telefonda ödəniş alsın (nağd, kart, hesabı bölmək)","Telefonda ödeme alsın","Takes payment on the phone"),h("small",null,t("Rolunda «Ödəniş almaq» icazəsi də olmalıdır. Söndürülübsə, telefonda «Kassirdən ödəniş istə» görünür.","Rolde ödeme izni de olmalı.","The role also needs the payment permission.")))),
  h("div",{className:"ps-phones-tables"},h("strong",null,t("Masaları","Masaları","Tables"),": ",tables.length?tables.length:t("hamısı (təyin edilməyib)","hepsi","all")),
   areas.map(a=>h("div",{key:a,className:"ps-phones-area"},h("span",null,a),h("div",null,data.tables.filter(x=>x.areaName===a).map(x=>{const taken=owner(x.id);return h("button",{key:x.id,type:"button","aria-pressed":tables.includes(x.id),className:"ps-phones-table"+(tables.includes(x.id)?" is-on":"")+(taken?" is-taken":""),title:taken?t("İndi: ","Şu an: ","Now: ")+(data.waiters.find(v=>v.id===taken[0])?.fullName||""):"",onClick:()=>toggle(x.id)},x.label)}))))),
  h("div",{className:"ps-qr-actions"},h("button",{type:"button",className:"primary",disabled:busy||!dirty||(!hasPin&&!pinOk),onClick:async()=>{if(await save({userId:w.id,pin,tables,pay}))setPin("")}},t("Yadda saxla","Kaydet","Save")),pin&&!pinOk?h("span",{className:"ps-phones-muted"},t("PIN 6 rəqəm olmalıdır","PIN 6 hane olmalı","PIN must be 6 digits")):null,mine&&h("button",{type:"button",disabled:busy,onClick:()=>remove(w.id)},t("Telefon girişini bağla","Telefon girişini kapat","Remove phone login"))));
}
function PsWaiterPhones(){
 const h=psH,[data,setData]=reactExports.useState(null),[busy,setBusy]=reactExports.useState(false),[error,setError]=reactExports.useState(""),[confirmRotate,setConfirmRotate]=reactExports.useState(false);
 const run=async(payload,done)=>{setBusy(true);setError("");try{setData(await psPhonesCall(payload));done&&toast(done,"success");return true;}catch(e){setError(e.message);return false;}finally{setBusy(false);setConfirmRotate(false)}};
 reactExports.useEffect(()=>{void run({action:"get"});const t=setInterval(()=>{if(!document.hidden)psPhonesCall({action:"get"}).then(setData).catch(()=>{})},20000);return()=>clearInterval(t)},[]);
 const t=(az,tr,en)=>psAdminText(az,tr,en);
 const qr=(src,label)=>h("figure",{className:"ps-phones-qr"},h("img",{src,alt:label,width:200,height:200}),h("figcaption",null,label));
 return h("section",{className:"ps-qr-settings ps-phones"},
  h("div",{className:"ps-qr-heading"},h("div",null,h("h2",null,t("Personal telefonları","Personel telefonları","Staff phones")),h("p",{className:"ps-qr-help"},t("Bir tətbiq bütün işçilər üçündür: ofisiant sifariş qəbul edir, kassir ödəniş alır, menecer endirim verir və hesabata baxır. Hər kəs öz PIN-i ilə girir, nə görəcəyini rolu həll edir. Yemək hazır olanda, qonaq ofisiant və ya hesab istəyəndə, QR ilə ödəyəndə həmin masanın ofisiantına səsli bildiriş gəlir. Telefon restoranın Wi-Fi-ında bu kompüterə birbaşa qoşulur; Wi-Fi olmayanda internet üzərindən (possistem.az) işləyir.","Garsonlar telefondan masaları görür ve siparişi mutfağa gönderir.","Waiters see their tables and send orders to the kitchen from their phones."))),
   data&&!data.terminal&&h("span",{className:"ps-qr-state"},data.enabled?t("Açıq","Açık","On"):t("Bağlı","Kapalı","Off"))),
  error&&h("div",{className:"ps-qr-error",role:"alert"},error),
  !data?h("p",{className:"ps-qr-help"},t("Yüklənir…","Yükleniyor…","Loading…")):data.terminal?h("div",{className:"ps-qr-error"},t("Bu kompüter əsas kompüterə qoşulub. Personal telefonlarını əsas kompüterdə (Parametrlər → Personal telefonları) qoşun.","Telefonları ana bilgisayarda bağlayın.","Pair phones on the main computer.")):
  h(reactExports.Fragment,null,
  h("div",{className:"ps-phones-steps"},
   h("article",{className:"ps-phones-step"},h("h3",null,"1. ",t("Tətbiqi telefona yükləyin","Uygulamayı yükleyin","Install the app")),
    h("p",{className:"ps-qr-help"},t("Telefonun kamerası ilə kodu skan edin və APK faylını açın (Android 8 və yeni). Telefon «naməlum mənbə» icazəsi istəsə, icazə verin.","Kodu telefon kamerasıyla okutun.","Scan with the phone camera and open the APK (Android 8+).")),
    data.apkQr?qr(data.apkQr,t("POSSİSTEM Personal · Android","POSSİSTEM Personel · Android","POSSİSTEM Staff · Android")):null,
    h("p",{className:"ps-phones-url"},data.apkUrl)),
   h("article",{className:"ps-phones-step"},h("h3",null,"2. ",t("Telefonu bu kassaya qoşun","Telefonu bağlayın","Pair the phone")),
    !data.enabled?h("div",null,h("p",{className:"ps-qr-help"},t("Açandan sonra burada qoşulma kodu görünəcək. İşçi tətbiqdə «QR kodu skan et» basıb onu oxudur, sonra öz 6 rəqəmli PIN-i ilə daxil olur.","Açınca bağlantı kodu görünür.","A pairing code appears once switched on.")),h("button",{type:"button",className:"primary",disabled:busy,onClick:()=>run({action:"enable"})},t("Personal telefonlarını aç","Personel telefonlarını aç","Turn on staff phones"))):
    h("div",null,
     data.pairingQr?qr(data.pairingQr,t("Personal tətbiqində skan edin","Personel uygulamasında okutun","Scan in the staff app")):h("div",{className:"ps-qr-error"},t("Kompüter yerli şəbəkəyə qoşulmayıb. Wi-Fi və ya kabeli yoxlayın.","Bilgisayar ağa bağlı değil.","This computer is not on a local network.")),
     data.pairCode?h("div",{className:"ps-phones-code"},h("span",null,t("və ya rəqəmlə qoşun","veya kodla bağlanın","or pair with the code")),h("strong",{"aria-label":data.pairCode.split("").join(" ")},data.pairCode.slice(0,3)+" "+data.pairCode.slice(3)),h("small",null,t("QR oxunmursa: tətbiqdə «Kodla qoşul» basıb bu 6 rəqəmi yazın. Telefon bu kompüterlə eyni Wi-Fi-da olmalıdır. Kod 10 dəqiqədən bir dəyişir.","QR okunmazsa uygulamada «Kodla bağlan» basıp bu 6 haneyi yazın.","Can't scan? Tap «Pair with code» in the app and type these 6 digits."))):null,
     h("p",{className:"ps-phones-url"},(data.addresses||[]).join(" · ")),
     data.firewall===false?h("div",{className:"ps-qr-error ps-phones-fw"},h("p",null,t("Windows qoruma divarı (firewall) telefonların bu kompüterə Wi-Fi ilə qoşulmasını bağlaya bilər. «İcazə ver» basın və Windows soruşanda «Bəli» seçin.","Windows güvenlik duvarı telefonları engelleyebilir. «İzin ver»e basın.","Windows Firewall may block the phones. Press Allow.")),h("button",{type:"button",className:"primary",disabled:busy,onClick:()=>run({action:"firewall"},t("İcazə verildi","İzin verildi","Allowed"))},t("İcazə ver","İzin ver","Allow"))):null,
     h("p",{className:"ps-qr-help"},data.cloud?t("İnternet: açıq. Telefon Wi-Fi-a qoşula bilməyəndə sifarişlər possistem.az üzərindən gedir (bu kompüterdə internet olmalıdır).","İnternet: açık.","Internet: on."):t("İnternet: bu kassa sahibkar hesabına bağlı deyil, telefon yalnız Wi-Fi ilə işləyir.","İnternet: kapalı.","Internet: off.")),
     h("p",{className:"ps-qr-help"},t("Telefon itəndə «Açarı yenilə» basın: bütün telefonlar ayrılır, qalanlarını yenidən qoşursunuz.","Telefon kaybolursa anahtarı yenileyin.","Lost a phone? Rotate the key.")),
     h("div",{className:"ps-qr-actions"},
      confirmRotate?[h("span",{key:"q"},t("Bütün telefonlar ayrılsın?","Tüm telefonlar ayrılsın mı?","Unpair every phone?")),h("button",{key:"y",type:"button",className:"primary",disabled:busy,onClick:()=>run({action:"rotate"},t("Açar yeniləndi. Telefonları yenidən qoşun.","Anahtar yenilendi.","Key rotated."))},t("Bəli, açarı yenilə","Evet","Yes, rotate")),h("button",{key:"n",type:"button",disabled:busy,onClick:()=>setConfirmRotate(false)},t("İmtina","Vazgeç","Cancel"))]:
      [h("button",{key:"r",type:"button",disabled:busy,onClick:()=>setConfirmRotate(true)},t("Açarı yenilə","Anahtarı yenile","Rotate key")),h("button",{key:"o",type:"button",disabled:busy,onClick:()=>run({action:"disable"})},t("Söndür","Kapat","Turn off"))])))),
  h("section",{className:"ps-phones-staff-list"},h("h3",null,"3. ",t("İşçilər: PIN və masalar","Personel: PIN ve masalar","Staff: PIN and tables")),
   h("p",{className:"ps-qr-help"},t("Telefonla işləyəcək hər işçiyə 6 rəqəmli PIN verin. Ofisiantlara masalarını seçin (məs.: Masa 1–10): masanın bildirişləri yalnız ona gedir. Yeni işçini İşçilər bölməsində əlavə edin.","Her personele 6 haneli PIN verin.","Give each employee a 6-digit PIN.")),
   data.waiters?.length?data.waiters.map(w=>h(PsWaiterStaffRow,{key:w.id,w,data,busy,save:staff=>run({action:"staff",staff},t("Yadda saxlanıldı","Kaydedildi","Saved")),remove:userId=>run({action:"unstaff",userId},t("Telefon girişi bağlandı","Kapatıldı","Removed"))})):h("div",{className:"ps-qr-error"},t("İşçi yoxdur. İşçilər bölməsində işçi əlavə edin.","Personel yok.","No staff yet."))),
  h(PsPhonesJournal,{data})));
}
function PsPhonesJournal({data}){
 const h=psH,t=(az,tr,en)=>psAdminText(az,tr,en),rows=data.journal||[],who=id=>data.waiters?.find(w=>w.id===id);
 const when=at=>new Date(at).toLocaleString("az",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
 return h("section",{className:"ps-phones-staff-list"},h("h3",null,"4. ",t("Girişlər","Girişler","Sign-ins")),
  h("p",{className:"ps-qr-help"},t("Kim, hansı telefonla, nə vaxt girib-çıxıb. Səhv PIN cəhdləri də burada görünür. Son 100 qeyd.","Kim, hangi telefonla, ne zaman girdi.","Who signed in on which phone, and when.")),
  rows.length?h("table",{className:"ps-phones-journal"},h("thead",null,h("tr",null,[t("Vaxt","Zaman","Time"),t("İşçi","Personel","Employee"),t("Telefon","Telefon","Phone"),t("Nəticə","Sonuç","Result")].map(x=>h("th",{key:x},x)))),
   h("tbody",null,rows.map((r,i)=>h("tr",{key:i,className:r.ok?"":"is-bad"},h("td",null,when(r.at)),h("td",null,r.name||who(r.userId)?.fullName||"—",r.role?h("small",{className:"ps-phones-role"},psRoleName(r.role)):null),h("td",null,(r.model||"—")+" · "+(r.via==="internet"?"internet":"Wi-Fi")),h("td",null,r.ok?(r.out?t("Çıxdı","Çıktı","Signed out"):t("Girdi","Girdi","Signed in")):(r.reason||t("Səhv PIN","Hatalı PIN","Wrong PIN")))))))
  :h("p",{className:"ps-phones-muted"},t("Hələ giriş olmayıb.","Henüz giriş yok.","No sign-ins yet.")));
}

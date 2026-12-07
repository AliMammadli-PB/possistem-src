import {periodBounds} from '../understand.mjs';

// Owner questions the phrase rules answer wrongly ("xərc" read as the cash balance, "maya dəyəri" as a product name):
// 'analysis' = a whole-business review, 'fact:<kind>' = one of ownerFact's fixed answers, 'data' = one question for the SQL reader, 'sales:<command>' = the till's own sales report.
// `text` is already normalized (lower case, ə→e, ı→i …). Requests that change something are never taken here.
export function ownerTopic(text,raw=text){
 if(/\b(?:sil\w*|legv\w*|elave et\w*|deyis\w*|qeyd et\w*|qebul et\w*|aldim|aldiq|ode\b|odeyin|odedim|bagla\w*|cap et\w*|vur)\b/.test(text))return null;
 // "necə olur / haradadır" asks how to use the till, which the help answers
 if(/\bnece (?:olur|edim|edek|edilir|etmeli\w*)\b|\bharada\w*/.test(text))return null;
 // "statistikanı çıxar" asks for a list; "X hesabatı çıxar" prints a report and "kassanı çıxar" moves money, so those stay with the dialogue
 if(/\bcixar\w*/.test(text)&&!/\b(?:statistik\w*|siyahi\w*)/.test(text))return null;
 const topics=[/\bsatis\w*/,/\bgelir\w*/,/\bxerc\w*/,/\b(?:menfeet\w*|qazanc\w*)/,/\bkassa\w*/,/\b(?:isci\w*|personal\w*|ofisiant\w*|garson\w*)/,/\b(?:anbar\w*|stok\w*)/].filter(r=>r.test(text)).length;
 if(/\b(?:analiz\w*|tehlil\w*)/.test(text)&&topics>=2||topics>=5)return'analysis';
 // several requests in one message ("masa 1-də nə var, bugünkü satış nə qədərdir") are split and answered part by part by the dialogue
 const asks=String(raw).split(/[,;\n]+|\s(?:ve|və|həm də|hem de|sonra)\s/i).filter(p=>/\b(?:ne|nece\w*|hansi\w*|goster\w*|sil\w*|cixar\w*|et|edin|ver|var\w*|olub|edib|edir\w*|qeder\w*|nedir|bax\w*|isleyib|yeyib\w*|kimsen)\b/.test(p.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ə/g,'e').replace(/ı/g,'i'))).length;
 if(asks>=2)return null;
 const period=(text.match(/\b(?:dunen\w*|kecen hefte\w*|kecen ay\w*|bu hefte\w*|bu ay\w*)/)||[])[0];
 const sales=period?/^dunen/.test(period)?'dünənki satış':/^kecen hefte/.test(period)?'keçən həftə satış':/^kecen ay/.test(period)?'keçən ay satış':/^bu hefte/.test(period)?'bu həftə satış':'bu ay satış':'bugünkü satış';
 if(/\bx\b/.test(text)&&/\bhesa?bat\w*/.test(text))return'sales:'+sales;
 if(['nagd','kart','qr'].filter(w=>new RegExp(`\\b${w}\\w*`).test(text)).length>=2)return'sales:'+sales;
 if(/\bz\b/.test(text)&&/\bhesa?bat\w*/.test(text)&&/\b(?:dunen\w*|kecen\w*|evvelki\w*|son\w*|goster\w*|bax\w*|ver)\b/.test(text))return'fact:z';
 if(/\b(?:anbar\w*|stok\w*|qaliq\w*)/.test(text)&&/\bmenfi\w*/.test(text))return'fact:negative';
 if(/\byeniden sifaris\w*|\bsifaris etmeli\w*|\bne (?:almaliyam|almaliyiq|sifaris)\w*/.test(text)||/\b(?:anbar\w*|stok\w*|qaliq\w*)/.test(text)&&/\b(?:azal\w*|bitib|bitir\w*|qurtar\w*|minimum\w*)/.test(text))return'fact:stock';
 if(/\bborc\w*/.test(text)&&/\b(?:techizat\w*|tedarukcu\w*|supplier\w*|firma\w*|borcum\w*|borcumuz\w*)/.test(text))return'fact:debt';
 if(/\b(?:bu ay\w*|ayin)\b/.test(text)&&/\b(?:gelir\w*|xerc\w*|menfeet\w*|qazanc\w*|xalis)\b/.test(text)&&!/\bkecen ay/.test(text))return'fact:month';
 if(/\b(?:hansi|en)\b.*\b(?:mehsul|yemek)\w*.*\b(?:qazanc\w*|serfeli\w*|gelirli\w*)|\ben (?:cox |az )?(?:serfeli|gelirli|qazancli)\w*/.test(text))return/\b(?:az|zererli)\b/.test(text)?'fact:profit-worst':'fact:profit';
 if(/\bmuqayise\w*|\bxerc\w*|\b(?:menfeet\w*|qazanc\w*|xalis\b)|\bborc\w*|\bsatilmay\w*|\bsatilmamis\w*|\bmaya deyer\w*|\byeniden sifaris\w*|\bsifaris etmeli\w*|\bstatistika\w*|\bserfeli\w*|\bkateqoriya\w* .*\b(?:gelir|satis|qazanc)\w*|\bson \d+ gun\w*/.test(text))return'data';
 if(/\b(?:anbar\w*|stok\w*|qaliq\w*)/.test(text)&&/\b(?:azal\w*|menfi\w*|bitib|bitir\w*|qurtar\w*)/.test(text))return'data';
 // "bu gün gəlir dünənkindən çoxdur?": a comparison without the word müqayisə
 if(/\b\w+(?:dan|den) (?:cox|az|yaxsi|pis|artiq)\w*/.test(text))return'data';
 if(/\bumumi (?:satis|gelir|dovriyye)\w*|\b(?:satis|gelir|dovriyye)\w* (?:ne qeder\w*|nedir)\b/.test(text))return'sales:'+sales;
 if(/\ben (?:cox|az) satil\w*/.test(text)&&(period||/\b(?:bu ?gun\w*|\d+)\b/.test(text)))return'data';
 return null;
}

const money=(minor,language)=>(Number(minor||0)/100).toLocaleString(language==='en'?'en-GB':language==='tr'?'tr-TR':'az-AZ',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₼';
const qty=(milli,unit)=>`${(Number(milli||0)/1000).toLocaleString('az-AZ',{maximumFractionDigits:2})} ${unit||''}`.trim();
const bar=(value,max,width=16)=>{const n=max>0?Math.round(Math.max(0,value)/max*width):0;return'█'.repeat(n)+'░'.repeat(width-n);};
const change=(now,before)=>before?`${now>=before?'+':'−'}${Math.round(Math.abs(now-before)/before*100)}%`:now?'yeni':'0%';
const num=v=>Number(v||0);

/**
 * Today against yesterday from the till's own tables: sales, payments, expenses, recipe cost, profit, staff,
 * cash, open bills, stock and supplier debt, then the problems found and what to do about them.
 * `run(sql)` is the till's read-only query tool; every figure in the text comes from one of these queries.
 */
export async function ownerReport(run,{now=Date.now(),language='az'}={}){
 const {todayStart,day}=periodBounds(now),y=todayStart-day,sale="o.status IN ('paid','closed') AND o.deleted_at IS NULL";
 const per=`CASE WHEN o.closed_at>=${todayStart} THEN 'b' ELSE 'd' END`;
 const rows=async sql=>(await run(sql)).rows;
 const sales=await rows(`SELECT ${per} AS p, COUNT(*), SUM(o.total_minor), SUM(o.discount_minor), SUM(o.guest_count) FROM orders o WHERE ${sale} AND o.closed_at>=${y} GROUP BY p`);
 const pays=await rows(`SELECT CASE WHEN p.created_at>=${todayStart} THEN 'b' ELSE 'd' END AS d, p.method, SUM(p.amount_minor) FROM payments p WHERE p.status='approved' AND p.created_at>=${y} GROUP BY d, p.method`);
 const spend=await rows(`SELECT CASE WHEN created_at>=${todayStart} THEN 'b' ELSE 'd' END AS d, SUM(amount_minor), COUNT(*) FROM cash_movements WHERE kind='expense' AND deleted_at IS NULL AND created_at>=${y} GROUP BY d`);
 const cost=await rows(`SELECT ${per} AS p, SUM(oi.quantity*COALESCE((SELECT SUM(r.qty_milli*i.cost_minor)/1000.0 FROM menu_item_ingredients r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.menu_item_id=oi.product_id),0)) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE ${sale} AND o.closed_at>=${y} AND COALESCE(oi.status,'')<>'voided' GROUP BY p`);
 const staff=await rows(`SELECT u.full_name, COUNT(*), SUM(o.total_minor) FROM orders o JOIN users u ON u.id=o.user_id WHERE ${sale} AND o.closed_at>=${todayStart} GROUP BY u.id ORDER BY SUM(o.total_minor) DESC`);
 const top=await rows(`SELECT oi.name_snapshot, SUM(oi.quantity), SUM(oi.line_total_minor), SUM(oi.line_total_minor-oi.quantity*COALESCE((SELECT SUM(r.qty_milli*i.cost_minor)/1000.0 FROM menu_item_ingredients r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.menu_item_id=oi.product_id),0)) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE ${sale} AND o.closed_at>=${todayStart} AND COALESCE(oi.status,'')<>'voided' GROUP BY oi.product_id ORDER BY 3 DESC LIMIT 5`);
 const open=await rows(`SELECT COUNT(*), SUM(o.total_minor-o.paid_minor) FROM orders o WHERE o.status NOT IN ('paid','closed','voided','cancelled') AND o.deleted_at IS NULL`);
 const float=await rows(`SELECT opening_float_minor FROM business_days WHERE status='open' ORDER BY opened_at DESC LIMIT 1`);
 const stock=await rows(`SELECT i.name, i.unit, SUM(s.qty_milli), i.min_qty_milli FROM ingredients i JOIN stock_levels s ON s.ingredient_id=i.id WHERE i.active=1 GROUP BY i.id HAVING SUM(s.qty_milli)<0 OR SUM(s.qty_milli)<i.min_qty_milli ORDER BY SUM(s.qty_milli)*1.0/MAX(i.min_qty_milli,1)`);
 const debt=await rows(`SELECT s.name, SUM(p.due_minor) FROM purchase_orders p JOIN suppliers s ON s.id=p.supplier_id WHERE p.stage NOT IN ('cancelled','draft') AND p.due_minor>0 GROUP BY s.id ORDER BY 2 DESC`);

 const pick=(list,p)=>list.find(r=>r[0]===p)||[];
 const [,tn,ts,,tg]=pick(sales,'b'),[,yn,ys,,yg]=pick(sales,'d');
 const pay=(d,m)=>num((pays.find(r=>r[0]===d&&r[1]===m)||[])[2]);
 const te=num(pick(spend,'b')[1]),ye=num(pick(spend,'d')[1]),tc=num(pick(cost,'b')[1]),yc=num(pick(cost,'d')[1]);
 const tp=num(ts)-tc-te,yp=num(ys)-yc-ye,avg=(s,n)=>num(n)?num(s)/num(n):0;
 const cashNow=num(float[0]?.[0])+pay('b','cash')-te,debtTotal=debt.reduce((a,r)=>a+num(r[1]),0);
 const m=v=>money(v,language),line=(label,a,b,fmt=m)=>`• ${label}: ${fmt(a)} · dünən ${fmt(b)} (${change(num(a),num(b))})`;
 const out=[`Biznes analizi · bu gün (${periodBounds(now).date}) dünənlə müqayisədə`,'',
  'Əsas göstəricilər',
  line('Satış',ts,ys),line('Çek sayı',tn,yn,v=>String(num(v))),line('Orta çek',avg(ts,tn),avg(ys,yn)),
  line('Nağd',pay('b','cash'),pay('d','cash')),line('Kart',pay('b','card'),pay('d','card')),
  line('Xərclər',te,ye),line('Maya dəyəri (resept)',tc,yc),line('Xalis mənfəət',tp,yp),
  `• Qonaq sayı: ${num(tg)} · dünən ${num(yg)}`,'',
  'Qrafik · satış'];
 const peak=Math.max(num(ts),num(ys));
 out.push(`Bu gün  ${bar(num(ts),peak)} ${m(ts)}`,`Dünən   ${bar(num(ys),peak)} ${m(ys)}`,'');
 if(staff.length){const best=num(staff[0][2]);out.push('İşçilər · bu gün',...staff.map(([name,n,s])=>`${name.padEnd(8)} ${bar(num(s),best,12)} ${m(s)} · ${num(n)} çek · orta ${m(avg(s,n))}`),'');}
 if(top.length)out.push('Ən çox gəlir gətirən 5 məhsul · bu gün',...top.map(([name,q,s,p],i)=>`${i+1}. ${name} — ${num(q)} əd. · ${m(s)} · qazanc ${m(p)}`),'');
 out.push('Kassa',`• Kassada olmalıdır: ${m(cashNow)} (açılış ${m(float[0]?.[0])} + nağd satış ${m(pay('b','cash'))} − xərc ${m(te)})`,`• Açıq hesablar: ${num(open[0]?.[0])} · ${m(open[0]?.[1])} hələ ödənilməyib`,'');
 out.push('Anbar',stock.length?stock.map(([name,unit,q,min])=>`• ${name}: ${qty(q,unit)}${num(q)<0?' — MƏNFİ':` (minimum ${qty(min,unit)})`}`).join('\n'):'• Minimumdan aşağı mal yoxdur.',
  debt.length?`• Təchizatçılara borc: ${m(debtTotal)} (${debt.map(([n,v])=>`${n} ${m(v)}`).join(', ')})`:'• Təchizatçılara borc yoxdur.','');

 const problems=[],advice=[];
 if(num(ys)&&num(ts)<num(ys)*0.85){problems.push(`Satış dünəndən ${change(num(ts),num(ys)).slice(1)} azdır.`);advice.push(`Günün qalan saatları üçün ${top[0]?.[0]?`“${top[0][0]}” ilə`:''} kombo və ya içki təklifi edin; ofisiantlara əlavə satışı (desert, içki) xatırladın.`);}
 if(num(tn)&&num(yn)&&avg(ts,tn)<avg(ys,yn)*0.9)problems.push(`Orta çek dünəndən aşağıdır (${m(avg(ts,tn))} / ${m(avg(ys,yn))}).`);
 if(num(ts)&&te/num(ts)>0.15){problems.push(`Xərclər satışın ${Math.round(te/num(ts)*100)}%-i qədərdir.`);advice.push('Kiçik nağd alışları gün ərzində bir yerə yığın və təchizatçıdan topdan alın.');}
 const neg=stock.filter(r=>num(r[2])<0),low=stock.filter(r=>num(r[2])>=0);
 if(neg.length){problems.push(`Mənfi qalıq: ${neg.map(r=>r[0]).join(', ')}. Satış anbarda olmayan malı silir, maya dəyəri təhrif olunur.`);advice.push(`${neg.map(r=>r[0]).join(', ')} üçün alış qaiməsini yazın və ya sayım edin.`);}
 if(low.length){problems.push(`${low.length} mal minimum qalıqdan aşağıdır.`);advice.push(`Sifariş edin: ${low.map(r=>r[0]).join(', ')}. Alışlarda avtomatik təklif qaiməsi varsa, onu yoxlayıb təsdiqləyin.`);}
 if(num(open[0]?.[0])){problems.push(`${num(open[0][0])} açıq hesab (${m(open[0][1])}) hələ satışa düşməyib.`);advice.push('Açıq masaları gün sonundan əvvəl bağlayın; uzun açıq qalan masaya ofisiantı yönləndirin.');}
 if(debtTotal)advice.push(`Təchizatçı borcunu (${m(debtTotal)}) ödəniş planına salın; ən böyük borc: ${debt[0][0]}.`);
 // a product whose profit equals its sales has no recipe (cost unknown), so it is not the one to promote
 const known=top.filter(r=>num(r[3])<num(r[2]));
 if(known.length){const best=[...known].sort((a,b)=>num(b[3])-num(a[3]))[0];advice.push(`Ən çox qazanc gətirən “${best[0]}”-i menyuda və ofisiant tövsiyəsində önə çıxarın.`);}
 if(staff.length>=2&&num(staff[0][2])>num(staff.at(-1)[2])*1.5)advice.push(`${staff.at(-1)[0]} ilə ${staff[0][0]}-in satış üsulunu paylaşın: fərq ${m(num(staff[0][2])-num(staff.at(-1)[2]))}.`);
 out.push('Problemlər',...(problems.length?problems.map(p=>'• '+p):['• Ciddi problem görünmür.']),'','Tövsiyələr',...(advice.length?advice.map((a,i)=>`${i+1}. ${a}`):['1. Göstəricilər normaldır; satışı izləməyə davam edin.']));
 return{body:out.join('\n'),table:{title:'Bu gün və dünən',sql:`SELECT CASE WHEN o.closed_at>=${todayStart} THEN 'Bu gün' ELSE 'Dünən' END AS "Gün", COUNT(*) AS "Çek sayı", ROUND(SUM(o.total_minor)/100.0,2) AS "Satış (₼)", ROUND(AVG(o.total_minor)/100.0,2) AS "Orta çek (₼)" FROM orders o WHERE ${sale} AND o.closed_at>=${y} GROUP BY 1 ORDER BY 1 DESC`}};
}

const cost1=`COALESCE((SELECT SUM(r.qty_milli*i.cost_minor)/1000.0 FROM menu_item_ingredients r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.menu_item_id=oi.product_id),0)`;
const clock=ms=>ms?new Date(Number(ms)+4*3600000).toISOString().slice(11,16):'—';

/**
 * Fixed answers for the owner's common questions, so they never depend on the SQL the model writes:
 * stock (low or negative), negative, debt, z (last closed day), month (revenue, cost, expenses, profit), profit (by product).
 * Returns { body, table } like ownerReport; `table.sql` is what the PDF button prints.
 */
export async function ownerFact(kind,run,{now=Date.now(),language='az',worst=false}={}){
 const b=periodBounds(now),m=v=>money(v,language),rows=async sql=>(await run(sql)).rows;
 const sale="o.status IN ('paid','closed') AND o.deleted_at IS NULL";
 if(kind==='stock'||kind==='negative'){
  const sql=`SELECT i.name AS "Mal", i.unit AS "Vahid", SUM(s.qty_milli)/1000.0 AS "Qalıq", i.min_qty_milli/1000.0 AS "Minimum", MAX(i.min_qty_milli-SUM(s.qty_milli),0)/1000.0 AS "Sifariş" FROM ingredients i JOIN stock_levels s ON s.ingredient_id=i.id WHERE i.active=1 GROUP BY i.id HAVING SUM(s.qty_milli)<${kind==='negative'?'0':'0 OR SUM(s.qty_milli)<i.min_qty_milli'} ORDER BY SUM(s.qty_milli)*1.0/MAX(i.min_qty_milli,1)`;
  const list=await rows(`SELECT i.name, i.unit, SUM(s.qty_milli), i.min_qty_milli FROM ingredients i JOIN stock_levels s ON s.ingredient_id=i.id WHERE i.active=1 GROUP BY i.id HAVING SUM(s.qty_milli)<0${kind==='negative'?'':' OR SUM(s.qty_milli)<i.min_qty_milli'} ORDER BY SUM(s.qty_milli)*1.0/MAX(i.min_qty_milli,1)`);
  const need=(q,min)=>Math.max(num(min)-num(q),0);
  const body=kind==='negative'
   ?(list.length?[`Bəli, ${list.length} malın qalığı mənfidir:`,...list.map(([n,u,q])=>`• ${n}: ${qty(q,u)}`),'','Mənfi qalıq satışın anbarda olmayan malı silməsi deməkdir: alış qaiməsini yazın və ya sayım edin.']:['Mənfi qalığı olan mal yoxdur.'])
   :(list.length?[`Minimumdan aşağı və ya mənfi qalığı olan ${list.length} mal:`,...list.map(([n,u,q,min])=>`• ${n}: ${qty(q,u)}${num(q)<0?' — MƏNFİ':''} · minimum ${qty(min,u)} · sifariş edin: ${qty(need(q,min),u)}`),'','Alışlarda avtomatik təklif qaiməsi varsa, onu yoxlayıb təsdiqləyin.']:['Bütün mallar minimum qalıqdan yuxarıdır.']);
  return{body:body.join('\n'),table:{title:kind==='negative'?'Mənfi qalıq':'Sifariş ediləcək mallar',sql}};
 }
 if(kind==='debt'){
  const sql=`SELECT s.name AS "Təchizatçı", COUNT(*) AS "Qaimə", SUM(p.total_minor)/100.0 AS "Məbləğ (₼)", SUM(p.due_minor)/100.0 AS "Borc (₼)" FROM purchase_orders p JOIN suppliers s ON s.id=p.supplier_id WHERE p.stage NOT IN ('cancelled','draft') AND p.due_minor>0 GROUP BY s.id ORDER BY SUM(p.due_minor) DESC`;
  const list=await rows(`SELECT s.name, COUNT(*), SUM(p.due_minor) FROM purchase_orders p JOIN suppliers s ON s.id=p.supplier_id WHERE p.stage NOT IN ('cancelled','draft') AND p.due_minor>0 GROUP BY s.id ORDER BY 3 DESC`);
  const total=list.reduce((a,r)=>a+num(r[2]),0);
  return{body:(list.length?[`Təchizatçılara ümumi borc: ${m(total)}`,...list.map(([n,c,d])=>`• ${n}: ${m(d)} · ${num(c)} qaimə`)]:['Təchizatçılara borc yoxdur.']).join('\n'),table:{title:'Təchizatçı borcları',sql}};
 }
 if(kind==='z'){
  const day=(await rows(`SELECT id, business_date, opened_at, closed_at, opening_float_minor, counted_cash_minor FROM business_days WHERE status='closed' AND closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 1`))[0];
  if(!day)return{body:'Hələ bağlanmış gün (Z hesabatı) yoxdur.',table:null};
  const [id,date,from,to,float,counted]=day,q=s=>`'${String(s).replaceAll("'","''")}'`;
  const [n,total,disc,guests]=(await rows(`SELECT COUNT(*), SUM(o.total_minor), SUM(o.discount_minor), SUM(o.guest_count) FROM orders o WHERE ${sale} AND o.business_day_id=${q(id)}`))[0]||[];
  const pays=await rows(`SELECT p.method, SUM(p.amount_minor) FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.status='approved' AND o.business_day_id=${q(id)} GROUP BY p.method ORDER BY 2 DESC`);
  const [spent,count]=(await rows(`SELECT SUM(amount_minor), COUNT(*) FROM cash_movements WHERE kind='expense' AND deleted_at IS NULL AND created_at>=${num(from)} AND created_at<=${num(to)}`))[0]||[];
  const word={cash:'Nağd',card:'Kart',qr:'QR',transfer:'Köçürmə'};
  const cash=num((pays.find(r=>r[0]==='cash')||[])[1]);
  const body=[`Z hesabatı · ${date} (açılıb ${clock(from)}, bağlanıb ${clock(to)})`,
   `• Satış: ${m(total)} · ${num(n)} çek · orta ${m(num(n)?num(total)/num(n):0)}`,
   `• Endirim: ${m(disc)} · Qonaq: ${num(guests)}`,
   'Ödənişlər:',...(pays.length?pays.map(([k,v])=>`• ${word[k]||k}: ${m(v)}`):['• yoxdur']),
   `• Xərclər: ${m(spent)} (${num(count)} qeyd)`,
   `• Açılış nağdı: ${m(float)}${counted==null?'':` · gün sonu sayılan nağd: ${m(counted)}`}`,
   `• Kassada olmalı idi: ${m(num(float)+cash)}`];
  return{body:body.join('\n'),table:{title:`Z hesabatı ${date}`,sql:`SELECT p.method AS "Ödəniş", COUNT(*) AS "Say", SUM(p.amount_minor)/100.0 AS "Məbləğ (₼)" FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.status='approved' AND o.business_day_id=${q(id)} GROUP BY p.method`}};
 }
 if(kind==='month'){
  const span=(from,to)=>`o.closed_at>=${from}${to?` AND o.closed_at<${to}`:''}`;
  const figures=async(from,to)=>{
   const [n,s]=(await rows(`SELECT COUNT(*), SUM(o.total_minor) FROM orders o WHERE ${sale} AND ${span(from,to)}`))[0]||[];
   const [c]=(await rows(`SELECT SUM(oi.quantity*${cost1}) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE ${sale} AND ${span(from,to)} AND COALESCE(oi.status,'')<>'voided'`))[0]||[];
   const [e]=(await rows(`SELECT SUM(amount_minor) FROM cash_movements WHERE kind='expense' AND deleted_at IS NULL AND created_at>=${from}${to?` AND created_at<${to}`:''}`))[0]||[];
   return{n:num(n),s:num(s),c:num(c),e:num(e),p:num(s)-num(c)-num(e)};
  };
  const t=await figures(b.monthStart),l=await figures(b.lastMonthStart,b.monthStart);
  const line=(label,a,x)=>`• ${label}: ${m(a)} · keçən ay ${m(x)}`;
  const peak=Math.max(t.s,t.c+t.e,1);
  const body=[`Bu ayın hesabatı · ${b.date.slice(0,7)} (ayın əvvəlindən bu günə)`,
   line('Gəlir (satış)',t.s,l.s),`• Çek sayı: ${t.n} · keçən ay ${l.n}`,line('Maya dəyəri (resept)',t.c,l.c),line('Xərclər',t.e,l.e),line('Xalis mənfəət',t.p,l.p),
   `• Mənfəət marjası: ${t.s?Math.round(t.p/t.s*100):0}%`,'',
   'Qrafik',`Gəlir      ${bar(t.s,peak)} ${m(t.s)}`,`Maya+xərc  ${bar(t.c+t.e,peak)} ${m(t.c+t.e)}`,`Mənfəət    ${bar(t.p,peak)} ${m(t.p)}`,'',
   'Maya dəyəri yalnız resepti olan yeməklər üçün hesablanır; resepti olmayanlarda 0 sayılır.'];
  return{body:body.join('\n'),table:{title:'Bu ayın satışı gün-gün',sql:`SELECT date((o.closed_at+14400000)/1000,'unixepoch') AS "Gün", COUNT(*) AS "Çek", SUM(o.total_minor)/100.0 AS "Satış (₼)" FROM orders o WHERE ${sale} AND o.closed_at>=${b.monthStart} GROUP BY 1 ORDER BY 1`}};
 }
 if(kind==='profit'){
  const from=b.todayStart-29*b.day;
  const list=await rows(`SELECT oi.name_snapshot, SUM(oi.quantity), SUM(oi.line_total_minor), SUM(oi.quantity*${cost1}), MAX(EXISTS(SELECT 1 FROM menu_item_ingredients r WHERE r.menu_item_id=oi.product_id)) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE ${sale} AND o.closed_at>=${from} AND COALESCE(oi.status,'')<>'voided' GROUP BY oi.product_id HAVING SUM(oi.quantity)>0`);
  // without a recipe the cost is unknown, so those products are listed apart instead of ranking first at 100%
  const all=list.map(([n,q,s,c,r])=>({n,q:num(q),s:num(s),c:num(c),p:num(s)-num(c),r:!!num(r)})),blind=all.filter(x=>!x.r);
  const ranked=all.filter(x=>x.r).sort((a,x)=>worst?(a.p/(a.s||1))-(x.p/(x.s||1)):x.p-a.p).slice(0,5);
  if(!ranked.length)return{body:all.length?'Satılan məhsulların resepti yoxdur, ona görə qazancı hesablamaq olmur. Kalkulyasiyada resept yazın.':'Son 30 gündə satış yoxdur.',table:null};
  const body=[worst?'Ən az sərfəli 5 məhsul · son 30 gün (marja üzrə)':'Ən çox qazanc gətirən 5 məhsul · son 30 gün',
   ...ranked.map((x,i)=>`${i+1}. ${x.n} — ${x.q} əd. · satış ${m(x.s)} · maya ${m(x.c)} · qazanc ${m(x.p)} (${x.s?Math.round(x.p/x.s*100):0}%)`),'',
   `Ən ${worst?'az':'çox'} qazanc: ${ranked[0].n} (${m(ranked[0].p)}).`,
   blind.length?`Resepti olmayan ${blind.length} məhsulun maya dəyəri bilinmir (${blind.slice(0,5).map(x=>x.n).join(', ')}${blind.length>5?'…':''}); onlar üçün Kalkulyasiyada resept yazın.`:''].filter(Boolean);
  return{body:body.join('\n'),table:{title:'Məhsul üzrə qazanc · son 30 gün',sql:`SELECT oi.name_snapshot AS "Məhsul", SUM(oi.quantity) AS "Say", SUM(oi.line_total_minor)/100.0 AS "Satış (₼)", ROUND(SUM(oi.quantity*${cost1})/100.0,2) AS "Maya (₼)", ROUND((SUM(oi.line_total_minor)-SUM(oi.quantity*${cost1}))/100.0,2) AS "Qazanc (₼)" FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE ${sale} AND o.closed_at>=${from} AND COALESCE(oi.status,'')<>'voided' GROUP BY oi.product_id ORDER BY 5 DESC`}};
 }
 throw Error('unknown owner fact '+kind);
}

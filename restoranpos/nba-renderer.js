/* NBA e-kassa + NBA bank terminal settings, commands and on-screen warnings. Shared by both POS renderers. */
(() => {
  'use strict';
  if (!window.nbaApi) return;
  const lang = () => document.documentElement.lang.slice(0, 2) || 'az';
  const t = (az, ru, en, tr) => ({ az, ru, en, tr }[lang()] || az);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = async (action, data = {}) => { const out = await window.nbaApi.call({ action, ...data }); if (!out?.ok) throw Error(out?.error?.message || 'NBA'); return out.data; };
  const key = () => globalThis.crypto?.randomUUID?.() || 'nba-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const money = (raw) => { const v = String(raw || '').trim().replace(',', '.'); if (!/^\d+(\.\d{1,2})?$/.test(v) || !(Number(v) > 0)) throw Error(t('Məbləği 0.00 formatında yazın.', 'Введите сумму в формате 0.00.', 'Enter the amount as 0.00.')); return Number(v); };

  // ------------------------------------------------------------ warnings bar (conditions 1 and 2, AutoVoid, unknown receipts)
  let lastWarnings = '';
  const bar = (warnings) => {
    const list = (warnings || []).filter((w) => w && w.message);
    const sig = JSON.stringify(list); if (sig === lastWarnings) return; lastWarnings = sig;
    let el = document.querySelector('[data-nba-warnings]');
    if (!list.length) { el?.remove(); return; }
    if (!el) { el = document.createElement('aside'); el.dataset.nbaWarnings = ''; el.setAttribute('role', 'alert'); document.body.append(el); }
    const danger = list.some((w) => w.level === 'danger');
    el.style.cssText = `position:fixed;z-index:2147483001;left:50%;top:8px;transform:translateX(-50%);width:min(760px,calc(100vw - 24px));box-sizing:border-box;padding:12px 14px;display:flex;gap:12px;align-items:flex-start;border-radius:12px;border:1px solid ${danger ? '#e39aa4' : '#e6c46a'};background:${danger ? '#fff0f2' : '#fff8e2'};color:${danger ? '#8a1c2b' : '#6b4a00'};box-shadow:0 8px 26px #10203a33;font:600 14px/1.5 Montserrat,Arial,sans-serif`;
    el.innerHTML = `<div style="flex:1"><b>NBA e-kassa</b><br>${list.map((w) => esc(w.message)).join('<br>')}</div><button type="button" aria-label="${esc(t('Bağla', 'Закрыть', 'Close'))}" style="min-width:44px;min-height:44px;border:1px solid currentColor;border-radius:8px;background:#fff;color:inherit;font-size:22px;cursor:pointer">×</button>`;
    el.querySelector('button').onclick = () => el.remove();
  };
  const fromStatus = (s) => { const w = [...(s?.health?.warnings || [])]; if (s?.unknown) w.push({ level: 'danger', message: t('Bir çekin e-kassada qeydə alınıb-alınmadığı bilinmir. Parametrlər → NBA → "Gözləyənləri göndər".', 'Неизвестно, зарегистрирован ли чек. Настройки → NBA → «Отправить ожидающие».', 'A receipt may or may not be registered. Settings → NBA → "Send pending".') }); return w; };
  let extra = [];
  // Card payment in progress on the bank terminal: the cashier sees it and cannot start a second one.
  const overlay = (b) => {
    let el = document.querySelector('[data-nba-bank]');
    if (b.state !== 'waiting') { el?.remove(); if (b.state === 'error' && b.message) bar([{ level: 'danger', message: b.message }]); return; }
    if (!el) { el = document.createElement('div'); el.dataset.nbaBank = ''; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-live', 'assertive'); el.style.cssText = 'position:fixed;inset:0;z-index:2147483002;display:grid;place-items:center;background:#0b1a3080;font:600 16px/1.6 Montserrat,Arial,sans-serif'; document.body.append(el); }
    el.innerHTML = `<div style="width:min(440px,calc(100vw - 32px));padding:28px;border-radius:18px;background:#fff;color:#142b4d;text-align:center;box-shadow:0 18px 50px #0b1a3055"><div style="font-size:15px;color:#526580">${esc(t('Bank terminalı', 'Банковский терминал', 'Bank terminal'))}</div><div style="font-size:34px;font-weight:800;margin:6px 0">${(Number(b.amountMinor || 0) / 100).toFixed(2)} ₼</div><div>${esc(b.refund ? t('Qaytarma terminalda icra olunur…', 'Возврат выполняется на терминале…', 'Refund running on the terminal…') : t('Kartı terminala yaxınlaşdırın və ya daxil edin. Gözləyin…', 'Приложите или вставьте карту. Подождите…', 'Tap or insert the card on the terminal. Please wait…'))}</div><div style="margin-top:10px;font-size:13px;color:#61718b">${esc(t('Ödəniş başa çatana qədər bu pəncərə bağlanmır.', 'Окно закроется после завершения оплаты.', 'This closes when the payment finishes.'))}</div></div>`;
  };
  window.nbaApi.onStatus?.((v) => {
    if (v?.bank) overlay(v.bank);
    if (v?.health) bar([...fromStatus({ health: v.health }), ...extra]);
    if (v?.health?.warnings?.some((w) => w.code === 'AUTOVOID')) { extra = v.health.warnings.filter((w) => w.code === 'AUTOVOID'); bar(extra); }
    if (v?.state === 'error') bar([{ level: 'danger', message: v.message }]);
  });
  const poll = () => api('status').then((s) => { if (s?.configured && s.enabled) bar([...fromStatus(s), ...extra]); }).catch(() => {});
  setTimeout(poll, 4000); setInterval(poll, 60000);

  // ------------------------------------------------------------ settings panel
  const css = `:host{display:block;color:#152b4d;font:500 15px/1.6 Montserrat,Arial,sans-serif}*{box-sizing:border-box}.box{background:#fff;border:1px solid #ccdcef;border-radius:18px;margin:16px 0;padding:22px}h2{font-size:24px;margin:0 0 4px}h3{font-size:18px;margin:0 0 10px}p{margin:4px 0 14px;color:#526580}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}label{display:grid;gap:6px;min-width:0;font-size:14px;font-weight:700}input,select,button{font:inherit}input,select{width:100%;min-height:50px;padding:10px 13px;border:1px solid #b7cce7;background:#f8fbff;color:#152b4d;border-radius:10px}input[type=checkbox]{width:22px;min-height:22px;height:22px;margin:0;accent-color:#155ddd}.check{display:flex;align-items:center;gap:12px;margin:14px 0}button{min-height:48px;padding:10px 16px;border:1px solid #b7cce7;border-radius:10px;color:#174d9e;background:#eef5ff;font-weight:700;cursor:pointer}button.primary{color:#fff;background:#155ddd;border-color:#155ddd}button.danger{color:#a72534;background:#fff2f3;border-color:#e9a7b0}button:disabled{opacity:.5;cursor:wait}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #5f9cff;outline-offset:3px}.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}.notice{padding:12px 14px;border-radius:10px;background:#edf4ff;color:#194a89;white-space:pre-wrap;overflow-wrap:anywhere}.error{background:#fff0f1;color:#942334}.warn{background:#fff8e2;color:#6b4a00}dl{display:grid;grid-template-columns:minmax(130px,1fr) minmax(0,2fr);gap:4px 14px;margin:12px 0 0}dt{color:#526580}dd{margin:0;overflow-wrap:anywhere}.list{display:grid;gap:8px;margin-top:12px}.row{border:1px solid #d7e3f2;border-radius:12px;padding:12px;display:grid;gap:4px}.row b{display:flex;justify-content:space-between;gap:10px}.row small{color:#61718b;overflow-wrap:anywhere}.ok{color:#186644}.bad{color:#a72534}pre{white-space:pre-wrap;max-height:320px;overflow:auto;font:13px/1.6 monospace;background:#f6f9ff;border-radius:10px;padding:12px}details{margin-top:14px}summary{min-height:44px;display:flex;align-items:center;cursor:pointer;font-weight:700}@media(max-width:700px){.grid{grid-template-columns:1fr}.box{padding:16px}}`;

  function mount(host) {
    if (host.dataset.nbaMounted === lang()) return; host.dataset.nbaMounted = lang();
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${css}[data-auto-setup][hidden],[data-pairing][hidden]{display:none}</style>
<section class="box"><h2>NBA e-kassa</h2><p>${t('NBA Technologies tokeni (FiscalService, port 9898). Satış, qaytarma və ləğv çekləri POS-un öz satışlarından avtomatik göndərilir və fiskal çek bu kassanın printerində çap olunur.', 'Токен NBA Technologies (FiscalService). Чеки продаж и возвратов отправляются автоматически и печатаются на принтере кассы.', 'NBA Technologies token (FiscalService). Sale, return and rollback receipts are sent from POS sales automatically and printed on this till.')}</p>
<div class="notice" data-say role="status"></div>
<div class="actions" data-auto-setup hidden>
<button type="button" class="primary" data-discover>${t('NBA-nı tap və qoş', 'Найти и подключить NBA', 'Find and connect NBA', 'NBA’yı bul ve bağla')}</button>
</div>
<div class="grid" data-pairing hidden><label>${t('NBA cihazı', 'Устройство NBA', 'NBA device', 'NBA cihazı')}<select data-device></select></label>
<div class="actions"><button type="button" data-pair>${t('Seçilmiş cihazı qoş', 'Подключить выбранное устройство', 'Connect selected device', 'Seçili cihazı bağla')}</button></div></div>
<form data-form><div class="grid">
<label>${t('Token ünvanı', 'Адрес токена', 'Token address')}<input name="endpoint" placeholder="127.0.0.1:9898" spellcheck="false" autocapitalize="off"></label>
<label>${t('Kassanın zavod nömrəsi (NKA)', 'Заводской номер кассы', 'Cash register factory number')}<input name="factoryNumber" placeholder="P1170828642" spellcheck="false" autocapitalize="off"></label>
<label>${t('Token PIN kodu', 'PIN токена', 'Token PIN')}<input name="pin" type="password" inputmode="numeric" autocomplete="new-password"></label>
<label>${t('Vergi', 'Налог', 'Tax')}<select name="vatPercent"><option value="18">${t('ƏDV 18%', 'НДС 18%', 'VAT 18%')}</option><option value="8">${t('Sadələşdirilmiş 8%', 'Упрощённый 8%', 'Simplified 8%')}</option><option value="2">${t('Sadələşdirilmiş 2%', 'Упрощённый 2%', 'Simplified 2%')}</option><option value="0">${t('ƏDV-dən azad', 'Без НДС', 'VAT exempt')}</option></select></label>
<label>${t('Çekin eni (simvol)', 'Ширина чека', 'Receipt width (chars)')}<select name="width"><option value="48">80 mm · 48</option><option value="32">58 mm · 32</option></select></label>
</div>
<label class="check"><input type="checkbox" name="enabled">${t('Yeni satışları NBA e-kassaya avtomatik göndər', 'Автоматически отправлять продажи в NBA e-kassa', 'Send new sales to NBA e-kassa automatically')}</label>
<label class="check"><input type="checkbox" name="printReceipts">${t('Fiskal çeki və hesabatları çap et (adi çekin yerinə)', 'Печатать фискальный чек и отчёты', 'Print fiscal receipts and reports (instead of the plain receipt)')}</label>
<label class="check"><input type="checkbox" name="openCashDrawer">${t('Nağd çekdən sonra pul qutusunu aç', 'Открывать денежный ящик', 'Open the cash drawer after a cash receipt')}</label>
<p>${t('PIN 3 dəfə səhv yazılsa token bloklanır. PIN əməliyyat sisteminin qorunan yaddaşında saxlanılır.', 'После 3 неверных PIN токен блокируется. PIN хранится в защищённом хранилище ОС.', 'Three wrong PINs lock the token. The PIN is kept in protected OS storage.')}</p>
<div class="actions"><button type="submit" class="primary">${t('Saxla', 'Сохранить', 'Save')}</button><button type="button" data-connect>${t('Bağlantını yoxla', 'Проверить подключение', 'Test connection')}</button></div></form>
<dl data-info></dl></section>

<section class="box"><h3>${t('Növbə, mədaxil/məxaric və hesabatlar', 'Смена, внесение/изъятие и отчёты', 'Shift, cash in/out and reports')}</h3>
<div class="grid"><label>${t('Məbləğ, ₼', 'Сумма, ₼', 'Amount, ₼')}<input data-amount inputmode="decimal" placeholder="0.00"></label></div>
<div class="actions" data-cmds></div>
<details><summary>${t('Dövri Z-hesabat', 'Периодический Z-отчёт', 'Periodic Z report')}</summary><div class="grid"><label>${t('Başlanğıc', 'Начало', 'From')}<input type="datetime-local" data-from></label><label>${t('Son', 'Конец', 'To')}<input type="datetime-local" data-to></label></div><div class="actions"><button type="button" data-periodic>${t('Dövri Z-hesabatı çap et', 'Печать', 'Print periodic Z')}</button></div></details>
<details><summary>${t('Korreksiya çeki', 'Чек коррекции', 'Correction receipt')}</summary><p>${t('Kassa işləmədiyi müddətdə vurulmamış satışlar üçün. Tarixlər gələcəkdə ola bilməz.', 'Для продаж, не пробитых во время простоя кассы.', 'For sales not registered while the register was down. Dates cannot be in the future.')}</p><div class="grid"><label>${t('Birinci əməliyyat', 'Первая операция', 'First operation')}<input type="datetime-local" data-cfirst></label><label>${t('Sonuncu əməliyyat', 'Последняя операция', 'Last operation')}<input type="datetime-local" data-clast></label><label>${t('Nağd, ₼', 'Наличные, ₼', 'Cash, ₼')}<input data-ccash inputmode="decimal" placeholder="0.00"></label><label>${t('Kartla, ₼', 'Картой, ₼', 'Card, ₼')}<input data-ccard inputmode="decimal" placeholder="0.00"></label></div><div class="actions"><button type="button" class="danger" data-correction>${t('Korreksiya çekini vur', 'Пробить коррекцию', 'Register correction')}</button></div></details>
<pre data-out hidden></pre></section>

<section class="box"><h3>${t('Fiskal çeklər', 'Фискальные чеки', 'Fiscal receipts')}</h3><div class="actions"><button type="button" data-process>${t('Gözləyənləri göndər', 'Отправить ожидающие', 'Send pending')}</button><button type="button" data-refresh>${t('Yenilə', 'Обновить', 'Refresh')}</button></div><div class="list" data-jobs></div></section>

<section class="box"><h2>${t('NBA bank terminalı', 'Банковский терминал NBA', 'NBA bank terminal')}</h2><p>${t('Kart ödənişi terminala avtomatik göndərilir; RRN fiskal çekə yazılır. Bank təsdiqləyib kassa ödənişi qəbul etməsə, əməliyyat avtomatik ləğv edilir (AutoVoid).', 'Оплата картой отправляется на терминал автоматически; если касса не приняла одобренную оплату, она отменяется (AutoVoid).', 'Card payments go to the terminal automatically; an approval the till could not record is voided (AutoVoid).')}</p>
<form data-bank><div class="grid">
<label>${t('Terminal ünvanı', 'Адрес терминала', 'Terminal address')}<input name="bankEndpoint" placeholder="192.168.1.60:8885" spellcheck="false" autocapitalize="off"></label>
<label>API key<input name="bankApiKey" type="password" autocomplete="new-password" spellcheck="false"></label>
<label>${t('Gözləmə vaxtı', 'Таймаут', 'Timeout')}<select name="bankTimeoutSec"><option value="180">3 ${t('dəq', 'мин', 'min')}</option><option value="600">10 ${t('dəq (restoran)', 'мин (ресторан)', 'min (restaurant)')}</option><option value="900">15 ${t('dəq (restoran)', 'мин (ресторан)', 'min (restaurant)')}</option></select></label>
<label>${t('Məbləğ formatı', 'Формат суммы', 'Amount format')}<select name="bankAmountUnit"><option value="minor">${t('qəpik (1.00 ₼ = "100")', 'гяпик (1.00 ₼ = "100")', 'minor (1.00 ₼ = "100")')}</option><option value="major">${t('manat (1.00 ₼ = "1.00")', 'манат (1.00 ₼ = "1.00")', 'major (1.00 ₼ = "1.00")')}</option></select></label>
</div><label class="check"><input type="checkbox" name="bankEnabled">${t('Kart ödənişlərini NBA terminalı ilə al', 'Принимать карты через терминал NBA', 'Take card payments through the NBA terminal')}</label>
<div class="actions"><button type="submit" class="primary">${t('Saxla', 'Сохранить', 'Save')}</button></div></form>
<div class="actions" data-bankcmds></div><details><summary>${t('Kart qaytarması (RRN ilə)', 'Возврат на карту (по RRN)', 'Card refund (by RRN)')}</summary><p>${t('Gün sonundan əvvəl tam məbləğ ləğv (Void), sonra qaytarma (Refund) kimi gedir.', 'До закрытия дня полная сумма отменяется (Void), после — возврат (Refund).', 'Before settlement a whole amount is voided, after it refunded.')}</p><div class="grid"><label>RRN<input data-rrn inputmode="numeric" maxlength="12"></label><label>${t('Məbləğ, ₼', 'Сумма, ₼', 'Amount, ₼')}<input data-ramount inputmode="decimal" placeholder="0.00"></label></div><div class="actions"><button type="button" class="danger" data-refund>${t('Karta qaytar', 'Вернуть на карту', 'Refund to card')}</button></div></details><div class="list" data-journal></div></section>`;

    const $ = (s) => root.querySelector(s), form = $('[data-form]'), bank = $('[data-bank]'), f = (n) => form.elements.namedItem(n), b = (n) => bank.elements.namedItem(n);
    let busy = false, canManage = false, dirty = false, state = null;
    const say = (m, kind = '') => { const el = $('[data-say]'); el.textContent = m; el.className = 'notice ' + kind; };
    const run = async (fn) => { if (busy) return; busy = true; root.querySelectorAll('button').forEach((x) => { x.disabled = true; }); try { await fn(); } catch (e) { say(e.message, 'error'); } finally { busy = false; root.querySelectorAll('button').forEach((x) => { x.disabled = false; }); } };
    const show = (title, data) => { const o = $('[data-out]'); o.hidden = false; o.textContent = title + '\n' + JSON.stringify(data, null, 2); };
    form.addEventListener('input', () => { dirty = true; }); bank.addEventListener('input', () => { dirty = true; });

    const load = async () => {
      state = await api('get'); const c = state.config; canManage = state.canManage;
      $('[data-auto-setup]').hidden = !canManage;
      if (!canManage) $('[data-pairing]').hidden = true;
      if (!dirty) {
        for (const n of ['endpoint', 'factoryNumber']) f(n).value = c[n] || '';
        f('vatPercent').value = String(c.vatPercent ?? 18); f('width').value = String(c.width || 48);
        for (const n of ['enabled', 'printReceipts', 'openCashDrawer']) f(n).checked = !!c[n];
        b('bankEndpoint').value = c.bankEndpoint || ''; b('bankTimeoutSec').value = String(c.bankTimeoutSec || 180); b('bankAmountUnit').value = c.bankAmountUnit || 'minor'; b('bankEnabled').checked = !!c.bankEnabled;
      }
      f('pin').placeholder = c.hasPin ? t('Saxlanıb · dəyişmək üçün yazın', 'Сохранён · введите для замены', 'Saved · type to replace') : '';
      b('bankApiKey').placeholder = c.hasBankKey ? t('Saxlanıb', 'Сохранён', 'Saved') : '';
      const info = c.info || {}, dl = $('[data-info]');
      dl.innerHTML = [[t('Şirkət', 'Компания', 'Company'), info.company_name], ['VÖEN', info.company_tax_number], [t('Obyekt', 'Объект', 'Location'), [info.object_name, info.object_tax_number].filter(Boolean).join(' · ')], [t('Token', 'Токен', 'Token'), c.deviceId], [t('NKA', 'ККМ', 'Register'), [info.cashregister_model, info.cashregister_factory_number].filter(Boolean).join(' · ')], [t('Vəziyyət', 'Статус', 'State'), info.state], [t('Son onlayn', 'Последний онлайн', 'Last online'), info.last_online_time]].filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
      const w = fromStatus(state.status); if (w.length) say(w.map((x) => x.message).join('\n'), w.some((x) => x.level === 'danger') ? 'error' : 'warn');
      $('[data-jobs]').innerHTML = state.jobs.slice(0, 30).map((j) => `<div class="row"><b><span>${esc(j.id)}</span><span class="${j.state === 'done' ? 'ok' : 'bad'}">${esc(j.state)}</span></b><small>${esc(j.docType || '')} ${j.result?.documentNumber ? '№' + esc(j.result.documentNumber) : ''} ${j.result?.recovered ? t('(getLastDocument ilə bərpa edildi)', '(восстановлен)', '(recovered via getLastDocument)') : ''} ${esc(j.error?.message || j.printError || '')}</small>${j.state !== 'done' && canManage ? `<button type="button" data-retry="${esc(j.id)}">${t('Yenidən göndər', 'Повторить', 'Retry')}</button>` : ''}</div>`).join('') || `<small>${t('Hələ sənəd yoxdur.', 'Документов нет.', 'No documents yet.')}</small>`;
      root.querySelectorAll('[data-retry]').forEach((x) => { x.onclick = () => run(async () => { await api('retry', { id: x.dataset.retry }); await load(); }); });
      if (c.bankEnabled) {
        const j = await api('bank', { operation: 'journal' }).catch(() => ({ entries: [] }));
        $('[data-journal]').innerHTML = j.entries.slice(0, 20).map((e) => `<div class="row"><b><span>${esc(e.type)} · ${(e.amountMinor / 100).toFixed(2)} ₼</span><span class="${e.status === 'approved' ? 'ok' : 'bad'}">${esc(e.status)}${e.attached ? ' ✓' : ''}</span></b><small>RRN ${esc(e.rrn || '—')} · TRN ${esc(e.trnid || '—')} · ${new Date(e.createdAt).toLocaleString()} ${esc(e.message || '')} ${esc(e.review || '')}</small>${['started', 'unknown', 'timeout'].includes(e.status) && e.trnid ? `<button type="button" data-check="${esc(e.id)}">${t('Nəticəni yoxla', 'Проверить', 'Check result')}</button>` : ''}${e.status === 'approved' && !e.attached && e.type === 'sale' ? `<button type="button" class="danger" data-void="${esc(e.id)}">${t('Ləğv et (Void)', 'Отменить (Void)', 'Void')}</button>` : ''}</div>`).join('');
        root.querySelectorAll('[data-check]').forEach((x) => { x.onclick = () => run(async () => { show('check', await api('bank', { operation: 'check', data: { id: x.dataset.check } })); await load(); }); });
        root.querySelectorAll('[data-void]').forEach((x) => { x.onclick = () => run(async () => { if (!confirm(t('Bu bank əməliyyatı ləğv edilsin?', 'Отменить операцию?', 'Void this transaction?'))) return; show('void', await api('bank', { operation: 'void', data: { id: x.dataset.void } })); await load(); }); });
      } else $('[data-journal]').innerHTML = '';
    };
    const values = () => ({ endpoint: f('endpoint').value.trim(), factoryNumber: f('factoryNumber').value.trim(), ...(f('pin').value ? { pin: f('pin').value } : {}), vatPercent: Number(f('vatPercent').value), width: Number(f('width').value), printReceipts: f('printReceipts').checked, openCashDrawer: f('openCashDrawer').checked });
    form.onsubmit = (e) => { e.preventDefault(); run(async () => { await api('save', { data: { ...values(), enabled: f('enabled').checked } }); f('pin').value = ''; dirty = false; await load(); say(t('Saxlanıldı.', 'Сохранено.', 'Saved.')); }); };
    $('[data-connect]').onclick = () => run(async () => { await api('save', { data: values() }); f('pin').value = ''; dirty = false; const out = await api('connect'); await load(); say(t('Token qoşuldu. Növbə: ', 'Токен подключён. Смена: ', 'Token connected. Shift: ') + (out.shift?.shift_open ? t('açıq', 'открыта', 'open') : t('bağlı', 'закрыта', 'closed'))); });
    const selectDevice = $('[data-device]'), pairing = $('[data-pairing]');
    const pairDevice = async () => {
      if (!selectDevice.value) { selectDevice.focus(); return; }
      if (!f('pin').value && !state?.config?.hasPin) {
        say(t('NBA cihazı tapıldı. Token PIN kodunu daxil edib cihazı qoşun.', 'Устройство NBA найдено. Введите PIN токена и подключите устройство.', 'NBA device found. Enter its token PIN to connect.', 'NBA cihazı bulundu. Bağlanmak için token PIN’ini girin.'), 'warn');
        f('pin').focus(); return;
      }
      const settings = { ...values(), endpoint: selectDevice.value, bankTimeoutSec: Number(b('bankTimeoutSec').value), bankAmountUnit: b('bankAmountUnit').value };
      if (b('bankEndpoint').value.trim()) settings.bankEndpoint = b('bankEndpoint').value.trim();
      if (b('bankApiKey').value) settings.bankApiKey = b('bankApiKey').value;
      const out = await api('pair', { data: settings });
      f('pin').value = '';
      if (out.bank === 'verified') b('bankApiKey').value = '';
      pairing.hidden = out.bank === 'verified'; dirty = false;
      await load();
      if (out.bank === 'unavailable' && settings.bankEndpoint) b('bankEndpoint').value = settings.bankEndpoint;
      const fiscal = out.shift.shift_open
        ? t('NBA e-kassa qoşuldu.', 'Фискальная касса NBA подключена.', 'NBA fiscal register connected.', 'NBA e-kasa bağlandı.')
        : t('NBA e-kassa qoşuldu. Fiskal növbəni açın.', 'Фискальная касса NBA подключена. Откройте смену.', 'NBA fiscal register connected. Open the fiscal shift.', 'NBA e-kasa bağlandı. Mali vardiyayı açın.');
      const bankStatus = out.bank === 'verified'
        ? t('Bank terminalı da qoşuldu.', 'Банковский терминал подключён.', 'Bank terminal connected.', 'Banka terminali de bağlandı.')
        : out.bank === 'key-required'
          ? t('Bank terminalı üçün API açarını daxil edin və yenidən qoşun.', 'Введите ключ API банка и повторите подключение.', 'Enter the bank API key and connect again.', 'Banka API anahtarını girip tekrar bağlanın.')
          : t('Bank terminalı təsdiqlənmədi. Ayrı cihazdırsa, terminal ünvanını daxil edin.', 'Банковский терминал не подтверждён. Если это отдельное устройство, введите его адрес.', 'Bank terminal could not be verified. If it is a separate device, enter its address.', 'Banka terminali doğrulanamadı. Ayrı bir cihazsa terminal adresini girin.');
      say(`${fiscal} ${bankStatus}`, out.bank === 'verified' && out.shift.shift_open ? '' : 'warn');
    };
    $('[data-discover]').onclick = () => run(async () => {
      pairing.hidden = true;
      say(t('Yerli şəbəkədə NBA cihazı axtarılır…', 'Поиск NBA в локальной сети…', 'Looking for NBA on the local network…', 'Yerel ağda NBA aranıyor…'));
      const { devices } = await api('discover');
      if (!devices.length) {
        say(t('NBA cihazı tapılmadı. Cihazın şəbəkəsini və FiscalService-i yoxlayın və ya ünvanı əl ilə daxil edin.', 'NBA не найдено. Проверьте сеть и FiscalService или введите адрес вручную.', 'No NBA device found. Check its network and FiscalService or enter its address.', 'NBA bulunamadı. Ağ bağlantısını ve FiscalService’i kontrol edin veya adresi girin.'), 'warn');
        return;
      }
      const choices = devices.map((device) => new Option([device.label, device.factoryNumber || device.id, device.endpoint].filter(Boolean).join(' · '), device.endpoint));
      if (choices.length > 1) choices.unshift(new Option(t('Cihazı seçin', 'Выберите устройство', 'Select a device', 'Cihazı seçin'), ''));
      selectDevice.replaceChildren(...choices);
      pairing.hidden = false;
      if (devices.length === 1) await pairDevice();
      else {
        selectDevice.value = '';
        say(t('Bir neçə NBA cihazı tapıldı. Öz kassanızın cihazını seçin.', 'Найдено несколько устройств NBA. Выберите своё устройство.', 'Several NBA devices were found. Select your register’s device.', 'Birden fazla NBA cihazı bulundu. Kasanızın cihazını seçin.'));
        selectDevice.focus();
      }
    });
    $('[data-pair]').onclick = () => run(pairDevice);
    bank.onsubmit = (e) => { e.preventDefault(); run(async () => { await api('save', { data: { bankEndpoint: b('bankEndpoint').value.trim(), ...(b('bankApiKey').value ? { bankApiKey: b('bankApiKey').value } : {}), bankTimeoutSec: Number(b('bankTimeoutSec').value), bankAmountUnit: b('bankAmountUnit').value, bankEnabled: b('bankEnabled').checked } }); b('bankApiKey').value = ''; dirty = false; await load(); say(t('Bank ayarları saxlanıldı.', 'Настройки банка сохранены.', 'Bank settings saved.')); }); };

    const cmd = async (op, data = {}, ask = '') => { if (ask && !confirm(ask)) return; const out = await api('command', { operation: op, data, key: key() }); show(op, out); await load(); say(out?.printError ? t('Əməliyyat tamamlandı, amma çap olunmadı: ', 'Выполнено, но не напечатано: ', 'Done, but not printed: ') + out.printError : t('Əməliyyat tamamlandı.', 'Операция выполнена.', 'Done.'), out?.printError ? 'warn' : ''); };
    const sure = t('Bu əməliyyat vergi kassasında icra ediləcək. Təsdiqləyirsiniz?', 'Операция будет выполнена на налоговой кассе. Продолжить?', 'This runs on the tax register. Confirm?');
    const add = (box, label, fn, cls = '') => { const x = document.createElement('button'); x.type = 'button'; x.textContent = label; x.className = cls; x.onclick = () => run(fn); $(box).append(x); };
    add('[data-cmds]', t('Növbə vəziyyəti', 'Статус смены', 'Shift status'), () => cmd('getShiftStatus'));
    add('[data-cmds]', t('Növbəni aç', 'Открыть смену', 'Open shift'), () => cmd('openShift', {}, sure));
    add('[data-cmds]', t('Mədaxil', 'Внесение', 'Cash in'), () => cmd('deposit', { sum: money($('[data-amount]').value) }, sure));
    add('[data-cmds]', t('Məxaric', 'Изъятие', 'Cash out'), () => cmd('withdraw', { sum: money($('[data-amount]').value) }, sure));
    add('[data-cmds]', t('X-hesabat', 'X-отчёт', 'X report'), () => cmd('getXReport'));
    add('[data-cmds]', t('Z-hesabat · növbəni bağla', 'Z-отчёт · закрыть смену', 'Z report · close shift'), () => cmd('closeShift', {}, sure), 'danger');
    add('[data-cmds]', t('Son çekin surəti', 'Копия последнего чека', 'Last receipt copy'), () => cmd('saleCopy'));
    add('[data-cmds]', t('Son Z-hesabatın surəti', 'Копия Z-отчёта', 'Last Z copy'), () => cmd('zCopy'));
    add('[data-cmds]', t('Nəzarət lenti', 'Контрольная лента', 'Control tape'), () => cmd('getControlTape'));
    add('[data-cmds]', t('Son sənəd (getLastDocument)', 'Последний документ', 'Last document'), () => cmd('getLastDocument'));
    add('[data-cmds]', t('Token məlumatı', 'Информация токена', 'Token info'), () => cmd('getInfo'));
    $('[data-periodic]').onclick = () => run(async () => { const from = $('[data-from]').value, to = $('[data-to]').value; if (!from || !to || from > to) throw Error(t('Tarix aralığını seçin.', 'Выберите период.', 'Choose a date range.')); await cmd('getPeriodicZReport', { from, to }); });
    $('[data-correction]').onclick = () => run(async () => {
      const first = $('[data-cfirst]').value, last = $('[data-clast]').value, cash = $('[data-ccash]').value.trim(), card = $('[data-ccard]').value.trim();
      if (!first || !last) throw Error(t('Tarixləri seçin.', 'Выберите даты.', 'Choose the dates.'));
      await cmd('correction', { firstOperationAt: first, lastOperationAt: last, cashSum: cash ? money(cash) : 0, cashlessSum: card ? money(card) : 0, vatPercent: Number(f('vatPercent').value) }, sure);
    });
    const bankCmd = (op, ask = '') => async () => { if (ask && !confirm(ask)) return; const out = await api('bank', { operation: op }); show(op, out); await load(); say(out?.printError ? t('Çap olunmadı: ', 'Не напечатано: ', 'Not printed: ') + out.printError : t('Bank əməliyyatı tamamlandı.', 'Готово.', 'Done.'), out?.printError ? 'warn' : ''); };
    add('[data-bankcmds]', t('Gün sonu (Settlement)', 'Закрытие дня (Settlement)', 'Settlement'), bankCmd('settlement', t('Bank gün sonu edilsin? Bu, 10 dəqiqəyədək çəkə bilər.', 'Закрыть день в банке? До 10 минут.', 'Run the bank settlement? It can take up to 10 minutes.')), 'primary');
    add('[data-bankcmds]', t('İlkin hesabat', 'Предварительный отчёт', 'Pre-report'), bankCmd('prereport'));
    add('[data-bankcmds]', t('Gün sonunun surəti', 'Копия закрытия дня', 'Settlement copy'), bankCmd('settlementCopy'));
    add('[data-bankcmds]', t('Son əməliyyatın surəti', 'Копия операции', 'Transaction copy'), bankCmd('transactionCopy'));
    add('[data-bankcmds]', t('Terminal məlumatı', 'Информация терминала', 'Terminal info'), bankCmd('info'));
    $('[data-refund]').onclick = () => run(async () => { const rrn = $('[data-rrn]').value.trim(); if (!/^\d{12}$/.test(rrn)) throw Error(t('RRN 12 rəqəm olmalıdır.', 'RRN — 12 цифр.', 'RRN must be 12 digits.')); const amountMinor = Math.round(money($('[data-ramount]').value) * 100); if (!confirm(t('Karta qaytarılsın?', 'Вернуть на карту?', 'Refund to the card?'))) return; show('refund', await api('bankRefund', { rrn, amountMinor, key: key() })); await load(); say(t('Bank qaytarması tamamlandı. Kassada qaytarmanı ayrıca rəsmiləşdirin.', 'Возврат выполнен. Оформите возврат в кассе отдельно.', 'Bank refund done. Record the return at the till separately.')); });
    $('[data-process]').onclick = () => run(async () => { const out = await api('process'); await load(); say(out.results?.some((x) => x.state !== 'done') ? t('Bəzi çeklər göndərilmədi; səbəbi aşağıdadır.', 'Некоторые чеки не отправлены.', 'Some receipts were not sent; see below.') : t('Gözləyən çeklər yoxlanıldı.', 'Проверено.', 'Pending receipts checked.')); });
    $('[data-refresh]').onclick = () => run(load);
    run(load);
  }
  const scan = () => document.querySelectorAll('[data-nba-settings]').forEach(mount);
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['lang'] }); scan();
})();

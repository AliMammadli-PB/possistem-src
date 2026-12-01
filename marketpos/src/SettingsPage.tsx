import { SaleDisplaySettings } from './SaleDisplaySettings';
import { IntegrationsCatalog } from './IntegrationsCatalog';
import { useEffect, useState } from 'react';
import { ArrowLeft, Barcode, Building2, Plug, Scale, Check, CreditCard, Download, ImagePlus, KeyRound, Languages, Monitor, Printer, ReceiptText, RefreshCw, ShieldCheck, Store, ShoppingBag, Boxes, X, DatabaseBackup } from 'lucide-react';
import type { ActivationStatus, Lang, PersistedState, Product, SessionUser, StoreSettings, UpdateStatus } from './types';
import { MarketBilling } from './MarketBilling';
import { Field } from './forms';
import { tr } from './i18n';
import { MarketDirectory, SectionVisual } from './MarketDirectory';
import { settingsText } from './settingsText';
import { FiscalBadge, HardwareSettingsCard } from './RetailOpsPanels';
import { KitchenStationsCard } from './KitchenStations';
import { BarcodeSettings } from './BarcodeSettings';
import { ScaleSettings } from './ScaleSettings';
import { BackupSettings } from './BackupSettings';
import { XprinterNetworkCard } from './XprinterNetwork';
import { ReceiptDesignCard } from './OpsFrame';

export function SettingsPage({ state, session, lang, coreReady, notify, onSettings, onOpenCatalog, onBarcodeProduct, deviceInfo = [], extra = null, initialSection = '', onLanguage, onSaleProducts }: { onSaleProducts: (ids: string[]) => Promise<void>; onLanguage: (lang: Lang) => void; initialSection?: string; deviceInfo?: Array<[string, string]>; extra?: React.ReactNode; state: PersistedState; session: SessionUser; lang: Lang; coreReady: boolean; notify: (text: string) => void; onBarcodeProduct?: (p: Product) => void; onOpenCatalog?: () => void; onSettings: (settings: StoreSettings) => Promise<void> }) {
  const [section, setSection] = useState(initialSection);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(state.settings); const [display, setDisplay] = useState<{ prefs: { mode: 'fullscreen' | 'windowed'; width: number; height: number; zoomFactor: number }; presets: Array<{ id: string; label: string; mode: 'fullscreen' | 'windowed'; width: number; height: number }> } | null>(null);
  const [activation, setActivation] = useState<ActivationStatus | null>(null); const [activationKey, setActivationKey] = useState(''); const [update, setUpdate] = useState<UpdateStatus>({ state: 'idle' }); const [info, setInfo] = useState<{ version: string; updateUrl: string; controlUrl: string; packaged: boolean } | null>(null); const [message, setMessage] = useState(''); const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [checkingAccess, setCheckingAccess] = useState(false);
  useEffect(() => {
    const system = window.marketSystem;
    if (!system) return;
    if (section === 'store' || section === 'license') void system.activation.status().then(setActivation).catch(() => undefined);
    if (section === 'display') void system.display.get().then(setDisplay).catch(() => undefined);
    if (section !== 'update') return;
    void system.update.status().then(setUpdate).catch(() => undefined);
    void system.app.info().then(setInfo).catch(() => undefined);
    return system.update.onChanged(setUpdate);
  }, [section]);
  useEffect(() => {
    if (activation?.mode !== 'active') return;
    const branded: StoreSettings = {
      ...state.settings,
      storeName: activation.branding?.productName || activation.customerName,
      legalName: activation.customer?.legalName || activation.customerName,
      address: activation.customer?.address || state.settings.address,
      phone: activation.customer?.phone || state.settings.phone,
      taxId: activation.customer?.taxId || state.settings.taxId,
      logoUrl: activation.branding?.logoDataUrl || state.settings.logoUrl,
    };
    setDraft(branded);
    // Branding is offered in the draft; saving remains an explicit action.
    // A server device id changes only after a successful activation/re-activation.
  }, [activation?.serverDeviceId]);
  const chooseLogo = async () => { const url = await window.marketSystem?.image.pick(session.sessionToken); if (url) setDraft((value) => ({ ...value, logoUrl: url })); };
  const checkUpdate = async () => { if (checkingUpdate) return; setCheckingUpdate(true); setMessage(''); try { if (!window.marketSystem) { setUpdate({ state: 'disabled', message: 'Yeniləmə masaüstü Setup versiyasında işləyir' }); return; } setUpdate({ state: 'checking' }); const status = await window.marketSystem.update.check(session.sessionToken); setUpdate(status); } catch { setUpdate({ state: 'error', message: 'Yeniləmə serverinə qoşulmaq mümkün olmadı' }); setMessage('İnternet bağlantısını yoxlayın və yenidən cəhd edin'); } finally { setCheckingUpdate(false); } };
  const updateText = update.state === 'idle' ? 'Yoxlanılmayıb' : update.state === 'checking' ? 'Yoxlanılır...' : update.state === 'not_available' ? 'Son versiyadır' : update.state === 'available' ? `v${update.version} tapıldı` : update.state === 'downloading' ? `${update.percent}% yüklənir` : update.state === 'downloaded' ? `v${update.version} hazırdır` : update.message;
  const text = (az: string, ru: string, en: string) => settingsText(lang, az, ru, en);
  const refreshAccess = async () => {
    if (checkingAccess || !window.marketSystem) return;
    setCheckingAccess(true);
    setMessage('');
    try {
      const info = await window.marketSystem.billing.status();
      const next = await window.marketSystem.activation.status();
      setActivation(next);
      if (next.mode === 'revoked') setMessage(text('Cihaz deaktivdir.', 'Устройство отключено.', 'This device is deactivated.'));
      else if (next.mode === 'active' && info.subscriptions[0]?.accessStatus === 'free') setMessage(text('Pulsuz istifadə aktivdir.', 'Бесплатный доступ активен.', 'Free access is active.'));
      else if (next.mode === 'active') setMessage(text('İstifadə icazəsi aktivdir.', 'Доступ активен.', 'Access is active.'));
      else setMessage(text('Aktiv istifadə icazəsi yoxdur.', 'Доступ не активен.', 'Access is unavailable.'));
    } catch {
      setMessage(text('İcazəni yeniləmək alınmadı. Bağlantını yoxlayın.', 'Не удалось обновить доступ. Проверьте соединение.', 'Could not refresh access. Check your connection.'));
    } finally {
      setCheckingAccess(false);
    }
  };
  const saveStore = async () => {
    if (saving) return; setSaving(true); setMessage('');
    try { await onSettings({ ...draft, kitchenStations: state.settings.kitchenStations }); setMessage(text('Mağaza məlumatları saxlanıldı', 'Данные магазина сохранены', 'Store details saved')); }
    catch (error) { setMessage(error instanceof Error ? error.message : text('Saxlanılmadı', 'Не удалось сохранить', 'Could not save')); }
    finally { setSaving(false); }
  };
  const sections = settingsSectionList(lang);
  const selected = sections.find(item => item.id === section);
  if (!selected) {
    const settingsGroup = (id: string) => ['store', 'catalog', 'display', 'language', 'sale-display'].includes(id)
      ? text('Mağaza', 'Магазин', 'Store')
      : ['backup', 'license', 'update'].includes(id)
      ? text('Sistem', 'Система', 'System')
      : text('Çap və cihazlar', 'Печать и устройства', 'Printing and devices');
    const entries = sections.filter(item => item.id !== 'catalog' || onOpenCatalog).map(item => ({
      id: item.id, label: item.name, hint: item.hint, image: ['language', 'sale-display'].includes(item.id) ? '' : 'market-setting-' + item.id, icon: item.icon,
      group: settingsGroup(item.id), open: item.id === 'catalog' && onOpenCatalog ? onOpenCatalog : () => setSection(item.id),
    }));
    return <MarketDirectory showTitle={false} lang={lang} title={tr(lang, 'settings')} description={text('Mağaza, cihazlar və çap', 'Магазин, устройства и печать', 'Store, devices and printing')} entries={entries}/>;
  }
  return <div className={`market-settings market-settings-detail${section === 'sale-display' ? ' market-sale-settings' : ''}`}>
    <header className="market-settings-heading">
      <button className="market-settings-back" type="button" onClick={() => { setMessage(''); setSection(''); }}>
        <ArrowLeft size={18}/>{tr(lang, 'settings')}
      </button>
      <div className="settings-content-heading">
        <SectionVisual name={['language', 'sale-display'].includes(selected.id) ? '' : 'market-setting-' + selected.id} icon={selected.icon}/>
        <div><h2>{selected.name}</h2><p>{selected.hint}</p></div>
      </div>
    </header>
    <div className="settings-content">
      {section === 'sale-display' && <SaleDisplaySettings products={state.products} selection={state.settings.saleProductIds} lang={lang} onSave={onSaleProducts}/>}
      {section === 'language' && <LanguageSettings lang={lang} onChange={onLanguage}/> }
      {section === 'store' && deviceInfo.length > 0 && <section className="panel-card settings-card"><dl className="settings-device-info">{deviceInfo.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>}
      {section === 'store' && extra}
      {section === 'store' && (
      <section className="panel-card settings-card"><div className="panel-title">
          <h3>Mağaza məlumatları</h3>
          <Building2 />
        </div>
        {!coreReady && <p className="hint">Core offline — local settings only.</p>}
        <div className="logo-picker">
          <button type="button" onClick={() => void chooseLogo()}>
            {draft.logoUrl ? <img src={draft.logoUrl} alt="Logo" /> : <ImagePlus />}
            <span>{tr(lang, 'chooseImage')}</span>
          </button>
          <p>Mağaza loqosu giriş, telefon paneli və hesabatlarda görünəcək. Çek loqosunu «Çek dizaynı» bölməsindən seçin.</p>
        </div>
        <div className="form-grid">
          <Field label="Mağaza adı" value={draft.storeName} onChange={(value) => setDraft({ ...draft, storeName: value })} />
          <Field label="Hüquqi ad" value={draft.legalName} onChange={(value) => setDraft({ ...draft, legalName: value })} />
          <Field label="VÖEN" value={draft.taxId} onChange={(value) => setDraft({ ...draft, taxId: value })} />
          <Field label="Telefon" value={draft.phone} onChange={(value) => setDraft({ ...draft, phone: value })} />
          <Field label={tr(lang, 'address')} value={draft.address} onChange={(value) => setDraft({ ...draft, address: value })} wide />
          <Field label={text("Filial adı", "Название филиала", "Branch name")} value={draft.branchName || ""} onChange={(value) => setDraft({ ...draft, branchName: value })} />
          <Field label={tr(lang, 'terminal')} value={draft.terminalName} onChange={(value) => setDraft({ ...draft, terminalName: value })} />
        </div>
        <button type="button" className="modal-primary" disabled={saving} onClick={() => void saveStore()}>
          <Check />{tr(lang, 'save')}
        </button>
      </section>
      )}
      {(section === 'printer' || section === 'receipt') && <ReceiptDesignCard key={section} session={session} lang={lang} panel={section}/>}
      {section === 'printer' && <XprinterNetworkCard session={session} lang={lang} notify={setMessage}/>}
      {section === 'scale' && <ScaleSettings session={session} lang={lang} products={state.products} notify={notify}/>}
      {section === 'barcode' && <BarcodeSettings session={session} lang={lang} notify={notify} onProduct={onBarcodeProduct}/>}
      {section === 'stations' && <KitchenStationsCard settings={state.settings} products={state.products} session={session} lang={lang} notify={notify} onSave={(kitchenStations) => { void onSettings({ ...state.settings, kitchenStations }).then(() => notify(text('Saxlanıldı', 'Сохранено', 'Saved'))).catch((error: Error) => notify(error.message)); }}/>}
      {section === 'sunmi' && <><IntegrationsCatalog lang={lang} onOpen={setSection}/><div data-sunmi-settings=""/></>}
      {section === 'hardware' && <><FiscalBadge coreReady={coreReady}/><HardwareSettingsCard includePrinter={false} session={session} lang={lang} notify={notify}/></>}
      {section === 'display' && (
      <section className="panel-card settings-card"><div className="panel-title">
          <h3>{tr(lang, 'display')}</h3>
          <Monitor />
        </div>
        <label className="sale-images-setting"><input type="checkbox" checked={draft.showProductImages === true} onChange={event => setDraft({ ...draft, showProductImages: event.target.checked })}/><span><b>{text('Satışda məhsul şəkilləri', 'Изображения товаров при продаже', 'Product images in sales')}</b><small>{text('Seçilmiş məhsulların kartlarında şəkilləri göstərir.', 'Показывает фотографии на карточках выбранных товаров.', 'Show photos on selected product cards.')}</small></span></label>
        <button type="button" className="modal-primary" disabled={saving} onClick={() => void saveStore()}><Check/>{tr(lang, 'save')}</button>
        <div className="preset-grid">
          {display?.presets.map((preset) => (
            <button
              type="button"
              key={preset.id}
              className={display.prefs.mode === preset.mode && (preset.mode === 'fullscreen' || display.prefs.width === preset.width) ? 'active' : ''}
              onClick={() => void window.marketSystem?.display.set(session.sessionToken, {
                mode: preset.mode,
                width: preset.width || 1500,
                height: preset.height || 940,
                zoomFactor: display.prefs.zoomFactor,
              }).then((prefs) => setDisplay({ ...display, prefs })).catch(() => setMessage('Ekran ölçüsü tətbiq olunmadı'))}
            >
              <Monitor />
              <b>{preset.label}</b>
              <small>{preset.mode === 'fullscreen' ? 'F11' : `${preset.width}×${preset.height}`}</small>
            </button>
          ))}
        </div>
        <div className="zoom-row">
          <span>UI ölçüsü</span>
          {[0.8, 0.9, 1, 1.1, 1.2].map((zoom) => (
            <button
              type="button"
              key={zoom}
              className={display?.prefs.zoomFactor === zoom ? 'active' : ''}
              onClick={() => display && void window.marketSystem?.display.set(session.sessionToken, { ...display.prefs, zoomFactor: zoom }).then((prefs) => setDisplay({ ...display, prefs })).catch(() => setMessage('UI ölçüsü tətbiq olunmadı'))}
            >
              {Math.round(zoom * 100)}%
            </button>
          ))}
        </div>
        <p className="hint">F11 düyməsi istənilən ekranda tam ekranı açıb-bağlayır. 1024×768 terminallar ayrıca optimallaşdırılıb.</p>
      </section>
      )}
      {section === 'backup' && <BackupSettings session={session} lang={lang} notify={setMessage}/>}
      {section === 'license' && <MarketBilling lang={lang}/>}
      {section === 'license' && (
      <section className="panel-card settings-card"><div className="panel-title">
          <h3>{tr(lang, 'activation')}</h3>
          <ShieldCheck />
        </div>
        <div className={`activation-box ${activation?.mode ?? 'trial'}`}>
          <ShieldCheck />
          <div>
            <small>{activation?.mode === 'active' ? tr(lang, 'active') : activation?.mode === 'expired' ? tr(lang, 'expired') : activation?.mode === 'revoked' ? tr(lang, 'revoked') : activation?.mode === 'unlicensed' ? tr(lang, 'unlicensed') : tr(lang, 'trial')}</small>
            <b>{activation?.customerName ?? state.settings.storeName}</b>
            <p>Cihaz: {activation?.deviceId.slice(0, 16) ?? '...'}</p>
            <p>Bitmə: {activation ? new Date(activation.validUntil).toLocaleDateString() : '...'}</p>
          </div>
        </div>
        {activation?.serverDeviceId && <div className="button-row">
          <button type="button" disabled={checkingAccess} onClick={() => void refreshAccess()}>
            <RefreshCw className={checkingAccess ? 'spin' : ''}/>
            {checkingAccess ? text('Yoxlanılır…', 'Проверка…', 'Checking…') : text('İcazəni yenilə', 'Обновить доступ', 'Refresh access')}
          </button>
        </div>}
        <label className="activation-input">
          Aktivasiya açarı
          <input value={activationKey} onChange={(event) => setActivationKey(event.target.value)} placeholder="MPOS-XXXX-XXXX-XXXX" />
        </label>
        <button
          type="button"
          className="modal-primary"
          onClick={() => void window.marketSystem?.activation.activate(session.sessionToken, activationKey).then((status) => {
            // Another customer's account means another database: start the screens
            // afresh rather than keep the previous customer's products on show.
            if (activation?.customerId && status.customerId && status.customerId !== activation.customerId) { location.reload(); return; }
            setActivation(status);
            setMessage('Aktivasiya tamamlandı');
          }).catch((error: Error) => setMessage(error.message))}
        >
          <KeyRound />Aktivləşdir
        </button>
        <p className="hint">Açar cihazla bağlanır və serverin Ed25519 imzası yoxlanmadan qəbul edilmir.</p>
      </section>
      )}
      {section === 'update' && (
      <section className="panel-card settings-card"><div className="panel-title">
          <h3>{tr(lang, 'update')}</h3>
          <RefreshCw className={checkingUpdate ? 'spin' : ''} />
        </div>
        <div className={`update-box ${update.state}`}>
          <span><Download /></span>
          <div>
            <small>{tr(lang, 'version')}</small>
            <b>{info?.version ?? '1.0.0'} · {updateText}</b>
            <p>{info?.updateUrl ?? 'https://possistem.az/marketpos/updates/'}</p>
          </div>
        </div>
        {update.state === 'downloading' && (
          <div className="progress"><span style={{ width: `${update.percent}%` }} /></div>
        )}
        <div className="button-row">
          <button type="button" disabled={checkingUpdate || update.state === 'downloading'} onClick={() => void checkUpdate()}>
            <RefreshCw className={checkingUpdate ? 'spin' : ''} />
            {checkingUpdate ? 'Yoxlanılır...' : tr(lang, 'checkUpdate')}
          </button>
          {update.state === 'downloaded' && (
            <button type="button" className="primary-action" onClick={() => void window.marketSystem?.update.install(session.sessionToken)}>
              {tr(lang, 'installUpdate')}
            </button>
          )}
        </div>
        <p className="hint">Setup ilə qurulan proqram hər 30 dəqiqədə serveri yoxlayır, yeniləməni avtomatik yükləyir və təhlükəsiz çıxışda quraşdırır.</p>
      </section>
      )}
    </div>
    {message && <div className="settings-message" role="status"><Check/>{message}<button type="button" aria-label={text('Bildirişi bağla', 'Закрыть уведомление', 'Dismiss notification')} onClick={() => setMessage('')}><X/></button></div>}
  </div>;
}

export function LanguageSettings({ lang, onChange }: { lang: Lang; onChange: (lang: Lang) => void }) {
  return <section className="market-language-settings panel-card">
    <h2>{settingsText(lang, 'Proqramın dili', 'Язык программы', 'Application language')}</h2>
    <div className="market-language-options">
      {(['az', 'ru', 'en'] as const).map((code, index) => <button key={code} type="button" lang={code}
        aria-pressed={lang === code} onClick={() => onChange(code)}>
        {['Azərbaycan dili', 'Русский', 'English'][index]}{lang === code && <Check size={18} aria-hidden="true"/>}
      </button>)}
    </div>
  </section>;
}

/** 1.5.85: one list for the settings page and the İdarə search (owner: typing "yeniləmə" there found nothing). */
export function settingsSectionList(lang: Lang) {
  const text = (az: string, ru: string, en: string) => settingsText(lang, az, ru, en);
  return [
    { id: 'store', icon: Store, name: text('Mağaza', 'Магазин', 'Store'), hint: text('Ad və əlaqə məlumatları', 'Название и контакты', 'Name and contact details') },
    { id: 'language', icon: Languages, name: text('Dil', 'Язык', 'Language'), hint: text('Proqramın dili', 'Язык программы', 'Application language') },
    { id: 'sale-display', icon: ShoppingBag, name: text('Satış ekranı', 'Экран продажи', 'Sales screen'), hint: text('Kassada görünəcək məhsulları seçin', 'Выберите товары для кассы', 'Choose which products appear at the till') },
    { id: 'catalog', icon: ShoppingBag, name: text('Kataloq', 'Каталог', 'Catalog'), hint: text('Məhsullar və kateqoriyalar', 'Товары и категории', 'Products and categories') },
    { id: 'printer', icon: Printer, name: text('Printer', 'Принтер', 'Printer'), hint: text('Tapın, seçin və yoxlayın', 'Поиск, выбор и проверка', 'Find, select and test') },
    { id: 'barcode', icon: Barcode, name: text('Barkod və etiket', 'Штрихкоды и этикетки', 'Barcodes and labels'), hint: text('Etiket printeri və kod yaratma', 'Принтер этикеток и создание кодов', 'Label printer and code generation') },
    { id: 'scale', icon: Scale, name: text('Tərəzi', 'Весы', 'Scale'), hint: text('Tərəzi barkodu və etiketi', 'Штрихкод и этикетка весов', 'Scale barcode and label') },
    { id: 'receipt', icon: ReceiptText, name: text('Çek dizaynı', 'Дизайн чека', 'Receipt design'), hint: text('Loqo, QR və önizləmə', 'Логотип, QR и просмотр', 'Logo, QR and preview') },
    { id: 'stations', icon: Boxes, name: text('Stansiyalar', 'Станции', 'Stations'), hint: text('Əlavə çap nöqtələri', 'Дополнительная печать', 'Additional print stations') },
    { id: 'sunmi', icon: Plug, name: text('İnteqrasiyalar', 'Интеграции', 'Integrations'), hint: text('E-kassa və bonus', 'E-kassa и бонусы', 'E-kassa and bonus') },
    { id: 'hardware', icon: CreditCard, name: text('Ödəniş cihazları', 'Платёжные устройства', 'Payment devices'), hint: text('Terminal, pul qutusu və fiskal', 'Терминал, ящик и фискализация', 'Terminal, drawer and fiscal') },
    { id: 'display', icon: Monitor, name: text('Ekran', 'Экран', 'Display'), hint: text('Ölçü və miqyas', 'Размер и масштаб', 'Size and scale') },
    { id: 'backup', icon: DatabaseBackup, name: text('Yedəkləmə', 'Резервная копия', 'Backup'), hint: text('Flaşa yaz və geri yüklə', 'Копия на флешку и восстановление', 'Copy to flash drive and restore') },
    { id: 'license', icon: ShieldCheck, name: text('Lisenziya', 'Лицензия', 'Licence'), hint: text('Hesab və aktivasiya', 'Аккаунт и активация', 'Account and activation') },
    { id: 'update', icon: RefreshCw, name: text('Yeniləmələr', 'Обновления', 'Updates'), hint: text('Proqramın son versiyası', 'Последняя версия', 'Latest application version') },
  ];
}

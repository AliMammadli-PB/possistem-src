import { Activity, BarChart3, Landmark, Printer, ReceiptText, RotateCcw, Settings, ShoppingBag, Smartphone, Store, Users } from 'lucide-react';
import { MarketDirectory, type MarketSection } from './MarketDirectory';
import { marketOperations } from './MarketOperations';
import { settingsText } from './settingsText';
import { settingsSectionList } from './SettingsPage';
import { tr } from './i18n';
import type { Lang, View } from './types';

export function ManagementPage({ lang, views, can, canUsers, canManageSettings, onView }: {
  lang: Lang; views: View[]; can: (keys: string[]) => boolean; canUsers: boolean; canManageSettings: boolean;
  onView: (view: View, section?: string) => void;
}) {
  const t = (az: string, ru: string, en: string) => settingsText(lang, az, ru, en);
  const trade = t('Ticarət', 'Торговля', 'Trade');
  const finance = t('Maliyyə', 'Финансы', 'Finance');
  const settings = tr(lang, 'settings');
  const entries: MarketSection[] = views.includes('ops') ? marketOperations(lang)
    .filter(entry => can(entry.rights) && (entry.id !== 'users' || canUsers))
    .map(entry => ({ ...entry, open: () => onView('ops', entry.id) })) : [];
  const viewsToAdd: (Omit<MarketSection, 'label' | 'open'> & { view: View; section?: string; label?: string })[] = [
    { id: 'dashboard', view: 'dashboard', group: finance, image: 'market-ops-income', icon: Activity, hint: t('Satış və qalıqlara ümumi baxış', 'Обзор продаж и остатков', 'Sales and stock overview') },
    { id: 'customers', view: 'customers', group: trade, image: 'market-ops-vendors', icon: Users, hint: t('Müştəri kartları və borclar', 'Карточки клиентов и задолженность', 'Customer records and balances') },
    { id: 'registers', view: 'registers', group: finance, image: 'market-ops-kassa', icon: Landmark, hint: t('Kassa növbələri', 'Кассовые смены', 'Till shifts') },
    { id: 'returns', view: 'returns', group: trade, image: 'market-manage-returns', icon: RotateCcw, hint: t('Çek tapın və məhsulu qaytarın', 'Найти чек и вернуть товар', 'Find receipts and return items') },
    { id: 'reports', view: 'reports', group: finance, image: 'market-manage-reports', icon: BarChart3, hint: t('Satış, ödənişlər və qazanc', 'Продажи, платежи и прибыль', 'Sales, payments and profit') },
    { id: 'settings', view: 'settings', group: settings, image: 'market-manage-settings', icon: Settings, hint: canManageSettings ? t('Dil, cihaz və çap', 'Язык, устройства и печать', 'Language, devices and printing') : t('Proqramın dili', 'Язык программы', 'Application language') },
    { id: 'sale-display', view: 'settings', section: 'sale-display', label: t('Satış ekranı', 'Экран продажи', 'Sales screen'), group: settings, image: '', icon: ShoppingBag, hint: t('Kassada görünəcək məhsulları seçin', 'Выберите товары для кассы', 'Choose which products appear at the till') },
    { id: 'printer', view: 'settings', section: 'printer', label: t('Printer', 'Принтер', 'Printer'), group: settings, image: 'market-setting-printer', icon: Printer, hint: t('Quraşdırma və sınaq çapı', 'Подключение и пробная печать', 'Setup and test printing') },
    { id: 'receipt', view: 'settings', section: 'receipt', label: t('Çek dizaynı', 'Дизайн чека', 'Receipt design'), group: settings, image: 'market-setting-receipt', icon: ReceiptText, hint: t('Loqo, QR və önizləmə', 'Логотип, QR и просмотр', 'Logo, QR and preview') },
    { id: 'branches', view: 'branches', group: settings, image: 'market-manage-branches', icon: Store, hint: t('Filiallar və qoşulan kassalar', 'Филиалы и подключённые кассы', 'Branches and connected tills') },
    { id: 'mobile', view: 'mobile', group: settings, image: 'market-manage-mobile', icon: Smartphone, hint: t('Telefonla qalıq və mal qəbulu', 'Остатки и приёмка на телефоне', 'Stock and receiving on your phone') },
  ];
  // 1.5.85: every settings section is a card here too, so the one search box finds "yeniləmə", "printer", "lisenziya"…
  const KEYWORDS: Record<string, string> = {
    update: 'yenileme yenilemek versiya update yeni versiya обновление', license: 'lisenziya aktivasiya abunelik odenis лицензия',
    backup: 'yedek ehtiyat flash usb backup копия', printer: 'cek printer xprinter печать', barcode: 'barkod etiket label штрихкод',
    scale: 'terezi ceki весы', sunmi: 'inteqrasiya e-kassa fiskal bonus bolt wolt bank integration интеграция', hardware: 'terminal kart pos bank pul qutusu',
    display: 'ekran miqyas zoom', language: 'dil язык language', store: 'magaza ad unvan telefon', receipt: 'cek dizayn loqo qr', stations: 'stansiya cap noqtesi',
    'sale-display': 'satis ekrani mehsul secimi', catalog: 'kataloq mehsul kateqoriya',
  };
  const listed = new Set(viewsToAdd.map(entry => entry.section).filter(Boolean));
  if (canManageSettings && views.includes('settings')) for (const item of settingsSectionList(lang)) if (!listed.has(item.id) && item.id !== 'catalog') viewsToAdd.push({
    id: 'settings-' + item.id, view: 'settings', section: item.id, label: item.name, hint: item.hint, group: settings,
    image: ['language', 'sale-display'].includes(item.id) ? '' : 'market-setting-' + item.id, icon: item.icon,
  });
  for (const entry of viewsToAdd) if (entry.section && KEYWORDS[entry.section]) entry.keywords = KEYWORDS[entry.section];
  for (const entry of viewsToAdd) if (views.includes(entry.view)
    && (!entry.section || canManageSettings)
    && (entry.id !== 'registers' || !entries.some(item => item.id === 'kassa'))) entries.push({
    ...entry, label: entry.label ?? tr(lang, entry.view), open: () => onView(entry.view, entry.section),
  });
  return <MarketDirectory title={t('İdarəetmə', 'Управление', 'Management')}
    description={t('Gündəlik işlər və proqramın ayarları', 'Ежедневная работа и настройки', 'Daily work and application settings')}
    lang={lang} entries={entries} groupImages={{
      [t('Mallar və anbar', 'Товары и склад', 'Inventory')]: 'market-manage-ops',
      [trade]: 'market-manage-returns',
      [finance]: 'market-ops-income',
      [t('Heyət', 'Персонал', 'Staff')]: 'market-ops-staff',
      [settings]: 'market-manage-settings',
    }}/>;
}

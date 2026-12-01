import { Bike, Building2, CreditCard, Gift, Printer, QrCode, ReceiptText, Scale, ScanBarcode, ShoppingBag, Tag, type LucideIcon } from 'lucide-react';
import { settingsText } from './settingsText';
import type { Lang } from './types';

/**
 * 1.5.85 (owner 2026-11-27: "what is missing — Bolt, banks, like SUNMI"). An honest map of integrations:
 * what works now, what is set up in another section, and what waits on the partner's API keys or documents.
 * Nothing here pretends to be connected: delivery platforms (Wolt, Bolt Food) only give order APIs to
 * certified POS integrators, and bank terminals (ECR) need each bank's protocol. "Müraciət et" opens
 * support with a prepared message, so the request reaches Possistem with the store's details.
 */
type State = 'ready' | 'setup' | 'partner' | 'docs';
type Item = { id: string; name: string; icon: LucideIcon; state: State; text: [string, string, string]; section?: string };

export function IntegrationsCatalog({ lang, onOpen }: { lang: Lang; onOpen: (section: string) => void }) {
  const t = (az: string, ru: string, en: string) => settingsText(lang, az, ru, en);
  const groups: { title: string; items: Item[] }[] = [
    { title: t('Kassa və fiskal', 'Касса и фискализация', 'Till and fiscal'), items: [
      { id: 'caspos', name: 'E-kassa · Caspos (SUNMI)', icon: ReceiptText, state: 'ready', text: ['Çek vergi sisteminə gedir. Ayarlar aşağıdadır.', 'Чек уходит в налоговую систему. Настройки ниже.', 'Receipts go to the tax system. Settings are below.'] },
      { id: 'fiscal-other', name: 'AzSmart · Omnitech · NBA', icon: ReceiptText, state: 'docs', text: ['Operatorun texniki sənədi gələndə qoşulur.', 'Подключим после получения документации оператора.', 'Connected once the operator sends its technical documents.'] },
    ] },
    { title: t('Onlayn sifariş', 'Онлайн-заказы', 'Online orders'), items: [
      { id: 'wolt', name: 'Wolt', icon: Bike, state: 'partner', text: ['Sifarişlər birbaşa kassaya düşəcək (Wolt Order API). Possistem Wolt tərəfdaşı kimi təsdiqlənəndən sonra açılır.', 'Заказы будут приходить прямо в кассу (Wolt Order API) после сертификации Possistem у Wolt.', 'Orders will land at the till (Wolt Order API) once Wolt certifies Possistem.'] },
      { id: 'bolt', name: 'Bolt Food · Bolt Market', icon: Bike, state: 'partner', text: ['Bolt API-ni yalnız tərəfdaş POS-lara verir. Müraciət edin, mağazanızı növbəyə əlavə edək.', 'Bolt даёт API только партнёрским POS. Оставьте заявку.', 'Bolt gives its API to partner POS systems only. Send a request.'] },
      { id: 'umico', name: 'Umico (bonus)', icon: Gift, state: 'docs', text: ['Bonus toplama və xərcləmə — Umico sənədi gələndə.', 'Начисление и списание бонусов — после документации Umico.', 'Earning and spending bonus — once Umico sends documents.'] },
    ] },
    { title: t('Bank və ödəniş', 'Банк и оплата', 'Bank and payments'), items: [
      { id: 'bank-terminal', name: 'Bank POS terminalı (Birbank, PASHA, ABB, Unibank)', icon: CreditCard, state: 'setup', section: 'hardware', text: ['İndi: kartla ödənişdə terminalın RRN-i yazılır. Məbləğin terminala özü getməsi (ECR) bankın protokolu ilə qoşulur.', 'Сейчас: RRN терминала вводится вручную. Передача суммы на терминал (ECR) — по протоколу банка.', 'Now: the terminal RRN is typed in. Sending the amount to the terminal (ECR) needs the bank protocol.'] },
      { id: 'epoint', name: 'Epoint QR ödəniş', icon: QrCode, state: 'partner', text: ['Müştəri QR-i oxudub kartla ödəyir. Restoran POS-da işləyir; Market üçün mağazanın Epoint açarları lazımdır.', 'Оплата картой по QR. Работает в Restoran POS; для Market нужны ключи Epoint.', 'Card payment by QR. Live in Restaurant POS; Market needs the store’s Epoint keys.'] },
      { id: 'payriff', name: 'Payriff', icon: QrCode, state: 'partner', text: ['Onlayn ödəniş linki və QR. Payriff merchant açarı ilə qoşulur.', 'Ссылка на оплату и QR. Нужен ключ мерчанта Payriff.', 'Payment link and QR. Needs a Payriff merchant key.'] },
    ] },
    { title: t('Avadanlıq', 'Оборудование', 'Hardware'), items: [
      { id: 'printer', name: 'Çek printeri (Xprinter, ESC/POS)', icon: Printer, state: 'ready', section: 'printer', text: ['USB və şəbəkə printerləri, IP dəyişmə.', 'USB и сетевые принтеры, смена IP.', 'USB and network printers, IP change.'] },
      { id: 'labels', name: 'Etiket printeri', icon: Tag, state: 'ready', section: 'barcode', text: ['Barkod etiketi dizaynı və çapı.', 'Дизайн и печать этикеток.', 'Barcode label design and printing.'] },
      { id: 'scale', name: 'Tərəzi (Dahua, CAS, DIGI, Aclas)', icon: Scale, state: 'ready', section: 'scale', text: ['Çəki barkodu və mal göndərmə.', 'Весовой штрихкод и выгрузка товаров.', 'Weight barcodes and goods upload.'] },
      { id: 'scanner', name: 'Barkod skaneri', icon: ScanBarcode, state: 'ready', text: ['USB skaner qoşun — əlavə ayar lazım deyil.', 'Подключите USB-сканер — настройка не нужна.', 'Plug in a USB scanner — no setup needed.'] },
      { id: 'mobile', name: 'Telefon: anbar və mal qəbulu', icon: ShoppingBag, state: 'ready', text: ['Possistem Market Stock tətbiqi.', 'Приложение Possistem Market Stock.', 'Possistem Market Stock app.'] },
    ] },
  ];
  const label: Record<State, string> = {
    ready: t('İşləyir', 'Работает', 'Working'), setup: t('Ayarlanır', 'Настраивается', 'Set up'),
    partner: t('Müraciət ilə', 'По заявке', 'On request'), docs: t('Sənəd gözlənilir', 'Ждём документы', 'Awaiting documents'),
  };
  const ask = (item: Item) => window.dispatchEvent(new CustomEvent('mp-support-open', { detail: { text:
    t(`Salam. ${item.name} inteqrasiyasını qoşmaq istəyirik. Zəhmət olmasa nə lazım olduğunu yazın.`,
      `Здравствуйте. Хотим подключить интеграцию ${item.name}. Напишите, что нужно.`,
      `Hello. We would like to connect ${item.name}. Please tell us what is needed.`) } }));
  return <section className="mp-integrations" aria-label={t('İnteqrasiyalar', 'Интеграции', 'Integrations')}>
    <p className="mp-integrations-lead">{t('Nə işləyir, nə ayarlanır və nə tərəfdaşın açarını gözləyir — bir yerdə.', 'Что работает, что настраивается и что ждёт ключей партнёра.', 'What works, what is set up and what waits on a partner — in one place.')}</p>
    {groups.map(group => <div key={group.title} className="mp-integrations-group">
      <h4>{group.title}</h4>
      <div className="mp-integrations-grid">
        {group.items.map(item => <article key={item.id} className={`mp-integration is-${item.state}`}>
          <span className="mp-integration-icon" aria-hidden="true"><item.icon size={22}/></span>
          <div className="mp-integration-body">
            <div className="mp-integration-head"><strong>{item.name}</strong><span className="mp-integration-state">{label[item.state]}</span></div>
            <p>{settingsText(lang, ...item.text)}</p>
            {item.section ? <button type="button" onClick={() => onOpen(item.section!)}>{t('Ayarla', 'Настроить', 'Set up')}</button>
              : item.state === 'partner' || item.state === 'docs' ? <button type="button" onClick={() => ask(item)}><Building2 size={16} aria-hidden="true"/>{t('Müraciət et', 'Оставить заявку', 'Request')}</button> : null}
          </div>
        </article>)}
      </div>
    </div>)}
  </section>;
}

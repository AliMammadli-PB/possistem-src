import { useState } from 'react';
import { bakerySources } from './catalog';
import { calculateBakery } from './costing.mjs';
import type { Lang, Product } from '../types';
import './costing.css';

const scale = (text: string, factor: number) => /^\d{1,8}(?:[.,]\d{1,3})?$/.test(text.trim())
  ? Math.round(Number(text.replace(',', '.')) * factor) : text.trim() === '' ? 0 : NaN;
const money = (minor: number) => (minor / 100).toFixed(2).replace('.', ',') + ' ₼';
const rawMoney = (minor: number) => (minor / 100).toFixed(2);
const materials = [
  { label: 'Un', quantity: '35', rate: '1.10' },
  { label: 'Su', quantity: '21', rate: '0.01' },
  { label: 'Maya', quantity: '0.35', rate: '9.00' },
  { label: 'Duz', quantity: '0.65', rate: '0.80' },
];
const demo = import.meta.env.VITE_POS_DEMO === 'true';

export function BakeryCosting({ products, lang }: { products: Product[]; lang: Lang }) {
  const t = (az: string, ru: string, en: string) => lang === 'ru' ? ru : lang === 'en' ? en : az;
  const defaultProduct = products.find(p => p.id === 'bread-corekci-600') ?? products[0];
  const [id, setId] = useState(defaultProduct?.id ?? '');
  const [mode, setMode] = useState<'resale'|'production'>('resale');
  const [count, setCount] = useState(demo ? '100' : '1');
  const [waste, setWaste] = useState(demo ? '5' : '0');
  const [sale, setSale] = useState(defaultProduct ? rawMoney(defaultProduct.priceMinor) : '');
  const [buy, setBuy] = useState(defaultProduct ? rawMoney(defaultProduct.costMinor) : '');
  const [ingredients, setIngredients] = useState(() => materials.map(row => demo ? {...row} : {...row,quantity:'',rate:''}));
  const [extras, setExtras] = useState({ work:'0', energy:'0', package:'0', other:demo ? '3' : '0' });
  const product = products.find(p => p.id === id);
  const source = demo ? bakerySources[id] : undefined;
  const quantity = /^\d{1,6}$/.test(count) ? Number(count) : NaN;
  const loss = /^\d{1,6}$/.test(waste) ? Number(waste) : NaN;
  const expenseMinor = Object.values(extras).reduce((sum, text) => sum + scale(text, 100), 0);
  const materialCosts = ingredients.map(row => Math.round(scale(row.quantity, 1000) * scale(row.rate, 100) / 1000));
  const inputCostMinor = mode === 'production' ? materialCosts.reduce((sum, value) => sum + value, 0) : quantity * scale(buy,100);
  const out = calculateBakery({ inputCostMinor, extraCostMinor:expenseMinor, quantity, waste:loss, saleMinor:scale(sale,100) });
  const invalid = !out || quantity < 1;
  const expenses = [
    ['work', t('Əmək haqqı','Труд','Labour')], ['energy', t('Enerji','Энергия','Energy')],
    ['package', t('Qablaşdırma','Упаковка','Packaging')], ['other', t('Əlavə xərclər','Прочие расходы','Other costs')],
  ] as const;
  const moneyField = (label: string, value: string, update: (value: string) => void) => <label>
    <span>{label}</span><div className="bakery-input"><input inputMode="decimal" value={value} onChange={e => update(e.target.value)} /><span aria-hidden="true">₼</span></div>
  </label>;
  const changeProduct = (newId: string) => {
    const item = products.find(row => row.id === newId);
    setId(newId);setBuy(item ? rawMoney(item.costMinor) : '');setSale(item ? rawMoney(item.priceMinor) : '');
  };
  return <div className="bakery-costing">
    <div className="bakery-modes" role="group" aria-label={t('Hesablama üsulu','Метод расчёта','Costing method')}>
      <button type="button" aria-pressed={mode==='resale'} onClick={()=>setMode('resale')}>{t('Alış və satış','Закупка и продажа','Buy and resell')}</button>
      <button type="button" aria-pressed={mode==='production'} onClick={()=>setMode('production')}>{t('İstehsal partiyası','Партия выпечки','Production batch')}</button>
    </div>
    {demo && <p className="bakery-note">{t('Sınaq məlumatları. Satış qiymətləri pərakəndə mənbələrdəndir. Alış və istehsal xərcləri nümunədir.', 'Демо: розничные цены взяты из источников. Закупка и расходы приведены для примера.', 'Demo: retail prices come from store listings. Purchase and production costs are illustrative.')}</p>}
    <div className="bakery-costing-grid">
      <section aria-labelledby="bakery-inputs">
        <h3 id="bakery-inputs">{t('Məhsul və partiya','Товар и партия','Product and batch')}</h3>
        <label><span>{t('Məhsul','Товар','Product')}</span><select value={id} onChange={event => changeProduct(event.target.value)}>
          <option value="">{t('Əl ilə hesabla','Ручной расчёт','Manual calculation')}</option>
          {products.filter(row=>row.active).map(row => <option key={row.id} value={row.id}>{row.name[lang] || row.name.az}</option>)}
        </select></label>
        {source && <p className="bakery-note"><a href={source.url} target="_blank" rel="noreferrer">{source.label}</a> · {t('12.12.2026 tarixli satış qiyməti','Розничная цена на 12.12.2026','Retail price checked 12 Dec 2026')}</p>}
        <div className="bakery-fields">
          <label><span>{mode==='resale'?t('Alınan say','Закуплено','Units purchased'):t('Bişirilən say','Выпечено','Units baked')}</span><input value={count} inputMode="numeric" onChange={event=>setCount(event.target.value)} /></label>
          <label><span>{t('İtki · ədəd','Списано · шт.','Units lost')}</span><input value={waste} inputMode="numeric" onChange={event=>setWaste(event.target.value)} /></label>
          {moneyField(t('Satış qiyməti · 1 ədəd','Цена продажи за штуку','Selling price per unit'),sale,setSale)}
          {mode==='resale' && moneyField(t('Alış qiyməti · 1 ədəd','Цена закупки за штуку','Purchase price per unit'),buy,setBuy)}
        </div>
        {mode==='production' && <>
          <h3>{t('Xammal','Сырьё','Ingredients')}</h3>
          <div className="bakery-ingredients">
            {ingredients.map((row,index) => <div key={row.label}>
              <b>{[t('Un','Мука','Flour'),t('Su','Вода','Water'),t('Maya','Дрожжи','Yeast'),t('Duz','Соль','Salt')][index]}</b>
              <label><span>{index === 1 ? t('Litr','Литры','Litres') : t('Kiloqram','Килограммы','Kilograms')}</span><input inputMode="decimal" value={row.quantity} onChange={event => setIngredients(old=>old.map((item,i)=>i===index?{...item,quantity:event.target.value}:item))}/></label>
              {moneyField(index===1?t('₼ / litr','₼ / л','₼ / litre'):t('₼ / kq','₼ / кг','₼ / kg'),row.rate,value=>setIngredients(old=>old.map((item,i)=>i===index?{...item,rate:value}:item)))}
              <output>{Number.isFinite(materialCosts[index]) ? money(materialCosts[index]!) : '—'}</output>
            </div>)}
          </div>
        </>}
        <h3>{t('Partiyanın xərcləri','Расходы на партию','Batch expenses')}</h3>
        <div className="bakery-fields">{expenses.map(([key,label]) => <div key={key}>{moneyField(label,extras[key],value=>setExtras(old=>({...old,[key]:value})))}</div>)}</div>
      </section>
      <aside aria-label={t('Hesablama nəticəsi','Результат расчёта','Costing results')}>
        <h3>{t('Nəticə','Результат','Results')}</h3>
        {product && <p>{product.name[lang] || product.name.az}</p>}
        {invalid ? <p role="alert">{t('Miqdar və məbləğləri yoxlayın. İtki partiyanın sayını keçə bilməz.', 'Проверьте количество и суммы. Списание не может превышать размер партии.', 'Check quantities and amounts. Waste cannot exceed the batch size.')}</p> : <dl aria-live="polite">
          <div><dt>{t('Satıla bilən say','Годных единиц','Sellable units')}</dt><dd>{out.sellable}</dd></div>
          <div><dt>{t('Partiyanın tam maya dəyəri','Полная себестоимость партии','Total batch cost')}</dt><dd>{money(out.costMinor)}</dd></div>
          <div><dt>{t('Bir ədədin maya dəyəri','Себестоимость штуки','Cost per sellable unit')}</dt><dd>{out.unitCostMinor===null?'—':money(out.unitCostMinor)}</dd></div>
          <div><dt>{t('Gözlənilən dövriyyə','Ожидаемая выручка','Projected revenue')}</dt><dd>{money(out.revenueMinor)}</dd></div>
          <div><dt>{t('Gözlənilən mənfəət','Ожидаемая прибыль','Projected profit')}</dt><dd data-loss={out.profitMinor<0}>{money(out.profitMinor)}</dd></div>
          <div><dt>{t('Mənfəət marjası','Маржа','Profit margin')}</dt><dd>{out.margin===null?'—':new Intl.NumberFormat(lang,{style:'percent',maximumFractionDigits:1}).format(out.margin)}</dd></div>
        </dl>}
        <p className="bakery-note">{t('Bir ədədin mayası yuxarı qəpiyə yuvarlaqlaşdırılır. Dəyərlər bu hesablamaya aiddir.', 'Себестоимость штуки округляется вверх до гяпика. Ввод меняет только этот расчёт.', 'Unit cost is rounded up to the next qəpik. Input changes apply only to this calculation.')}</p>
      </aside>
    </div>
  </div>;
}

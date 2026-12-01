import { useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { settingsText } from './settingsText';
import { tr } from './i18n';
import type { Lang, Product } from './types';

const pageSize = 40;

export function readSaleProductIds(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const ids: unknown = JSON.parse(value);
    return Array.isArray(ids) ? [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))] : [];
  } catch {
    return [];
  }
}

export function SaleDisplaySettings({ products, selection, lang, onSave }: {
  products: Product[];
  selection?: string;
  lang: Lang;
  onSave: (ids: string[]) => Promise<void>;
}) {
  const text = (az: string, ru: string, en: string) => settingsText(lang, az, ru, en);
  const [ids, setIds] = useState(() => readSaleProductIds(selection));
  const [query, setQuery] = useState('');
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [limit, setLimit] = useState(pageSize);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  const searchLabel = text('Anbarda məhsul axtar', 'Найти товар на складе', 'Find a product in stock');
  const selected = useMemo(() => new Set(ids), [ids]);
  const catalog = useMemo(() => products.filter(product => product.active).map(product => ({
    product, search: [...Object.values(product.name), product.barcode, product.sku].join(' ').toLocaleLowerCase('az'),
  })), [products]);
  const visibleIds = catalog.filter(({ product }) => selected.has(product.id)).map(({ product }) => product.id);
  const needle = query.trim().toLocaleLowerCase('az');
  const matching = catalog.filter(({ product, search }) => (!selectedOnly || selected.has(product.id)) && search.includes(needle));

  const save = async () => {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const available = new Set(visibleIds);
      await onSave(ids.filter(id => available.has(id)));
      setMessage(text('Seçim saxlanıldı', 'Выбор сохранён', 'Selection saved'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : text('Seçim saxlanılmadı', 'Выбор не сохранён', 'Could not save the selection'));
    } finally {
      lock.current = false;
      setSaving(false);
    }
  };

  return <section className="panel-card settings-card sale-selection">
    <div className="sale-selection-tools">
      <label className="sale-selection-search">
        <Search size={18} aria-hidden="true"/>
        <input type="search" aria-label={searchLabel} placeholder={searchLabel} value={query}
          onChange={event => { setQuery(event.target.value); setLimit(pageSize); }}/>
      </label>
      <label className="sale-selection-filter">
        <input type="checkbox" checked={selectedOnly} onChange={event => { setSelectedOnly(event.target.checked); setLimit(pageSize); }}/>
        {text('Yalnız seçilənlər', 'Только выбранные', 'Selected only')}
      </label>
    </div>
    <div className="sale-selection-list">
      {matching.slice(0, limit).map(({ product }) => <label className="sale-selection-row" key={product.id}>
        <input type="checkbox" checked={selected.has(product.id)} disabled={saving} onChange={event => {
          const checked = event.target.checked;
          setIds(previous => checked ? [...previous, product.id] : previous.filter(id => id !== product.id));
          setMessage('');
        }}/>
        <span><strong>{product.name[lang] || product.name.az}</strong>{(product.barcode || product.sku) && <small>{product.barcode || product.sku}</small>}</span>
      </label>)}
      {!matching.length && <p>{selectedOnly
        ? text('Bu axtarışa uyğun seçilmiş məhsul yoxdur', 'Среди выбранных товаров ничего не найдено', 'No matching selected products')
        : tr(lang, 'noResults')}</p>}
      {matching.length > limit && <button type="button" className="sale-selection-more" onClick={() => setLimit(limit + pageSize)}>
        {text('Daha çox göstər', 'Показать ещё', 'Show more')}
      </button>}
    </div>
    <footer className="sale-selection-footer">
      <div><strong>{text(`${visibleIds.length} məhsul seçilib`, `Выбрано товаров — ${visibleIds.length}`, `${visibleIds.length} selected`)}</strong>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      <button className="modal-primary" type="button" disabled={saving} onClick={() => void save()}>{tr(lang, 'save')}</button>
    </footer>
  </section>;
}

import { useState } from 'react';
import { ChevronRight, Search, type LucideIcon } from 'lucide-react';
import { settingsText } from './settingsText';
import type { Lang } from './types';

export type MarketSection = {
  id: string;
  label: string;
  hint: string;
  group: string;
  image: string;
  icon: LucideIcon;
  open: () => void;
  /** Extra words the search should match (synonyms, other languages). */
  keywords?: string;
};

const normalize = (value: string) => value.toLocaleLowerCase('az').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/ə/g, 'e');

export function SectionVisual({ name, icon: Icon }: { name: string; icon: LucideIcon }) {
  const [failed, setFailed] = useState('');
  return <span className="market-section-visual" aria-hidden="true">
    {!name || failed === name ? <Icon size={24}/> :
      <img src={`./assets/modules/${name}${name.startsWith('market-') ? '.webp' : '.png'}`} alt="" loading="lazy" onError={() => setFailed(name)}/>}
  </span>;
}

export function MarketDirectory({ title, description, entries, lang, showTitle = true, groupImages = {} }: {
  title: string; description: string; entries: MarketSection[]; lang: Lang; showTitle?: boolean; groupImages?: Record<string, string>;
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const groups = new Map<string, MarketSection>();
  for (const entry of entries) if (!groups.has(entry.group)) groups.set(entry.group, entry);
  const selected = groups.has(group) ? group : groups.keys().next().value;
  const needle = normalize(query.trim());
  const visible = entries.filter(entry => needle
    ? needle.split(/\s+/).every(word => normalize([entry.label, entry.hint, entry.group, entry.keywords ?? ''].join(' ')).includes(word))
    : selected === entry.group);
  const t = (az: string, ru: string, en: string) => settingsText(lang, az, ru, en);
  const searchLabel = t('Bölmə axtar', 'Найти раздел', 'Find a section');

  return <div className="market-directory">
    {groups.size > 1 && <nav className="market-directory-groups" aria-label={t('Bölmələr', 'Разделы', 'Sections')}>
      {[...groups].map(([label, entry]) => <button key={label} type="button" aria-pressed={!needle && selected === label}
        onClick={() => { setGroup(label); setQuery(''); }}>
        <SectionVisual name={groupImages[label] ?? entry.image} icon={entry.icon}/>{label}
      </button>)}
    </nav>}
    <div className="market-directory-content">
      <header className="market-directory-heading">
        {showTitle && <div><h2>{title}</h2><p>{description}</p></div>}
        <label className="market-directory-search">
          <span>{searchLabel}</span>
          <div><Search size={17} aria-hidden="true"/>
            <input type="search" value={query} placeholder={t('Məsələn, printer və ya anbar', 'Например, принтер или склад', 'For example, printer or stock')}
              onChange={event => setQuery(event.target.value)}/>
          </div>
        </label>
      </header>
      {(needle || groups.size > 1) && <h3>{needle ? t('Axtarış nəticələri', 'Результаты поиска', 'Search results') : selected}</h3>}
      <div className="market-directory-grid">
        {visible.map(entry => <button type="button" key={entry.id} className="market-directory-card" onClick={entry.open}>
          <SectionVisual name={entry.image} icon={entry.icon}/>
          <span><strong>{entry.label}</strong><small>{entry.hint}</small></span>
          <ChevronRight size={18} aria-hidden="true"/>
        </button>)}
      </div>
      {!visible.length && <p className="market-directory-empty" role="status">{t('Uyğun bölmə tapılmadı.', 'Подходящих разделов нет.', 'No sections found.')}</p>}
    </div>
  </div>;
}

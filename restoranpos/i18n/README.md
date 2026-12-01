# Restaurant POS language catalogs

32 UI languages are loaded from `possistem-i18n.js` before the React bundle.
Language is a device-local preference (`pos.lang`). Product/customer names,
entered values, IPC method names, role/permission IDs and financial data are
not translated. Arabic and Persian use RTL; number inputs remain LTR.

Language preferences are a separate settings section: `/settings?section=language`.
Display size, zoom and touch settings remain at `/settings?section=screen`.

## Updating texts

1. Update the bilingual POS helper calls / static UI labels.
2. Run `node scripts/prepare-i18n-catalog.mjs`. Stable source indices preserve
   existing translations. `catalog-meta.json` holds bilingual aliases and
   exclusions for broken fragments from the original regex-based extraction.
3. Fill indexed TSV entries for every language. Existing curated entries are
   retained; `*.complete.tsv` contains the completed catalog. The optional
   developer-only `complete-i18n.py` translates public UI strings and caches
   resumable batches. There is **no online translation service in the app**.
   Machine-assisted wording should receive native-speaker review.
4. Run `node scripts/build-i18n.mjs`. This generates only static language data,
   not an application build. It fails on missing entries or changed interpolation
   placeholders. `--allow-incomplete` is only for development, never a release.
5. Run `node scripts/test-i18n32.mjs` and `node scripts/qa-i18n32.mjs`.

The renderer uses explicit static UI translation calls. Do not restore the old
DOM MutationObserver translator: it can rename business data, retain the wrong
language, and conflict with React updates. Stable enums remain original values;
only their displayed labels may be translated.

The patch scripts are part of the existing assembly order. To test without
building native code or an installer, `sync-newest-i18n.mjs` copies only local
renderer files into the existing NEWEST application. It backs up replaced files
and never publishes, bumps the version or touches the business database.

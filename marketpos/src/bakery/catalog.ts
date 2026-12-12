export const stores = {
  araz: { label: 'Araz Supermarket', url: 'https://arazmarket.az/az/categories/corek-ve-mayali-memulatlar-2489' },
  bazarstore: { label: 'Bazarstore', url: 'https://bazarstore.az/corekler' },
} as const;

export const bakeryCatalog = [
  ['zavod-370', 'Zavod ağ çörəyi · 370 q', 'Zavod çörəyi', 40, 30, 'araz'],
  ['paknur-500', 'Paknur zavod çörəyi · 500 q', 'Zavod çörəyi', 60, 45, 'araz'],
  ['sobabakixanov-620', 'Soba Bakıxanov çörəyi · 620 q', 'Zavod çörəyi', 65, 48, 'araz'],
  ['corekci-600', 'Çörəkçi zavod çörəyi · 600 q', 'Zavod çörəyi', 80, 58, 'bazarstore'],
  ['qala-350', 'Qala zavod çörəyi · 350 q', 'Zavod çörəyi', 55, 41, 'araz'],
  ['bine-580', 'Binə zavod çörəyi · 580 q', 'Zavod çörəyi', 65, 47, 'bazarstore'],
  ['paytaxt-500', 'N1 Paytaxt baton çörəyi · 500 q', 'Baton', 115, 82, 'araz'],
  ['baton-400', 'Çörəkçi sadə baton · 400 q', 'Baton', 105, 74, 'bazarstore'],
  ['buğda-300', 'N1 buğda çörəyi · 300 q', 'Baton', 75, 53, 'araz'],
  ['kepek-400', 'Çörəkçi kəpəkli çörək · 400 q', 'Kəpəkli və çovdar', 115, 79, 'bazarstore'],
  ['covdar-400', 'N1 çovdar çörəyi · 400 q', 'Kəpəkli və çovdar', 100, 72, 'araz'],
  ['borodino-360', '31 Borodino çörəyi · 360 q', 'Kəpəkli və çovdar', 90, 66, 'araz'],
  ['tendir-350', 'Qədim Misir ağ təndir çörəyi · 350 q', 'Təndir və lavaş', 120, 84, 'araz'],
  ['naxcivan-25', 'Yedoy quru Naxçıvan lavaşı · 25 ədəd', 'Təndir və lavaş', 480, 345, 'araz'],
  ['tost-600', 'Çörəkçi qara tost çörəyi · 600 q', 'Tost çörəyi', 170, 121, 'bazarstore'],
] as const satisfies readonly (readonly [string, string, string, number, number, keyof typeof stores])[];

export const bakerySources = Object.fromEntries(bakeryCatalog.map(([id, , , , , store]) => ['bread-' + id, stores[store]]));

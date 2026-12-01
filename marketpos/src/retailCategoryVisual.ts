const pictures: ReadonlyArray<readonly [string, RegExp]> = [
  ['household', /təmiz|sabun|yuyucu|məişət|detergent|clean|моющ|салфет|мыло/],
  ['dairy', /süd|qatıq|pendir|yumurta|kefir|yogurt|cheese|dairy|сметан|йогурт|молок|сыр|яйц/],
  ['bakery', /çörək|unlu|lavaş|bulka|bread|bakery|хлеб|выпеч|булоч/],
  ['snacks', /şokolad|şirniyyat|çips|peçenye|kraker|snack|chocolate|печень|шокол|чипс/],
  ['chilled', /dondur|pendirsiz|toyuq|mal əti|kolbasa|meat|chilled|frozen|мяс|куриц|колбас|замороз/],
  ['produce', /meyvə|tərəvəz|alma|pomidor|xiyar|portağal|fruit|vegetable|фрукт|овощ|яблок|помидор/],
  ['drinks', /içki|mineral su|limonad|çay|qəhvə|sok|drink|water|juice|напит|лимонад|смесь кофе|сок|вода/],
  ['grocery', /makaron|düyü|yarma|un |quru ərzaq|pasta|rice|круп|макарон|рис|бакал/],
];

export function retailCategoryVisual(label: string) {
  const match = pictures.find(([, pattern]) => pattern.test(label.toLocaleLowerCase('az')));
  return (match?.[0] ?? 'other') + '.webp';
}

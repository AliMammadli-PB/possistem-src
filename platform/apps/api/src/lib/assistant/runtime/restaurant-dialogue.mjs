
const option = (label, value) => ({ label, value });
const copy = (language) => (az, tr, en) => language === 'tr' ? tr : language === 'en' ? en : az;
const answer = (id, body, choices = []) => ({ id: 'dialogue:' + id, body, choices });

/** Handle explicit support questions before the free-text interpreter can turn them into operations. */
export function restaurantDialogue(text, { language, available, intent, history }) {
  const t = copy(language);
  const today = () => option(t('Bugünkü satış', 'Bugünkü satış', 'Today’s sales'), 'Bugünkü satış');
  const reports = () => option(t('Hesabatları aç', 'Raporları aç', 'Open reports'), 'nav:/admin/reports');

  if (/^(?:neynirsen|ne edirsen|ne is gorursen|ne ile mesgulsan)[?! .]*$/.test(text)) {
    return answer('small-talk', t(
      'Buradayam. Satışa baxa, masadakı problemi araşdıra və kassada hansı addımı atacağınızı göstərə bilərəm. Hansından başlayaq?',
      'Buradayım. Satışları kontrol edebilir, masa sorununu inceleyebilir ve kasada izlenecek adımı gösterebilirim. Nereden başlayalım?',
      'I’m here. I can check sales, help troubleshoot a table, or walk you through a till task. Where should we start?',
    ), [available('sales') && today(), option(t('Masada problem', 'Masa sorunu', 'Table problem'), 'masalarda problem var')].filter(Boolean));
  }

  if (/\b(?:hesabat\w*|x\s*z|z\s*x)\b/.test(text) && /\b(?:bildiri\w*|xeberdarli\w*|notification\w*)\b/.test(text)) {
    const settings = /\b(?:sazla\w*|ayar\w*|aktiv\w*)\b/.test(text);
    return settings
      ? answer('notification-settings', t(
        'X/Z hesabatları üçün müştəri portalında bildiriş ayarlarına baxın. Brauzer bildirişi istəyirsinizsə, həmin brauzerdə portalın bildiriş icazəsini açın. X/Z hesabatının e-poçt ünvanını profildə yoxlayın.',
        'X/Z raporları için müşteri portalındaki bildirim ayarlarını açın. Tarayıcı bildirimi için portala bildirim izni verin. X/Z e-posta adresini profilde kontrol edin.',
        'Open notification settings in the customer portal for X/Z reports. Allow browser notifications if you want push alerts. Check the X/Z email address in your profile.',
      ))
      : answer('notification-choice', t(
        'Hesabatın qısa yekununu indi burada istəyirsiniz, yoxsa X/Z hesabatı çıxanda bildiriş almaq istəyirsiniz?',
        'Rapor özetini şimdi burada mı görmek istersiniz, yoksa X/Z raporu çıkınca bildirim mi almak istersiniz?',
        'Do you want a report summary here now, or a notification when an X/Z report is issued?',
      ), [available('sales') && today(), option(t('X/Z bildiriş ayarları', 'X/Z bildirim ayarları', 'X/Z notification settings'), 'X/Z hesabat bildiriş ayarlarını göstər')].filter(Boolean));
  }

  const table = /\b(?:masa\w*|maslari|maslar|zal\w*)\b/.test(text);
  const product = /\b(?:mehsul\w*|menyu\w*|yemek\w*)\b/.test(text);
  const fault = /\b(?:problem\w*|xeta\w*|islemir\w*|acilmir\w*|silinmir\w*|gorunmur\w*)\b|\b(?:aca|sile|elave ede|deyise) bilmir\w*/.test(text);
  if (fault && (table || product)) {
    const tableDetail = /\b(?:acilmir\w*|aca bilmir\w*)\b/.test(text);
    const body = [];
    const choices = [];
    if (table) {
      body.push(tableDetail
        ? t('Masa açılmır. Əvvəl Masalar ekranında başqa boş masanı seçib yoxlayın. Ekranda “Kassa açıq deyil” yazırsa, əsas kassada iş gününü yoxlayın.', 'Masa açılmıyor. Önce Masalar ekranında başka bir boş masayı seçin. “Kasa açık değil” görünürse ana kasadaki iş gününü kontrol edin.', 'The table will not open. On the Tables screen, try another empty table. If the till says it is closed, check the business day on the main till.')
        : t('Masada hansı problem var? Masa açılmır, masalar görünmür, yoxsa hesab bağlanmır?', 'Masa açılmıyor mu, masalar görünmüyor mu, yoksa hesap kapanmıyor mu?', 'What is happening with the table? Does it fail to open, is it missing, or will the bill not close?'));
      choices.push(option(t('Masaları aç', 'Masaları aç', 'Open tables'), 'nav:/tables'));
      if (!tableDetail) choices.push(option(t('Masa açılmır', 'Masa açılmıyor', 'A table will not open'), 'masa aça bilmirəm'));
    }
    if (product) {
      body.push(t('Məhsul silinmir. Məhsul açıq sifarişdədirsə, sifarişdə həmin sətri seçin. Məhsul kartını çıxarmaq istəyirsinizsə, Menyu bölməsindən məhsulu açın. Bu iki əməliyyatın icazəsi ayrıdır.', 'Ürün silinmiyor. Açık siparişteyse ilgili satırı seçin. Ürün kartı için Menü bölümünü açın. Bu işlemlerin yetkileri ayrıdır.', 'The product will not delete. For an item on an open order, select its line on the order. For a product card, open it from Menu. Those operations require different permissions.'));
      choices.push(option(t('Menyunu aç', 'Menüyü aç', 'Open menu'), 'nav:/admin/catalog'));
    }
    if (product || tableDetail) body.push(t('Masa nömrəsini, məhsulun harada olduğunu və ekrandakı xətanı yazın. Hansı addımda qaldığınızı dəqiqləşdirək.', 'Masa numarasını, ürünün bulunduğu ekranı ve hata mesajını yazın.', 'Send the table number, where the product appears, and the error shown on screen.'));
    return answer('troubleshooting', body.join('\n\n'), choices);
  }

  if (/\bkalkul\w*\b/.test(text) && /\bsonra\b/.test(text) && /\bhesa?bat\w*\b/.test(text)) {
    return answer('after-recipe', t(
      'Kalkulyasiyanı bitirəndə satış hesabatına baxa bilərik. Hazır olanda “bugünkü hesabatımı de” yazın. İndi lazımdırsa, dövrü seçin.',
      'Reçeteyi bitirdikten sonra satış raporuna bakabiliriz. Hazır olduğunuzda “bugünkü satış” yazın veya şimdi bir dönem seçin.',
      'Once you finish the recipe, we can check sales. Type “today’s sales” when ready, or choose a period now.',
    ), [available('sales') && today(), available('sales') && option(t('Dünənki satış', 'Dünkü satış', 'Yesterday’s sales'), 'dünənki satış'), reports()].filter(Boolean));
  }

  if (intent === 'subscription' && !available('subscription')) {
    return answer('subscription-unavailable', t(
      'Bu sessiyada hesabınıza aid abunə məlumatı yoxdur. Restoran POS-da öz hesabınıza daxil olduqdan sonra İdarə → Parametrlər → Lisenziya bölməsində statusu və bitmə tarixini görə bilərsiniz.',
      'Bu oturumda hesabınıza ait abonelik bilgisi bulunmuyor. Restoran POS hesabınıza girdikten sonra Ayarlar → Lisans bölümünden durumu ve bitiş tarihini görebilirsiniz.',
      'Subscription details for your account are unavailable in this session. Sign in to your Restaurant POS account and open Settings → Licence to see its status and end date.',
    ), [option(t('Lisenziya bölməsini aç', 'Lisans bölümünü aç', 'Open Licence'), 'nav:/settings/license')]);
  }

  if (intent === 'capabilities') {
    const features = [
      ['sales', t('Satış: bugünkü, dünənki və aylıq satış, ödənişlər və qaytarmalar.', 'Satışlar, ödemeler ve iadeler.', 'Sales, payments and refunds by period.')],
      ['tables', t('Masalar: açıq hesabların məbləği və masadakı məhsullar.', 'Masalar: açık hesaplar ve ürünler.', 'Tables: open bills and their items.')],
      ['tableCreateMany', t('Masa əlavə etmək: məsələn, “panda zalına 5 masa əlavə et”.', 'Masa eklemek: örneğin “Panda salonuna 5 masa ekle”.', 'Add tables: for example, “add 5 tables to the Panda room”.')],
      ['overview', t('Anbar: qalıq, bitmiş və mənfi qalıqdakı mallar.', 'Depo: stok, tükenen ve negatif ürünler.', 'Inventory: current, out-of-stock and negative quantities.')],
      ['setupRecipe', t('Kalkulyasiya: məhsulun tərkibinə və maya dəyərinə baxmaq.', 'Reçete: malzeme ve maliyet bilgisi.', 'Recipes: ingredients and costs.')],
      ['reportX', t('X hesabatı: iş günü açıq qalmaqla cari hesabatı hazırlamaq.', 'X raporu: iş gününü kapatmadan rapor almak.', 'X report: create a report while the business day stays open.')],
      ['reportZ', t('Z hesabatı: hazırlığı yoxlayıb ayrıca təsdiqlə günü bağlamaq.', 'Z raporu: hazırlığı kontrol edip onayla günü kapatmak.', 'Z report: check readiness and close the business day on confirmation.')],
      ['printerTest', t('Printer: sınaq çeki.', 'Yazıcı: deneme fişi.', 'Printer: test receipt.')],
      ['subscription', t('Abunəlik: status və bitmə tarixi.', 'Abonelik: durum ve bitiş tarihi.', 'Subscription: status and end date.')],
      ['savePdfTable', t('Uyğun hesabatları PDF kimi hazırlamaq.', 'Uygun raporları PDF olarak hazırlamak.', 'Export supported reports as PDF.')],
    ].filter(([tool])=>available(tool)).map(([,label])=>'• '+label);
    if (features.length) return answer('capabilities', t('Bu sessiyada aşağıdakılara kömək edə bilərəm.', 'Bu oturumda şunlara yardımcı olabilirim.', 'I can help with these in this session.')+'\n'+features.join('\n')+'\n'+t(
      'Məlumatı mövcud icazələrinizlə oxuyuram. Dəyişiklikdən əvvəl plan göstərilir və təsdiq istənilir.',
      'Verileri mevcut yetkilerinizle okurum. Değişiklikler için plan ve onay gerekir.',
      'Data is read using your current permissions. Changes require a preview and confirmation.',
    ), [available('sales') && today(), available('tables') && option(t('Açıq masalar','Açık masalar','Open tables'),'açıq masalar nə qədər işləyib')].filter(Boolean));
  }

  const previous = history.at(-1)?.body ?? '';
  const shortFollowUp = /^\s*(?:bes )?(?:dunen\w*|bu gun\w*|bugun\w*|kecen ay\w*|kecen hefte\w*)[?! .]*$/.test(text) && /(?:Satış hesabatı|Satış raporu|Sales report)/.test(previous);
  const period = [
    [/\b(?:kecen|evvelki|otən|oten) ay\w*\b/, 'keçən ay satış'],
    [/\bkecen hefte\w*\b/, 'keçən həftə satış'],
    [/\b(?:bu ay\w*)\b/, 'bu ay satış'],
    [/\b(?:bu hefte\w*)\b/, 'bu həftə satış'],
    [/\bdunen\w*\b/, 'dünənki satış'],
    [/\b(?:bu ?gun(?:ku|ki|un)?)\b/, 'bugünkü satış'],
  ].find(([pattern])=>pattern.test(text));
  if (available('sales') && period && (shortFollowUp || (/\bhesa?bat\w*\b/.test(text) && /\b(?:de|bax|goster\w*|ver|netice\w*)\b/.test(text)
      && !/\b(?:[xz]|pdf|sifaris\w*|mehsul\w*|printer\w*|qaime\w*|kuryer\w*|qazan\w*|xerc\w*|menfeet\w*|anbar\w*|sil\w*|legv\w*)\b|\b(?:bir de|hem de|elave olaraq)\b/.test(text)))) {
    return { command: period[1] };
  }
  return null;
}

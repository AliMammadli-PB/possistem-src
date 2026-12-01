# Personal telefon sınağı

Bu qovluq Android paketinə daxil edilmir. Test işə salınanda Restoran POS nüvəsi və telefon körpüsü təzə demo restoranı açır. Test telefonu, kassa və mətbəx eyni demo məlumatı görür.

```sh
node tools/phone-lab/server.mjs
```

İşə salmaq üçün Node.js 22.13+, Wine və qonşu Restoran POS qovluğundakı yığılmış test nüvəsi lazımdır. Brauzerdə `http://127.0.0.1:5374/` ünvanını açın. Yalnız telefon ekranı üçün `/phone/` yolundan istifadə edin.

1. PIN kimi `123456` yazın.
2. Ofisiant, kassir, mətbəx, menecer, administrator və ya sahibkar ekranını seçin.
3. Eyni restoranı iki telefonla yoxlamaq üçün ayrı brauzer vərəqlərində açın. Hər vərəqin öz sessiyası var.

Administrator və sahibkar ayrı başlanğıc ekranlarıdır. Restoran POS nüvəsi hər ikisi üçün test restoranının sahibi hesabından istifadə edir. Test ödənişi yerli demo kassasında qeyd olunur. Sınaq prosesi yenidən başladıqda demo restoranı ilkin vəziyyətinə qayıdır.

Server yalnız loopback ünvanını dinləyir. Portları `PHONE_LAB_PORT`, `PHONE_LAB_BRIDGE_PORT` və `PHONE_LAB_CORE_PORT` ilə dəyişmək olar.

## Axınları yoxlamaq

- Ofisiantda səbətə məhsul əlavə edin. Ana səhifədə **Sınaq ssenariləri** → **Əlaqəni kəs** seçin, göndərin və telefon səhifəsini yeniləyin. **Sifariş növbəsi** vasitəsilə bərpa olunmuş əlaqədə nəticəni yoxlayın.
- **Növbəti sifarişin cavabını itir** seçimi sifarişi kassaya çatdırır və yalnız cavabı itirir. Telefonun bərpasından sonra mətbəxdə həmin məhsul bir dəfə görünür.
- Mətbəxdə yeməyi hazır edin. Ofisiantda **Hazır yeməklər** → **Servis edildi** seçin.
- Kassirdə **Ödəniş tarixçəsi** açıq, qismən ödənmiş və bağlanmış hesabları göstərir. Nağd qaytarma və çek surəti bağlanmış hesabın içindədir. Demo printer çekləri test qovluğunda fayla yazır.
- **Sahibkar xəbərdarlıqlarını hazırla** seçimi gecikən yemək, uğursuz çap, növbə fərqi və azalan mal nümunələrini yaradır.

Arxitektura **Arxitektura diaqramı** keçidində, PNG-lər isə bu qovluqda açıq və tünd rejimdədir.

## Android emulyatoru

`./gradlew assembleDebug` ayrıca `az.possistem.waiter.lab` paketini yaradır. Brauzer sınağını başladın, sonra APK-nı emulyatora quraşdırın. Emulyatora sınaq kassasının QR məlumatını shell vasitəsilə ötürmək olar.

```sh
pairing=$(curl -fsS http://127.0.0.1:5376/__pairing)
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n az.possistem.waiter.lab/az.possistem.waiter.MainActivity --es labPairing "'$pairing'"
```

Emulyatorda kassa PIN-ləri işləyir. Ofisiant **482613**, kassir **604817**, mətbəx **370248**, menecer **926184**, sahibkar **815293**. Altı ekranın rol seçimi brauzerin `123456` qapısındadır.

Təsdiq animasiyası `pos-confirm.js` mənbəyindən PixelFX (MIT, Patch və Hugo Duprez) ilə hazırlanıb. Effekt faylını PixelFX checkout-unda `src/fx/ui/pos-confirm.js` kimi yerləşdirin və `node tools/render.mjs ui/pos-confirm --no-actor --bg transparent --sheet` işlədin. APK üfüqi düzülmüş PNG kadrlarını istifadə edir.

## Brauzer yoxlaması

Avtomatlaşdırılmış yoxlama Playwright ilə işləyir və ayrıca demo restoranı istifadə edir. Test zamanı demo hesablarına sifarişlər və ödənişlər əlavə olunur.

```sh
PHONE_LAB_PORT=5379 PHONE_LAB_BRIDGE_PORT=5380 PHONE_LAB_CORE_PORT=43746 node tools/phone-lab/server.mjs
```

Digər terminalda `node tools/phone-lab/check.cjs` işlədin. Mövcud Chromium binarını `WAITER_CHROMIUM` ilə seçmək olar.

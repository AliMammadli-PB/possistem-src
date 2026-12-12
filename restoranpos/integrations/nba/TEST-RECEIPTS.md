# NBA inteqrasiyası — inteqratora göndəriləcək test çekləri

Possistem Restoran POS və Market POS. NBA e-kassa tokeni (FiscalService API v1.2) və NBA bank terminalı (NBA Banking Integration API).
Hər bənd üçün çap olunmuş çekin şəkli və eyni əməliyyatın bank/token logu göndərilir. Loglar: `<məlumat qovluğu>/nba/logs/bank-YYYY-MM-DD.log`.

## A. Vergi kassası (token)

| № | Forma | Necə alınır |
|---|---|---|
| 1 | Növbənin açılması | Parametrlər → NBA → "Növbəni aç" |
| 2 | Satış çeki — nağd, ƏDV 18% | Adi satış, nağd |
| 3 | Satış çeki — kartla (RRN və təsdiq kodu çekdə) | Kartla satış, bank terminalı ilə |
| 4 | Satış çeki — qarışıq (nağd + kart) | Qarışıq ödəniş |
| 5 | Satış çeki — müxtəlif vergi (18%, 8%/2% sadələşdirilmiş, ƏDV-dən azad) | Məhsul üzrə vergi istisnası olan satış |
| 6 | Satış çeki — çəki ilə məhsul (miqdar 3 onluq rəqəm) | Market: tərəzi məhsulu |
| 7 | Geri qaytarma çeki (money_back) — qismən | Satışın bir hissəsini qaytar |
| 8 | Ləğv etmə çeki (rollback) — eyni növbədə bütün çek | Bütün çeki eyni növbədə qaytar |
| 9 | Mədaxil çeki | "Mədaxil" |
| 10 | Məxaric çeki (kassadakı nağddan çox olmur) | "Məxaric" |
| 11 | Korreksiya çeki | "Korreksiya çeki" bölməsi |
| 12 | X-hesabat (DVX-yə göndərilməyən çeklər sayı ilə) | "X-hesabat" |
| 13 | Z-hesabat — növbənin bağlanması (QR ilə) | "Z-hesabat · növbəni bağla" |
| 14 | Z-hesabatın surəti | "Son Z-hesabatın surəti" |
| 15 | Dövri Z-hesabat | "Dövri Z-hesabat", tarix aralığı |
| 16 | Son çekin surəti | "Son çekin surəti" |
| 17 | Nəzarət lenti | "Nəzarət lenti" |
| 18 | Dublikat yoxlaması: token çeki yaratdı, cavab itdi → `getLastDocument` ilə tapılır, ikinci çek vurulmur | Test: cavab gəlməzdən əvvəl şəbəkəni kəsmək |
| 19 | Dublikat yoxlaması: token çeki yaratmadı → müqayisədən sonra eyni çek bir dəfə yenidən göndərilir | Test: sorğudan əvvəl şəbəkəni kəsmək |
| 20 | Xəbərdarlıqlar: token bu gün onlayn olmayıb (7 gündən əvvəl), onlayndır amma DVX-yə göndərilməmiş çek var | Ekranın yuxarısında görünür |

## B. Bank terminalı

| № | Forma | Necə alınır |
|---|---|---|
| 21 | Satış — təsdiqləndi (müştəri + xəzinədar qəbzi, imza) | Kartla ödəniş |
| 22 | Satış — təsdiqlənmədi (error receipt) | Kartda vəsait yoxdur / imtina |
| 23 | Satış — xəta (terminal cavab vermir, 2 s) | Terminal söndürülüb |
| 24 | Void (gün sonundan əvvəl, tam məbləğ) | Kartla satışın qaytarılması, eyni gün |
| 25 | Refund (gün sonundan sonra və ya qismən) | Qaytarma, Settlement-dən sonra |
| 26 | AutoVoid: bank təsdiqlədi, kassa ödənişi qəbul etmədi | Avtomatik |
| 27 | İlkin hesabat (Prereport) | "İlkin hesabat" |
| 28 | Gün sonu (Settlement) — ayrıca düymə | "Gün sonu (Settlement)" |
| 29 | Gün sonunun surəti | "Gün sonunun surəti" |
| 30 | Son əməliyyatın surəti | "Son əməliyyatın surəti" |
| 31 | Taymaut: emal 180 s (restoran üçün 10/15 dəq seçimi), əlaqə itəndə 180 s | Ayarlarda seçilir |

## İnteqratordan təsdiq lazım olan suallar

1. **Bank məbləğ formatı.** Sənəddə 1.00 AZN üçün həm `"1"`, həm də `"100"` nümunəsi var. Kassada ayar var (standart: qəpik, `"100"`). Hansı düzgündür?
2. **Taksit seçimi.** `installmentoptions` gələrsə kassa hazırda "taksitsiz" (index 0) seçir. Taksit seçimi ekranı lazımdırmı?
3. **İmza.** İmza PNG kimi diskdə saxlanılır, çekdə "İmza elektron saxlanılıb" qeydi çap olunur. Kağızda şəkil kimi çap olunmalıdırmı?
4. **Ləğv (rollback) və qaytarma.** Bütün çek eyni növbədə qaytarılanda `rollback`, digər hallarda `money_back` göndərilir. Bu qayda uyğundurmu?

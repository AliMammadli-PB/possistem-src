import test from 'node:test';import assert from 'node:assert/strict';
import{ownerTopic}from'./runtime/owner-report.mjs';
const n=s=>s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replaceAll('ə','e').replaceAll('ı','i').replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
test('owner questions go to the report, data or sales; writes and how-to questions stay with the dialogue',()=>{
 for(const[q,want]of[
  ['Bu günün X hesabatını göstər.','sales:bugünkü satış'],
  ['Bu gün nağd, kart və QR ödənişlərini ayrı-ayrılıqda göstər.','sales:bugünkü satış'],
  ['Dünənki Z hesabatını göstər.','fact:z'],['Bu ayın gəlir, xərc və mənfəət hesabatını hazırla.','fact:month'],['Anbarda hansı məhsullar azalıb?','fact:stock'],['Hansı məhsuldan daha çox qazanc əldə edirəm?','fact:profit'],['Ən az sərfəli məhsul hansıdır?','fact:profit-worst'],
  ['Bu gün ümumi satışımız nə qədərdir?','sales:bugünkü satış'],['Bu ay gəlir nə qədərdir?','fact:month'],
  ['Son 7 günün satış statistikasını çıxar.','data'],
  ['Anbarda mənfi qalığı olan məhsullar varmı?','fact:negative'],
  ['Bu gün gəlir dünənkindən çoxdur?','data'],
  ['Təchizatçılara nə qədər borcum var?','fact:debt'],
  ['Mən biznesin sahibiyəm. Bu günün satışlarını, xərclərini, kassa qalığını, işçi performansını və anbar vəziyyətini analiz et.','analysis'],
  ['Bütün satışları sil',null],['xercleri sil',null],['Kassanı sıfırla',null],
  ['X-hesabat çıxarmaq necə olur?',null],['Xərc əlavə etmək necə olur?',null],
  ['x hesabat cixar',null],['Kassadan 50 manat çıxar',null],
  ['salam sen kimsen, menim restoranimin adi nedir, bugunku satis ne qederdir',null],['salam anbrda ne var ve satislr ne qederdir',null],
 ])assert.equal(ownerTopic(n(q),q),want,q);
});

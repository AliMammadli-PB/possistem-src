import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReportDeletion} from './report-deletion.mjs';

const now = new Date(2026, 11, 6);
test('parses the requested March range and supplies the current year', () => {
  assert.deepEqual(parseReportDeletion('mart ayının 1-30 arası hesabatlarımı tamamilə sil', now),
    {from:'2026-03-01', through:'2026-03-30'});
});
test('accepts explicit years, ISO dates and Azerbaijani day suffixes', () => {
  for (const text of ['martın 1-dən 30-na qədər hesabatları sil, 2025', '1–30 mart 2025 hesabatları sil',
    '2025-03-01 – 2025-03-30 arası hesabatları sil']) {
    assert.deepEqual(parseReportDeletion(text, now), {from:'2025-03-01', through:'2025-03-30'}, text);
  }
});
test('requires both valid dates and does not confuse ordinary report requests with deletion', () => {
  for (const text of ['fevral 1-30 hesabatları sil', 'mart 30-1 hesabatları sil', 'mart 1-30 və aprel 1-15 hesabatları sil', 'hesabatları sil']) {
    assert.deepEqual(parseReportDeletion(text, now), {invalid:true}, text);
  }
  for (const text of ['mart ayının 1-30 arası hesabatları göstər', 'qaiməni sil', 'təsdiq et', 'hesabatları silmə']) {
    assert.equal(parseReportDeletion(text, now), null, text);
  }
});

test('allows the thirty-first and numeric local dates through a calendar month boundary', () => {
  const march = {from:'2026-03-01', through:'2026-03-31'};
  assert.deepEqual(parseReportDeletion('mart ayının 1-31 arası hesabatları sil', now), march);
  assert.deepEqual(parseReportDeletion('01.03.2026 – 31.03.2026 hesabatlarını sil', now), march);
  assert.deepEqual(parseReportDeletion('31/03/2026-dən 02/04/2026-yə hesabatları sil', now),
    {from:'2026-03-31', through:'2026-04-02'});
  assert.deepEqual(parseReportDeletion('01.04.2026 – 31.04.2026 hesabatları sil', now), {invalid:true});
});

test('keeps X and Z separate and handles a follow-up about the last X report', async () => {
  const {isReportStatusQuestion}=await import('./report-deletion.mjs');
  assert.deepEqual(parseReportDeletion('X hesabatını sil', now), {current:true,kind:'x'});
  assert.deepEqual(parseReportDeletion('1–31 mart 2026 X hesabatlarını sil', now),
    {from:'2026-03-01',through:'2026-03-31',kind:'x'});
  assert.deepEqual(parseReportDeletion('Z hesabatını sil', now), {invalid:true,kind:'z'});
  assert.equal(isReportStatusQuestion('silindi?', 'X hesabatı №1 · 2026-12-06'),true);
  assert.equal(isReportStatusQuestion('silindi?', 'Beş satış oldu'),false);
  assert.equal(isReportStatusQuestion('silindi?', '', 'removed'),true);
  assert.equal(isReportStatusQuestion('silinmiş sifarişlərin sayı', 'X hesabatı №1'),false);
});

test('prefills the single calendar day for colloquial requests to delete today’s reports', () => {
  const today = {from:'2026-12-07', through:'2026-12-07'};
  const now = new Date(2026, 11, 7, 1, 54);
  for (const text of ['bu gunki hesabati sil','bugünkü hesabatı sil','bu günün hesabatını sil']) {
    assert.deepEqual(parseReportDeletion(text, now), today);
  }
  assert.deepEqual(parseReportDeletion('bugünkü Z hesabatını sil', now), {...today, kind:'z'});
  assert.deepEqual(parseReportDeletion('bu günün X hesabatını sil', now), {...today, kind:'x'});
});

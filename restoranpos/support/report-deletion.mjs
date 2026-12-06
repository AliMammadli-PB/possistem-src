const months = ['yanvar','fevral','mart','aprel','may','iyun','iyul','avqust','sentyabr','oktyabr','noyabr','dekabr'];
const namedMonth = new RegExp('\\b(' + months.join('|') + ')(?:in|un|da|de)?\\b', 'g');
const exactDates = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4})\b/g;
const days = /\b(\d{1,2})(?:\s*[-–—]\s*|\s*-?\s*d[ae]n\s+|\s+ile\s+)(\d{1,2})\b/;

function validDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [year, month, day] = iso.split('-').map(Number);
  if (year < 1900) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
}

export function reportDateRange(from, through) {
  return validDate(from) && validDate(through) && from <= through ? {from, through} : null;
}

function isoDate(text) {
  if (text.includes('-')) return text;
  const [day, month, year] = text.split(/[./]/);
  return [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-');
}

function fold(input) {
  return String(input).toLocaleLowerCase('az').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ə/g, 'e').replace(/ı/g, 'i').trim();
}

export function isReportStatusQuestion(input, lastReply, outcome) {
  const text = fold(input);
  if (/^(?:(?:x|z) )?(?:hesabat\w* )?(?:silindi|silinib)(?:\s*mi)?[?!.]*$/.test(text)) {
    return Boolean(outcome || /hesabat/.test(text) ||
      /^(?:x|z)\s+(?:hesabat|rapor|report)/.test(fold(lastReply)));
  }
  return false;
}

export function parseReportDeletion(input, now = new Date()) {
  const text = fold(input);
  if (!/\b(?:hesabat\w*|reports?)\b/.test(text) || !/\b(?:sil|silin|silsin|delete|erase)\b/.test(text)) return null;
  const type = text.match(/\b([xz])\s+(?:hesabat\w*|reports?)\b/)?.[1];
  const kind = type && !/\b(?:x\s*[/+]|x\s+ve\s+z)\b/.test(text) ? {kind:type} : {};
  const pack = (range) => ({...(range || {invalid:true}),...kind});
  const exact = text.match(exactDates) || [];
  if (exact.length) {
    if (exact.length !== 2) return pack(null);
    return pack(reportDateRange(isoDate(exact[0]), isoDate(exact[1])));
  }
  const matchedMonths = [...text.matchAll(namedMonth)];
  const month = matchedMonths.length === 1 ? matchedMonths[0] : null;
  const range = text.match(days);
  if (!month || !range) {
    if (!matchedMonths.length && !/\d/.test(text) && /\b(?:bu\s*gun(?:ku|ki|un)?|today)\b/.test(text)) {
      const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
        .map(part => String(part).padStart(2, '0')).join('-');
      return pack(reportDateRange(date, date));
    }
    if (type === 'x' && !/\d/.test(text) && matchedMonths.length === 0) return {current:true,kind:'x'};
    return pack(null);
  }
  const year = text.match(/\b[1-9]\d{3}\b/)?.[0] || String(now.getFullYear());
  const prefix = year + '-' + String(months.indexOf(month[1]) + 1).padStart(2, '0') + '-';
  const from = prefix + range[1].padStart(2, '0');
  const through = prefix + range[2].padStart(2, '0');
  return pack(reportDateRange(from, through));
}

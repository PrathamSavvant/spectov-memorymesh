const months = 'January February March April May June July August September October November December'.split(' ');
const monthNumber = new Map(months.flatMap((month, index) =>
  [month.toLowerCase(), month.slice(0, 3).toLowerCase()].map((name) => [name, String(index + 1).padStart(2, '0')])));
const monthNames = [...new Set([...months, ...months.map((month) => month.slice(0, 3))])].join('|');
const writtenDate = new RegExp(`\\b(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames})|(${monthNames})\\s+(\\d{1,2})(?:st|nd|rd|th)?),?\\s+(\\d{4})\\b`, 'gi');
const incompleteDate = new RegExp(`\\b(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${monthNames})|(?:${monthNames})\\s+\\d{1,2}(?:st|nd|rd|th)?)\\b`, 'i');
const ambiguousDate = /\b(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|(?:next|last|this)\s+(?:day|week|weekend|month|year)|\d+\s+(?:day|week|month|year)s?\s+(?:ago|from now)|in\s+\d+\s+(?:day|week|month|year)s?|day\s+(?:before yesterday|after tomorrow))\b/i;
const malformedNumericDate = /\b\d{1,4}[-/.]\d{1,2}(?:[-/.]\d{1,4})?\b/;
const dayOffset = { yesterday: -1, today: 0, tomorrow: 1 };
const dateHint = 'Use one date with a year (such as 4 Dec 2026 or 2026-12-04), or use today, tomorrow, or yesterday.';
const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function formatDate(date) {
  return dateFormat.format(new Date(date));
}

export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function resolveQuestionDate(question, reference) {
  const text = String(question);
  const iso = [...text.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map((match) => ({ match, date: match[0] }));
  const written = [...text.matchAll(writtenDate)].map((match) => ({
    match, date: `${match[5]}-${monthNumber.get((match[2] || match[3]).toLowerCase())}-${(match[1] || match[4]).padStart(2, '0')}`,
  }));
  const relative = [...text.matchAll(/\b(today|tomorrow|yesterday)\b/gi)].map((match) => ({ match }));
  const found = [...iso, ...written, ...relative];
  if (found.length > 1) return { error: `Ask about one date at a time. ${dateHint}` };
  const [entry] = found;
  if (!entry) {
    if (ambiguousDate.test(text) || malformedNumericDate.test(text) || incompleteDate.test(text)) return { error: dateHint };
    return isDate(reference) ? { date: reference, mode: 'reference' } : { error: 'Choose a valid reference date.' };
  }

  const { match } = entry;
  const prefix = text.slice(0, match.index);
  const suffix = text.slice(match.index + match[0].length);
  if (/\b(?:before|after|since|until|between)\s*$/i.test(prefix) || ambiguousDate.test(text) || malformedNumericDate.test(`${prefix} ${suffix}`) || incompleteDate.test(`${prefix} ${suffix}`)) {
    return { error: `Ask about a single calendar day. ${dateHint}` };
  }
  if (entry.date !== undefined) return isDate(entry.date) ? { date: entry.date, mode: 'explicit' } : { error: `That date does not exist. ${dateHint}` };
  if (!isDate(reference)) return { error: 'Choose a valid reference date for relative questions.' };
  const relativeWord = match[0].toLowerCase();
  const day = new Date(`${reference}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + dayOffset[relativeWord]);
  const date = day.toISOString().split('T')[0];
  return isDate(date) ? { date, mode: 'relative', relativeWord } : { error: 'Choose a reference date within the supported calendar.' };
}

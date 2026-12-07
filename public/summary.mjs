// Extractive summarization: rank source sentences by similarity to the document's TF-IDF centroid.
// Keeping the original sentence and page also preserves qualifications around dates.
const stop = new Set('a an and are as at be by for from in is it of on or the this to with will shall'.split(' '));
const clues = [
  ['Audience', /\b(students?|semester|cohort|part\s+[ivx]+|year\s+\d|enrolled|candidates?|department)\b/i],
  ['Changes and dates', /\b(revis\w*|postpon\w*|reschedul\w*|cancel\w*|moved?|exam(?:ination)?|timetable|effective|scheduled|replaces?)\b/i],
  ['Action required', /\b(must|submit\w*|register|bring (?:your|their|a copy)|apply|deadline|due|report to|required to|last date)\b/i],
];
const words = text => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(word => !stop.has(word));

export function summarizePages(pages) {
  const rows = [];
  const seen = new Set();
  const frequencies = new Map();
  for (const { page, text } of pages) {
    // Split on sentence boundaries and retain line breaks for timetable rows.
    const paragraphs = text.replace(/([^.!?:;|\n])\r?\n(?=[a-z])/g, '$1 ');
    for (const line of paragraphs.split(/\n+/)) {
      for (const piece of line.split(/(?<=[!?。])\s+|(?<=[a-z0-9][.])\s+(?=[A-Z])/)) {
        const quote = piece.trim().replace(/\s+/g, ' ');
        const terms = new Set(words(quote));
        if (terms.size < 2 || seen.has(quote)) continue;
        seen.add(quote);
        for (const term of terms) frequencies.set(term, (frequencies.get(term) || 0) + 1);
        rows.push({ page, quote, terms });
      }
    }
  }
  if (!rows.length) throw new Error('No readable notice text was found. Paste the relevant passage or try a clearer scan.');
  const weight = new Map([...frequencies].map(([term, count]) => [term, 1 + Math.log((rows.length + 1) / (count + 1))]));
  for (const row of rows) {
    let dot = 0, norm = 0;
    for (const term of row.terms) {
      const squared = weight.get(term) ** 2;
      dot += frequencies.get(term) * squared;
      norm += squared;
    }
    row.score = dot / Math.sqrt(norm);
    row.roles = clues.filter(([, pattern]) => pattern.test(row.quote)).map(([role]) => role);
  }
  const ranked = rows.sort((a, b) => b.score - a.score);
  const chosen = new Set();
  const result = [];
  for (const [label] of clues) {
    const candidate = ranked.find(row => row.roles.includes(label) && !chosen.has(row));
    if (candidate) {
      chosen.add(candidate);
      result.push({ label, page: candidate.page, quote: candidate.quote });
    }
  }
  for (const row of ranked) {
    if (result.length === 4) break;
    if (!chosen.has(row)) result.push({ label: 'Key point', page: row.page, quote: row.quote });
  }
  return result;
}

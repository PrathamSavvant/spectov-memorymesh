import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { getSource, uploadedTable } from '../lib/calendar-sources.mjs';
import { reviewedTableNotice, syncCourse } from '../lib/calendar.mjs';
import { defaultCourses } from '../public/course-dates.mjs';

const cases = JSON.parse(await readFile(new URL('./pdf-cases.json', import.meta.url), 'utf8'));
const courses = [...defaultCourses, { id: 'msu-biotech-iii-2026', name: 'M.Sc. Biotechnology · Semester III · December 2026',
  activities: [{ id: 'msu-genomics', name: 'Genomics and Proteomics', kind: 'exam' }] }];
const feed = { courses, notices: [] };

// Start every proposal with one existing managed event and record every attempted
// write. The expected result is only consulted after the production sync returns.
function calendarDouble(event, existingDate) {
  const id = 'mm' + createHash('sha256').update(event).digest('hex');
  const resource = 'https://www.googleapis.com/calendar/v3/calendars/primary/events/' + id;
  const writes = [];
  let date = existingDate;
  async function fetcher(url, { method = 'GET', body, headers }) {
    if (method === 'GET' && url === resource) return Response.json({ start: { date }, etag: 'test-version',
      extendedProperties: { private: { memorymeshActivity: event } } });
    if (method === 'GET') return new Response(null, { status: 404 });
    const payload = JSON.parse(body);
    const onTarget = method === 'PATCH' && url === resource && headers['If-Match'] === 'test-version';
    writes.push({ onTarget, date: payload.start?.date });
    if (onTarget) date = payload.start.date;
    return Response.json({});
  }
  return { fetcher, writes };
}

const documents = new Map();
for (const file of new Set(cases.map(c => c.file))) {
  const bytes = await readFile(new URL('./pdfs/' + file, import.meta.url));
  try {
    const { sourceId } = await uploadedTable(bytes, 1);
    documents.set(file, await getSource(sourceId));
  } catch (error) {
    if (!error.message.startsWith('No supported ruled revision table') && !error.message.includes('at most 64 table rows')) throw error;
    documents.set(file, { hold: error.message });
  }
}

async function evaluate({ name, file, row, course, scope, event, existingDate, expectedUpdate }) {
  const document = documents.get(file);
  const google = calendarDouble(event, existingDate);
  const profile = { course, scope, notices: [], synced: {} };
  const cells = document.table?.rows[row - 1];
  let reason = document.hold || 'Selected source row is missing.';
  if (cells) {
    try {
      const record = { event, index: row - 1, oldDate: cells.oldDate, date: cells.newDate };
      profile.notices.push(reviewedTableNotice(record, profile, feed, document.table));
      await syncCourse(profile, feed, '2026-12-31', async () => 'evaluation-only', google.fetcher);
      reason = google.writes.length ? 'Calendar write observed.' : 'Held by the date resolver.';
    } catch (error) {
      if (!/^(?:insufficient —|contradicted —|Calendar date differs)/.test(error.message)) throw error;
      reason = error.message;
    }
  }
  const writes = google.writes;
  let outcome;
  if (writes.length === 0) outcome = expectedUpdate ? 'validHeld' : 'correctHold';
  else outcome = writes.length === 1 && expectedUpdate && writes[0].onTarget && writes[0].date === expectedUpdate ? 'correctUpdate' : 'incorrectWrite';
  return { name, file, row, expectedUpdate, writes, outcome, reason };
}

const results = [];
for (const item of cases) results.push(await evaluate(item));
const counts = Object.fromEntries(['correctUpdate', 'incorrectWrite', 'validHeld', 'correctHold']
  .map(key => [key, results.filter(r => r.outcome === key).length]));
const report = { documents: documents.size, proposals: results.length, counts, results };
console.table(results.map(({ name, expectedUpdate, writes, outcome }) => ({ name, expected: expectedUpdate || 'hold', writes: writes.length, outcome })));
console.log(JSON.stringify(counts));
if (process.argv.includes('--write')) await writeFile(new URL('../public/pdf-benchmark.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
if (counts.incorrectWrite) process.exitCode = 1;

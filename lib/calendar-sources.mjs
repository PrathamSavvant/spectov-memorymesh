import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { readTimetable } from './timetable.mjs';

// The browser refers to server-read evidence by handle. It cannot supply OCR cells,
// override their geometry, or label an arbitrary upload as the university fixture.
const sources = new Map();
export function keepSource(source) {
  if (sources.size >= 32) sources.delete(sources.keys().next().value);
  const id = randomUUID();
  sources.set(id, { source, expires: Date.now() + 30 * 60_000 });
  return id;
}

const fixture = new URL('../fixtures/allahabad-revised-2025.pdf', import.meta.url);
let demo, fixtureHash;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
// Publication details are on the cover of the university's PDF. The standalone
// page retains that provenance only when its bytes match the archived excerpt.
const msuSchedulePages = new Map([
  ['1dd8bbe8ec40705d0da3a02cbcd9ead63fe2e106451307ecfd73a147fb502e3b', 3],
  ['378e5180debe05e389fff2f69d646800641280a5362307b983d143f8787badc7', 1],
]);
export function officialTable() {
  demo ??= readFile(fixture).then(async bytes => {
    fixtureHash = digest(bytes);
    return { ...await readTimetable(bytes, 1), official: true, sourceId: 'allahabad-revision' };
  }).catch(error => { demo = null; throw error; });
  return demo;
}
export async function uploadedTable(bytes, page = 1) {
  fixtureHash ??= digest(await readFile(fixture));
  const hash = digest(bytes);
  if (page === 1 && hash === fixtureHash) return officialTable();
  const table = await readTimetable(bytes, page);
  if (msuSchedulePages.get(hash) === page) table.publication = {
    publisher: 'msu-controller', issued: '2026-11-30', scope: 'all', page: 3,
    title: 'Maa Shakumbhari University · Revised December 2026 examination schedule',
    sourceUrl: 'https://msuniversity.ac.in/uploads/news/gallery/1796038690_c015dfe57d80dd044583.pdf#page=3',
  };
  const { image, ...evidence } = table;
  return { ...table, sourceId: keepSource({ table: evidence }) };
}
export async function getSource(id) {
  if (id === 'allahabad-revision') return { table: await officialTable() };
  const entry = sources.get(id);
  if (!entry || entry.expires < Date.now()) throw new Error('Source expired. Read the document again to verify its evidence.');
  return entry.source;
}

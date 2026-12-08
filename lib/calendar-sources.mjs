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
export function officialTable() {
  demo ??= readFile(fixture).then(async bytes => {
    fixtureHash = digest(bytes);
    return { ...await readTimetable(bytes, 1), official: true, sourceId: 'allahabad-revision' };
  }).catch(error => { demo = null; throw error; });
  return demo;
}
export async function uploadedTable(bytes, page) {
  fixtureHash ??= digest(await readFile(fixture));
  if (page === 1 && digest(bytes) === fixtureHash) return officialTable();
  const table = await readTimetable(bytes, page);
  const { image, ...evidence } = table;
  return { ...table, sourceId: keepSource({ table: evidence }) };
}
export async function getSource(id) {
  if (id === 'allahabad-revision') return { table: await officialTable() };
  const entry = sources.get(id);
  if (!entry || entry.expires < Date.now()) throw new Error('Source expired. Read the document again to verify its evidence.');
  return entry.source;
}

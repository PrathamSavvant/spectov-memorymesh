import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { examine, importNotice } from './public/memory.mjs';
import { modelFitMs } from './public/nlp.mjs';

const events = [
  { id: 'chemistry-demo', name: 'Chemistry Demo', aliases: ['chem demo'] },
  { id: 'portfolio-night', name: 'Portfolio Night', aliases: ['portfolio showcase'] },
  { id: 'robot-trials', name: 'Robot Trials', aliases: ['robot heats'] },
  { id: 'orientation', name: 'Student Orientation', aliases: ['orientation'] },
  { id: 'debate', name: 'Debate Final', aliases: ['debate'] },
  { id: 'music', name: 'Music Rehearsal', aliases: ['rehearsal'] },
  { id: 'science', name: 'Science Fair', aliases: ['science expo'] },
  { id: 'field-trip', name: 'Geology Trip', aliases: ['field trip'] },
];
const publishers = [
  { id: 'office', tier: 3, name: 'Academic Office' },
  { id: 'department', tier: 3, name: 'Department' },
  { id: 'staff', tier: 2, name: 'Staff' },
  { id: 'chat', tier: 1, name: 'Student Chat' },
];
const day = (number) => `2026-11-${String(number).padStart(2, '0')}`;
const evidence = [
  ['chemistry-demo', 'time', 'office', 'all', 2, 2, 'Chemistry Demo timetable', 'Chemistry Demo starts at 09:00.'],
  ['chemistry-demo', 'time', 'office', 'all', 5, 6, 'Chemistry Demo update', 'Chemistry Demo moves from 09:00 to 11:30.'],
  ['chemistry-demo', 'time', 'office', 'all', 2, 2, 'When does Chemistry Demo start?', 'Chemistry Demo starts at 9 AM.'],
  ['chemistry-demo', 'time', 'chat', 'all', 8, 8, 'Chem demo start time', 'Chem demo begins at 2 PM.'],
  ['portfolio-night', 'venue', 'office', 'all', 3, 3, 'Portfolio Night reservation', 'Portfolio Night has been booked in Hall B.'],
  ['portfolio-night', 'venue', 'department', 'all', 7, 8, 'Portfolio Night venue announcement', 'Portfolio Night will be held in Hall C.'],
  ['robot-trials', 'time', 'department', 'all', 5, 5, 'Robot Trials starts', 'Robot Trials starts at 10 AM.'],
  ['robot-trials', 'time', 'department', 'b', 5, 5, 'Robot Trials alternate group', 'Group B starts at 1:30 PM.'],
  ['robot-trials', 'time', 'staff', 'b', 9, 9, 'Robot Trials Group B start time', 'Group B starts at 2:45 PM.'],
  ['robot-trials', 'time', 'department', 'a', 12, 12, 'Robot Trials Group A start time', 'Group A starts at 8 AM.'],
  ['orientation', 'status', 'office', 'all', 4, 4, 'Orientation confirmation', 'Student Orientation is confirmed.'],
  ['orientation', 'status', 'office', 'all', 9, 14, 'Is orientation cancelled?', 'Student Orientation is cancelled.'],
  ['debate', 'venue', 'staff', 'all', 3, 3, 'Debate Final venue', 'Debate Final is held in Room G4.'],
  ['debate', 'venue', 'office', 'all', 10, 6, 'Debate Final location correction', 'The venue moves from Room G4 to Auditorium 1.'],
  ['music', 'status', 'department', 'all', 7, 7, 'Music Rehearsal announcement', 'Rehearsal is postponed.'],
  ['music', 'status', 'department', 'all', 7, 7, 'Music Rehearsal contradictory notice', 'Rehearsal is cancelled.'],
  ['music', 'status', 'department', 'all', 11, 11, 'Music Rehearsal reinstated', 'Rehearsal is reinstated.'],
  ['science', 'venue', 'office', 'all', 5, 5, 'Science Fair booking', 'Science Fair meets in Hall E.'],
  ['science', 'venue', 'department', 'all', 6, 6, 'Science Fair confirmation', 'Science Fair is planned in Hall E.'],
  ['science', 'venue', 'staff', 'all', 8, 8, 'Science Fair venue update', 'Science Fair location is Hall F.'],
  ['field-trip', 'time', 'chat', 'all', 6, 6, 'Geology Trip start time', 'Geology Trip starts at 07:30.'],
  ['field-trip', 'time', 'office', 'all', 9, 10, 'Geology Trip time confirmation', 'The trip begins at 8 AM.'],
];
const dataset = evidence.map(([event, kind, publisher, scope, issued, effective, title, body], index) =>
  importNotice({ event, kind, publisher, scope, issued: day(issued), effective: day(effective), title, body }, events, publishers, index));

const cases = [
  ['When does Chemistry Demo start?', 5, '09:00', 'history'],
  ['When does Chemistry Demo start?', 6, '11:30', 'out-of-order'],
  ['What time is the chem demo?', 9, '11:30', 'lower authority'],
  ['What time is Chemistry Demo?', 1, 'unknown', 'missing'],
  ['Where is Portfolio Night held?', 7, 'Hall B', 'future effective'],
  ['Which room is the portfolio showcase in?', 8, 'conflict', 'equal authority'],
  ['Where do we go for Portfolio Night?', 9, 'conflict', 'equal authority'],
  ['What is the venue for Portfolio Night?', 2, 'unknown', 'missing'],
  ['When do Robot Trials begin for Group B?', 10, '13:30', 'scope and authority'],
  ['When do Robot Trials begin for Group A?', 11, '10:00', 'scope fallback'],
  ['What time do the robot heats start for Group A?', 12, '08:00', 'scope override'],
  ['What time do Robot Trials begin?', 12, '10:00', 'scope isolation'],
  ['Is Student Orientation cancelled?', 12, 'Confirmed', 'future effective'],
  ['Is orientation still going ahead?', 14, 'Cancelled', 'effective boundary'],
  ['What is the status of Student Orientation?', 3, 'unknown', 'missing'],
  ['Where is the Debate Final held?', 9, 'Room G4', 'publication cutoff'],
  ['Which venue is the debate in?', 10, 'Auditorium 1', 'backdated notice'],
  ['Where is the Debate Final held?', 2, 'unknown', 'missing'],
  ['Is the Music Rehearsal going ahead?', 7, 'conflict', 'same-day conflict'],
  ['Will the rehearsal still happen?', 10, 'conflict', 'same-day conflict'],
  ['Is Music Rehearsal cancelled?', 11, 'Confirmed', 'conflict resolved'],
  ['Where is the Science Fair?', 8, 'Hall E', 'corroboration'],
  ['Which hall is the science expo in?', 6, 'Hall E', 'corroboration'],
  ['Where is the Science Fair?', 5, 'Hall E', 'single source'],
  ['What time is the Geology Trip?', 5, 'unknown', 'missing'],
  ['When does the field trip start?', 7, '07:30', 'provisional'],
  ['When does the Geology Trip begin?', 9, '07:30', 'future effective'],
  ['What time does the field trip start?', 10, '08:00', 'official confirmation'],
  ['Where is the Geology Trip held?', 10, 'unknown', 'missing field'],
  ['Is the Debate Final confirmed?', 10, 'unknown', 'missing field'],
];

const scenarios = cases.map(([question, cutoff, expected, category]) => {
  const start = performance.now();
  const result = examine({ question, asOf: day(cutoff), scope: 'all' }, dataset, events, publishers);
  const durationMs = performance.now() - start;
  if (result.error) return { question, cutoff: day(cutoff), category, expected, mesh: 'unparsed', lexical: 'unparsed', latest: 'unparsed', durationMs };
  return { question, cutoff: day(cutoff), category, expected,
    mesh: result.memory.value ?? result.memory.outcome, lexical: result.baselines.lexical?.value ?? 'unknown',
    latest: result.baselines.latest?.value ?? 'unknown', durationMs };
});
const samples = [];
// Warm latency estimates are measured independently from the correctness results.
for (let round = 0; round < 20; round += 1) {
  for (const [question, cutoff] of cases) {
    const start = performance.now();
    examine({ question, asOf: day(cutoff), scope: 'all' }, dataset, events, publishers);
    samples.push(performance.now() - start);
  }
}
samples.sort((a, b) => a - b);
const counts = Object.fromEntries(['mesh', 'lexical', 'latest'].map((method) => [method, {
  correct: scenarios.filter((row) => row[method] === row.expected).length,
  unsupportedGuesses: scenarios.filter((row) => row.expected === 'conflict' && !['conflict', 'unknown', 'unparsed'].includes(row[method])).length,
}]));
const summary = { count: cases.length, noticeCount: dataset.length, modelFitMs,
  conflictCount: scenarios.filter((row) => row.expected === 'conflict').length,
  counts, latency: { p50Ms: samples[Math.ceil(samples.length * 0.50) - 1], p95Ms: samples[Math.ceil(samples.length * 0.95) - 1], samples: samples.length }, scenarios };

if (process.argv.includes('--write')) await writeFile(new URL('./public/benchmark.json', import.meta.url), `${JSON.stringify(summary, null, 2)}\n`);
console.table(counts);
console.log(`${summary.count} synthetic queries, ${summary.noticeCount} notices, ${summary.conflictCount} explicit conflicts`);
console.log(`Initial model fit ${modelFitMs.toFixed(3)} ms`);
console.log(`Warm p50 ${summary.latency.p50Ms.toFixed(3)} ms, p95 ${summary.latency.p95Ms.toFixed(3)} ms (${samples.length} local runs, includes both baselines)`);
const misses = scenarios.filter((row) => row.mesh !== row.expected);
if (misses.length) console.table(misses);

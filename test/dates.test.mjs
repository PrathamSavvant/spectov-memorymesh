import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveQuestionDate } from '../public/dates.mjs';
import { events, initialNotices, publishers } from '../public/fixtures.mjs';
import { examine, importNotice } from '../public/memory.mjs';
import { extractClaim } from '../public/nlp.mjs';

test('uses the reference date when the question has no date', () => {
  assert.deepEqual(resolveQuestionDate('When does Systems Lab start?', '2026-12-02'), { date: '2026-12-02', mode: 'reference' });
  assert.match(resolveQuestionDate('When does Systems Lab start?', '').error, /reference date/);
});

test('uses the user’s explicit calendar date before the reference date', () => {
  for (const date of ['2026-12-04', '4 Dec 2026', 'December 4th, 2026']) {
    assert.deepEqual(resolveQuestionDate(`What about ${date}?`, '2026-12-02'), { date: '2026-12-04', mode: 'explicit' });
  }
});

test('handles relative questions across day, month and year boundaries', () => {
  const cases = [['yesterday', '2024-03-01', '2024-02-29'], ['tomorrow', '2026-12-31', '2027-01-01'], ['today', '2026-12-02', '2026-12-02']];
  for (const [relativeWord, reference, date] of cases) {
    assert.deepEqual(resolveQuestionDate(`What about ${relativeWord}?`, reference), { date, mode: 'relative', relativeWord });
  }
});

test('asks for clarification on invalid, ambiguous and competing dates', () => {
  for (const expression of ['2026-02-29', '31 Nov 2026', '2026-2-4', '04/12/2026', '4 Dec', 'next Friday', 'in 2 weeks',
    'the day after tomorrow', 'before 2026-12-04', 'tomorrow and yesterday', '2026-12-04 through 2026-12-05']) {
    assert.ok(resolveQuestionDate(`What about ${expression}?`, '2026-12-02').error, expression);
  }
});

test('a relative cutoff participates in the effective-date decision', () => {
  const question = 'Is the Robotics Workshop cancelled tomorrow?';
  const query = (asOf) => examine({ question, asOf, scope: 'all' }, initialNotices(), events, publishers);
  assert.equal(query('2026-12-02').answer, 'Confirmed');
  const onEffectiveDay = query('2026-12-03');
  assert.equal(onEffectiveDay.query.asOf, '2026-12-04');
  assert.equal(onEffectiveDay.answer, 'Cancelled');
});

test('reads dotted times, rejects invalid ones and canonicalizes room codes', () => {
  assert.equal(extractClaim('time', 'Systems Lab starts at 4.30 pm.'), '16:30');
  assert.equal(extractClaim('time', 'Systems Lab moves from 4.30 p.m. to 5.15 p.m.'), '17:15');
  assert.equal(extractClaim('time', 'Systems Lab starts at 23:30.'), '23:30');
  assert.equal(extractClaim('time', 'Systems Lab starts at 14.10 pm.'), null);
  assert.equal(extractClaim('time', 'Systems Lab starts at 14:30 pm.'), null);
  for (const venue of ['Room C-102', 'Room C102']) assert.equal(extractClaim('venue', `The venue is ${venue}.`), 'Room C102');
  assert.equal(extractClaim('venue', 'The venue is Hall NORTH-EAST.'), 'Hall NORTH-EAST');
});

test('keeps publication and effective dates independently validated', () => {
  const raw = { event: 'systems-lab', publisher: 'registrar', kind: 'time', scope: 'all', title: 'Update', body: 'Systems Lab starts at 4 PM.', issued: '2026-11-28', effective: '2026-11-31' };
  assert.throws(() => importNotice(raw, events, publishers, 0), /valid publication and effective dates/);
});

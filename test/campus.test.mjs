import assert from 'node:assert/strict';
import test from 'node:test';
import { campusNotices, originalCampusNotice, revisedCampusNotice } from '../public/campus-demo.mjs';
import { events, initialNotices, publishers } from '../public/fixtures.mjs';
import { examine, importNotice } from '../public/memory.mjs';

const notices = [...initialNotices(), ...campusNotices()];
const examineNotice = (question, asOf, sourceNotices = notices) => examine({ question, asOf, scope: 'all' }, sourceNotices, events, publishers);

const questions = [
  ['What date was Allahabad Psychology Paper I on 17 March 2025?', '2025-03-19', '26 Mar 2025'],
  ['What date is Allahabad Psychology Paper I as of March 18, 2025?', '2025-03-17', '6 May 2025'],
  ['What is the exam date for Allahabad Psychology Paper 1 tomorrow?', '2025-03-17', '6 May 2025'],
  ["What's the date of Allahabad Psychology Paper I yesterday?", '2025-03-18', '26 Mar 2025'],
  ['Which day is Allahabad Psychology Paper I?', '2025-02-14', 'unknown'],
  ['Where is Allahabad Psychology Paper I held?', '2025-03-19', 'unknown'],
  ['Which venue was announced for Design Review?', '2026-12-02', 'conflict'],
  ['At what hour does Systems Lab begin for Group B?', '2026-12-02', '5:00 PM'],
  ['What time is Systems Lab for Group A?', '2026-12-02', '4:00 PM'],
  ['At what time does Systems Lab start, as of 27 November 2026?', '2026-12-02', '2:00 PM'],
  ['Will the Robotics Workshop still happen tomorrow?', '2026-12-03', 'Cancelled'],
  ['What date is Allahabad Psychology Paper I next Friday?', '2025-03-19', 'clarify'],
];

for (const [question, cutoff, expected] of questions) {
  test(`${question} [${cutoff}] → ${expected}`, () => {
    const result = examineNotice(question, cutoff);
    const actual = result.error ? 'clarify' : result.answer ?? result.memory.outcome;
    assert.equal(actual, expected);
  });
}

test('source excerpts and exact PDF pages follow the selected answer', () => {
  const question = 'What date is Allahabad Psychology Paper I?';
  const evidence = [examineNotice(question, '2025-03-17'), examineNotice(question, '2025-03-19')].map(({ memory }) => {
    assert.equal(memory.evidence.length, 1);
    return memory.rows.find(({ id }) => id === memory.evidence[0]);
  });
  for (const [index, original] of [originalCampusNotice, revisedCampusNotice].entries()) {
    assert.equal(evidence[index].sourceUrl, original.sourceUrl);
    assert.equal(evidence[index].sourceExcerpt, original.sourceExcerpt);
    assert.equal(evidence[index].issued, original.issued);
  }
});

test('re-importing the original adds a duplicate and preserves the revision', () => {
  const copy = importNotice(originalCampusNotice, events, publishers, 10);
  const result = examineNotice('What date is Allahabad Psychology Paper I?', '2025-03-19', [...notices, copy]);
  assert.equal(result.answer, '6 May 2025');
  assert.deepEqual(result.memory.evidence, ['UOA-2']);
  assert.deepEqual(result.memory.edges, [
    { from: copy.id, type: 'duplicates', to: 'UOA-1' },
    { from: 'UOA-2', type: 'supersedes', to: 'UOA-1' },
  ]);
});

test('requires a single valid scheduled date and validates supplied source links', () => {
  const load = (raw) => importNotice({ ...originalCampusNotice, ...raw }, events, publishers, 10);
  assert.throws(() => load({ body: 'Exam date: 2025-02-29' }), /Exam date/);
  assert.throws(() => load({ body: 'Exam date: 2025-03-26\nExam date: 2025-05-06' }), /Exam date/);
  assert.throws(() => load({ sourceUrl: 'mailto:someone@example.com' }), /HTTPS/);
  assert.throws(() => load({ sourceUrl: 'https://user@allduniv.ac.in/file.pdf' }), /HTTPS/);
  assert.throws(() => load({ sourceUrl: '' }), /excerpt/);
  assert.equal(load({ sourceUrl: '', sourceExcerpt: '' }).sourceUrl, undefined);
});

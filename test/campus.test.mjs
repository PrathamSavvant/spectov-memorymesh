import assert from 'node:assert/strict';
import test from 'node:test';
import { campusNotices, otherPaperNotices, originalCampusNotice, revisedCampusNotice, reviewCampusBooking } from '../public/campus-demo.mjs';
import { defaultCourses } from '../public/course-dates.mjs';
import { events, initialNotices, publishers } from '../public/fixtures.mjs';
import { examine, importNotice } from '../public/memory.mjs';

const notices = [...initialNotices(), ...campusNotices()];
const examineNotice = (question, asOf, sourceNotices = notices) => examine({ question, asOf, scope: 'all' }, sourceNotices, events, publishers);
const examQuestion = 'What date is Allahabad Psychology Paper I?';

test('course questions clarify the paper and preserve intent, enrollment and cutoff', () => {
  const records = [...notices, ...otherPaperNotices()];
  const ask = (question, options = {}) => examine({ question, asOf: '2025-03-19', scope: 'all', course: defaultCourses[0], ...options }, records, events, publishers);
  const vague = ask('When is my psych exam?');
  assert.equal(vague.choices.length, 3);
  assert.deepEqual(vague.choices.map(c => ask('When is my psych exam?', { selection: c.id }).answer),
    ['6 May 2025', '7 May 2025', '8 May 2025']);
  assert.equal(ask('When is my psych exam?', { selection: 'wrong-course' }).choices.length, 3);
  assert.ok(ask('When is my physics paper I?').error);
  assert.ok(ask('When is my psych paper IV?').error);
  assert.ok(ask('When is my psychology paper II?', { course: defaultCourses[1] }).error);
  assert.ok(ask('When are psych Paper I and II?').error);
  assert.equal(ask('When is my psych paper 2?').answer, '7 May 2025');
  assert.equal(ask('When is my exam?', { course: defaultCourses[1] }).query.event.id, 'systems-lab');
  assert.equal(ask('When is the Psychology exam form due?').memory.outcome, 'unknown');
  const broad = ask('Why did my exam move?');
  const explanation = ask('Why did my exam move?', { selection: broad.choices[0].id });
  assert.equal(explanation.revision.previous, '2025-03-26');
  assert.equal(explanation.revision.current.revision.row, 4);
  assert.match(explanation.revision.reason, /CUET-PG/);
  assert.equal(ask('Why did my Psychology Paper I date change?', { asOf: '2025-03-17' }).revision.current, undefined);
  assert.equal(ask('Why did my Psychology Paper I date change?', { asOf: '2025-01-01' }).revision, null);
});

test('a later notice cannot borrow an earlier reason or PDF cells', () => {
  const fresh = importNotice({ ...revisedCampusNotice, issued: '2025-03-19', effective: '2025-03-19',
    body: 'Exam date: 2025-05-12', sourceUrl: '', sourceExcerpt: '' }, events, publishers, 50);
  const result = examineNotice('Why did Psychology Paper I move?', '2025-03-20', [...notices, fresh]);
  assert.equal(result.revision.previous, '2025-05-06');
  assert.equal(result.revision.current.revision, undefined);
  assert.match(result.revision.reason, /without giving a reason/);
  const conflict = { ...fresh, value: '2025-05-13', id: 'different' };
  assert.equal(examineNotice('Why did Psychology Paper I move?', '2025-03-20', [...notices, fresh, conflict]).revision, null);
});

function bookingReview(question, cutoff, records = notices) {
  const { query, memory } = examineNotice(question, cutoff, records);
  return reviewCampusBooking(query, memory);
}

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
  const copy = importNotice(originalCampusNotice, events, publishers, notices.length);
  const result = examineNotice(examQuestion, '2025-03-19', [...notices, copy]);
  assert.equal(result.answer, '6 May 2025');
  assert.deepEqual(result.memory.evidence, ['UOA-2']);
  assert.deepEqual(result.memory.edges, [
    { from: copy.id, type: 'duplicates', to: 'UOA-1' },
    { from: 'UOA-2', type: 'supersedes', to: 'UOA-1' },
  ]);
  const review = reviewCampusBooking(result.query, result.memory);
  assert.equal(review.status, 'needs-review');
  assert.equal(review.booking.bookedDate, '2025-03-26');
  assert.equal(review.examDate, '2025-05-06');
  assert.equal(review.source.sourceUrl, revisedCampusNotice.sourceUrl);
});

test('room booking matches before the revision and needs review starting on its issue date', () => {
  const before = bookingReview(examQuestion, '2025-03-17');
  assert.equal(before.status, 'matches');
  assert.equal(before.booking.bookedDate, '2025-03-26');
  assert.equal(before.examDate, before.booking.bookedDate);
  assert.equal(before.source, null);

  const after = bookingReview('What date is Allahabad Psychology Paper I tomorrow?', '2025-03-17');
  assert.equal(after.status, 'needs-review');
  assert.equal(after.booking.bookedDate, '2025-03-26');
  assert.equal(after.examDate, '2025-05-06');
  assert.equal(after.source.sourceUrl, revisedCampusNotice.sourceUrl);
});

test('room booking cannot be verified before the first notice or with no exam notices', () => {
  for (const records of [notices, []]) {
    const review = bookingReview(examQuestion, '2025-02-14', records);
    assert.equal(review.status, 'unverified');
    assert.equal(review.examDate, null);
    assert.equal(review.source, null);
    assert.equal(review.booking.bookedDate, '2025-03-26');
  }
});

test('equal-authority disagreement leaves the booking unverified even if one date matches it', () => {
  const competing = importNotice({ ...revisedCampusNotice, body: 'Exam date: 2025-03-26',
    title: 'Test-only conflicting date', sourceUrl: '', sourceExcerpt: '' }, events, publishers, notices.length);
  const { query, memory } = examineNotice(examQuestion, '2025-03-19', [...notices, competing]);
  assert.equal(memory.outcome, 'conflict');
  const review = reviewCampusBooking(query, memory);
  assert.equal(review.status, 'unverified');
  assert.equal(review.examDate, null);
  assert.equal(review.source, null);
  assert.equal(review.booking.bookedDate, '2025-03-26');
});

test('a booking appears only for its linked event and field', () => {
  assert.equal(bookingReview('Where is Allahabad Psychology Paper I held?', '2025-03-19'), null);
  assert.equal(bookingReview('What date is Systems Lab?', '2025-03-19'), null);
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

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { readDate, readTimetable } from '../lib/timetable.mjs';
import { tableEvidence, verifyChange } from '../lib/calendar-verification.mjs';
import { defaultCourses } from '../public/course-dates.mjs';
import { campusNotices, otherPaperNotices } from '../public/campus-demo.mjs';

const source = new URL('../fixtures/allahabad-revised-2025.pdf', import.meta.url);

test('Allahabad page 1 reads the printed dates from six distinct rows and locates their evidence', async () => {
  const table = await readTimetable(await readFile(source));
  assert.equal(table.page, 1);
  assert.equal(table.totalPages, 7);
  assert.equal(table.rows.length, 6);
  assert.deepEqual(table.rows.map(row => [row.oldDate, row.newDate, row.status]), [
    ['2025-03-19', '2025-04-04', 'moved'], ['2025-03-29', '2025-04-05', 'moved'],
    ['2025-03-29', '2025-04-20', 'moved'], ['2025-03-26', '2025-05-06', 'moved'],
    ['2025-03-27', '2025-05-07', 'moved'], ['2025-03-28', '2025-05-08', 'moved'],
  ]);
  const [paperI, paperII] = table.rows.slice(3);
  assert.match(paperI.cells.paper.text, /PSY.*?EDU\s*-\s*[I1]\)/);
  assert.match(paperII.cells.paper.text, /PSY.*?EDU\s*-\s*II\)/);
  assert.match(paperI.cells.revised.text, /\*$/);
  for (const notice of [...campusNotices(), ...otherPaperNotices()].filter(n => n.revision)) {
    const row = table.rows[notice.revision.row - 1];
    assert.equal(notice.revision.page, table.page);
    assert.equal(notice.revision.oldDate, row.oldDate);
    assert.equal(notice.value, row.newDate);
    assert.equal(notice.sourceExcerpt, row.cells.revised.text);
  }
  // Borders measured independently on the 827 × 1137 source-page rendering.
  // Allow 0.5% of the page for scan deskew and raster rounding.
  for (const [field, left, right] of [['paper', 132, 548], ['old', 548, 624], ['revised', 624, 706]]) {
    const box = paperI.cells[field].box;
    assert.ok(Math.abs(box.x / table.width - left / 827) < .005);
    assert.ok(Math.abs((box.x + box.width) / table.width - right / 827) < .005);
    assert.ok(Math.abs(box.y / table.height - 695 / 1137) < .005);
    assert.ok(Math.abs((box.y + box.height) / table.height - 721 / 1137) < .005);
    assert.equal(table.headers[field].box.x, box.x);
    assert.equal(paperII.cells[field].box.y, box.y + box.height);
  }
});

function revisionPdf(revisedHeader = 'New Date', grouped = false) {
  // A new, shifted table with reversed date columns and a missing final date.
  const xs = [54, 166, 350, 468], ys = [520, 486, 452, 418, 384];
  const content = ['1 w'];
  for (const x of xs) content.push(`${x} 384 m ${x} 520 l S`);
  for (const y of ys) content.push(`54 ${y} m 468 ${y} l S`);
  const rows = [[revisedHeader, 'Subject', 'Old Date'], ['12.09.2027', 'Fieldwork', '31.08.2027'],
    ['', 'Lab assessment', '01.09.2027'], ['02.09.2027', 'Essay', '02.09.2027']];
  if (grouped) {
    const heading = ['University of Allahabad', 'B.A. Part III Psychology 2024-25', 'Dated: 18 March 2025', 'Group B'];
    heading.forEach((line, i) => content.push(`BT /F1 13 Tf 54 ${660-i*20} Td (${line}) Tj ET`));
    rows[1] = ['06.05.2025', 'Psychology Paper One', '26.03.2025'];
    rows[2] = ['02.05.2025', 'Psychology exam form', '16.04.2025'];
  }
  for (const [r, row] of rows.entries()) for (const [c, text] of row.entries()) {
    content.push(`BT /F1 13 Tf ${xs[c]+9} ${ys[r]-22} Td (${text}) Tj ET`);
  }
  const stream = content.join('\n');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 540 720] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, `<< /Type /Font /Subtype /Type1 /BaseFont /${grouped ? 'Times-Roman' : 'Helvetica'} >>`];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  for (const [i, object] of objects.entries()) { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; }
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}

test('an uploaded table maps columns by their headers, preserves blanks, and recognizes unchanged dates', async () => {
  const table = await readTimetable(revisionPdf());
  const [changed, missing, same] = table.rows;
  assert.equal(changed.cells.paper.text, 'Fieldwork');
  assert.equal(changed.oldDate, '2027-08-31');
  assert.equal(changed.newDate, '2027-09-12');
  assert.ok(changed.cells.old.box.x > changed.cells.revised.box.x);
  assert.equal(missing.newDate, null);
  assert.equal(missing.status, 'review');
  assert.equal(same.status, 'unchanged');
});

test('rejects ambiguous headers, impossible dates and nonexistent pages', async () => {
  await assert.rejects(readTimetable(revisionPdf('Old Date')), /No supported/);
  await assert.rejects(readTimetable(revisionPdf(), 2), /page from 1 to 1/);
  for (const text of ['31.02.2025', '06.05.2025 or 07.05.2025', 'O6.05.2025', '']) assert.equal(readDate(text), null);
});

test('OCR binds a group heading and individual form and exam cells in an uploaded revision PDF', async () => {
  const table = await readTimetable(revisionPdf('New Date', true));
  const [psych] = defaultCourses;
  const feed = { courses: defaultCourses };
  const exam = { event: psych.activities[0].id, oldDate: '2025-03-26', date: '2025-05-06' };
  const verify = (index, scope, proposal) => verifyChange(proposal, { course: psych.id, scope }, feed, tableEvidence(table, index, feed));
  const examDecision = verify(0, 'b', exam);
  assert.equal(examDecision.verdict, 'supported', JSON.stringify([table.context, examDecision.checks]));
  assert.equal(verify(0, 'a', exam).checks.find(c => c.name === 'Section').status, 'contradicted');
  const dates = { oldDate: '2025-04-16', date: '2025-05-02' };
  assert.equal(verify(1, 'b', { ...exam, ...dates }).checks.find(c => c.name === 'Activity type').status, 'contradicted');
  assert.equal(verify(1, 'b', { event: psych.activities[1].id, ...dates }).verdict, 'supported');
});

test('a text-backed semester heading resolves the Group B course without broadening its audience or term', async () => {
  const bytes = await readFile(new URL('../evaluation/pdfs/group-revisions.pdf', import.meta.url));
  const table = await readTimetable(bytes);
  const cs = defaultCourses.find(c => c.id === 'cs-sem3-2026-27');
  const otherTerm = { ...cs, id: 'cs-sem2', name: 'Computer Science Semester II 2026–27', noticeNames: [] };
  const candidates = { courses: [cs, otherTerm] };
  const proof = tableEvidence(table, 0, candidates);
  assert.equal(proof.course, cs.id);
  assert.equal(proof.scope, 'b');
  assert.equal(proof.date, '2026-11-19');
  assert.equal(tableEvidence(table, 0, { courses: [otherTerm] }).course, null);
});

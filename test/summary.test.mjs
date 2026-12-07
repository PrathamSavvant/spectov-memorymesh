import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizePages } from '../public/summary.mjs';
import { extractPages } from '../lib/pdf.mjs';

test('key points retain the exact page and both sides of a reschedule', () => {
  const a = 'This notice applies to B.A. Part III students.';
  const b = 'Psychology Paper I has moved from 26 March to 6 May 2025.';
  const c = 'Submit your form by 1 May 2025.';
  const points = summarizePages([{ page: 2, text: a }, { page: 4, text: b + '\n' + c + '\n' + c }]);
  assert.deepEqual(points, [{ label: 'Audience', page: 2, quote: a }, { label: 'Changes and dates', page: 4, quote: b },
    { label: 'Action required', page: 4, quote: c }]);
});

test('summaries support general notices and reject unreadable inputs', () => {
  assert.match(summarizePages([{ page: 1, text: 'The library closes early.' }])[0].quote, /library/);
  assert.throws(() => summarizePages([{ page: 1, text: '   ' }]), /No readable/);
});

test('PDF extraction reads real text and validates input and page bounds', async () => {
  const stream = 'BT /F1 12 Tf 10 100 Td (Students must submit by 6 May 2025.) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  for (const [i, obj] of objects.entries()) { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`; }
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = Buffer.from(pdf);
  const [page] = await extractPages(bytes, null);
  assert.equal(page.page, 1);
  assert.equal(page.scanned, false);
  assert.equal(summarizePages([page])[0].quote, 'Students must submit by 6 May 2025.');
  await assert.rejects(extractPages(bytes, 2), /from 1 to 1/);
  await assert.rejects(extractPages(Buffer.from('not a PDF'), null), /Choose a PDF/);
});

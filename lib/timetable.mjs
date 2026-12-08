import { createCanvas } from '@napi-rs/canvas';
import { PSM } from 'tesseract.js';
import { isDate } from '../public/dates.mjs';
import { englishWorker, openPdf } from './pdf.mjs';
import { locateTables, shiftGrids } from './timetable-grid.mjs';
import { readShiftRows } from './timetable-shifts.mjs';

const headerNames = {
  paper: /^(subject|paper|course|paper title|subject name)$/i,
  old: /^(old|original|previous) (exam )?date$/i,
  revised: /^(new|revised|rescheduled) (exam )?date$/i,
  scope: /^(group|section|audience|batch|scope)$/i,
  courseTerm: /^(course and term|programme|program|cohort)$/i,
  activityKind: /^(activity type|event type|type)$/i,
};

export function readDate(text, withDay = false) {
  if (withDay) text = text.trim().replace(/\s+(?:Monday|Tuesday|Thuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i, '');
  const value = text.trim().replace(/\s+/g, '').replace(/\*$/, '');
  if (isDate(value)) return value;
  const parts = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/.exec(value);
  if (!parts) return null;
  const iso = `${parts[4]}-${parts[3].padStart(2, '0')}-${parts[1].padStart(2, '0')}`;
  return isDate(iso) ? iso : null;
}

// Compare the printed course heading with the PDF text layer. OCR often reads
// Roman III as 111. Only reconcile those glyphs in a labeled semester number
// when the rest of the line agrees and the text layer has one exact spelling.
function courseHeadings(context, textItems, viewport, grid) {
  const comparable = line => line.toLowerCase().replace(/\b(sem(?:ester)?\.?\s+)([i1l|]{1,3})(?=\s|$)/g,
    (_, label, numeral) => label + 'i'.repeat(numeral.length)).replace(/\s+/g, ' ').trim();
  const native = textItems.filter(item => {
    if (!item.str) return false;
    const [, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    return y < grid.ys[0] || y > grid.ys.at(-1);
  }).map(item => item.str.trim());
  return context.split('\n').map(line => {
    if (!/\bsem(?:ester)?\.?\s+[1lI|]{1,3}\b/i.test(line)) return line;
    const matches = [...new Set(native.filter(text => comparable(text) === comparable(line)))];
    return matches.length === 1 ? matches[0] : line;
  }).join('\n');
}

function cellBox(grid, column, row) {
  return { x: grid.xs[column], y: grid.ys[row], width: grid.xs[column+1] - grid.xs[column], height: grid.ys[row+1] - grid.ys[row] };
}

async function readCell(worker, canvas, box, compact = false) {
  // Exclude grid lines and restore a white margin for the recognizer.
  const inset = Math.min(5, Math.max(1, Math.floor(box.height * .08)));
  const w = box.width - 2 * inset, h = box.height - 2 * inset;
  if (w <= 1 || h <= 1) return { text: '', confidence: 0, box };
  const crop = createCanvas(w + 20, h + 20);
  const ctx = crop.getContext('2d');
  ctx.fillStyle = 'white'; ctx.fillRect(0, 0, crop.width, crop.height);
  ctx.drawImage(canvas, box.x + inset, box.y + inset, w, h, 10, 10, w, h);
  const pixels = ctx.getImageData(10, 10, w, h).data;
  let ink = 0;
  for (let i = 1; i < pixels.length && ink < 16; i += 4) if (pixels[i] < 175) ink++;
  if (ink < 16) return { text: '', confidence: 0, box };
  const { data } = await worker.recognize(crop.toBuffer('image/png'));
  const result = { text: data.text.trim().replace(/\s+/g, ' '), confidence: data.confidence, box };
  if (compact && result.text && result.confidence < 50) {
    // A short class or numeral can occupy very little of a tall shift cell.
    // Reread its ink at higher magnification; require both readings to agree.
    let left = w, right = -1, top = h, bottom = -1;
    for (let y = 4; y < h - 4; y++) for (let x = 4; x < w - 4; x++) {
      if (pixels[(y * w + x) * 4 + 1] >= 115) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    if (right >= left && bottom >= top) {
      const width = right - left + 1, height = bottom - top + 1;
      const small = createCanvas(width * 2 + 30, height * 2 + 30);
      const c = small.getContext('2d');
      c.fillStyle = 'white'; c.fillRect(0, 0, small.width, small.height);
      c.drawImage(crop, 10 + left, 10 + top, width, height, 15, 15, width * 2, height * 2);
      const retry = (await worker.recognize(small.toBuffer('image/png'))).data;
      if (retry.text.trim() === result.text) result.confidence = Math.max(result.confidence, retry.confidence);
    }
  }
  return result;
}

export async function readTimetable(bytes, pageNumber = 1) {
  const task = openPdf(bytes);
  let worker;
  try {
    const pdf = await task.promise;
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) throw new Error(`Choose a page from 1 to ${pdf.numPages}.`);
    const page = await pdf.getPage(pageNumber);
    const unit = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(4, 2950 / Math.max(unit.width, unit.height)) });
    const raster = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvas: raster, viewport }).promise;
    const { canvas, tables } = locateTables(raster);
    async function finish(grid, extracted) {
      const context = [];
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
      for (const [top, bottom] of [[0, grid.ys[0]], [grid.ys.at(-1), canvas.height]]) {
        if (bottom - top < 10) continue;
        const band = createCanvas(canvas.width, bottom - top);
        band.getContext('2d').drawImage(canvas, 0, -top);
        const { data } = await worker.recognize(band.toBuffer('image/png'));
        context.push(data.text);
      }
      const text = context.join('\n');
      const courseContext = courseHeadings(text, (await page.getTextContent()).items, viewport, grid);
      return { page: pageNumber, totalPages: pdf.numPages, width: canvas.width, height: canvas.height,
        ...extracted, context: text, courseContext,
        table: { x: grid.xs[0], y: grid.ys[0], width: grid.xs.at(-1) - grid.xs[0], height: grid.ys.at(-1) - grid.ys[0] },
        image: 'data:image/jpeg;base64,' + canvas.toBuffer('image/jpeg', 88).toString('base64') };
    }
    for (const grid of tables) {
      if (grid.ys.length > 65) throw new Error('Choose a page with at most 64 table rows.');
      worker ??= await englishWorker();
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
      const columns = {}, headers = {}, labels = [];
      let ambiguous = false, unclassifiedColumn = false;
      for (let col = 0; col < grid.xs.length - 1; col++) {
        const cell = await readCell(worker, canvas, cellBox(grid, col, 0));
        labels.push({ cell, name: cell.text.replace(/[^A-Za-z ]/g, '').trim() });
      }
      const separatePaper = labels.some(({ name }) => name.toLowerCase() !== 'course' && headerNames.paper.test(name));
      for (const [col, { cell, name }] of labels.entries()) {
        const role = separatePaper && /^course$/i.test(name) ? 'courseTerm' :
          Object.keys(headerNames).find(key => headerNames[key].test(name));
        if (!role) {
          if (!/^(?:s\s*no|sr\s*no|serial(?: no)?|no)$/i.test(name)) unclassifiedColumn = true;
          continue;
        }
        if (Object.hasOwn(columns, role)) ambiguous = true;
        columns[role] = col; headers[role] = cell;
      }
      if (ambiguous || !['paper', 'old', 'revised'].every(key => headers[key])) continue;
      const rows = [];
      for (let r = 1; r < grid.ys.length - 1; r++) {
        const cells = {};
        for (const [role, col] of Object.entries(columns)) {
          cells[role] = await readCell(worker, canvas, cellBox(grid, col, r));
        }
        const oldDate = readDate(cells.old.text), newDate = readDate(cells.revised.text);
        const readable = /[a-z]{2}/i.test(cells.paper.text) && Object.values(cells).every(cell => cell.confidence >= 50);
        rows.push({ cells, oldDate, newDate, status: !readable || !oldDate || !newDate ? 'review' : oldDate === newDate ? 'unchanged' : 'moved' });
      }
      return await finish(grid, { headers, rows, unclassifiedColumn });
    }
    for (const grid of shiftGrids(canvas)) {
      worker ??= await englishWorker();
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
      const extracted = await readShiftRows(grid, (box, compact) => readCell(worker, canvas, box, compact), readDate);
      if (extracted) return await finish(grid, extracted);
    }
    throw new Error('No supported ruled revision table found on this page. Look for a subject or paper column and separate old and new date columns.');
  } finally {
    try { if (worker) await worker.terminate(); } finally { await task.destroy(); }
  }
}

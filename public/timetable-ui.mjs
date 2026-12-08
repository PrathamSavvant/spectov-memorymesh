import { revisedCampusNotice } from './campus-demo.mjs';
import { formatDate } from './dates.mjs';
import { setupTableVerification } from './table-verification-ui.mjs';

const fields = {
  paper: { name: 'Paper', color: '#185d89', fill: 'rgba(64,151,213,.18)' },
  old: { name: 'Old date', color: '#8a5204', fill: 'rgba(248,178,57,.25)' },
  revised: { name: 'New date', color: '#086653', fill: 'rgba(59,192,153,.25)' },
  scope: { name: 'Audience', color: '#713e86', fill: 'rgba(165,100,191,.18)' },
  courseTerm: { name: 'Course and term', color: '#185d89', fill: 'rgba(64,151,213,.18)' },
  activityKind: { name: 'Activity type', color: '#713e86', fill: 'rgba(165,100,191,.18)' },
  shift: { name: 'Shift', color: '#713e86', fill: 'rgba(165,100,191,.18)' },
  program: { name: 'Class', color: '#185d89', fill: 'rgba(64,151,213,.18)' },
  semester: { name: 'Semester', color: '#185d89', fill: 'rgba(64,151,213,.18)' },
  discipline: { name: 'Subject', color: '#185d89', fill: 'rgba(64,151,213,.18)' },
  paperCode: { name: 'Paper code', color: '#185d89', fill: 'rgba(64,151,213,.18)' },
};

function demoPaperName(text) {
  // Expand the paper abbreviation for the archived example while preserving its full OCR text.
  const match = /B\.A\..*?\(\s*PSY\s*\/[^)]*?[-–]\s*([I1]{1,3})\s*\)/i.exec(text);
  return match ? 'B.A. Part III Psychology Paper ' + match[1].toUpperCase().replaceAll('1', 'I') : null;
}

function drawEvidence(canvas, image, model, row, view) {
  let region = { x: 0, y: 0, width: model.width, height: model.height };
  if (view !== 'page') {
    const area = view === 'table' ? model.table : row.cells[view].box;
    const margin = view === 'table' ? Math.round(model.width * .018) : 8;
    const left = Math.max(0, area.x - margin), top = Math.max(0, area.y - margin);
    const bottomMargin = view === 'table' ? Math.max(margin, row.cells.paper.box.height) : margin;
    region = { x: left, y: top, width: Math.min(model.width, area.x + area.width + margin) - left,
      height: Math.min(model.height, area.y + area.height + bottomMargin) - top };
  }
  canvas.width = region.width; canvas.height = region.height;
  canvas.dataset.view = view;
  const ctx = canvas.getContext('2d');
  ctx.translate(-region.x, -region.y);
  ctx.drawImage(image, 0, 0, model.width, model.height);
  for (const [key, style] of Object.entries(fields)) {
    if (!row.cells[key]) continue;
    if (view in fields && view !== key) continue;
    const { x, y, width, height } = row.cells[key].box;
    ctx.fillStyle = style.fill; ctx.fillRect(x, y, width, height);
    const stroke = Math.max(2, Math.round(model.width / 600));
    ctx.lineWidth = stroke; ctx.strokeStyle = style.color;
    ctx.strokeRect(x + stroke/2, y + stroke/2, width - stroke, height - stroke);
    if (view === 'table' || view === 'page') {
      const h = (row.headers || model.headers)[key]?.box;
      if (!h) continue;
      ctx.save(); ctx.lineWidth = Math.max(1, stroke/2); ctx.setLineDash([7, 5]);
      ctx.strokeRect(h.x + 1, h.y + 1, h.width - 2, h.height - 2); ctx.restore();
    }
  }
}

export function setupTimetable() {
  const byId = id => document.getElementById(id);
  const form = byId('timetable-form'), result = byId('table-result'), select = byId('table-row');
  const status = byId('table-status'), canvas = byId('table-canvas');
  const verification = setupTableVerification();
  let model, image, isDemo, uploadUrl, started = false, generation = 0, view;

  function reset() {
    verification.reset();
    generation++;
    model = image = null;
    result.hidden = true;
    if (uploadUrl) URL.revokeObjectURL(uploadUrl);
    uploadUrl = null;
    form.querySelector('button[type=submit]').disabled = false;
  }
  function name(row, index) {
    return (isDemo && demoPaperName(row.cells.paper.text)) || row.cells.paper.text || `Unreadable paper in row ${index + 1}`;
  }
  function selectView(next) {
    view = next;
    const row = model.rows[select.selectedIndex];
    drawEvidence(canvas, image, model, row, view);
    for (const button of result.querySelectorAll('[data-table-view]')) button.setAttribute('aria-pressed', String(button.dataset.tableView === view));
    const detail = view in fields ? `${fields[view].name} cell · ${row.cells[view].text || 'Unreadable'}` :
      'Solid outlines mark the source cells. Dashed outlines mark their column headers.';
    byId('table-caption').textContent = `Page ${model.page} · Data row ${row.sourceRow + 1}. ${detail}`;
    canvas.setAttribute('aria-label', `Highlighted timetable for ${name(row, select.selectedIndex)}`);
  }
  function displayRow() {
    const row = model.rows[select.selectedIndex];
    byId('table-row-title').textContent = name(row, select.selectedIndex);
    const verdict = row.status === 'review' ? 'Needs review. Check the highlighted text before using this row.' :
      row.status === 'unchanged' ? 'The exam date is unchanged.' : `Moved from ${formatDate(row.oldDate)} to ${formatDate(row.newDate)}.`;
    byId('table-verdict').textContent = verdict + (isDemo && row.cells.revised.text.includes('*') ? ' The asterisk refers to the campus venue footnote.' : '');
    const host = byId('table-fields');
    host.replaceChildren();
    for (const [key, field] of Object.entries(fields)) {
      if (!row.cells[key]) continue;
      const button = document.createElement('button'), label = document.createElement('span'), value = document.createElement('strong');
      button.type = 'button'; button.dataset.tableView = key;
      label.textContent = field.name; value.textContent = row.cells[key].text || 'Unreadable';
      button.setAttribute('aria-label', `Zoom to ${field.name.toLowerCase()} cell: ${value.textContent}`);
      button.append(label, value); host.append(button);
    }
    selectView('table');
    void verification.selectRow(model, select.selectedIndex);
  }
  async function load(file) {
    reset(); started = true;
    const run = generation;
    const page = Number(form.elements.page.value);
    try {
      if (file && file.size > 12 * 1024 * 1024) throw new Error('Choose a PDF file up to 12 MB.');
      form.querySelector('button[type=submit]').disabled = true;
      status.textContent = 'Locating the grid and reading its cells…';
      const response = file ? await fetch('/api/timetable?page=' + page, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file })
        : await fetch('/api/timetable/demo');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not read the timetable.');
      const scan = new Image(); scan.src = data.image; await scan.decode();
      if (run !== generation) return;
      const rows = data.rows.flatMap((row, sourceRow) => row.shifts
        ? row.shifts.map((shift, shiftIndex) => ({ ...shift, sourceRow, shiftIndex }))
        : [{ ...row, sourceRow }]);
      model = { ...data, rows }; image = scan; isDemo = !file;
      if (file) uploadUrl = URL.createObjectURL(file);
      byId('table-source-link').href = file ? uploadUrl + '#page=' + data.page : revisedCampusNotice.sourceUrl;
      byId('table-source-name').textContent = file ? file.name : 'University of Allahabad · Revised UG examination schedule';
      select.replaceChildren(...rows.map((row, index) => new Option(
        [`Row ${row.sourceRow + 1}`, row.cells.shift?.text, name(row, row.sourceRow)].filter(Boolean).join(' · '), String(index))));
      const example = isDemo ? data.rows.findIndex(r => demoPaperName(r.cells.paper.text) === 'B.A. Part III Psychology Paper I') : -1;
      const citedRow = Number(new URLSearchParams(location.search).get('row'));
      select.selectedIndex = isDemo && Number.isInteger(citedRow) && citedRow >= 1 && citedRow <= data.rows.length ? citedRow - 1 : Math.max(0, example);
      status.textContent = `${data.rows.length} revision rows found on page ${data.page} of ${data.totalPages}. Select a cell to zoom in.`;
      result.hidden = false;
      displayRow();
    } catch (error) {
      if (run === generation) status.textContent = error.message;
    } finally {
      if (run === generation) form.querySelector('button[type=submit]').disabled = false;
    }
  }
  form.addEventListener('input', () => { reset(); status.textContent = 'Select Read table to inspect this PDF page.'; });
  form.addEventListener('submit', e => { e.preventDefault(); if (form.elements.pdf.files[0]) void load(form.elements.pdf.files[0]); });
  byId('table-demo').addEventListener('click', () => { form.reset(); void load(null); });
  select.addEventListener('change', displayRow);
  result.addEventListener('click', e => { const button = e.target.closest('[data-table-view]'); if (button && model) selectView(button.dataset.tableView); });
  return { open() { if (!started) void load(null); else if (model) void verification.selectRow(model, select.selectedIndex); } };
}

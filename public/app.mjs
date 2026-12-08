import { asOf, events, examples, initialNotices, publishers } from './fixtures.mjs';
import { campusEvent, campusNotices, originalCampusNotice, otherPaperNotices, reviewCampusBooking } from './campus-demo.mjs';
import { defaultCourses } from './course-dates.mjs';
import { examine, importNotice, KIND_LABELS, SCOPE_LABELS } from './memory.mjs';
import { explainValue } from './nlp.mjs';
import { formatDate as dateLabel } from './dates.mjs';
import { setupSummary } from './summary-ui.mjs';
import { setupCalendar } from './calendar-ui.mjs';
import { setupTimetable } from './timetable-ui.mjs';

const $ = (selector) => document.querySelector(selector);
const activeStorage = 'memorymesh-notices-v1';
const fictionalNotices = initialNotices();
const seedNotices = [...fictionalNotices, ...campusNotices(), ...otherPaperNotices()];
const noticeForm = $('#notice-form');
const dialog = $('#notice-dialog');
const selectedQuestion = $('#question');
const dateInput = $('#as-of');
const scopeInput = $('#scope');
const answerPanel = $('#answer');
const graph = $('#graph');
let notices = loadNotices();
let openedBenchmark = false;
let noticePrefill;
const courseSelect = $('#question-course');
let courses = defaultCourses;
fill(courseSelect, courses.map(c => [c.id, c.name]));
const studentCalendar = setupCalendar(data => {
  const prior = courseSelect.value;
  courses = data.courses;
  courseSelect.replaceChildren(...courses.map(c => new Option(c.name, c.id)));
  courseSelect.value = data.course || prior || courses[0].id;
  courseSelect.disabled = Boolean(data.signedIn && data.course);
  if (courseSelect.value !== prior) ask();
});
const timetable = setupTimetable();
const summarizeNotice = setupSummary(showView, studentCalendar.reviewSource);

function el(tag, className, label) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (label !== undefined) element.textContent = label;
  return element;
}

function loadNotices() {
  try {
    const saved = JSON.parse(localStorage.getItem(activeStorage) || '[]');
    if (!Array.isArray(saved)) return seedNotices;
    return [...seedNotices, ...saved.map((raw, index) => importNotice(raw, events, publishers, fictionalNotices.length + index))];
  } catch {
    return seedNotices;
  }
}

function sourceLink(url, label = 'Open source document ↗') {
  const link = el('a', 'source-link', label);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function fill(select, items) {
  for (const [value, label] of items) {
    const option = el('option', '', label);
    option.value = value;
    select.append(option);
  }
}

const stateLabels = {
  'current': 'Supports answer', 'conflicting': 'In conflict', 'duplicate': 'Duplicate', 'future': 'Outside date',
  'other audience': 'Other audience', 'superseded': 'Superseded', 'broader audience': 'Broader audience',
  'corroborating': 'Corroborates', 'lower authority': 'Lower authority',
};

function highlightExample() {
  for (const [index, button] of [...$('#examples').children].entries()) {
    const match = selectedQuestion.value === examples[index].question && dateInput.value === examples[index].date && scopeInput.value === 'all';
    button.setAttribute('aria-pressed', String(match));
  }
}

function chooseExample(example) {
  selectedQuestion.value = example.question;
  dateInput.value = example.date;
  scopeInput.value = 'all';
  ask();
}

function renderBookingReview(review) {
  const section = $('#booking-review');
  section.hidden = !review;
  if (!review) return;

  const { booking, status, examDate, source } = review;
  const messages = {
    matches: 'No review needed',
    'needs-review': 'Needs human review',
    unverified: 'Booking could not be verified',
  };
  section.dataset.status = status;
  const result = $('#booking-result');
  const heading = el('div', 'review-summary');
  heading.append(el('h3', '', booking.title), el('strong', 'review-status', messages[status]));
  result.replaceChildren(heading, el('p', '', `Booked for ${dateLabel(booking.bookedDate)} · Exam date: ${examDate ? dateLabel(examDate) : 'Unresolved'}`));
  if (source) result.append(sourceLink(source.sourceUrl, `${source.title} · ${dateLabel(source.issued)} ↗`));
}

function renderGraph(query, memory) {
  $('#evidence').hidden = memory.rows.length === 0;
  $('#campus-replay').hidden = query.event.id !== campusEvent.id || query.kind !== 'date';
  $('#campus-table-link').hidden = $('#campus-replay').hidden;
  $('#evidence-count').textContent = `${memory.rows.length} ${memory.rows.length === 1 ? 'notice' : 'notices'} · Select to inspect`;
  if (!memory.rows.length) return;

  const details = $('#graph-detail');
  const rowById = new Map(memory.rows.map((row) => [row.id, row]));
  const buttons = new Map();
  function inspect(row) {
    for (const [id, button] of buttons) button.setAttribute('aria-pressed', String(id === row.id));
    const panel = el('article', 'graph-detail');
    const source = publishers.find(({ id }) => id === row.publisher);
    panel.append(el('h3', '', row.title), el('p', '', `${source.name} · ${source.label} · ${query.event.cohort ?? SCOPE_LABELS[row.scope]} · Published ${dateLabel(row.issued)} · Effective ${dateLabel(row.effective)}`));
    if (row.validUntil) panel.append(el('p', '', `Superseded on ${dateLabel(row.validUntil)}`));
    if (row.sourceUrl) {
      panel.append(sourceLink(row.sourceUrl));
      if (row.sourceExcerpt) panel.append(el('blockquote', '', row.sourceExcerpt));
      panel.append(el('p', 'notice-body', row.body));
    } else {
      panel.append(el('blockquote', '', row.body));
    }
    const links = memory.edges.filter(({ from, to }) => from === row.id || to === row.id);
    if (links.length) {
      const list = el('ul');
      for (const edge of links) {
        const from = rowById.get(edge.from);
        const to = rowById.get(edge.to);
        list.append(el('li', '', `${from.id} ${edge.type} ${to.id} · ${from.id === row.id ? to.title : from.title}`));
      }
      panel.append(list);
    }
    details.replaceChildren(panel);
  }

  const order = { current: 0, conflicting: 0, superseded: 1, 'lower authority': 2, corroborating: 3, duplicate: 4, 'broader audience': 5, 'other audience': 6, future: 7 };
  const root = el('p', 'graph-root', `${query.event.name} · ${KIND_LABELS[query.kind]}`);
  const junction = el('div', 'junction');
  junction.setAttribute('aria-hidden', 'true');
  const grid = el('div', 'graph-rows');
  for (const row of [...memory.rows].sort((a, b) => order[a.state] - order[b.state])) {
    const column = el('div', 'graph-row');
    const line = el('span', 'connector', row.id);
    line.setAttribute('aria-hidden', 'true');
    const button = el('button', 'graph-node');
    button.type = 'button';
    button.setAttribute('aria-label', `${row.id}, ${row.title}, ${stateLabels[row.state]}`);
    button.addEventListener('click', () => inspect(row));
    button.append(el('strong', '', explainValue(row.kind, row.value)), el('small', '', row.source),
      el('small', `node-state ${row.state === 'conflicting' ? 'conflicting' : ''}`, stateLabels[row.state]));
    buttons.set(row.id, button);
    column.append(line, button);
    grid.append(column);
  }
  graph.replaceChildren(root, junction, grid);
  inspect(rowById.get(memory.evidence[0]) || memory.rows[0]);
}

function ask(selection) {
  highlightExample();
  const result = examine({ question: selectedQuestion.value.trim(), asOf: dateInput.value, scope: scopeInput.value,
    course: courses.find(c => c.id === courseSelect.value), selection }, notices, events, publishers);
  const compare = $('#revision-compare');
  compare.hidden = result.query?.event.id !== campusEvent.id || result.query?.kind !== 'date';
  if (!compare.hidden) {
    for (const button of compare.querySelectorAll('button[data-stage]')) {
      const example = examples.find(item => item.stage === button.dataset.stage);
      button.setAttribute('aria-pressed', String(result.query.asOf === example.date));
    }
    const source = result.memory.rows.find(row => result.memory.evidence.includes(row.id) && row.sourceUrl);
    const sourceBox = $('#compare-source');
    sourceBox.replaceChildren();
    if (result.memory.outcome === 'answer' && source) sourceBox.append(sourceLink(source.sourceUrl, source.title + ' · ' + dateLabel(source.issued) + ' ↗'));
  }
  renderBookingReview(result.error ? null : reviewCampusBooking(result.query, result.memory));
  if (result.error) {
    answerPanel.className = 'answer neutral';
    answerPanel.replaceChildren(el('p', 'answer-kicker', 'Question needs context'), el('p', 'reason', result.error));
    if (result.choices) {
      const list = el('div', 'revision-controls');
      for (const choice of result.choices) {
        const button = el('button', 'button secondary', choice.name);
        button.type = 'button';
        button.addEventListener('click', () => ask(choice.id));
        list.append(button);
      }
      answerPanel.append(list);
    }
    $('#evidence').hidden = true;
    return;
  }
  const { query, memory, baselines, answer } = result;
  answerPanel.className = `answer ${memory.outcome === 'conflict' ? 'warning' : memory.outcome === 'unknown' ? 'neutral' : ''}`;
  const heading = el('div', 'answer-head');
  heading.append(el('span', 'answer-kicker', memory.outcome === 'conflict' ? 'Conflicting evidence' : `${KIND_LABELS[query.kind]} · ${query.event.name}`));
  heading.append(el('span', 'confidence', memory.outcome === 'answer' ? `${memory.confidence} confidence` : 'Unresolved'));
  const title = answer || (memory.outcome === 'conflict' ? 'No verified answer' : 'No eligible notice');
  const reason = memory.outcome === 'conflict' ? `${memory.reason} ${memory.values.map((value) => explainValue(query.kind, value)).join(' or ')}.` : memory.reason;
  const baseline = el('p', 'baseline');
  baseline.append(el('strong', '', 'Top text match '), document.createTextNode(baselines.lexical ? `${explainValue(query.kind, baselines.lexical.value)} · ${baselines.lexical.title}` : 'No matching notice'));
  const dateExplanation = query.dateMode === 'relative' ? ` · “${query.relativeWord}” from ${dateLabel(query.reference)}`
    : query.dateMode === 'explicit' ? ' · Date from your question' : '';
  answerPanel.replaceChildren(heading, el('h2', '', title), el('p', 'reason', reason),
    el('p', 'context', `${query.event.cohort ?? SCOPE_LABELS[query.scope]} · As of ${dateLabel(query.asOf)}${dateExplanation}`), baseline);
  const revision = result.revision;
  if (revision?.message) answerPanel.append(el('p', 'reason', revision.message));
  else if (revision) {
    const current = revision.current;
    const detail = el('div', 'revision-explanation');
    detail.append(el('p', '', `${current.source} revised ${query.event.name} from ${explainValue(query.kind, revision.previous)} to ${explainValue(query.kind, current.value)}.`),
      el('p', '', revision.reason));
    if (current.sourceUrl) detail.append(sourceLink(current.sourceUrl, current.revision ?
      `Official notice · page ${current.revision.page}, ${current.revision.reasonLocation} ↗` : current.title + ' ↗'));
    if (current.revision) {
      const rowLink = el('a', 'source-link', `Inspect date cells · page ${current.revision.page}, row ${current.revision.row}`);
      rowLink.href = '?view=timetable&row=' + current.revision.row;
      detail.append(rowLink);
    }
    answerPanel.append(detail);
  }
  renderGraph(query, memory);
}

function table(columns) {
  const wrapper = el('div', 'table-wrap');
  const grid = el('table');
  const header = grid.createTHead().insertRow();
  for (const column of columns) {
    const cell = el('th', '', column);
    cell.scope = 'col';
    header.append(cell);
  }
  wrapper.append(grid);
  return { wrapper, body: grid.createTBody() };
}

function renderArchive() {
  const filter = $('#archive-filter').value;
  const { wrapper, body } = table(['Notice', 'Publisher', 'Audience', 'Published', 'Effective']);
  for (const row of [...notices].reverse().filter(({ event }) => !filter || event === filter)) {
    const tr = body.insertRow();
    const noticeCell = tr.insertCell();
    noticeCell.append(el('strong', '', `${row.id} · ${row.title}`), el('small', 'notice-body', row.body));
    if (row.sourceUrl) noticeCell.append(sourceLink(row.sourceUrl));
    const summarize = el('button', 'button secondary', 'Summarize notice');
    summarize.type = 'button';
    summarize.addEventListener('click', () => summarizeNotice(row));
    noticeCell.append(summarize);
    const event = events.find(({ id }) => id === row.event);
    for (const value of [publishers.find(({ id }) => id === row.publisher).name, event.cohort ?? SCOPE_LABELS[row.scope], dateLabel(row.issued), dateLabel(row.effective)]) {
      tr.insertCell().textContent = value;
    }
  }
  $('#archive').replaceChildren(wrapper);
}

function pdfBenchmarkPanel(report) {
  const panel = el('section', 'panel');
  const counts = report.counts;
  const valid = report.results.filter(r => r.expectedUpdate !== null).length;
  panel.append(el('h2', '', 'PDF to calendar'),
    el('p', '', `${counts.correctUpdate} of ${valid} valid updates applied · ${counts.validHeld} valid updates held · ${counts.incorrectWrite} cases with an incorrect write`),
    el('p', 'benchmark-note', `${counts.correctHold} of ${report.proposals - valid} required holds observed. ${report.proposals} proposals from one university timetable and two fictional PDFs. Calendar writes were measured with a simulated Google endpoint.`));
  const labels = { correctUpdate: 'Updated correctly', validHeld: 'Valid update held', incorrectWrite: 'Incorrect write', correctHold: 'Held correctly' };
  const { wrapper, body } = table(['Proposal', 'Expected calendar change', 'Observed', 'Evidence']);
  for (const result of report.results) {
    const row = body.insertRow();
    row.insertCell().textContent = result.name;
    row.insertCell().textContent = result.expectedUpdate ? dateLabel(result.expectedUpdate) : 'Keep existing date';
    row.insertCell().textContent = labels[result.outcome];
    row.insertCell().textContent = result.reason;
  }
  const details = el('details');
  details.append(el('summary', '', 'Inspect all PDF decisions'), wrapper);
  panel.append(details);
  return panel;
}

async function renderBenchmark() {
  if (openedBenchmark) return;
  const host = $('#benchmark-data');
  host.textContent = 'Loading the benchmark…';
  try {
    const [data, pdf] = await Promise.all(['./benchmark.json', './pdf-benchmark.json'].map(async file => {
      const response = await fetch(file);
      if (!response.ok) throw new Error('Benchmark unavailable');
      return response.json();
    }));
    const metrics = el('div', 'metrics');
    const labels = { mesh: 'MemoryMesh', lexical: 'Top text match', latest: 'Latest publication' };
    for (const [key, label] of Object.entries(labels)) {
      const result = data.counts[key];
      const metric = el('article', 'metric');
      metric.append(el('h2', 'field-heading', label), el('strong', '', `${result.correct} / ${data.count}`),
        el('span', '', `Correct · ${result.unsupportedGuesses}/${data.conflictCount} conflicts answered with a guess`));
      metrics.append(metric);
    }
    const { wrapper, body } = table(['Question', 'As of', 'Expected', 'MemoryMesh', 'Text match', 'Latest']);
    for (const scenario of data.scenarios) {
      const row = body.insertRow();
      row.insertCell().append(el('strong', '', scenario.question), el('small', '', scenario.category));
      for (const key of ['cutoff', 'expected', 'mesh', 'lexical', 'latest']) {
        const td = row.insertCell();
        td.textContent = scenario[key];
        if (['mesh', 'lexical', 'latest'].includes(key) && scenario[key] !== scenario.expected) td.className = 'miss';
      }
    }
    const panel = el('section', 'panel');
    panel.append(el('h2', '', 'Query results'), el('p', 'benchmark-note', `${data.noticeCount} fictional notices. Warm local processing p95 ${data.latency.p95Ms.toFixed(2)} ms across ${data.latency.samples} runs. Browser rendering is excluded.`), wrapper);
    host.replaceChildren(pdfBenchmarkPanel(pdf), metrics, panel);
    openedBenchmark = true;
  } catch {
    host.textContent = 'Could not load the benchmark. Reopen this section to retry.';
  }
}

function showView(view) {
  for (const section of document.querySelectorAll('.view')) section.hidden = section.id !== view;
  for (const tab of document.querySelectorAll('nav button')) {
    if (tab.dataset.view === view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (view === 'sources') renderArchive();
  if (view === 'calendar') void studentCalendar.refresh();
  if (view === 'timetable') timetable.open();
  if (view === 'benchmark') void renderBenchmark();
}

for (const example of examples) {
  const button = el('button', 'example');
  button.type = 'button';
  button.append(el('strong', '', example.label), el('span', '', example.detail));
  button.addEventListener('click', () => chooseExample(example));
  $('#examples').append(button);
}
for (const button of document.querySelectorAll('#revision-compare [data-stage]')) {
  button.addEventListener('click', () => chooseExample(examples.find(item => item.stage === button.dataset.stage)));
}
fill(scopeInput, Object.entries(SCOPE_LABELS));
fill($('#archive-filter'), [['', 'All events'], ...events.map(({ id, name }) => [id, name])]);
fill(noticeForm.elements.event, events.map(({ id, name }) => [id, name]));
fill(noticeForm.elements.publisher, publishers.map(({ id, name, label }) => [id, `${name} (${label})`]));
fill(noticeForm.elements.kind, Object.entries(KIND_LABELS));
fill(noticeForm.elements.scope, Object.entries(SCOPE_LABELS));

$('#question-form').addEventListener('submit', (event) => { event.preventDefault(); ask(); });
scopeInput.addEventListener('change', ask);
courseSelect.addEventListener('change', () => ask());
$('#ask-revision').addEventListener('click', () => {
  selectedQuestion.value = 'Why did my Psychology Paper I exam move?';
  ask();
});
dateInput.addEventListener('change', ask);
$('#archive-filter').addEventListener('change', renderArchive);
for (const tab of document.querySelectorAll('nav button')) tab.addEventListener('click', () => showView(tab.dataset.view));
window.addEventListener('storage', (event) => {
  if (event.key !== activeStorage) return;
  notices = loadNotices();
  ask();
  renderArchive();
});

function openNotice(prefill = {}) {
  noticePrefill = prefill;
  noticeForm.reset();
  $('#notice-error').hidden = true;
  noticeForm.elements.issued.value = dateInput.value || asOf;
  noticeForm.elements.effective.value = dateInput.value || asOf;
  for (const [key, value] of Object.entries(prefill)) noticeForm.elements[key].value = value;
  $('#notice-source-fields').open = Boolean(prefill.sourceUrl);
  dialog.showModal();
}

$('#new-notice').addEventListener('click', () => openNotice());
$('#campus-replay').addEventListener('click', () => openNotice(originalCampusNotice));
$('#close-dialog').addEventListener('click', () => dialog.close());
noticeForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const errorLabel = $('#notice-error');
  const form = Object.fromEntries(new FormData(noticeForm));
  try {
    const current = loadNotices();
    const notice = importNotice(form, events, publishers, fictionalNotices.length + current.length - seedNotices.length);
    const updated = [...current, notice];
    localStorage.setItem(activeStorage, JSON.stringify(updated.slice(seedNotices.length)));
    notices = updated;
    dialog.close();
    // Replaying the same record should preserve the cutoff, including one in the question.
    if (notice.event !== noticePrefill.event || notice.kind !== noticePrefill.kind || notice.scope !== noticePrefill.scope) {
      const name = events.find(({ id }) => id === notice.event).name;
      const questions = { time: `When does ${name} start?`, date: `What date is ${name}?`, venue: `Where is ${name} held?`, status: `Is ${name} going ahead?` };
      selectedQuestion.value = questions[notice.kind];
      dateInput.value = [dateInput.value || asOf, notice.issued, notice.effective].sort().at(-1);
      scopeInput.value = notice.scope;
    }
    showView('workspace');
    ask();
    if (notice.kind === 'date') void studentCalendar.importDate(notice);
  } catch (error) {
    errorLabel.textContent = error.name === 'QuotaExceededError' || error.name === 'SecurityError'
      ? 'This browser could not save the notice. Check local storage permissions or available space.' : error.message;
    errorLabel.hidden = false;
  }
});

chooseExample(examples[0]);
void studentCalendar.refresh();
const entry = new URLSearchParams(location.search);
if (entry.has('calendar')) showView('calendar');
else if (['timetable', 'calendar', 'summaries', 'workspace', 'sources', 'benchmark'].includes(entry.get('view'))) showView(entry.get('view'));

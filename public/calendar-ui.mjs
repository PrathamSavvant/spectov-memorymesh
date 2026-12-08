import { courseNoticeDates, dateCandidates } from './course-dates.mjs';
import { publishers } from './fixtures.mjs';
import { formatDate } from './dates.mjs';

const endpoint = '/api/calendar/';
export async function calendarApi(path, payload) {
  const response = await fetch(endpoint + path, payload === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'Calendar service unavailable.');
  return value;
}

export function setupCalendar(onAccount) {
  const api = calendarApi;
  const byId = id => document.getElementById(id);
  const profile = byId('calendar-profile'), form = byId('calendar-date-form');
  const message = byId('calendar-status'), reviewStatus = byId('calendar-date-status');
  let account, documentSource, candidates = [], previewRun = 0;
  const course = () => account?.courses.find(item => item.id === account.course);
  const courseSelect = profile.elements.course;

  function showEvents(events) {
    const host = byId('calendar-events');
    host.replaceChildren();
    for (const event of events) {
      const p = document.createElement('p');
      const labels = { unknown: 'Awaiting a date', conflict: 'Conflicting notices · sync held', unverified: 'Unverified · sync held' };
      p.textContent = `${event.title} · ${event.date ? formatDate(event.date) : labels[event.status]}`;
      if (event.status === 'unverified') p.textContent += '. ' + (event.verification?.checks || [])
        .filter(check => check.status !== 'supported').map(check => check.detail).join(' ');
      host.append(p);
    }
  }
  async function preview() {
    const run = ++previewRun;
    try {
      const params = new URLSearchParams(new FormData(profile));
      const data = await api('preview?' + params);
      if (run !== previewRun) return;
      showEvents(data.events);
      message.textContent = 'Preview of the selected course and section.';
    } catch (error) { if (run === previewRun) message.textContent = error.message; }
  }
  function populateReview() {
    byId('calendar-review').hidden = !documentSource;
    if (!documentSource) return;
    form.hidden = !course();
    byId('review-course').textContent = course() ? course().name + ' · Check the source before confirming each date.'
      : 'Connect Google Calendar and select your course in Calendar to save dates from this source.';
    if (!course()) return;
    const selected = form.elements.event.value;
    form.elements.event.replaceChildren(new Option('Choose the exam or deadline', ''), ...course().activities.map(a => new Option(a.name, a.id)));
    if (course().activities.some(a => a.id === selected)) form.elements.event.value = selected;
  }
  function update(data) {
    account = data;
    onAccount?.(data);
    ++previewRun;
    byId('calendar-account').textContent = data.signedIn ? 'Connected as ' + data.email
      : data.configured ? 'Connect your student Google account, then select your course.' :
        'Preview mode. To connect Google, configure the OAuth web client on the server using the README.';
    byId('calendar-connect').hidden = data.signedIn || !data.configured;
    byId('calendar-disconnect').hidden = !data.signedIn;
    profile.querySelector('button').hidden = !data.signedIn;
    courseSelect.replaceChildren(...data.courses.map(c => new Option(c.name, c.id)));
    if (data.course) courseSelect.value = data.course;
    profile.elements.scope.value = data.scope || 'all';
    showEvents(data.events);
    message.textContent = data.issue || (data.course ? 'Automatic sync is enabled for this course.' : 'Select a course to preview its dates.');
    if (!data.course) void preview();
    populateReview();
  }
  async function refresh() {
    try { update(await api('status')); }
    catch { message.textContent = 'Calendar service unavailable. Start MemoryMesh with npm start and reopen Calendar.'; }
  }
  function showCandidate() {
    const selected = candidates[Number(form.elements.candidate.value)];
    form.elements.date.value = selected?.date || '';
    byId('candidate-excerpt').textContent = selected ? selected.excerpt : 'Enter a date only after checking the source.';
  }
  function reviewSource(source) {
    documentSource = source;
    candidates = source ? dateCandidates(source.pages) : [];
    reviewStatus.textContent = '';
    form.reset();
    form.elements.candidate.replaceChildren(...candidates.map((c, i) => new Option(`${formatDate(c.date)} · page ${c.page}`, String(i))),
      new Option('Enter a date from the source', '-1'));
    form.elements.publisher.replaceChildren(new Option('Choose the issuing office', ''), ...publishers.map(p => new Option(p.name, p.id)));
    showCandidate();
    populateReview();
    if (source) void importSourceDates(source);
  }
  async function importSourceDates(source) {
    try {
      if (!account) await refresh();
      if (documentSource !== source || !course()) return;
      const enrollment = course();
      const records = courseNoticeDates(source.pages, enrollment, publishers, account.courses);
      if (!records.length) return;
      // Send the whole document together so contradictory rows cannot trigger a partial write.
      const notices = records.map(record => ({ ...record, title: source.name.slice(0, 72) + ' · p. ' + record.page, sourceUrl: source.sourceUrl }));
      const student = await api('notice', { ...reference(source), course: enrollment.id, notices });
      if (documentSource === source) {
        update(student);
        reviewStatus.textContent = student.issue || `Processed ${notices.length} course date(s). Disputed dates are held for review.`;
      }
    } catch (error) { if (documentSource === source) reviewStatus.textContent = error.message; }
  }
  function reference(source) {
    return source.sourceId ? { sourceId: source.sourceId } : { sourceText: source.pages[0].text };
  }
  form.elements.candidate.addEventListener('change', showCandidate);
  profile.addEventListener('change', preview);
  profile.addEventListener('submit', async event => {
    event.preventDefault();
    try { update(await api('profile', Object.fromEntries(new FormData(profile)))); }
    catch (error) { message.textContent = error.message; }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!documentSource || !course()) return;
    const fields = Object.fromEntries(new FormData(form));
    const candidate = candidates[Number(fields.candidate)];
    const page = candidate?.page;
    try {
      const label = page ? ' · p. ' + page : '';
      update(await api('notice', { ...fields, ...reference(documentSource), page, excerpt: candidate?.statement, course: course().id, effective: fields.issued,
        title: documentSource.name.slice(0, 90 - label.length) + label, sourceUrl: documentSource.sourceUrl }));
      reviewStatus.textContent = account.issue || 'Date recorded. Eligible course events sync automatically.';
    } catch (error) { reviewStatus.textContent = error.message; }
  });
  byId('calendar-disconnect').addEventListener('click', async () => {
    try { update(await api('disconnect', {})); } catch (error) { message.textContent = error.message; }
  });
  async function importDate(notice) {
    try {
      byId('calendar-import-status').textContent = '';
      const student = await api('status');
      const enrolled = student.courses.find(c => c.id === student.course);
      const activity = enrolled?.activities.find(a => a.id === notice.event || a.noticeEvent === notice.event);
      if (activity) update(await api('notice', { ...notice, archive: true, event: activity.id, date: notice.value, course: enrolled.id }));
    } catch (error) {
      message.textContent = 'Notice saved locally. Calendar import needs attention: ' + error.message;
      byId('calendar-import-status').textContent = message.textContent;
    }
  }
  return { refresh, reviewSource, importDate };
}

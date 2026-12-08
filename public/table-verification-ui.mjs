import { calendarApi } from './calendar-ui.mjs';

export function setupTableVerification() {
  const form = document.getElementById('change-form');
  const { course, studentScope, event, date } = form.elements;
  const apply = document.getElementById('change-apply');
  const status = document.getElementById('change-status');
  const checks = document.getElementById('change-checks');
  let account, selection, version = 0;

  function invalidate() {
    version++;
    apply.hidden = true;
    checks.replaceChildren();
    status.textContent = '';
  }
  function activities() {
    const list = account?.courses.find(c => c.id === course.value)?.activities || [];
    event.replaceChildren(...list.map(a => new Option(a.name, a.id)));
  }
  function proposal() {
    return { ...selection, course: course.value, studentScope: studentScope.value, event: event.value, date: date.value };
  }
  async function verify() {
    invalidate();
    if (!selection || !account || (account.signedIn && !account.course) || !event.value || !date.value) return;
    const run = version;
    status.textContent = 'Checking the selected row…';
    try {
      const { verdict, checks: results } = await calendarApi('verify', proposal());
      if (run !== version) return;
      status.textContent = { supported: 'Verified · the source supports this change.',
        contradicted: 'Change blocked · the proposal conflicts with the source.',
        insufficient: 'Needs review · the source does not establish this change.' }[verdict];
      checks.replaceChildren(...results.map(check => {
        const li = document.createElement('li');
        li.dataset.status = check.status;
        const title = document.createElement('strong');
        title.textContent = check.name + ' · ' + ({ supported: 'Match', insufficient: 'Needs review', contradicted: 'Mismatch' }[check.status]);
        li.append(title, document.createTextNode(check.detail));
        return li;
      }));
      apply.hidden = verdict !== 'supported' || !account.signedIn || !account.course;
    } catch (error) { if (run === version) status.textContent = error.message; }
  }
  async function selectRow(model, index) {
    invalidate();
    const row = model.rows[index];
    selection = { sourceId: model.sourceId, index: row.sourceRow, shiftIndex: row.shiftIndex, oldDate: row.oldDate };
    date.value = model.rows[index].newDate || '';
    const run = version;
    try {
      const latest = await calendarApi('status');
      if (run !== version) return;
      const chosen = latest.course || course.value;
      const priorActivity = event.value;
      account = latest;
      course.replaceChildren(...account.courses.map(c => new Option(c.name, c.id)));
      if (chosen && account.courses.some(c => c.id === chosen)) course.value = chosen;
      if (account.signedIn) studentScope.value = account.scope;
      course.disabled = studentScope.disabled = account.signedIn;
      activities();
      if ([...event.options].some(o => o.value === priorActivity)) event.value = priorActivity;
      document.getElementById('change-account').textContent = account.signedIn ? 'Using your saved Calendar enrollment.' :
        'Preview a student enrollment. Checking a proposal here does not write to Google Calendar.';
      if (account.signedIn && !account.course) {
        status.textContent = 'Choose a course in Calendar before checking a change.';
        return;
      }
      await verify();
    } catch (error) { if (run === version) status.textContent = error.message; }
  }
  form.addEventListener('input', () => {
    invalidate();
    status.textContent = 'Verify the updated proposal.';
  });
  course.addEventListener('change', activities);
  form.addEventListener('submit', e => { e.preventDefault(); void verify(); });
  apply.addEventListener('click', async () => {
    const data = proposal();
    invalidate();
    const run = version;
    status.textContent = 'Rechecking the source before sync…';
    try {
      const result = await calendarApi('notice', data);
      if (run === version) {
        const item = result.events.find(e => e.activity === data.event);
        status.textContent = result.issue || (item?.date === data.date ? 'Verified date synced to Calendar.' : 'Notice recorded. Check the current resolved date in Calendar.');
      }
    } catch (error) { if (run === version) status.textContent = error.message; }
  });
  return { selectRow, reset() { invalidate(); selection = null; } };
}

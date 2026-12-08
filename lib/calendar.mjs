import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defaultCourses } from '../public/course-dates.mjs';
import { campusNotices } from '../public/campus-demo.mjs';
import { importNotice, resolveMemory, SCOPE_LABELS } from '../public/memory.mjs';
import { publishers } from '../public/fixtures.mjs';
import { officialTable } from './calendar-sources.mjs';
import { catalogEvidence, tableEvidence, verifyChange } from './calendar-verification.mjs';

export async function loadFeed(path) {
  const extra = path ? JSON.parse(readFileSync(path, 'utf8')) : {};
  const courses = [...defaultCourses, ...(extra.courses || [])];
  const activities = courses.flatMap(course => course.activities);
  if (new Set(courses.map(c => c.id)).size !== courses.length || new Set(activities.map(a => a.id)).size !== activities.length) {
    throw new Error('Course and activity IDs must be unique.');
  }
  const notices = (extra.notices || []).map((raw, index) => importNotice(raw, activities, publishers, index));
  const feed = { courses, activities, notices: [...campusNotices(), ...notices] };
  const table = await officialTable();
  for (const notice of feed.notices) {
    if (notice.id === 'UOA-2') {
      // Match the activity independently of the proposed dates. No neighboring row fallback.
      const papers = table.rows.map((_, i) => tableEvidence(table, i, feed)).filter(e => e.subject === 'Psychology Paper I');
      notice.proof = papers.length === 1 ? papers[0] : null;
    } else notice.proof = catalogEvidence(notice, courses);
  }
  return feed;
}

export function reviewedNotice(raw, profile, feed, proof) {
  const course = feed.courses.find(c => c.id === profile.course);
  if (!course?.activities.some(a => a.id === raw.event)) throw new Error('Choose an activity in your enrolled course.');
  const result = verifyChange(raw, profile, feed, proof);
  if (result.verdict !== 'supported') throw new Error(result.verdict + ' — ' + result.checks.filter(c => c.status !== 'supported').map(c => c.detail).join(' '));
  if (raw.scope !== proof.scope || raw.publisher !== proof.publisher || raw.issued !== proof.issued || raw.effective !== (proof.effective || proof.issued)) {
    throw new Error('The proposed audience, issuing office or notice dates differ from the source.');
  }
  const notice = importNotice({ ...raw, kind: 'date', body: 'Exam date: ' + raw.date },
    course.activities, publishers, 0);
  const key = JSON.stringify([notice.event, notice.publisher, notice.scope, notice.issued, notice.effective, notice.value]);
  notice.id = 'review-' + createHash('sha256').update(key).digest('hex');
  notice.proof = proof;
  return notice;
}

export function reviewedTableNotice(record, profile, feed, table) {
  const proof = tableEvidence(table, record.index, feed, record);
  if (!proof) throw new Error('insufficient — The source row does not identify a unique matching shift.');
  return reviewedNotice({ ...record, scope: proof.scope, issued: proof.issued, effective: proof.issued,
    publisher: proof.publisher, title: proof.title, sourceUrl: proof.sourceUrl }, profile, feed, proof);
}

export function coursePlan(profile, feed, today) {
  const course = feed.courses.find(c => c.id === profile.course);
  if (!course || !Object.hasOwn(SCOPE_LABELS, profile.scope)) return [];
  const notices = [...feed.notices, ...(profile.notices || [])].map((notice, order) => ({ ...notice, order }));
  return course.activities.map(activity => {
    const memory = resolveMemory({ event: activity, kind: 'date', scope: profile.scope, asOf: today }, notices, publishers);
    const evidence = memory.rows.find(row => memory.evidence.includes(row.id));
    const verification = evidence && verifyChange({ event: activity.id, date: memory.value, oldDate: evidence.proof?.oldDate }, profile, feed, evidence.proof);
    const ready = memory.outcome === 'answer' && evidence.tier >= 2 && verification.verdict === 'supported';
    const status = ready ? 'ready' : memory.outcome === 'answer' ? 'unverified' : memory.outcome;
    return { activity: activity.id, title: activity.name, kind: activity.kind, status, date: ready ? memory.value : null,
      oldDate: ready ? evidence.proof.oldDate || null : null, verification,
      source: ready ? [evidence.title, evidence.source, 'Published ' + evidence.issued,
        evidence.proof?.type === 'table' && `Verified against page ${evidence.proof.page}, row ${evidence.proof.row}`,
        evidence.proof?.cells?.shift?.text, evidence.sourceUrl].filter(Boolean).join('\n') : '' };
  });
}

const eventsUrl = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
export async function syncCourse(profile, feed, today, accessToken, fetcher = fetch) {
  for (const item of coursePlan(profile, feed, today)) {
    if (item.status !== 'ready') continue;
    const id = 'mm' + createHash('sha256').update(item.activity).digest('hex');
    const next = new Date(item.date + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    const body = { summary: item.title, description: item.source,
      start: { date: item.date }, end: { date: next.toISOString().slice(0, 10) },
      extendedProperties: { private: { memorymeshActivity: item.activity } } };
    const signature = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    if (profile.synced[id] === signature) continue;
    const headers = { Authorization: 'Bearer ' + await accessToken(), 'Content-Type': 'application/json' };
    const resource = eventsUrl + '/' + id;
    let current = await fetcher(resource, { headers });
    if (current.status === 404) {
      const created = await fetcher(eventsUrl, { method: 'POST', headers, body: JSON.stringify({ id, ...body }) });
      if (created.ok) { profile.synced[id] = signature; continue; }
      if (created.status !== 409) throw new Error('Google Calendar returned ' + created.status + ' while creating an event.');
      current = await fetcher(resource, { headers });
    }
    if (!current.ok) throw new Error('Google Calendar returned ' + current.status + ' while reading an event.');
    const existing = await current.json();
    if (existing.status === 'cancelled' || existing.extendedProperties?.private?.memorymeshActivity !== item.activity) {
      throw new Error('An existing calendar event could not be updated safely.');
    }
    if (item.oldDate && ![item.oldDate, item.date].includes(existing.start?.date)) {
      throw new Error('Calendar date differs from the highlighted old date. Review the existing event.');
    }
    // Patch only MemoryMesh fields. Preserve reminders, attendees and private metadata.
    const { extendedProperties, ...changes } = body;
    const updated = await fetcher(resource, { method: 'PATCH', headers: { ...headers, 'If-Match': existing.etag }, body: JSON.stringify(changes) });
    if (!updated.ok) throw new Error('Google Calendar returned ' + updated.status + ' while updating an event.');
    profile.synced[id] = signature;
  }
}

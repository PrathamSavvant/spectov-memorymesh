import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { courseNoticeDates, dateCandidates, defaultCourses } from '../public/course-dates.mjs';
import { publishers } from '../public/fixtures.mjs';
import { createCalendarApi } from '../lib/calendar-api.mjs';
import { openCalendarStore } from '../lib/calendar-store.mjs';
import { officialTable, keepSource } from '../lib/calendar-sources.mjs';
import { tableEvidence, verifyChange, passageEvidence } from '../lib/calendar-verification.mjs';
import { loadFeed, coursePlan, reviewedNotice, syncCourse } from '../lib/calendar.mjs';

const [psych, cs] = defaultCourses;
const [paper, form] = psych.activities;
const headers = 'Course: ' + psych.name + '\nIssued by: University of Allahabad\nPublished: 18 March 2025\n';
const pages = text => [{ page: 1, text }];
const freshProfile = course => ({ course: course.id, scope: 'all', notices: [], synced: {} });

test('source dates preserve roles, course, issue date and pages, and uncertain sources stay in review', () => {
  const text = headers + 'Psychology Paper I moved from 26 March 2025 to 6 May 2025.\nPsychology exam form is due by 2 May 2025.';
  const parse = (input, course = psych) => courseNoticeDates(pages(input), course, publishers);
  assert.deepEqual(parse(text).map(r => [r.event, r.date, r.issued]), [
    [paper.id, '2025-05-06', '2025-03-18'], [form.id, '2025-05-02', '2025-03-18']]);
  assert.deepEqual(parse(text, cs), []);
  const plain = 'University of Allahabad\nB.A. Part III Psychology 2024–25\nDated: 18 March 2025\nPsychology Paper I will be held on 6 May 2025.';
  assert.equal(parse(plain)[0].date, '2025-05-06');
  assert.deepEqual(parse(plain.replace('Dated:', 'Group B only\nDated:')), []);
  for (const line of ['Psychology Paper I students must submit forms by 6 May 2025.', 'Psychology Paper I may be held on 6 May 2025.',
    'Psychology Paper I for Group B is on 6 May 2025.', 'Psychology Paper I is on 6 May 2025 or 7 May 2025.',
    'Psychology Paper I results will be announced on 6 May 2025.', 'Review of Psychology Paper I will be held on 6 May 2025.',
    'Psychology Paper I is on 6 May 2025 for the evening cohort.', 'Group: B\nPsychology Paper I is on 6 May 2025.',
    'Exam form submission deadlines\nPsychology Paper I is on 6 May 2025.']) {
    assert.deepEqual(parse(headers + line), []);
  }
  assert.deepEqual(courseNoticeDates([{ page: 3, text, scanned: true }], psych, publishers), []);
  assert.deepEqual(parse(text.replace('University of Allahabad\nPublished', 'Student Group Chat\nPublished')), []);
  assert.deepEqual(dateCandidates([{ page: 9, text: 'Due: 06.05.2025. Invalid: 31.02.2025' }]).map(d => [d.page, d.date]), [[9, '2025-05-06']]);
});

function googleEvents() {
  const events = new Map(), writes = [];
  let fail = false;
  async function fetcher(url, { method = 'GET', body, headers }) {
    assert.match(url, /^https:\/\/www.googleapis.com\/calendar\/v3\/calendars\/primary\/events/);
    assert.equal(headers.Authorization, 'Bearer test-access');
    const id = url.split('/').at(-1);
    if (method === 'GET') return events.has(id) ? Response.json(events.get(id)) : new Response(null, { status: 404 });
    if (fail) { fail = false; return new Response(null, { status: 503 }); }
    const item = JSON.parse(body);
    if (method === 'POST') {
      if (events.has(item.id)) return new Response(null, { status: 409 });
      events.set(item.id, { ...item, etag: 'v1', reminders: { useDefault: true } });
    } else {
      assert.equal(method, 'PATCH');
      assert.equal(headers['If-Match'], events.get(id).etag);
      events.set(id, { ...events.get(id), ...item, etag: 'v2' });
    }
    writes.push(method);
    return Response.json(item);
  }
  return { events, writes, fetcher, failNext: () => { fail = true; } };
}

test('revisions patch one owned all-day event; duplicates and conflicts leave it alone', async () => {
  const feed = await loadFeed(), profile = freshProfile(psych), google = googleEvents();
  const run = day => syncCourse(profile, feed, day, async () => 'test-access', google.fetcher);
  await run('2025-02-14');
  assert.equal(google.events.size, 0);
  await run('2025-03-17');
  const [id] = google.events.keys();
  assert.equal(google.events.get(id).start.date, '2025-03-26');
  await run('2025-03-18');
  assert.equal(google.events.get(id).start.date, '2025-05-06');
  assert.equal(google.events.get(id).end.date, '2025-05-07');
  assert.deepEqual(google.events.get(id).reminders, { useDefault: true });
  const original = feed.notices[0];
  profile.notices.push(reviewedNotice({ ...original, date: original.value }, profile, feed, original.proof));
  await run('2025-03-19');
  const [other] = passageEvidence(pages(headers + 'Psychology Paper I will be held on 7 May 2025.'), profile, feed);
  profile.notices.push(reviewedNotice({ ...other, title: 'Alternative exam notice' }, profile, feed, other));
  assert.equal(coursePlan(profile, feed, '2025-03-19')[0].status, 'conflict');
  await run('2025-03-19');
  assert.deepEqual(google.writes, ['POST', 'PATCH']);
  assert.equal(google.events.size, 1);
});

test('course and section restrict candidates; failed writes can retry', async () => {
  const feed = await loadFeed(), profile = freshProfile(cs), google = googleEvents();
  const raw = { event: cs.activities[1].id, publisher: 'registrar', scope: 'b', title: 'Project due date',
    date: '2026-12-31', issued: '2026-12-01', effective: '2026-12-01' };
  assert.throws(() => reviewedNotice({ ...raw, event: paper.id }, profile, feed), /enrolled course/);
  const [proof] = passageEvidence(pages('Course: ' + cs.name + '\nPublisher: Academic Office\nPublished: 1 December 2026\nAudience: Group B\nProject submission is due by 31 December 2026.'), profile, feed);
  assert.throws(() => reviewedNotice(raw, profile, feed, proof), /audience/i);
  profile.scope = 'b';
  profile.notices.push(reviewedNotice(raw, profile, feed, proof));
  profile.scope = 'all';
  const run = () => syncCourse(profile, feed, '2026-12-07', async () => 'test-access', google.fetcher);
  await run();
  assert.equal(google.events.size, 0);
  profile.scope = 'b';
  google.failNext();
  await assert.rejects(run(), /503/);
  await run();
  assert.equal([...google.events.values()][0].end.date, '2027-01-01');
  assert.deepEqual(google.writes, ['POST']);
});

test('OAuth session, private enrollment, background sync, encrypted storage and disconnect', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'memorymesh-calendar-'));
  const store = openCalendarStore(dir);
  const google = googleEvents();
  let day = '2025-03-17', revoked = false;
  const origin = 'http://127.0.0.1:4173';
  const service = createCalendarApi({ port: 4173, env: { GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret' },
    store, fetcher: google.fetcher, today: () => day, oauthFactory: () => ({
      generateAuthUrl: ({ state, access_type }) => { assert.equal(access_type, 'offline'); return 'https://example.test/authorize?state=' + state; },
      getToken: async () => ({ tokens: { scope: 'openid email https://www.googleapis.com/auth/calendar.events.owned', id_token: 'fake', refresh_token: 'private-test-refresh' } }),
      verifyIdToken: async () => ({ getPayload: () => ({ sub: 'student-1', email: 'student@example.test' }) }),
      setCredentials: c => assert.equal(c.refresh_token, 'private-test-refresh'),
      getAccessToken: async () => ({ token: 'test-access' }), revokeToken: async () => { revoked = true; },
    }) });
  const server = createServer((req, res) => service.handle(req, res, new URL(req.url, origin)));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { service.close(); await new Promise(done => server.close(done)); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/calendar/';
  const post = (path, data, cookie, site = origin) => fetch(base + path, { method: 'POST', redirect: 'manual',
    headers: { Origin: site, Cookie: cookie || '', 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  assert.equal((await post('profile', {})).status, 401);
  assert.equal((await post('connect', {}, '', 'https://other.test')).status, 403);
  const auth = await post('connect', {});
  const state = new URL(auth.headers.get('Location')).searchParams.get('state');
  const cb = base + 'callback?code=fake&state=' + state;
  assert.equal((await fetch(cb, { redirect: 'manual' })).status, 400);
  const callback = await fetch(cb, { redirect: 'manual', headers: { Cookie: 'mm_oauth=' + state } });
  assert.equal(callback.status, 303);
  const cookie = callback.headers.getSetCookie().find(c => c.startsWith('mm_session=')).split(';')[0];
  assert.equal((await post('profile', { course: psych.id, scope: 'all' }, cookie)).status, 200);
  assert.deepEqual(google.writes, ['POST']);
  day = '2025-03-18'; await service.syncAll();
  assert.deepEqual(google.writes, ['POST', 'PATCH']);
  const excerpt = 'Psychology exam form is due by 2 May 2025.';
  const sourceText = headers + excerpt;
  const record = { event: form.id, date: '2025-05-02', publisher: 'allahabad-controller', scope: 'all',
    issued: day, effective: day, title: 'Form deadline', page: 1, excerpt };
  assert.equal((await post('notice', { course: psych.id, sourceText, notices: [record, { ...record, event: paper.id }] }, cookie)).status, 400);
  assert.equal(store.get('student-1').notices.length, 0);
  assert.equal((await post('notice', { course: psych.id, notices: [record], proof: record, verdict: 'supported' }, cookie)).status, 400);
  const proposal = { sourceId: 'allahabad-revision', index: 3, event: paper.id, oldDate: '2025-03-26', date: '2025-05-06', course: psych.id, studentScope: 'all' };
  assert.equal((await (await post('verify', proposal)).json()).verdict, 'supported');
  for (const change of [{ index: 4, oldDate: '2025-03-27', date: '2025-05-07' }, { oldDate: '2025-03-25' }, { date: '2025-05-07' }, { event: form.id }]) {
    const bad = { ...proposal, ...change, verdict: 'supported' };
    assert.equal((await (await post('verify', bad, cookie)).json()).verdict, 'contradicted');
    assert.equal((await post('notice', bad, cookie)).status, 400);
  }
  const groupOnly = testTable('Psychology Paper I', 'Group B');
  const groupProposal = { ...proposal, sourceId: keepSource({ table: groupOnly }), index: 0, studentScope: 'b' };
  assert.equal((await (await post('verify', groupProposal)).json()).verdict, 'supported');
  assert.equal((await (await post('verify', groupProposal, cookie)).json()).verdict, 'contradicted');
  assert.equal((await post('notice', groupProposal, cookie)).status, 400);
  assert.deepEqual(google.writes, ['POST', 'PATCH']);
  assert.equal(store.get('student-1').notices.length, 0);
  assert.equal((await post('notice', { course: psych.id, sourceText, notices: [record, record] }, cookie)).status, 200);
  assert.equal(store.get('student-1').notices.length, 1);
  assert.equal((await post('notice', proposal, cookie)).status, 200);
  assert.equal((await post('notice', proposal, cookie)).status, 200);
  assert.deepEqual(google.writes, ['POST', 'PATCH', 'POST']);
  assert.equal((await (await fetch(base + 'status')).json()).signedIn, false);
  assert.equal(readFileSync(join(dir, 'calendar.sqlite')).includes(Buffer.from('private-test-refresh')), false);
  assert.equal((await post('disconnect', {}, cookie)).status, 200);
  assert.ok(revoked);
  assert.equal(store.get('student-1'), null);
  assert.equal((await post('profile', { course: cs.id, scope: 'a' }, cookie)).status, 401);
});

function testTable(subject, scope) {
  const cell = text => ({ text, confidence: 95, box: { x: 0, y: 0, width: 40, height: 20 } });
  const headers = { paper: cell('Subject'), old: cell('Old Date'), revised: cell('Revised Date'), scope: cell('Section') };
  return { page: 2, headers, context: psych.noticeNames[0] + '\nUniversity of Allahabad\nDated: 18 March 2025',
    rows: [{ status: 'moved', cells: { paper: cell(subject), old: cell('26.03.2025'), revised: cell('06.05.2025'), scope: cell(scope) } }] };
}

test('source role, cohort, both date cells and readability independently gate a revision', async () => {
  const feed = await loadFeed(), alice = { ...freshProfile(psych), scope: 'a' };
  const change = { event: paper.id, oldDate: '2025-03-26', date: '2025-05-06' };
  const verify = (table, index = 0, profile = alice, proposal = change) => verifyChange(proposal, profile, feed, tableEvidence(table, index, feed));
  assert.equal(verify(await officialTable(), 3).verdict, 'supported');
  const local = testTable('Psychology Paper I', 'A');
  assert.equal(verify(local).verdict, 'supported');
  assert.equal(verify(local, 0, freshProfile(cs)).verdict, 'contradicted');
  assert.equal(verify(testTable('Psychology Paper I', 'B')).verdict, 'contradicted');
  assert.equal(verify(testTable('Psychology Paper I', 'Group A and B')).verdict, 'insufficient');
  assert.equal(verify(testTable('Psychology Paper I', 'C')).verdict, 'insufficient');
  const deadline = testTable('Psychology exam form', 'A');
  assert.equal(verify(deadline).verdict, 'contradicted');
  assert.equal(verify(deadline, 0, alice, { ...change, event: form.id }).verdict, 'supported');
  local.context += '\nExam form submission deadlines';
  assert.equal(verify(local).checks.find(c => c.name === 'Activity type').status, 'contradicted');
  local.context = '';
  assert.equal(verify(local).verdict, 'insufficient');
  local.rows[0].status = 'review';
  assert.equal(verify(local).checks.find(c => c.name === 'Source').status, 'insufficient');
});

test('background sync holds a legacy claim with no evidence and a revision with an unexpected live date', async () => {
  const feed = await loadFeed(), profile = freshProfile(psych), google = googleEvents();
  const run = day => syncCourse(profile, feed, day, async () => 'test-access', google.fetcher);
  await run('2025-03-17');
  const [existing] = google.events.values();
  existing.start.date = '2025-03-27';
  await assert.rejects(run('2025-03-18'), /highlighted old date/);
  profile.notices.push({ ...feed.notices[0], proof: undefined, id: 'legacy', issued: '2025-03-19', effective: '2025-03-19', value: '2025-05-12' });
  assert.equal(coursePlan(profile, feed, '2025-03-19')[0].status, 'unverified');
  await run('2025-03-19');
  assert.equal(existing.start.date, '2025-03-27');
  assert.deepEqual(google.writes, ['POST']);
});

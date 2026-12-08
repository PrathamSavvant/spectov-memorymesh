import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { OAuth2Client } from 'google-auth-library';
import { json, readBody } from './http.mjs';
import { coursePlan, loadFeed, reviewedNotice, syncCourse } from './calendar.mjs';
import { openCalendarStore } from './calendar-store.mjs';
import { SCOPE_LABELS } from '../public/memory.mjs';
import { getSource } from './calendar-sources.mjs';
import { passageEvidence, tableEvidence, verifyChange } from './calendar-verification.mjs';

const calendarScope = 'https://www.googleapis.com/auth/calendar.events.owned';
const nonce = () => randomBytes(32).toString('base64url');
const campusDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function createCalendarApi({ port, env = process.env, oauthFactory, store, fetcher = fetch, today = campusDay }) {
  const origin = new URL(env.MEMORYMESH_ORIGIN || 'http://127.0.0.1:' + port).origin;
  const configured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const oauth = oauthFactory || (() => new OAuth2Client(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, origin + '/api/calendar/callback'));
  const profiles = store || (configured && openCalendarStore(resolve(env.MEMORYMESH_DATA_DIR || '.memorymesh-data')));
  const sessions = new Map(), pending = new Map(), jobs = new Map();
  const feed = () => loadFeed(env.MEMORYMESH_COURSE_FEED);
  const cookie = (name, value, seconds) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${origin.startsWith('https:') ? '; Secure' : ''}`;
  const redirect = (res, location, cookies) => { res.writeHead(303, { Location: location, 'Set-Cookie': cookies, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); res.end(); };
  function enqueue(id, action) {
    const previous = jobs.get(id) || Promise.resolve();
    const next = previous.catch(() => {}).then(action);
    jobs.set(id, next);
    next.finally(() => { if (jobs.get(id) === next) jobs.delete(id); }).catch(() => {});
    return next;
  }
  async function synchronize(id, profile) {
    if (!profile?.course) return;
    const before = JSON.stringify([profile.synced, profile.issue]);
    const client = oauth();
    client.setCredentials({ refresh_token: profile.refresh });
    try {
      await syncCourse(profile, await feed(), today(), async () => {
        const { token } = await client.getAccessToken();
        if (!token) throw new Error('Reconnect Google Calendar.');
        return token;
      }, fetcher);
      profile.issue = '';
    } catch (error) {
      profile.issue = /^(?:Google Calendar returned|Calendar date differs)/.test(error.message) ? error.message : 'Sync paused. Check connectivity and reconnect Google if access has expired.';
    }
    if (before !== JSON.stringify([profile.synced, profile.issue])) profiles.put(id, profile);
  }
  async function syncAll() {
    for (const map of [sessions, pending]) for (const [key, entry] of map) if (entry.expires <= Date.now()) map.delete(key);
    if (!configured) return;
    for (const id of profiles.ids()) {
      if (!jobs.has(id)) await enqueue(id, () => synchronize(id, profiles.get(id)));
    }
  }
  const timer = setInterval(() => { syncAll().catch(error => console.error('Calendar sync cycle failed:', error.name)); }, 60_000);
  timer.unref();

  async function status(profile) {
    const data = await feed();
    return { configured, courses: data.courses, signedIn: Boolean(profile),
      email: profile?.email, course: profile?.course, scope: profile?.scope, issue: profile?.issue,
      events: profile?.course ? coursePlan(profile, data, today()) : [] };
  }
  async function handle(req, res, url) {
    const cookies = Object.fromEntries((req.headers.cookie || '').split(/; */).map(s => s.split('=')));
    const session = sessions.get(cookies.mm_session);
    const id = session?.expires > Date.now() ? session.id : null;
    const path = url.pathname.slice('/api/calendar/'.length);
    if (req.method === 'GET' && path === 'status') return json(res, 200, await status(id && profiles.get(id)));
    if (req.method === 'GET' && path === 'preview') {
      const profile = { notices: [], ...(id && profiles.get(id)), course: url.searchParams.get('course'), scope: url.searchParams.get('scope') };
      return json(res, 200, { events: coursePlan(profile, await feed(), today()) });
    }
    if (req.method === 'POST' && path === 'verify') {
      const raw = JSON.parse((await readBody(req, 16000)).toString());
      const profile = id ? profiles.get(id) : { course: raw.course, scope: raw.studentScope };
      const data = await feed();
      const { table } = await getSource(raw.sourceId);
      if (!table || !profile || !Object.hasOwn(SCOPE_LABELS, profile.scope)) throw new Error('Choose a student course and section, and read a timetable.');
      const proof = tableEvidence(table, raw.index, data);
      return json(res, 200, verifyChange(raw, profile, data, proof));
    }
    if (!configured) return json(res, 503, { error: 'Google Calendar needs a Google OAuth web client configured on this server.' });
    if (req.method === 'POST' && req.headers.origin !== origin) return json(res, 403, { error: 'Open Calendar from the configured MemoryMesh address.' });
    if (req.method === 'POST' && path === 'connect') {
      const state = nonce();
      pending.set(state, { expires: Date.now() + 600_000 });
      const location = oauth().generateAuthUrl({ access_type: 'offline', prompt: 'consent select_account',
        scope: ['openid', 'email', calendarScope], state });
      return redirect(res, location, cookie('mm_oauth', state, 600));
    }
    if (req.method === 'GET' && path === 'callback') {
      const state = url.searchParams.get('state');
      const entry = pending.get(state);
      if (!entry || entry.expires <= Date.now() || cookies.mm_oauth !== state) return json(res, 400, { error: 'Sign-in expired. Return to Calendar and reconnect.' });
      pending.delete(state);
      if (url.searchParams.has('error')) return redirect(res, '/?calendar=declined', cookie('mm_oauth', '', 0));
      const client = oauth();
      const { tokens } = await client.getToken(url.searchParams.get('code'));
      if (!tokens.id_token || !tokens.scope?.split(' ').includes(calendarScope)) return json(res, 403, { error: 'Google sign-in and Calendar permission are required.' });
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: env.GOOGLE_CLIENT_ID });
      const { sub, email } = ticket.getPayload();
      await enqueue(sub, () => {
        const profile = profiles.get(sub) || { course: '', scope: 'all', synced: {}, notices: [] };
        profile.refresh = tokens.refresh_token || profile.refresh;
        if (!profile.refresh) throw new Error('Reconnect Google to allow background sync.');
        profile.email = email;
        profiles.put(sub, profile);
      });
      if (cookies.mm_session) sessions.delete(cookies.mm_session);
      const token = nonce();
      sessions.set(token, { id: sub, expires: Date.now() + 30 * 86400_000 });
      return redirect(res, '/?view=calendar', [cookie('mm_oauth', '', 0), cookie('mm_session', token, 30 * 86400)]);
    }
    if (!id) return json(res, 401, { error: 'Connect your Google account first.' });
    if (req.method !== 'POST' || !['profile', 'notice', 'disconnect'].includes(path)) return json(res, 404, { error: 'Unknown calendar action.' });
    const raw = JSON.parse((await readBody(req, 128000)).toString() || '{}');
    await enqueue(id, async () => {
      const profile = profiles.get(id);
      if (!profile) return json(res, 401, { error: 'Reconnect Google Calendar.' });
      if (path === 'disconnect') {
        // Stop local sync even if Google is temporarily unavailable.
        profiles.remove(id);
        for (const [key, value] of sessions) if (value.id === id) sessions.delete(key);
        try { await oauth().revokeToken(profile.refresh); } catch {}
        res.setHeader('Set-Cookie', cookie('mm_session', '', 0));
        return json(res, 200, await status(null));
      }
      const data = await feed();
      if (path === 'profile') {
        if (!data.courses.some(c => c.id === raw.course) || !Object.hasOwn(SCOPE_LABELS, raw.scope)) throw new Error('Select a valid course and section.');
        profile.course = raw.course; profile.scope = raw.scope;
      } else {
        if (raw.course !== profile.course) throw new Error('The course changed. Refresh and review the date again.');
        const records = raw.notices ?? [raw];
        if (!Array.isArray(records) || !records.length || records.length > 200) throw new Error('Review up to 200 dates at a time.');
        const source = raw.sourceId ? await getSource(raw.sourceId) : null;
        const pages = source?.pages || (!source && typeof raw.sourceText === 'string' ? [{ page: 1, text: raw.sourceText }] : []);
        const passages = passageEvidence(pages, profile, data);
        const notices = records.map(record => {
          if (raw.archive) {
            const archived = data.notices.find(n => ['event', 'publisher', 'scope', 'issued', 'effective', 'body', 'title', 'sourceUrl'].every(k => n[k] === record[k]) && n.value === record.date);
            if (!archived?.proof) throw new Error('Calendar needs the source. Open the original notice in Summaries or read its revision table in Timetables.');
            return reviewedNotice({ ...archived, date: record.date, oldDate: archived.proof.oldDate }, profile, data, archived.proof);
          }
          if (source?.table) {
            const proof = tableEvidence(source.table, record.index, data);
            return reviewedNotice({ ...record, scope: proof.scope, issued: proof.issued, effective: proof.issued,
              publisher: proof.publisher, title: proof.title, sourceUrl: proof.sourceUrl }, profile, data, proof);
          }
          const proof = passages.find(p => p.page === record.page && p.excerpt === record.excerpt);
          return reviewedNotice({ ...record, oldDate: record.oldDate ?? proof?.oldDate }, profile, data, proof);
        });
        for (const notice of notices) {
          const index = profile.notices.findIndex(row => row.id === notice.id);
          if (index < 0) profile.notices.push(notice);
          else profile.notices[index] = notice;
        }
      }
      profiles.put(id, profile);
      await synchronize(id, profile);
      return json(res, 200, await status(profile));
    });
  }
  return { handle: async (req, res, url) => {
    try { await handle(req, res, url); }
    catch (error) {
      const message = url.pathname.endsWith('/callback') ? 'Google sign-in failed. Return to Calendar and reconnect.' : error.message;
      if (!res.headersSent) json(res, 400, { error: message });
    }
  }, syncAll, close: () => clearInterval(timer) };
}

import { classifyIntent, explainValue, extractClaim, lexicalRanking, normalized } from './nlp.mjs';
import { describeRevision, resolveQuestionEvent } from './course-questions.mjs';
import { isDate, resolveQuestionDate } from './dates.mjs';
export { isDate } from './dates.mjs';

export const KIND_LABELS = { time: 'Start time', date: 'Scheduled date', venue: 'Venue', status: 'Status' };
export const SCOPE_LABELS = { all: 'Whole campus', a: 'Group A', b: 'Group B' };

export function importNotice(raw, events, publishers, index) {
  const event = events.find(({ id }) => id === raw.event);
  const publisher = publishers.find(({ id }) => id === raw.publisher);
  const title = String(raw.title ?? '').trim();
  const body = String(raw.body ?? '').trim();
  const sourceExcerpt = String(raw.sourceExcerpt ?? '').trim();
  const sourceInput = String(raw.sourceUrl ?? '').trim();
  if (!event || !publisher || !Object.hasOwn(KIND_LABELS, raw.kind) || !Object.hasOwn(SCOPE_LABELS, raw.scope)) {
    throw new Error('Choose an event, publisher, field and audience.');
  }
  if (event.cohort && raw.scope !== 'all') throw new Error(`Use the audience in the notice for ${event.cohort}.`);
  if (!title || title.length > 90 || !body || body.length > 700) throw new Error('Enter a headline and a notice of up to 700 characters.');
  if (!isDate(raw.issued) || !isDate(raw.effective)) throw new Error('Enter valid publication and effective dates.');
  const sourceUrl = URL.canParse(sourceInput) ? new URL(sourceInput) : null;
  if (sourceInput && (!sourceUrl || sourceUrl.protocol !== 'https:' || sourceUrl.username || sourceUrl.password || sourceInput.length > 600)) {
    throw new Error('Enter a public HTTPS source URL.');
  }
  if (sourceExcerpt && (!sourceUrl || sourceExcerpt.length > 300)) throw new Error('Provide a source URL and an excerpt of up to 300 characters.');
  const value = extractClaim(raw.kind, body);
  if (raw.kind === 'date' && value === null) throw new Error('Include one line in the format “Exam date: YYYY-MM-DD”.');
  if (value === null) throw new Error(`Could not extract one ${KIND_LABELS[raw.kind].toLowerCase()}. Use a single value or an explicit “from … to …” update.`);
  return {
    id: `N${String(index + 1).padStart(3, '0')}`, order: index, event: event.id, publisher: publisher.id,
    kind: raw.kind, scope: raw.scope, title, body, issued: raw.issued, effective: raw.effective, value,
    ...(sourceUrl && { sourceUrl: sourceUrl.href }), ...(sourceExcerpt && { sourceExcerpt }),
  };
}

function readQuestion(question, asOf, scope, events, course, selection) {
  const cutoff = resolveQuestionDate(question, asOf);
  if (cutoff.error) return cutoff;
  const mentioned = [...String(question).matchAll(/\bgroup\s+([ab])\b/gi)].map((match) => match[1].toLowerCase());
  if (new Set(mentioned).size > 1) return { error: 'Ask about one group at a time.' };
  const audience = mentioned[0] ?? scope;
  if (!Object.hasOwn(SCOPE_LABELS, audience)) return { error: 'Choose a valid audience.' };
  const match = resolveQuestionEvent(question, events, course, selection);
  if (match.error) return match;
  const { event } = match;
  if (event.cohort && audience !== 'all') return { error: `The source applies to ${event.cohort}. Set Audience to Whole campus to use the notice’s stated cohort.` };
  const names = [event.name, ...event.aliases].map(normalized).sort((a, b) => b.length - a.length);
  let intentText = ` ${normalized(question)} `;
  for (const name of names) intentText = intentText.replaceAll(` ${name} `, ' ');
  const explainChange = /\b(?:why|how come|what changed)\b/i.test(question) && /\b(?:change[ds]?|mov(?:e|ed)|reschedul(?:e|ed)|postpon(?:e|ed)|shift(?:ed)?)\b/i.test(question);
  const scheduling = /\b(?:exam|paper|deadline|submission|date)\b/i.test(question) || course?.activities.some(a => (a.noticeEvent || a.id) === event.id);
  const wantsDate = scheduling && (explainChange || /\bwhen\b/i.test(question)) && !/\b(?:room|venue|time|hour|starts?|begins?|cancelled|canceled)\b/i.test(question);
  const kind = wantsDate ? 'date' : classifyIntent(intentText);
  if (!kind) return { error: 'Ask about a date, a start time, a venue or whether the event is going ahead.' };
  return { event, kind, explainChange, asOf: cutoff.date, scope: audience, dateMode: cutoff.mode, relativeWord: cutoff.relativeWord, reference: asOf };
}

const byVersion = (a, b) => a.effective.localeCompare(b.effective) || a.issued.localeCompare(b.issued);
const stableVersionOrder = (a, b) => byVersion(a, b) || a.order - b.order || a.id.localeCompare(b.id);

export function resolveMemory(query, notices, publishers) {
  const byPublisher = new Map(publishers.map((publisher) => [publisher.id, publisher]));
  const relevant = notices.filter((notice) => notice.event === query.event.id && notice.kind === query.kind);
  const rows = new Map(relevant.map((notice) => [notice.id, {
    ...notice, source: byPublisher.get(notice.publisher).name, tier: byPublisher.get(notice.publisher).tier, state: 'candidate',
  }]));
  const edges = [];
  const addEdge = (from, type, to) => edges.push({ from: from.id, type, to: to.id });
  const groups = new Map();
  for (const row of [...rows.values()].sort(stableVersionOrder)) {
    if (row.issued > query.asOf || row.effective > query.asOf) {
      row.state = 'future';
    } else if (row.scope !== 'all' && row.scope !== query.scope) {
      row.state = 'other audience';
    } else {
      const key = `${row.publisher}/${row.scope}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
  }

  for (const versions of groups.values()) {
    const canonical = new Map();
    const distinct = [];
    for (const version of versions) {
      const key = `${version.effective}/${version.issued}/${normalized(version.value)}`;
      const original = canonical.get(key);
      if (original) {
        version.state = 'duplicate';
        addEdge(version, 'duplicates', original);
      } else {
        canonical.set(key, version);
        distinct.push(version);
      }
    }
    // Preserve equal-version disagreements. Only a strictly later version from
    // the same publisher and audience can close a prior validity interval.
    for (const earlier of distinct) {
      const successor = distinct.find((later) => byVersion(later, earlier) > 0);
      if (successor) {
        earlier.state = 'superseded';
        earlier.validUntil = successor.effective > successor.issued ? successor.effective : successor.issued;
        addEdge(successor, 'supersedes', earlier);
      }
    }
  }

  const candidates = [...rows.values()].filter((row) => row.state === 'candidate');
  const lead = [...candidates].sort((a, b) => b.tier - a.tier || Number(b.scope === query.scope) - Number(a.scope === query.scope))[0];
  const top = candidates.filter((row) => row.tier === lead?.tier && row.scope === lead.scope).sort(stableVersionOrder);
  const values = [...new Set(top.map((row) => row.value))];
  const conflict = values.length > 1;
  const value = values.length === 1 ? values[0] : null;
  for (const row of candidates) {
    if (top.includes(row)) {
      row.state = conflict ? 'conflicting' : 'current';
    } else if (row.value === value) {
      row.state = 'corroborating';
      addEdge(row, 'agrees with', top[0]);
    } else if (row.tier === lead.tier && row.scope !== lead.scope) {
      row.state = 'broader audience';
      addEdge(top[0], 'refines', row);
    } else {
      row.state = 'lower authority';
      addEdge(row, 'challenges', top[0]);
    }
  }
  if (conflict) {
    for (let i = 0; i < top.length; i += 1) {
      for (const rival of top.slice(i + 1)) if (top[i].value !== rival.value) addEdge(top[i], 'conflicts with', rival);
    }
  }

  const outcome = conflict ? 'conflict' : value !== null ? 'answer' : 'unknown';
  const confidence = outcome !== 'answer' ? 'Unresolved' : lead.tier >= 3 ? 'High' : lead.tier === 2 ? 'Moderate' : 'Low';
  const reason = outcome === 'conflict' ? 'Eligible sources with equal authority disagree.'
    : outcome === 'unknown' ? 'No notice was both published and effective for this audience by the selected date.'
      : lead.scope !== 'all' ? 'A notice for this audience takes precedence within its authority level.'
        : lead.tier === 1 ? 'This answer is supported only by an unverified source.'
          : 'The answer follows the highest-authority eligible notice.';

  return { outcome, value, values, confidence, reason, evidence: top.map(({ id }) => id),
    rows: [...rows.values()].sort((a, b) => -stableVersionOrder(a, b)), edges };
}

function baselines(query, question, notices) {
  const records = notices.filter((row) => row.event === query.event.id && row.kind === query.kind
    && (row.scope === query.scope || row.scope === 'all') && row.issued <= query.asOf && row.effective <= query.asOf);
  const order = [...records].sort((a, b) => b.order - a.order);
  const lexical = lexicalRanking(question, order.map((row) => `${row.title} ${row.body}`))[0];
  const latest = [...records].sort((a, b) => b.issued.localeCompare(a.issued) || -byVersion(a, b) || b.order - a.order)[0];
  return { lexical: order[lexical?.index] ?? null, latest: latest ?? null };
}

export function examine({ question, asOf, scope, course, selection }, notices, events, publishers) {
  const query = readQuestion(question, asOf, scope, events, course, selection);
  if (query.error) return query;
  const memory = resolveMemory(query, notices, publishers);
  return { query, memory, revision: describeRevision(query, memory), baselines: baselines(query, question, notices),
    answer: memory.value === null ? null : explainValue(query.kind, memory.value) };
}

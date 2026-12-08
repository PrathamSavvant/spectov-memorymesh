import { matchingEvents, normalized } from './nlp.mjs';

const contains = (text, phrase) => (' ' + text + ' ').includes(' ' + normalized(phrase) + ' ');

export function resolveQuestionEvent(question, events, course, selection) {
  const text = normalized(question);
  const activities = course?.activities || [];
  const candidates = [...events];
  for (const activity of activities) {
    if (!candidates.some(e => e.id === (activity.noticeEvent || activity.id))) candidates.push({ ...activity, aliases: activity.tableNames || [] });
  }
  const enrolled = candidates.filter(e => (e.courseId && e.courseId === course?.id) ||
    activities.some(a => (a.noticeEvent || a.id) === e.id));
  const personal = /\bmy\b/.test(text);
  const eligible = e => !course || enrolled.includes(e) || (!personal && !e.courseId);
  const exact = matchingEvents(text, candidates);
  const numbers = [...text.matchAll(/\bpaper\s+(\w+)/g)].map(m => m[1]);
  if (/\bpaper\s+\w+\s+(?:and|or)\s+(?:paper\s+)?(?:[ivx]+|\d+)\b/.test(text)) return { error: 'Ask about one paper at a time.' };

  let matches = exact.filter(eligible);
  if (exact.length && !matches.length) return { error: 'That activity is outside the selected course.' };
  if (!exact.length && course) {
    const exams = enrolled.filter(e => e.activityKind === 'exam' || activities.some(a => (a.noticeEvent || a.id) === e.id && a.kind === 'exam'));
    const subjects = exams.filter(e => e.subjectNames?.some(s => contains(text, s)));
    if (numbers.length && (subjects.length || /(?:^|\b(?:is|was|did|my|for|of|the) )paper \w+\b/.test(text))) {
      matches = (subjects.length ? subjects : exams).filter(e => [e.name, ...(e.aliases || [])].some(n => contains(normalized(n), 'paper ' + numbers[0])));
    } else if (!/\b(form|fee|deadline|submission|result)\b/.test(text)) {
      if (subjects.length) matches = subjects;
      else if (/\bmy (?:exam|paper)\b/.test(text) && !/\b(?:exam|paper) (?:in|for|on) [a-z]+\b/.test(text)) matches = exams;
    }
  }
  if (matches.length > 1) {
    const selected = matches.find(e => e.id === selection);
    return selected ? { event: selected } : { error: 'Which activity do you mean?', choices: matches };
  }
  if (!matches.length) return { error: 'Name the paper or choose its course and term.' };
  return { event: matches[0] };
}

export function describeRevision(query, memory) {
  if (!query.explainChange || memory.outcome !== 'answer') return null;
  const current = memory.rows.find(row => memory.evidence.includes(row.id));
  const previousIds = memory.edges.filter(edge => edge.from === current.id && edge.type === 'supersedes').map(edge => edge.to);
  const previousValues = [...new Set(memory.rows.filter(row => previousIds.includes(row.id)).map(row => row.value))];
  const previous = current.revision?.oldDate || (previousValues.length === 1 ? previousValues[0] : null);
  if (!previous || previous === current.value) return { message: 'The eligible notices establish this value. They do not establish an earlier, different value.' };
  return { previous, current, reason: current.revision?.reason || 'The available evidence records the change without giving a reason.' };
}

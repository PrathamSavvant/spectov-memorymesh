import { courseNoticeDates, dateCandidates, defaultCourses } from '../public/course-dates.mjs';
import { publishers } from '../public/fixtures.mjs';
import { normalized, tokens } from '../public/nlp.mjs';
import { revisedCampusNotice } from '../public/campus-demo.mjs';
import { readDate } from './timetable.mjs';

// A small supervised multinomial Naive Bayes model for the role of an activity.
// The model never decides the identity of a course, a section, or a date by similarity.
const examples = {
  exam: ['written examination paper will be held', 'psychology paper final exam',
    'practical examination systems lab assessment', 'semester test rescheduled to a new date',
    'sit the exam paper on the revised timetable', 'fieldwork assessment oral viva examination'],
  deadline: ['exam form submission deadline', 'submit registration application form by',
    'last date for fee payment', 'project submission is due', 'essay coursework due date',
    'application closes registration deadline admit card download'],
  other: ['publication of exam results marks', 'answer key and results announced',
    'seminar room booking reservation', 'paper review meeting orientation', 'tentative proposal pending approval'],
};
const models = Object.entries(examples).map(([label, phrases]) => {
  const counts = new Map(), words = phrases.flatMap(tokens);
  for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  return { label, counts, size: words.length };
});
const vocabulary = new Set(models.flatMap(m => [...m.counts.keys()]));
function activityRole(text) {
  const words = tokens(text).filter(t => vocabulary.has(t));
  const scores = models.map(m => ({ label: m.label, score: words.reduce((sum, w) =>
    sum + Math.log(((m.counts.get(w) || 0) + 1) / (m.size + vocabulary.size)), 0) })).sort((a,b) => b.score-a.score);
  return scores[0].score - scores[1].score >= .45 ? scores[0].label : 'uncertain';
}

const deadlineTerms = /\b(forms?|deadlines?|submi(?:t|ssions?)|registrations?|fees?|applications?|due|last date|payments?|enrolment)\b/i;
const otherTerms = /\b(results?|answer key|booking|marks|tentative|cancell?ed|withdrawn|except|excluding|pending|not)\b/i;
const matches = (text, name) => (' ' + normalized(text) + ' ').includes(' ' + normalized(name) + ' ');

function sourceScope(text, explicitScope) {
  // Reject compound/unknown designations instead of taking the first letter.
  if (/\b(?:subgroups?|divisions?)\b/i.test(text)) return null;
  text = text.replace(/^\s*Audience\s*:\s*(?:Group\s+)?([a-z])\s*$/gim, 'Group $1');
  if (/^\s*Audience\s*:\s*(?!(?:whole course|all(?: students)?)[ \t]*$).+$/im.test(text)) return null;
  if (/\b(?:group|section|batch)s?\s*[: -]?\s*[a-z]\s*(?:\/|&|,|and|or|only except)\s*(?:group\s+)?[a-z]\b/i.test(text)) return null;
  const qualifiers = [...text.matchAll(/\b(?:group|section|batch)s?\s*[: -]?\s*([\w-]+)/gi)];
  const values = new Set(qualifiers.map(m => m[1].toLowerCase()));
  if (explicitScope && explicitScope !== 'all') values.add(explicitScope);
  if (values.size > 1) return null;
  if (values.size) {
    const [value] = values;
    return ['a','b'].includes(value) ? value : null;
  }
  return explicitScope || null;
}

function shiftCourse(cells, context, courses, publisher) {
  const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
  const terms = [...context.matchAll(/\b([1-8])(?:st|nd|rd|th)\s+sem(?:ester)?\b/gi)];
  const sessions = [...context.matchAll(/\bexam(?:ination)?\s+([a-z]{3,9})[ -]+(20\d{2})\b/gi)];
  if (terms.length !== 1 || sessions.length !== 1) return null;
  const semester = roman[Number(terms[0][1]) - 1];
  if (cells.semester.text.toUpperCase().replace(/[1|]/g, 'I') !== semester) return null;
  const months = 'January February March April May June July August September October November December'.split(' ');
  const [, token, year] = sessions[0];
  const month = months.find(m => [m, m.slice(0, 3)].some(name => name.toLowerCase() === token.toLowerCase()));
  if (!month) return null;
  const canonical = name => normalized(name.replace(/([a-z])-(?=[a-z])/gi, '$1'));
  const term = canonical([cells.program.text, cells.discipline.text, 'Semester', semester, month, year].join(' '));
  const matched = courses.filter(c => (!c.publisher || c.publisher === publisher) &&
    [c.name, ...(c.noticeNames || [])].some(name => canonical(name) === term));
  return matched.length === 1 ? matched[0].id : null;
}

export function tableEvidence(source, index, feed, selection = {}) {
  const physical = source.rows[index];
  if (!physical || !Number.isInteger(index)) throw new Error('Select a source row and verify again.');
  let row = physical;
  if (physical.shifts) {
    if (selection.shiftIndex !== undefined) {
      row = Number.isInteger(selection.shiftIndex) && physical.shifts[selection.shiftIndex];
    } else {
      const activity = feed.courses.flatMap(c => c.activities).find(a => a.id === selection.event);
      const shifts = activity && physical.shifts.filter(s => [activity.name, ...(activity.tableNames || [])]
        .some(name => normalized(name) === normalized(s.cells.paper.text)));
      row = shifts?.length === 1 && shifts[0];
    }
    if (!row) return null;
  }
  const { cells } = row;
  const headers = row.headers || source.headers;
  const official = source.official;
  const pub = source.publication;
  const context = source.context || '';
  const courseContext = source.courseContext || context;
  const courseText = cells.courseTerm?.text || courseContext;
  const namedCourses = feed.courses.filter(c => [c.name, ...(c.noticeNames || [])].some(n => matches(courseText, n)));
  const contextCourses = feed.courses.filter(c => [c.name, ...(c.noticeNames || [])].some(n => matches(courseContext, n)));
  const offices = publishers.filter(p => p.tier >= 2 && matches(context, p.name));
  const publisher = official ? revisedCampusNotice.publisher : pub?.publisher || (offices.length === 1 ? offices[0].id : null);
  const datedLines = context.split(/\n/).filter(line => /^\s*(?:dated|published|date|issued on)\s*:/i.test(line));
  const issuedDates = dateCandidates([{ page: source.page, text: datedLines.join('\n') }]);
  const groupCell = cells.scope?.text?.trim() || '';
  const whole = /\b(?:whole course|all (?:groups|sections|students))\b/i;
  const cellGroup = /^(?:(?:group|section|batch)\s*[: -]?\s*)?([ab])$/i.exec(groupCell);
  const cellAll = /^(?:all|whole course|all (?:groups|sections|students))$/i.test(groupCell);
  const scopeHint = cellGroup?.[1].toLowerCase() || (cellAll || official || whole.test(context) ? 'all' : pub?.scope);
  const scope = cells.scope && !cellGroup && !cellAll ? null :
    sourceScope(context.replace(/\ball (?:groups|sections)\b/gi, '') + '\n' + cells.paper.text, scopeHint);
  const paper = cells.paper.text;
  const psy = official && /B\.A\.\s*Part[-\s]*III\s*\(\s*PSY\s*\/[^)]*?[-–]\s*([I1]{1,3})\s*\)/i.exec(paper);
  const subject = psy ? 'Psychology Paper ' + psy[1].toUpperCase().replaceAll('1','I') : paper;
  const course = physical.shifts ? shiftCourse(cells, courseContext, feed.courses, publisher) :
    official ? (psy ? defaultCourses[0].id : null) : namedCourses.length === 1 &&
    contextCourses.every(c => c.id === namedCourses[0].id) ? namedCourses[0].id : null;
  const header = headers.revised.text;
  const examSchedule = Boolean(physical.shifts && /\brevised exam(?:ination)? schedule\b/i.test(context));
  const roleText = [subject, cells.activityKind?.text, header, official ? 'exam' : ''].filter(Boolean).join(' ');
  const contextualRole = context.split(/\n/).filter(l => deadlineTerms.test(l) || otherTerms.test(l)).join(' ');
  return { type: 'table', page: pub?.page || source.page, row: index + 1, cells, headers, course, scope, subject, examSchedule,
    roleText: roleText + ' ' + contextualRole, oldDate: readDate(cells.old.text, !!physical.shifts), date: readDate(cells.revised.text, !!physical.shifts),
    readable: row.status === 'moved' && !source.unclassifiedColumn && Object.values(headers).every(c => c.confidence >= 50),
    publisher, issued: official ? revisedCampusNotice.issued : pub?.issued || (issuedDates.length === 1 ? issuedDates[0].date : null),
    title: official ? revisedCampusNotice.title : pub?.title || 'Uploaded revision timetable', sourceUrl: official ? revisedCampusNotice.sourceUrl : pub?.sourceUrl || '' };
}

export function passageEvidence(pages, profile, feed) {
  const course = feed.courses.find(c => c.id === profile.course);
  return courseNoticeDates(pages, course, publishers, feed.courses).map(record => ({
    type: 'passage', ...record, course: course.id, subject: course.activities.find(a => a.id === record.event).name,
    roleText: record.excerpt, readable: true,
  }));
}

// College-managed feed metadata identifies the term and issuing office. Check its
// actual title/body for the activity and any narrower audience before using it.
export function catalogEvidence(notice, courses) {
  const course = courses.find(c => c.activities.some(a => a.id === notice.event));
  const text = notice.title + ' ' + notice.body.replace(/^Exam date:.*$/gim, '');
  const named = course?.activities.filter(a => matches(text, a.name)) || [];
  return { type: 'catalog', course: course?.id, scope: sourceScope(text, notice.scope),
    subject: named.length === 1 ? named[0].name : '', roleText: text, date: notice.value,
    readable: true, issued: notice.issued, effective: notice.effective, publisher: notice.publisher };
}

export function verifyChange(proposal, profile, feed, evidence) {
  const checks = [];
  const check = (name, status, detail) => checks.push({ name, status, detail });
  const compare = (name, actual, expected, description) => check(name, !actual ? 'insufficient' : actual === expected ? 'supported' : 'contradicted', description);
  if (!evidence) {
    check('Source', 'insufficient', 'Select a source row and matching shift, or provide an attributed passage.');
  } else {
    const course = feed.courses.find(c => c.id === profile.course);
    const activity = course?.activities.find(a => a.id === proposal.event);
    const issues = [];
    if (!evidence.readable) issues.push('Check the row and column headers for missing or ambiguous evidence.');
    if (!evidence.publisher || !evidence.issued) issues.push('The issuing office or publication date is unresolved.');
    const shift = evidence.cells?.shift?.text;
    const citation = evidence.type === 'table' ? `Page ${evidence.page}, row ${evidence.row}${shift ? ', ' + shift : ''}.` :
      evidence.type === 'passage' ? `Page ${evidence.page}. ${evidence.excerpt}` : 'College feed notice.';
    check('Source', issues.length ? 'insufficient' : 'supported', [citation, ...issues].join(' '));
    compare('Course', evidence.course, course?.id, 'Source course: ' + (feed.courses.find(c => c.id === evidence.course)?.name || 'unresolved'));
    check('Section', !evidence.scope ? 'insufficient' : evidence.scope === 'all' || evidence.scope === profile.scope ? 'supported' : 'contradicted',
      'Source audience: ' + (evidence.scope === 'all' ? 'whole course' : evidence.scope ? 'Group ' + evidence.scope.toUpperCase() : 'unresolved'));
    const classified = activityRole(evidence.roleText);
    // Explicit deadline/other language vetoes a positive exam prediction.
    const role = otherTerms.test(evidence.roleText) ? 'other' : deadlineTerms.test(evidence.roleText) ? 'deadline' : evidence.examSchedule ? 'exam' : classified;
    compare('Activity type', role === 'uncertain' ? null : role, activity?.kind, `Source describes ${role}. Proposed activity is ${activity?.kind || 'outside this course'}.`);
    const exact = normalized(normalized(evidence.subject).replace(/\b(?:group|section|batch) [ab]\b/g, ''));
    const identities = course?.activities.filter(a => [a.name, ...(a.tableNames || [])].some(n => normalized(n) === exact)) || [];
    compare('Paper or activity', identities.length === 1 ? identities[0].id : evidence.subject ? 'unmatched' : null,
      activity?.id, 'Source activity: ' + evidence.subject);
    if (evidence.type === 'table' || evidence.oldDate) compare('Old date', evidence.oldDate, proposal.oldDate,
      'Source old date: ' + (evidence.cells?.old.text || evidence.oldDate));
    compare('New date', evidence.date, proposal.date, 'Source date: ' + (evidence.cells?.revised.text || evidence.date || 'unreadable'));
  }
  const verdict = checks.some(c => c.status === 'contradicted') ? 'contradicted' :
    checks.some(c => c.status === 'insufficient') ? 'insufficient' : 'supported';
  return { verdict, checks };
}

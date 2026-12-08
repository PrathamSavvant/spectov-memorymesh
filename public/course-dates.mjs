import { campusEvent, psychologyCourseId } from './campus-demo.mjs';
import { isDate, resolveQuestionDate } from './dates.mjs';

export const defaultCourses = [
  { id: psychologyCourseId, name: 'University of Allahabad · B.A. Part III Psychology · 2024–25',
    noticeNames: ['B.A. Part III Psychology 2024–25', 'B.A. Psychology Part III 2024–25'],
    activities: [
      { id: campusEvent.id, name: 'Psychology Paper I', tableNames: ['Psychology Paper 1', 'Psychology Paper One'], kind: 'exam' },
      { id: 'au-psychology-exam-form-2025', name: 'Psychology exam form', kind: 'deadline' },
    ] },
  { id: 'cs-sem3-2026-27', name: 'Computer Science · Semester III · 2026–27 (demo course)',
    noticeNames: ['Computer Science Semester III 2026–27'],
    activities: [{ id: 'cs-systems-lab-2026', noticeEvent: 'systems-lab', name: 'Systems Lab', kind: 'exam' },
      { id: 'cs-project-submission-2026', name: 'Project submission', kind: 'deadline' }] },
  { id: 'msu-biotech-iii-2026', name: 'M.Sc. Biotechnology · Semester III · December 2026',
    publisher: 'msu-controller',
    activities: [{ id: 'msu-genomics', name: 'Genomics and Proteomics', kind: 'exam' }] },
];

// Offer candidates from all source pages, including dates outside the short summary.
// The student confirms the meaning, applicable course and publication date before import.
export function dateCandidates(pages) {
  const output = [];
  const dates = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})\b/gi;
  const seen = new Set();
  for (const { page, text } of pages) {
    for (const line of text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/)) {
      for (const match of line.matchAll(dates)) {
        const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(match[0]);
        const value = dotted ? `${dotted[3]}-${dotted[2].padStart(2, '0')}-${dotted[1].padStart(2, '0')}` : resolveQuestionDate(match[0], '').date;
        const key = JSON.stringify([page, line, value]);
        if (!isDate(value) || seen.has(key)) continue;
        seen.add(key);
        output.push({ page, date: value, literal: match[0], statement: line.trim(), excerpt: line.slice(Math.max(0, match.index - 90), match.index + match[0].length + 90).trim() });
      }
    }
  }
  return output;
}

const normalized = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// A loose date mention is a review candidate. Automatically import only dated, attributed
// notices for one explicit course with a clear activity-to-date statement.
export function courseNoticeDates(pages, course, issuers, catalog = defaultCourses) {
  if (!course || pages.some(p => p.scanned)) return [];
  const text = pages.map(p => p.text).join('\n');
  const headers = field => [...text.matchAll(new RegExp('^\\s*(?:' + field + ')\\s*:\\s*(.+)$', 'gim'))].map(m => m[1].trim());
  const courseHeaders = headers('Course');
  const lines = text.split(/\n+/).map(normalized);
  const issuerHeaders = headers('Publisher|Issued by');
  const published = headers('Published|Issued on|Date of issue|Dated|Date');
  const names = (courseHeaders.length ? courseHeaders : lines).map(normalized);
  const matchedCourses = catalog.filter(c => [c.name, ...(c.noticeNames || [])].some(n => names.includes(normalized(n))));
  const otherCourse = catalog.some(c => c.id !== course.id && [c.name, ...(c.noticeNames || [])].some(n => lines.some(l => (' ' + l + ' ').includes(' ' + normalized(n) + ' '))));
  if (otherCourse || courseHeaders.length > 1 || matchedCourses.length !== 1 || matchedCourses[0].id !== course.id ||
      issuerHeaders.length > 1 || published.length !== 1) return [];
  const issuerNames = issuerHeaders.length ? issuerHeaders.map(normalized) : lines;
  const offices = issuers.filter(p => p.tier >= 2 && issuerNames.includes(normalized(p.name)));
  const issuer = offices.length === 1 && offices[0];
  const issuedDates = dateCandidates([{ page: 1, text: published[0] }]);
  if (!issuer || issuedDates.length !== 1) return [];
  const section = headers('Section|Audience');
  if (section.length > 1 || (section.length && !/^(?:group [ab]|whole course|all)$/i.test(section[0]))) return [];
  const body = text.replace(/^\s*(?:section|audience)\s*:.*$/gim, '');
  if (/\b(?:groups?|sections?|batches|batch|divisions?|subgroups?)\b/i.test(body)) return [];
  const scope = /^group [ab]$/i.test(section[0] || '') ? section[0].at(-1).toLowerCase() : 'all';
  const result = [];
  // A heading can change the meaning of every date beneath it, even when
  // the individual lines only name a paper. Leave those exam claims for review.
  const restrictedHeading = body.split(/\n/).some(l => !/\d/.test(l) && /\b(deadlines?|forms?|applications?|registrations?|results?|exclud\w*|except|tentative)\b/i.test(l));
  for (const { page, text: passage } of pages) {
    for (const line of passage.split(/\n+/)) {
      // Implicit subgroup qualifiers, tentative dates, or multiple activities require review.
      if (/\b(group|section|tentative|pending|propos\w*|may be|might|cancel\w*|unless|previous|original|earlier|withdraw\w*|except|optional|not)\b/i.test(line)) continue;
      const named = course.activities.filter(a => (' ' + normalized(line) + ' ').includes(' ' + normalized(a.name) + ' '));
      if (named.length !== 1 || /^\s*(?:course|publisher|published|issued by)\s*:/i.test(line)) continue;
      const [activity] = named;
      if (restrictedHeading && activity.kind === 'exam') continue;
      const statement = normalized(line);
      const activityName = normalized(activity.name);
      const at = statement.indexOf(activityName);
      if (!/^(?:the|exam for|the exam for)?$/.test(statement.slice(0, at).trim())) continue;
      const predicate = statement.slice(at + activityName.length).trim();
      const directDate = activity.kind === 'deadline'
        ? /^(?:(?:is|will be|has been) )?(?:due\b|deadline\b|by\b|must be submitted by\b|moved from\b|extended (?:to|from)\b|\d)/
        : /^(?:(?:is now|is|was|will be|has been) )?(?:on\b|scheduled (?:on|for)\b|held on\b|takes place on\b|(?:moved|changed|rescheduled|postponed) (?:from|to)\b|\d)/;
      if (!directDate.test(predicate)) continue;
      const mentions = dateCandidates([{ page, text: line }]);
      const paired = mentions.length === 2 && /\b(?:moved|changed|extended|rescheduled|postponed)\s+from\b.+\bto\b/i.test(line);
      if (mentions.length !== 1 && !paired) continue;
      if (!line.trim().replace(/[.!]$/, '').endsWith(mentions.at(-1).literal)) continue;
      const deadline = /\b(deadline|form|submit|submission|due|last date|register)\b/i.test(line);
      if ((activity.kind === 'deadline') !== deadline) continue;
      if (!paired && !/\b(?:on|scheduled for|held on|due|by|deadline)\b|:\s*\d/i.test(line)) continue;
      result.push({ event: activity.id, publisher: issuer.id, issued: issuedDates[0].date, effective: issuedDates[0].date,
        scope, date: mentions.at(-1).date, ...(paired && { oldDate: mentions[0].date }), page, excerpt: line.trim() });
    }
  }
  return result;
}

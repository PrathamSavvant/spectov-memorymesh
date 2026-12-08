import { importNotice } from './memory.mjs';

export const psychologyCourseId = 'au-ba-psychology-2024-25';
export const psychologyPapers = ['I', 'II', 'III'].map((number, index) => ({
  id: 'allahabad-psychology-paper-' + number.toLowerCase(), name: 'Allahabad Psychology Paper ' + number,
  aliases: ['Allahabad Psychology Paper ' + (index + 1), 'Psychology Paper ' + number, 'Psychology Paper ' + (index + 1),
    'psych paper ' + number, 'psych paper ' + (index + 1)],
  courseId: psychologyCourseId, activityKind: 'exam', subjectNames: ['psych', 'psychology'],
  cohort: 'B.A. Part III, University of Allahabad campus',
}));
export const [campusEvent] = psychologyPapers;

export const campusPublisher = {
  id: 'allahabad-controller', name: 'University of Allahabad', tier: 3, label: 'Official',
};

const metadata = { event: campusEvent.id, publisher: campusPublisher.id, kind: 'date', scope: 'all' };

const campusRoomBooking = {
  title: 'Fictional room booking · Seminar Room B',
  bookedDate: '2025-03-26',
  dependsOn: { event: campusEvent.id, kind: 'date' },
};

export function reviewCampusBooking(query, memory) {
  const { dependsOn, bookedDate } = campusRoomBooking;
  if (query.event.id !== dependsOn.event || query.kind !== dependsOn.kind) return null;

  const examDate = memory.outcome === 'answer' ? memory.value : null;
  let status = 'unverified';
  if (examDate !== null) status = examDate === bookedDate ? 'matches' : 'needs-review';
  const source = status === 'needs-review'
    ? memory.rows.find((row) => row.sourceUrl && memory.evidence.includes(row.id))
    : null;
  return { booking: campusRoomBooking, examDate, status, source: source ?? null };
}

export const originalCampusNotice = {
  ...metadata,
  title: 'Original UG examination schedule', issued: '2025-02-15', effective: '2025-02-15',
  body: 'The original timetable lists B.A. Part III Psychology Paper I in the morning shift.\nExam date: 2025-03-26',
  sourceUrl: 'https://www.allduniv.ac.in/upload/file_collection/UG%20Main%20Exam.pdf#page=5',
  sourceExcerpt: '26.03.2025',
};

export const revisedCampusNotice = {
  ...metadata,
  title: 'Revised UG examination schedule', issued: '2025-03-18', effective: '2025-03-18',
  body: 'The revision lists a new date for B.A. Part III Psychology Paper I.\nExam date: 2025-05-06',
  sourceUrl: 'https://www.allduniv.ac.in/upload/file_collection/Revised%20UG%20Main%20Exam%20schedule,%202024-25_compressed.pdf#page=1',
  sourceExcerpt: '06.05.2025*',
};

export function campusNotices() {
  // Give the archived fixtures their own IDs so earlier user imports keep theirs.
  return [originalCampusNotice, revisedCampusNotice].map((notice, index) => ({
    ...importNotice(notice, [campusEvent], [campusPublisher], index), id: `UOA-${index + 1}`,
    ...(index === 1 && { revision: revisionCitation(4, '2025-03-26') }),
  }));
}

// Curated citations from the archived revision. The first paragraph explains the
// schedule-wide change. Each paper's old and new dates come from its own row.
function revisionCitation(row, oldDate) {
  return { page: 1, row, oldDate, reason: 'The university says the original UG timetable overlapped with CUET-PG 2025.',
    reasonLocation: 'opening paragraph' };
}

export function otherPaperNotices() {
  return [['2025-03-27', '2025-05-07', '07.05.2025*'], ['2025-03-28', '2025-05-08', '08.05.2025*']].map(([oldDate, date, excerpt], index) => {
    const paper = psychologyPapers[index + 1];
    const notice = importNotice({ ...revisedCampusNotice, event: paper.id, body: paper.name + '\nExam date: ' + date, sourceExcerpt: excerpt },
      psychologyPapers, [campusPublisher], index);
    return { ...notice, id: 'UOA-ROW-' + (index + 5), revision: revisionCitation(index + 5, oldDate) };
  });
}

import { importNotice } from './memory.mjs';

export const campusEvent = {
  id: 'allahabad-psychology-paper-i', name: 'Allahabad Psychology Paper I', aliases: ['allahabad psychology paper 1'],
  cohort: 'B.A. Part III, University of Allahabad campus',
};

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
  }));
}

import { importNotice } from './memory.mjs';
import { campusEvent, campusPublisher, psychologyPapers } from './campus-demo.mjs';

export const asOf = '2026-12-02';

export const events = [
  { id: 'systems-lab', name: 'Systems Lab', aliases: ['systems practical'] },
  { id: 'design-review', name: 'Design Review', aliases: ['studio review'] },
  { id: 'robotics-workshop', name: 'Robotics Workshop', aliases: ['robotics session'] },
  { id: 'career-briefing', name: 'Career Briefing', aliases: ['career talk'] },
  ...psychologyPapers,
];

export const publishers = [
  { id: 'registrar', name: 'Academic Office', tier: 3, label: 'Official' },
  { id: 'department', name: 'Engineering Department', tier: 3, label: 'Official' },
  { id: 'coordinator', name: 'Course Coordinator', tier: 2, label: 'Staff' },
  { id: 'student', name: 'Student Group Chat', tier: 1, label: 'Unverified' },
  campusPublisher,
  { id: 'msu-controller', name: 'Maa Shakumbhari University', tier: 3, label: 'Official' },
];

const seeds = [
  { event: 'systems-lab', publisher: 'registrar', title: 'Systems Lab timetable, November edition', body: 'Systems Lab starts at 2 PM.', kind: 'time', scope: 'all', issued: '2026-11-20' },
  { event: 'systems-lab', publisher: 'registrar', title: 'Systems Lab schedule revision', body: 'Systems Lab moves from 2 PM to 4 PM.', kind: 'time', scope: 'all', issued: '2026-11-28', effective: '2026-11-29' },
  { event: 'systems-lab', publisher: 'registrar', title: 'Systems Lab Group B session', body: 'Systems Lab for Group B starts at 5 PM.', kind: 'time', scope: 'b', issued: '2026-11-28', effective: '2026-11-29' },
  { event: 'systems-lab', publisher: 'registrar', title: 'Systems Lab original timetable reupload', body: 'Systems Lab starts at 2 PM.', kind: 'time', scope: 'all', issued: '2026-11-20' },
  { event: 'systems-lab', publisher: 'student', title: 'When does Systems Lab start now?', body: 'Systems Lab starts at 6 PM, according to our chat.', kind: 'time', scope: 'all', issued: '2026-12-01' },
  { event: 'design-review', publisher: 'registrar', title: 'Design Review room booking', body: 'The Design Review venue is Room A204.', kind: 'venue', scope: 'all', issued: '2026-11-29' },
  { event: 'design-review', publisher: 'department', title: 'Design Review venue announcement', body: 'The Design Review will be held in Room C102.', kind: 'venue', scope: 'all', issued: '2026-12-01' },
  { event: 'robotics-workshop', publisher: 'department', title: 'Robotics Workshop proceeding', body: 'The Robotics Workshop is confirmed.', kind: 'status', scope: 'all', issued: '2026-11-29' },
  { event: 'robotics-workshop', publisher: 'department', title: 'Robotics Workshop closure announcement', body: 'The Robotics Workshop is cancelled.', kind: 'status', scope: 'all', issued: '2026-12-01', effective: '2026-12-04' },
  { event: 'career-briefing', publisher: 'coordinator', title: 'Career Briefing venue reservation', body: 'Career Briefing will be held in Hall D.', kind: 'venue', scope: 'all', issued: '2026-11-30' },
];

export function initialNotices() {
  return seeds.map((row, index) => importNotice({ effective: row.issued, ...row }, events, publishers, index));
}

export const examples = [
  { stage: 'after', label: 'Real notice revision', question: `What date is ${campusEvent.name}?`, date: '2025-03-19', detail: 'The University of Allahabad reschedules an exam' },
  { stage: 'before', label: 'Original exam date', question: `What date was ${campusEvent.name}?`, date: '2025-03-17', detail: 'The answer before the revised notice' },
  { label: 'Stale timetable', question: 'When does Systems Lab start now?', date: asOf, detail: 'A newer official revision and an old reupload' },
  { label: 'Historical answer', question: 'When did Systems Lab start?', date: '2026-11-27', detail: 'The answer before the revision became effective' },
  { label: 'Group exception', question: 'When does Systems Lab start for Group B?', date: asOf, detail: 'A separate schedule for a specific audience' },
  { label: 'Official conflict', question: 'Where is the Design Review held?', date: asOf, detail: 'Two official sources disagree on the room' },
  { label: 'Future change', question: 'Is the Robotics Workshop cancelled?', date: asOf, detail: 'A published change with a future effective date' },
];

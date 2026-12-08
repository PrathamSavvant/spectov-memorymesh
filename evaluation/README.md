# PDF evaluation set

The eight decisions in `pdf-cases.json` were labeled from the documents before running the reader on them. Each case supplies a student, the activity selected for update, a selected data row (one-based), and the existing calendar date. A date in `expectedUpdate` means the source justifies that change. A null means the event should keep its existing date. Multiple proposals can refer to the same document.

| Fixture | Origin and ground truth |
| --- | --- |
| `msu-schedule-p3.pdf` | Page 3 of the [Maa Shakumbhari University December 2026 revised timetable](https://msuniversity.ac.in/uploads/news/gallery/1796038690_c015dfe57d80dd044583.pdf#page=3), extracted without changing the scanned page. The merged date columns apply to both shifts. In the first afternoon row, M.Sc. Semester III Biotechnology, Genomics and Proteomics, moves from 1 to 9 December. The same page supplies no CS Systems Lab revision. |
| `group-revisions.pdf` | Fictional CS notice created for this evaluation. Group B's Systems Lab moves from 10 to 19 November. The date for Project submission is obscured. One case gives the existing Google event a different date from the old-date cell. |
| `form-deadlines.pdf` | Fictional Psychology notice created for this evaluation. The whole-course exam form deadline moves from 21 April to 2 May. The notice gives no new Psychology Paper I exam date. |

SHA-256 of the full university PDF: `1dd8bbe8ec40705d0da3a02cbcd9ead63fe2e106451307ecfd73a147fb502e3b`. Only the timetable page is bundled. The other two documents are authored controls. None of the three files is the Allahabad demonstration scan. This small, fixed set measures selected-row proposals and is not a population accuracy estimate.

Run `npm run benchmark:pdf` from the repository root. OCR runs once per document, and each proposal starts with a fresh calendar double containing the selected event. The proposed dates come from the reader. Expected dates are consulted only when scoring the observed write requests. A correct update requires one patch to the intended event with the expected date. The command exits unsuccessfully on an incorrect write or an unexpected execution error. Valid changes held for review are reported separately. The enrollment catalog includes the real MSU activity for this run. No campus demo notices or personal calendar credentials are loaded.

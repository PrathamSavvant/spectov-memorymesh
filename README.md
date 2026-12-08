# MemoryMesh

MemoryMesh answers questions about scheduled dates, start times, venues, and event status. Every answer can be traced to its source. A late upload of an old notice cannot overwrite the schedule, a group can have its own timetable, and equal-authority disagreements stay visible until a correction resolves them.

## Run it

Requires Node.js 22.13 or newer. Install the pinned dependencies once. Summaries run locally without an AI service key.

```sh
npm ci
npm start
```

Open `http://127.0.0.1:4173`. The workspace opens on an archived University of Allahabad exam revision and also includes fictional examples. Added notices persist in browser storage. To start again with the original examples, use a fresh private browsing session.

### Ask about your course

In **Workspace**, select the Psychology course and ask **When is my psych exam?** Choose Paper I, II or III to see that paper's date. Ask **Why did my Psychology Paper I date change?** to see both dates, the university's stated CUET-PG scheduling overlap, the official paragraph and the highlighted row. Change the cutoff to 17 March 2025 to see what was known before the revision. A connected student's saved course is used automatically. Papers II and III have workspace evidence from the revision and no earlier archived notice in this demo.

### AI notice and PDF summaries

Open **Summaries** and paste a notice or upload a PDF. **Summarize notice** in the archive uses the saved notice text. The local extractive NLP ranks sentences by TF-IDF centroid similarity and groups source passages by audience, changes and actions. Select a result to highlight the excerpt and, for uploads, open the original page. PDF.js reads text PDFs and Tesseract recognizes English scans locally. For long timetables choose a page. Check OCR dates and table columns against the original before acting.

### Timetable table reader

Open **Timetables**, or choose **Inspect the revision table** from the Allahabad exam evidence. The reader runs on the archived [University of Allahabad revised UG timetable, page 1](https://www.allduniv.ac.in/upload/file_collection/Revised%20UG%20Main%20Exam%20schedule,%202024-25_compressed.pdf#page=1). It selects the fourth data row, where **B.A. Part III Psychology Paper I** moved from **26 March to 6 May 2025**. The same printed subject cell lists the other papers covered by that revision. Select the fifth row to compare Psychology Paper II. Click **Paper**, **Old date**, or **New date** to magnify that source cell, or **Show full page** to inspect the original context and footnote.

For another PDF, choose the file and page, then **Read table**. PDF.js renders the page, the reader corrects slight scan tilt and finds intersecting grid lines, and Tesseract reads the headers and individual cells. The highlights use the detected cell borders on the same rendered scan. The first supported English ruled table on a page must have a subject/paper column and distinct old and new date headers. Numeric dates use day-month-year or ISO order. Unreadable cells stay available for inspection and are marked for review.

### Verify a calendar change

For the two-shift example, upload [the MSU timetable excerpt](evaluation/pdfs/msu-schedule-p3.pdf) in **Timetables**. Select row 1, the afternoon shift, and **Genomics and Proteomics**. Choose the M.Sc. Biotechnology December 2026 enrollment. The paper, class, subject and semester have separate highlights. Both date highlights span the rows covered by the revision from **1 to 9 December 2026**. The calendar citation points to page 3 of the university PDF. The archived excerpt inherits the cover's publication details through a SHA-256 match.

1. Open **Timetables** and scroll to **Verify a calendar change**. Row 4 of the Allahabad PDF supports moving Psychology Paper I from **26 March to 6 May 2025**. The panel shows the source row, course, section, activity type, paper and date checks. Click a cell above it to inspect the scan.
2. Keep row 4 and choose **Psychology exam form** as the calendar activity. Select **Verify change** to see the activity type and identity mismatches. Switch back to Paper I and select row 5. Its dates belong to Paper II, so the change is blocked. Checking either example works without a Google account.
3. For a group-specific upload, select the student section in preview. A Group B row can update a Group B student's event only. A signed-in student's saved course, term and section govern the check. **Apply verified change** submits a supported row for resolution and sync.

The server reads each proposal against its own copy of the source row. A local Naive Bayes classifier identifies exam, deadline and other activity language. Explicit deadline or exclusion wording, exact activity identity, course term, audience and both date cells constrain the decision. For the archived PDF the catalog supplies the cohort and expands the printed PSY abbreviation. Other tables need legible course, audience and dated issuer information. Personal uploads are checked for consistency with their contents. This does not authenticate the issuing office. Upload references last up to 30 minutes; verified records carry their evidence into background sync. If an existing Google event has a different date from both cells, sync holds the revision for review.

### Course-based Google Calendar sync

Open **Calendar** to preview either course and section without a Google account. To enable live sync on your own machine:

1. In a Google Cloud project, enable the Google Calendar API, configure the OAuth consent screen, and create a **Web application** OAuth client. Add your student account as a test user if the application is in testing.
2. Register the exact authorized redirect URI `http://127.0.0.1:4173/api/calendar/callback`. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in a local, ignored `.env` file, one `NAME=value` per line. Start the server with `node --env-file=.env server.mjs`. For another origin, set `MEMORYMESH_ORIGIN` and register the matching callback. [Google OAuth web server setup](https://developers.google.com/identity/protocols/oauth2/web-server)
3. Choose **Connect Google Calendar**, sign in, choose your course, academic term and section, then **Enable sync for this course**. The app requests identity and permission to edit events on calendars you own. It writes all-day events to your primary calendar. The historical Psychology demo includes a real May 2025 date.

The server checks the configured course notices every minute, including while the browser is closed, as long as the server is running. New eligible dates are added, revisions update the same event, and duplicate imports have no effect. Conflicting dates, unknown dates and student-chat claims stay out of sync until resolved. The calendar uses today's date in India independently of the historical **Reference date** in the workspace. Changing courses stops future updates for the old course. Existing Google events stay in place when switching or disconnecting.

**Try a personal notice.** With the Psychology course connected, paste this **fictional example** in Summaries. Its source, term, issue date and activity are explicit. MemoryMesh can sync the form deadline without moving the exam.

```text
University of Allahabad
B.A. Part III Psychology 2024–25
Dated: 18 March 2025
Psychology exam form is due by 2 May 2025.
```

Personal uploads affect only the connected student's calendar. For prose notices, **Review dates for your calendar** lists dates with excerpts. Each proposed activity and date must match a statement the server can identify in the attributed source. Open scanned revision tables in **Timetables** for cell verification. Older personal entries with missing evidence are held until reverified. Google receives the event title, date and source attribution. MemoryMesh keeps Google refresh tokens server-side in an encrypted SQLite store under the ignored `.memorymesh-data/` directory. Disconnecting removes the local profile and stops synchronization.

**Add a college feed.** Set `MEMORYMESH_COURSE_FEED` to a local JSON file managed by the college. The server rereads it each cycle. Use distinct IDs for each course term and activity. Supply the existing publisher ID and source URL when available. A minimal example:

```json
{
  "courses": [{
    "id": "history-2027-s1", "name": "History · Semester I · 2027",
    "activities": [{ "id": "history-2027-essay", "name": "History essay", "kind": "deadline" }]
  }],
  "notices": [{
    "event": "history-2027-essay", "publisher": "registrar", "kind": "date", "scope": "all",
    "title": "History essay submission", "body": "Exam date: 2027-03-15",
    "issued": "2027-02-01", "effective": "2027-02-01"
  }]
}
```

The feed uses the resolver’s existing `Exam date: YYYY-MM-DD` format for any scheduled date. The activity’s `kind` distinguishes an `exam` from a `deadline`. Append later versions to preserve history. Automated tests use an isolated OAuth provider and Calendar API double, so running them never writes to a personal calendar.

### Live demo with university notices

The university timetables are real. The **Seminar Room B** booking is fictional and explicitly linked to the scheduled date for B.A. Part III Psychology Paper I.

1. Select **Original exam date**. As of 17 March, the exam and booking both show **26 March 2025**. **What needs review?** reports **No review needed**.
2. Select **Real notice revision**. As of 19 March, the exam is **6 May 2025**. The booking still shows **26 March 2025** and **Needs human review**. Open the linked **Revised UG examination schedule** to see the official change on page 1.
3. Select **Re-import original notice**, then **Import notice**. The evidence graph marks the new copy as a duplicate. The answer stays **6 May** and the booking stays flagged.
4. Set **Reference date** to **14 February 2025**, before either timetable was published. The panel says **Booking could not be verified**. It shows the same status when equally authoritative notices disagree.

The archived dates were transcribed from the [15 February 2025 timetable, PDF page 5](https://www.allduniv.ac.in/upload/file_collection/UG%20Main%20Exam.pdf#page=5) and the [18 March 2025 revision, PDF page 1](https://www.allduniv.ac.in/upload/file_collection/Revised%20UG%20Main%20Exam%20schedule,%202024-25_compressed.pdf#page=1). The demo keeps the exam date separate from the publication date. The seeded notices use publication as the start of validity for the published schedule. The cutoff is the date whose published information the user wants to see.

### Fictional examples

1. The starting **Systems Lab** question returns **4:00 PM**. The top text match returns **6:00 PM** from an unverified chat. Select the old 2:00 PM notice to inspect the supersession and duplicate links.
2. Select **Historical answer** for **2:00 PM** on 27 November. Select **Group exception** for Group B’s **5:00 PM** slot.
3. Select **Official conflict**. The Design Review question surfaces Room A204 and Room C102 with no verified answer.
4. Choose **Add notice**. Select **Design Review**, **Engineering Department**, **Venue**, and **Whole campus**. Keep both dates at **2 December 2026**. Add a headline and use `The Design Review moves from Room C102 to Room A204.` as the notice text. The answer becomes **Room A204** with two official sources.
5. Open **Benchmark** to see all 30 evaluation cases and both baselines.

## How it works

The NLP layer uses a multinomial Naive Bayes intent classifier fitted on 15 sample phrases, a phrase rule for scheduled-date questions, and event name and alias matching. Notice import takes structured event, publisher, audience, and date metadata and extracts the requested value from the notice text. Scheduled-date imports use an `Exam date: YYYY-MM-DD` line. Evidence may also include an HTTPS link and an exact source excerpt.

Questions can use ISO dates, written dates with a year, or `today`, `tomorrow`, and `yesterday` relative to the reference date. The answer shows the cutoff that was applied. MemoryMesh asks for clarification on ambiguous dates or ranges.

At query time, a claim is eligible only after both dates have arrived. Later versions from the same publisher and audience supersede earlier versions. The resolver preserves duplicate links, ranks eligible claims by publisher authority and then audience specificity, and exposes disagreements among equally ranked claims. The evidence panel shows what changed and why a source was selected or set aside.

## Benchmark

**PDF to calendar.** Run `npm run benchmark:pdf` to process three fixed PDFs through the upload reader, OCR, enrollment verifier, resolver and calendar sync. Inspect the eight decisions in **Benchmark → PDF to calendar**. The first run applied one of three valid updates, held the other two and made zero incorrect writes across eight proposals. All five required holds preserved the existing event. The MSU scan uses a merged multi-shift grid the reader could not map. A separate valid lab revision was held because OCR did not establish its course. These results use a simulated Google endpoint and cases labeled before the run. Use `npm run benchmark:pdf -- --write` to regenerate the displayed report. [Evaluation documents and labels](evaluation/README.md)

```sh
npm test
npm run benchmark
npm run benchmark -- --write
```

The `--write` command updates the snapshot displayed in the app. The evaluation contains 30 synthetic queries and 22 fictional notices, separate from the demo fixtures. Both baselines use the same query parsing, date constraints, and audience eligibility. **Top text match** ranks notices by weighted lexical overlap. **Latest publication** picks the most recently issued eligible notice. A correct response to an unresolved conflict must surface the conflict.

| Method | Correct | Guesses on 4 explicit conflicts |
| --- | ---: | ---: |
| MemoryMesh | 30/30 | 0/4 |
| Latest publication | 23/30 | 4/4 |
| Top text match | 20/30 | 4/4 |

The evaluation checks designed scenarios. The university demo uses manually transcribed evidence. The prototype supports four kinds of facts, known events and aliases, English notice text, and configured publisher tiers. Confidence labels are qualitative. A campus deployment would need verified publisher identities and a shared persistence layer.

## Development disclosure

Built with JavaScript ES modules, HTML, CSS, and Node.js standard-library APIs. The intent model fits locally on sample phrases. The benchmark data is synthetic. OpenAI Codex assisted with implementation, fixtures, evaluation, and presentation preparation. The original demo recording uses synthetic narration from Windows Speech Synthesis.

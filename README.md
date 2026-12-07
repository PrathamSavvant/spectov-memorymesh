# MemoryMesh

MemoryMesh answers questions about scheduled dates, start times, venues, and event status. Every answer can be traced to its source. A late upload of an old notice cannot overwrite the schedule, a group can have its own timetable, and equal-authority disagreements stay visible until a correction resolves them.

## Run it

Requires Node.js 22.13 or newer. Install the pinned dependencies once. Summaries run locally without an AI service key.

```sh
npm ci
npm start
```

Open `http://127.0.0.1:4173`. The workspace opens on an archived University of Allahabad exam revision and also includes fictional examples. Added notices persist in browser storage. To start again with the original examples, use a fresh private browsing session.

### AI notice and PDF summaries

Open **Summaries** and paste a notice or upload a PDF. **Summarize notice** in the archive uses the saved notice text. The local extractive NLP ranks sentences by TF-IDF centroid similarity and groups source passages by audience, changes and actions. Select a result to highlight the excerpt and, for uploads, open the original page. PDF.js reads text PDFs and Tesseract recognizes English scans locally. For long timetables choose a page. Check OCR dates and table columns against the original before acting.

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

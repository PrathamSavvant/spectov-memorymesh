# MemoryMesh

MemoryMesh answers campus schedule, venue, and status questions using dated notices. Every answer can be traced to its source. A late upload of an old notice cannot overwrite the schedule, a group can have its own timetable, and equal-authority disagreements stay visible until a correction resolves them.

## Run it

Requires Node.js 22 or newer. There are no package installs, API keys, or network calls outside the local server.

```sh
npm start
```

Open `http://127.0.0.1:4173`. The default workspace uses fictional data. Added notices persist in browser storage. To start again with the original examples, use a fresh private browsing session. You can also serve `public/` with any static HTTP host.

### Live demo

1. The starting **Systems Lab** question returns **4:00 PM**. The top text match returns **6:00 PM** from an unverified chat. Select the old 2:00 PM notice to inspect the supersession and duplicate links.
2. Select **Historical answer** for **2:00 PM** on 27 November. Select **Group exception** for Group B’s **5:00 PM** slot.
3. Select **Official conflict**. The Design Review question surfaces Room A204 and Room C102 with no verified answer.
4. Choose **Add notice**. Select **Design Review**, **Engineering Department**, **Venue**, and **Whole campus**. Keep both dates at **2 December 2026**. Add a headline and use `The Design Review moves from Room C102 to Room A204.` as the notice text. The answer becomes **Room A204** with two official sources.
5. Open **Benchmark** to see all 30 evaluation cases and both baselines.

## How it works

The NLP layer uses a multinomial Naive Bayes intent classifier fitted on 15 sample phrases, plus event name and alias matching. Notice import takes structured event, publisher, audience, and date metadata and extracts the requested value from the notice text. The engine stores original text and keeps publication and effective dates separate.

At query time, a claim is eligible only after both dates have arrived. Later versions from the same publisher and audience supersede earlier versions. The resolver preserves duplicate links, ranks eligible claims by publisher authority and then audience specificity, and exposes disagreements among equally ranked claims. The evidence panel shows what changed and why a source was selected or set aside.

## Benchmark

```sh
npm run benchmark
npm run benchmark -- --write
```

The second command updates the snapshot displayed in the app. The evaluation contains 30 synthetic queries and 22 fictional notices, separate from the demo fixtures. Both baselines use the same query parsing, date constraints, and audience eligibility. **Top text match** ranks notices by weighted lexical overlap. **Latest publication** picks the most recently issued eligible notice. A correct response to an unresolved conflict must surface the conflict.

| Method | Correct | Guesses on 4 explicit conflicts |
| --- | ---: | ---: |
| MemoryMesh | 30/30 | 0/4 |
| Latest publication | 23/30 | 4/4 |
| Top text match | 20/30 | 4/4 |

The evaluation checks designed scenarios. It does not establish performance on live notices or unrestricted questions. The prototype supports three kinds of facts, known events and aliases, English notice text, and configured publisher tiers. The confidence labels are qualitative. The prototype does not authenticate a publisher or sync data across browsers. A campus deployment would need verified publisher identities and a shared persistence layer.

## Development disclosure

Built with JavaScript ES modules, HTML, CSS, and Node.js standard-library APIs. The application uses no external model or dataset. The evaluation data is synthetic. OpenAI Codex assisted with implementation, synthetic fixtures, evaluation, and presentation preparation. The demo uses synthetic narration from Windows Speech Synthesis over a recording of the working prototype.

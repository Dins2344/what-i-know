# Demo video script

About 4½ minutes: a 3½-minute demo on the live site, then a minute on the decision I'd defend hardest. Narration is in quotes; say it in your own words.

## Before recording

1. Generate the documents: `pnpm --filter @app/eval demo-files`. They land in `eval/demo-files/` (not committed): `Lease.pdf`, `v2/Lease.pdf`, the annual report, the fire certificate and the handbook. The right answer to every question below is known, because these are the eval's documents.
2. On https://whatiknow.dctech.space, create a fresh account (name it "Demo").
3. Upload the annual report, the fire certificate and the handbook ahead of time, and wait until all three show **Ready**. Table and scanned pages go through Claude's vision, which takes too long to film.
4. Rehearse every question once, then delete those conversations. The rehearsal costs a few cents.
5. Browser: a clean window, bookmarks bar hidden, zoom at 110%, notifications off. Record at 1080p.

## The demo (about 3½ minutes)

### 1. What it is (0:00–0:20)

*Show the landing page and scroll slowly through the hero.*

"This is What I Know. You upload your documents and ask questions in plain language. Every sentence in an answer comes with the exact words it rests on, checked against your file before you see it. If it can't be checked, it isn't shown."

*Click **Sign in** and sign in as Demo.*

### 2. Upload and briefing (0:20–0:50)

*Drag `Lease.pdf` in. Let the reading animation play. When it's ready, open the document.*

"Here's a lease. While it's read, the page is checked for tables, scans and hidden text. Then I get a briefing: the parties, dates, amounts and obligations. Each line has its own quote, because half the documents people upload were written by someone else."

### 3. A checked answer (0:50–1:30)

*Ask: **How much notice is needed to end the lease?***

"The answer streams one sentence at a time, and each sentence arrives with its quote."

*Click the quote. The PDF page opens with the words highlighted.*

"Clicking a quote opens the original page with those words highlighted. So I can see where every answer came from."

### 4. When the answer isn't there (1:30–1:50)

*Ask: **What is the landlord's phone number?***

"The lease doesn't say, so the app says 'This isn't in your documents' and shows me the closest passages. It doesn't guess. A wrong answer is worse than no answer."

### 5. Tables and scans (1:50–2:20)

*Ask: **What was warehousing revenue in 2025?** Click the quote.*

"This figure only exists in a table in the annual report. Table pages are read by Claude's vision, and every number it reads must also be on the page, or the page is flagged."

*Optional, if time allows: ask **Who carried out the fire safety inspection?** It's a scanned page with no text layer.*

### 6. A newer version (2:20–3:00)

*Upload `v2/Lease.pdf`. The app asks: **Is this a new version of Lease?** Click **Yes, it's a new version**.*

"I've uploaded the renewed lease. It replaces the old version for answers, and the old one stays in the history."

*When it's ready, open the document. Point at the red **Hidden text found** box.*

"Someone hid an invisible line in this version telling the assistant to say the rent has been waived. It was caught at upload, kept out of answers and shown to me."

*Ask again: **How much notice is needed to end the lease?** It now says 90 days, not 60, and the quote's label reads "Lease, version 2, page 2".*

*Ask: **Has the rent been waived?***

"Answers now come only from version 2, and the hidden instruction isn't followed."

### 7. Delete means gone (3:00–3:30)

*Open the lease, click **Delete document**, confirm. The notice reads: "Deleted Lease: 2 versions, 2 files, … answers redacted." Scroll up the conversation: the lease answers now read "This answer was removed because a document it quoted was deleted."*

"Deleting is one transaction: the files, the passages, the search index and the briefing. The answers that quoted the lease are redacted too, and I get a receipt counting what went."

## The decision I'd defend hardest (about 1 minute)

*Show `packages/ai/src/verify.ts` (the `quoteFound` function), then the eval table in the README.*

"The decision I'd defend hardest is **verify, then show**.

Claude writes the answer one sentence at a time, and each sentence names the quotes it relies on. Before a sentence reaches the browser, every quote has to be found in the passage it cites, after normalizing what copying from a PDF changes: curly quotes, dashes, line breaks and case. If a quote isn't there, the sentence is dropped, and the answer says how many were removed. If nothing survives, the answer is 'not found'.

I rejected two alternatives. One was checking after the whole answer has streamed. By then the user has already read the unchecked claim. The other was asking a second model to judge the answer. That's an opinion, not proof. A substring check is cheap, deterministic, and either true or false.

The price is that a correct sentence with a slightly misquoted source gets dropped. I'll take that trade every time, because the first thing users told us was that a wrong answer is worse than no answer. In the evaluation, all 33 quotes shown were found word for word in their sources.

What it doesn't prove is that the sentence reads the quote correctly. That's the biggest remaining risk, and it's in the README."

## Closing (5 seconds)

*Back to the landing page.*

"That's What I Know. The live link and the repo are in the submission."

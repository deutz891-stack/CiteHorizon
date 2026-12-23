# How CiteHorizon works

[Overview](../README.md) · [中文说明](../README.zh-CN.md) · [Verification](performance.md)

## One interface, two ways to run

```mermaid
flowchart LR
    A[Documents] --> B[Browser parsing]
    B --> C[Passages and local index]
    C --> D[Search]
    C --> E[Compare two drafts]
    C --> M[On-demand manuscript worker]
    M --> N[Findings and source locations]
    N --> R[Internal revision tasks]
    E --> S[Reviewer responses]
    S --> T[Word or Markdown reply sheet]
    R --> W[Private workspace]
    S --> W
    D --> F[Evidence notebook]
    E --> F
    F --> G[Markdown export]
    C -. optional .-> H[Loopback service]
    H --> I[(SQLite)]
    H -. explicit requests .-> J[Local Ollama]
```

The generated HTML embeds React, icons, text indexing, Word parsing and the PDF.js module, worker and 168 character maps. The browser unpacks the PDF resources when a PDF is first read. The standalone page uses a content security policy that disables network connections. It runs from a local file. The application uses neither a hosted API nor a persistent browser database in this mode.

In enhanced mode, `server.mjs` serves the same HTML over IPv4 loopback and allows same-origin requests. The server supplies an ephemeral request token, validates the host and origin and exposes a fixed set of routes. It uses only Node built-ins at runtime. Keep the distribution files together. The server does not serve arbitrary paths. It is designed for one trusted user and one editing tab. Simultaneous tabs can overwrite notes.

## Reading documents

[Extraction](../src/lib/processor.ts) verifies the extension, size and parser compatibility. PDFs retain physical file pages. The DOCX reader extracts main-story XML text. It keeps cells from simple table rows together using a vertical bar separator. TXT and Markdown require valid UTF-8. Only import trusted files. For scans perform OCR first. Tables, formulas, multi-column reading order, notes and revision markup may require manual inspection.

The input limits are 20 MiB, 250 PDF pages, 500,000 extracted UTF-16 code units, 600 passages per document and 4,000 passages in total. Segments cover at most 840 Unicode code points, overlap by at most 110 and stay on one PDF page. Identical bytes are detected by SHA-256. A fingerprint helps distinguish same-name versions. It does not certify identity or authorship.

## Finding evidence

[The in-memory index](../src/lib/text.ts) maps tokens to passage IDs and term frequencies. Chinese uses adjacent character pairs. Alphanumeric tokens retain short research variables such as VI and R95p. The scope checkboxes determine which passages count toward BM25 document frequency and mean length. Scores use k1 = 1.5 and b = 0.75. When available, up to three matching documents receive an initial slot before remaining results are filled by rank. The search page displays up to twelve passages.

Wrap an entire search in double quotes to look for a literal phrase, including punctuation or a sign. Literal matching normalizes Unicode width and ignores case within each passage. Single-character and quoted searches scan passage text. General retrieval can match some of the query terms. Its timer covers local matching only.

## Checking revisions

[Comparison](../src/lib/compare.ts) looks for numbers with text on the same line or in the same sentence. It replaces quantities with markers, keeps qualifiers and compares the resulting text plus the number's position in the sentence. Only unambiguous pairs are compared. Repeated candidates remain unpaired. The tool highlights sign changes and unequal values, flags different units and recognizes equivalent conversions in a small unit dictionary. Examples include mm and cm, hours and minutes, or square kilometres and hectares.

Treat the results as a reading aid. The algorithm intentionally favors exact wording. It can miss paraphrases and quantities spread across lines, long sentences, dates, elaborate notation, tables or unsupported units. It skips lines longer than 440 characters, those with more than eight detected quantities and those with little textual context. A comparison can cover up to 8,000 quantities per document. Reordered quantities can cause false matches. Review the underlying passage before deciding whether a change is appropriate.

## Checking a manuscript

The [worker entry](../src/audit-worker.ts) is packed into the HTML separately. The browser starts a worker when the user requests a check. It passes extracted text and passage locations for the selected manuscript and any explicitly included supplements. The worker emits progress events. Results return with file IDs, physical PDF page numbers, passage offsets and verbatim excerpts. Changing the source scope or leaving the tab stops an active worker. The last completed report remains available for the same scope while the page stays open.

The [rules](../src/lib/audit.ts) detect common headings, numeric labels, year ranges, captions, bracketed citations and acronym expansions. Custom aliases are escaped literals. A unit dictionary is shared with the two-draft matcher. The rules keep common subgroup qualifiers apart and skip some repeated text at passage boundaries. They cannot resolve every statistic, year qualifier or layout. Reference matching supports bracketed numbers and common English surname–year citations with comma-delimited bibliography entries. Two-author names use both surnames. Repeated surname/year keys require review. A caption usually needs its own line. Multi-column measurements use a table identifier and column heading where available. Missing headings, duplicate labels and merged cells limit coverage. Windows of different lengths and named subgroups are separated when explicit. The scanner avoids expanding long citation ranges. It stops at 60,000 observations or 6,000 groups and asks for a smaller scope. Results retain up to 32 examples per group and show the total. A review mark is tied to the primary source and the detected evidence, so changing the evidence can require a fresh review.

## Review records and exports

The [review desk](../src/lib/desk.ts) holds a round, reviewer, original identifier, original wording, progress state, priority, bilingual replies, revision location, private notes and optional excerpts. Internal findings have a separate kind. The paste preview skips exact duplicates after whitespace normalization for a reviewer and round. A saved link must reference a real passage and its quote must be a substring. The application verifies this when importing a workspace and when writing to the local service.

The [response writer](../src/lib/responses.ts) filters internal tasks and groups external records by round and reviewer. It selects only fields for the outgoing sheet. Word output consists of native paragraphs, headings and tables in a five-part OOXML archive. It is built in memory using the same compression library already used for DOCX input. The package has no macros, network links or author profile. Markdown and Word share the same field selection. Authors should still check free text for private details.

## Saving and optional AI

- A standalone `.citehorizon` file is plain JSON containing source names, file fingerprints, extracted passages, pinned notes and the review desk including private notes, custom aliases and review marks. Version 2 can restore version 1 workspaces with an empty review desk. Keep it private. Reopen it from an empty page. It omits source binaries and chat history. Imported fingerprints are user-supplied metadata. Keep the original files for independent verification.
- Enhanced mode uses `.data/citehorizon.sqlite` alongside `server.mjs` by default. It holds extracted text, metadata, bookmarks, notes, review records and any embeddings in plaintext. The server rejects stale review writes by revision number. Source deletion and unlinking review excerpts share one transaction. Written comments and replies remain available. The in-memory keyword index is rebuilt on open. Removing a document clears associated pins and the current conversation. Copies in other tabs, exports and backups remain.
- The server checks local model tags in the background. Embeddings are opt-in. Use the layers icon for each document, which sends its passages in batches of 12 to a local embedding model. A changed model tag requires reindexing. Local keyword search bypasses all model calls.
- Submitting an AI question can combine keyword and cosine ranks using reciprocal rank fusion. Up to five excerpts and the question are sent to the selected local generator. Each query is independent. Model answers and citations may be wrong. Interrupted generation retains the excerpts. Export any answers before closing the page.
- `OLLAMA_BASE_URL` defaults to `http://127.0.0.1:11434`. `OLLAMA_MODEL` defaults to `qwen3:latest`. `OLLAMA_EMBED_MODEL` defaults to `nomic-embed-text:latest`. Use locally installed models only. `CITEHORIZON_PORT` defaults to 4317, and `CITEHORIZON_DATA_DIR` can point to another private local directory.

The [build script](../scripts/build.mjs) generates third-party notices in the source and portable directories. The standalone Help dialog provides a copy. The project uses [MIT](../LICENSE). See [component notices](../THIRD_PARTY_NOTICES.txt) for licensing information about these dependencies.

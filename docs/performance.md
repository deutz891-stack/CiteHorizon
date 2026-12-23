# Performance and verification

[Overview](../README.md) · [Implementation](architecture.md) · [中文说明](../README.zh-CN.md)

## How long did the standalone app take?

These observations are from one run on Windows with an Intel Core i7-14700F, Node.js 24.13.0 and Edge 158.0.4370.61. The [browser benchmark](../scripts/browser-benchmark.ts) uses a running headless browser with networking disabled. All inputs are synthetic. Timing varies with CPU load, text, layout and browser.

| Operation in version 1.1.0 | Workload | Median | 95th percentile |
| --- | --- | ---: | ---: |
| Check a manuscript, from click to report layout | 49,531 characters, 15 runs | 21.4 ms | 45.4 ms |
| Filter reviewer comments, from input to layout | 500 entries, 20 searches | 5.5 ms | 6.3 ms |
| Search source passages, from input to layout | 200 documents, 4,000 passages, 32 queries | 6.1 ms | 8.8 ms |
| Navigate to the welcome view | Seven file loads | 77.3 ms | — |

The 2,437,113-byte HTML includes application code, styles, the manuscript worker, PDF parsing resources, Word import and export, and license notices. A single automated restore of a 3,472,913-byte synthetic workspace took 451.2 ms, including file selection and indexing.

The manuscript benchmark starts after parsing and indexing a Markdown file. It checks for two known conflicts in a repetitive bilingual manuscript, including numerical measurements, unit conversions and numbered references. The timer includes starting the worker, scanning and calculating the initial report layout. The worker alone reported a rounded median of 15 ms. Each scan runs again from the source text. Workloads with many unique metrics, complex tables or hundreds of references may take longer.

The browser measurements exclude launching Edge, display refresh, model inference and opening PDF or Word documents. They measure visible results after layout. The response list initially renders 20 rows, and the search page shows up to 12 passages. The review filter alternates between two queries with 250 matching rows each.

## Search engine only

The [CPU benchmark](../scripts/benchmark.ts) compares the indexed search with a reference that tokenizes the selected text on every query. It repeats 12 bilingual queries three times at each size and asserts identical top-five results for each query. The simulated passages contain approximately 510 mixed English and Chinese characters each.

| Passages | Index build | Reference median | Indexed median | Indexed p95 |
| ---: | ---: | ---: | ---: | ---: |
| 200 | 11.3 ms | 4.905 ms | 0.040 ms | 0.089 ms |
| 1,000 | 30.2 ms | 24.943 ms | 0.094 ms | 0.279 ms |
| 4,000 | 122.3 ms | 139.665 ms | 0.307 ms | 1.792 ms |

The index costs memory and is built on import. Removal rebuilds the remaining collection. Quoted strings and single Chinese characters use a different path. The engine figures exclude UI work.

## Repeat the checks

Use Node.js 24.x, version 24.4 or later. The Playwright Core scripts look for Edge on Windows and Chrome elsewhere. Set `BROWSER_PATH` to a compatible Chromium executable if needed.

```sh
npm ci
npm run check
npm run test:browser
npm run test:connected
npm run bench
npm run bench:browser
```

- `check` runs TypeScript, unit tests, packaging and a loopback integration test. The service test uses a temporary database and a local model stub, including unavailable models, restarts, interrupted answers, rejected stale writes and removal.
- `test:browser` opens the standalone HTML in a fresh offline browser context. It checks document import, page references, paired revisions, manuscript findings, custom labels, DOCX table cells, paste preview, separation of private notes and outbound replies, downloads, workspace restore and widths between 320 and 1,440 px. It fails if an HTTP request occurs.
- `test:connected` opens two separate browser pages against an isolated local service, saves reviewer work, exercises a stale edit and downloads a recovery copy. It then restarts the service and verifies persisted review records and decisions. Removing the test manuscript unlinks excerpts while preserving the response.
- A separate Word 16 desktop check opened a synthetic bilingual response file with four editable tables on two pages. Pagination depends on fonts, page settings and response length.

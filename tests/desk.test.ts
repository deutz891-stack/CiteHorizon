import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import {
  newItem,
  link,
  emptyDesk,
  validateDesk,
  detach,
  prepareBatch,
  parseComments,
} from "../src/lib/desk";
import { sampleComments } from "../src/lib/demo";
import {
  restore,
  snapshot,
  type Source,
  toEvidence,
} from "../src/lib/workspace";
import {
  responseSheet,
  responseDocx,
  responseMarkdown,
} from "../src/lib/responses";

const manuscript = "The monitoring network included 18 stations.";
const source: Source = {
  name: "private-manuscript.docx",
  size: 44,
  parts: [{ page: null, content: manuscript }],
  id: randomUUID(),
  pages: null,
  chunks: 1,
  indexed: false,
  uploadedAt: new Date().toISOString(),
  hash: createHash("sha256").update(manuscript).digest("hex"),
};
const before = link(toEvidence(source, 1), "18 stations");
const item = newItem({
  reviewer: "Reviewer 1",
  comment: "A & B <data>?",
  zh: "请核对数据",
  en: "A & B <results>.\nSecond line.",
  location: "Page 3",
  notes: "DO NOT INCLUDE",
  stage: "已完成",
  before,
});
const internal = newItem({
  kind: "internal",
  comment: "SENSITIVE CHECK",
  reviewer: "Internal",
  notes: "Private",
  check: source.id + "/abcd",
});
const work = {
  items: [item, internal],
  checked: [internal.check!],
  rules: "数量 = amount",
};
test("paste preview parses bilingual headers, multiline, lists, editor and decimal continuation", () => {
  const rows = parseComments(
    "Editor:\n• Editor's concern\nReviewer #1:\nMajor comments:\nComment 1: Clarify this.\n0.35 is below the previous result.\n2. Second.\n审稿人 2：意见 1：请核查。\n（2）检查\n问题3\n新一条",
    "R1",
  );
  assert.equal(rows.length, 6);
  assert.equal(rows[0].reviewer, "Editor");
  assert.equal(rows[1].reviewer, "Reviewer 1");
  assert.equal(
    rows[1].comment,
    "Clarify this.\n0.35 is below the previous result.",
  );
  assert.deepEqual(rows[3], {
    reviewer: "审稿人 2",
    number: "1",
    comment: "请核查。",
  });
  assert.equal(rows[5].number, "3");
  assert.equal(parseComments(sampleComments, "R1").length, 4);
});
test("identical comments in a new round are distinct, within-round duplicates are disclosed", () => {
  const incoming = parseComments(
    "Reviewer #1\n1. A & B <data>?\n2. A & B <data>?",
    "R",
  );
  assert.deepEqual(
    prepareBatch(incoming, 1, [item]).map((r) => r.duplicate),
    [true, true],
  );
  assert.deepEqual(
    prepareBatch(incoming, 2, [item]).map((r) => r.duplicate),
    [false, true],
  );
});
test("v2 round trip stores private notes and accurate links, v1 files are still readable", () => {
  const raw = snapshot([source], [], work);
  const result = restore(raw);
  assert.deepEqual(
    JSON.parse(JSON.stringify(result.desk)),
    JSON.parse(JSON.stringify(work)),
  );
  const legacy = JSON.parse(raw);
  delete legacy.desk;
  legacy.version = 1;
  assert.deepEqual(restore(JSON.stringify(legacy)).desk, emptyDesk());
  assert.equal(
    restore(
      snapshot([], [], {
        ...emptyDesk(),
        items: [newItem({ comment: "Only a letter." })],
      }),
    ).desk.items.length,
    1,
  );
  const detached = detach(result.desk, source.id);
  assert.equal(detached.items[0].before, undefined);
  assert.equal(detached.items[0].en, item.en);
  assert.equal(detached.items[1].check, undefined);
  assert.equal(detached.checked.length, 0);
});
test("crafted or stale references, duplicate IDs, excessive text and unknown states are rejected", () => {
  const valid = (other: unknown) =>
    validateDesk({ ...work, items: [other] }, () => manuscript);
  for (const diff of [
    { stage: "invalid" },
    { kind: "other" },
    { notes: "x".repeat(4001) },
    { round: 0 },
    { number: " " },
    { before: { ...before, quote: "not present" } },
    { comment: null },
  ])
    assert.throws(() => valid({ ...item, ...diff }));
  assert.throws(() =>
    validateDesk({ ...work, items: [item, item] }, () => manuscript),
  );
  assert.throws(() => restore(snapshot([], [], work)));
  assert.throws(() => parseComments("a".repeat(120001), "R"));
});
test("native Word and Markdown exports exclude private checks, notes and unrequested languages", () => {
  const sheet = responseSheet(
    [item, internal, newItem({ comment: "OTHER ROUND", round: 2 })],
    { round: 1, locale: "en", excerpts: false, title: "Dry test <draft>" },
  );
  assert.equal(sheet.count, 1);
  assert.equal(sheet.missing, 0);
  const md = responseMarkdown(sheet);
  const pkg = unzipSync(new Uint8Array(responseDocx(sheet)));
  const xml = strFromU8(pkg["word/document.xml"]);
  assert.equal(Object.keys(pkg).length, 5);
  for (const out of [md, xml])
    for (const secret of [
      "OTHER ROUND",
      "DO NOT INCLUDE",
      "SENSITIVE CHECK",
      "请核对数据",
      "18 stations",
      source.name,
    ])
      assert.ok(!out.includes(secret));
  assert.ok(
    xml.includes("<w:tbl>") &&
      xml.includes("A &amp; B &lt;results&gt;") &&
      xml.includes("<w:br/>"),
  );
  assert.ok(!md.includes("<data>"));
  assert.ok(
    !Object.values(pkg).some((part) =>
      strFromU8(part).includes('TargetMode="External"'),
    ),
  );
});
test("unfinished replies are visible drafts and optional linked text is explicit", () => {
  const sheet = responseSheet([{ ...item, zh: "", stage: "修改中" }], {
    round: 0,
    locale: "both",
    excerpts: true,
    title: "",
  });
  const doc = responseMarkdown(sheet);
  assert.equal(sheet.missing, 1);
  assert.match(doc, /工作草稿/);
  assert.match(doc, /待填写/);
  assert.match(doc, /18 stations/);
  assert.ok(!doc.includes(source.name));
});

test("reviewer headings and explicitly delimited subcomments keep their IDs", () => {
  const items = parseComments(
    "**Reviewer #2 (Comments to the Author):**\nComment 1.1: Source?\n1.2: Cite the series.\n0.15 was reported.\nQ2: Why?",
    "Editor",
  );
  assert.deepEqual(
    items.map((x) => [x.reviewer, x.number]),
    [
      ["Reviewer 2", "1.1"],
      ["Reviewer 2", "1.2"],
      ["Reviewer 2", "2"],
    ],
  );
  assert.match(items[1].comment, /0\.15/u);
});

import { parseLetter } from "../src/lib/desk";
test("response mode separates original requests from long answers, general remarks and table rows", () => {
  const rows = parseLetter(
    "Dear editor\nReviewer #1:\nGeneral remarks\n1. Check units.\nWe thank the reviewer.\n12 | 4.5\n2. Explain the sampling.\nResponse: Detailed here.\nReviewer #2:\n1. Check dates.\nWe appreciate the comment.",
    "Other",
  );
  assert.deepEqual(
    rows.map((x) => x.comment),
    ["Check units.", "Explain the sampling.", "Check dates."],
  );
  assert.equal(rows[0].reply, "We thank the reviewer.\n12 | 4.5");
  assert.equal(rows[2].number, "1");
});

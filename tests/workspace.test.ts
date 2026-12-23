import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  Collection,
  restore,
  snapshot,
  type Source,
  pieces,
} from "../src/lib/workspace";
import { evidenceText, reviewText } from "../src/lib/export";
import { compare } from "../src/lib/compare";
import { SearchIndex } from "../src/lib/text";
import { retrieve as oldSearch } from "./reference";
import { synthetic } from "../scripts/benchmark";
const doc = (content: string): Source => ({
  name: "研究稿.pdf",
  id: randomUUID(),
  size: Buffer.byteLength(content),
  pages: 5,
  chunks: 1,
  indexed: true,
  uploadedAt: new Date().toISOString(),
  hash: createHash("sha256").update(content).digest("hex"),
  parts: [{ page: 3, content }],
});
test("offline workspace round-trip keeps notes, location and separate document IDs", () => {
  const a = doc("夜间气温为 −0.73 °C。"),
    b = doc("夜间气温为 0.73 °C。");
  const notes = [{ docId: b.id, position: 1, note: "核对符号 <private>" }];
  const stored = snapshot([a, b], notes);
  const { shelf, pins } = restore(stored);
  assert.equal(shelf.index.size, 2);
  assert.equal(shelf.get(a.id)?.indexed, false);
  assert.equal(pins[0].note, notes[0].note);
  const text = evidenceText(shelf.docs, pins, []);
  assert.ok(
    text.includes(b.hash) &&
      text.includes("第 3 页") &&
      text.includes("\\<private\\>") &&
      !text.includes(a.hash),
  );
  const review = reviewText(a, b, compare(pieces(a), pieces(b)));
  assert.ok(
    review.includes("正负号变化") &&
      review.includes(a.hash) &&
      review.includes(b.hash),
  );
});
test("invalid workspaces and duplicates fail before replacing the current library", () => {
  const a = doc("原始内容");
  const active = new Collection([a]);
  assert.throws(() => active.add({ ...a, id: randomUUID() }));
  assert.throws(() =>
    restore(snapshot([a], [{ docId: a.id, position: 9, note: "bad" }])),
  );
  assert.throws(() =>
    restore(snapshot([{ ...a, parts: [{ page: 0, content: "bad" }] }], [])),
  );
  assert.throws(() => restore('{"sources":[]}'));
  assert.equal(active.index.size, 1);
});
test("search matches linear BM25 after filtering sources and after appending new ones", () => {
  const all = synthetic(240);
  const index = new SearchIndex(all.slice(0, 80));
  index.add(all.slice(80));
  const subset = new Set(["case001", "case004", "case008"]);
  const sample = all.filter((x) => subset.has(x.docId));
  for (const q of [
    "雨",
    "夜间",
    "case001",
    "青浦",
    "rainfall",
    "soil moisture",
    "不存在的条件",
  ]) {
    assert.deepEqual(index.search(q, subset, 5), oldSearch(sample, q));
  }
  assert.equal(index.search("soil", new Set()).sources.length, 0);
});
test("quoted terms support literal signed values and punctuation", () => {
  const a = doc("本月记录为 −0.73 °C。"),
    b = doc("本月记录为 0.73 °C。");
  const shelf = new Collection([a, b]);
  assert.deepEqual(
    shelf.index.search("“−0.73 °C”").sources.map((x) => x.docId),
    [a.id],
  );
  assert.ok(!shelf.index.search('"−0.73"', new Set([b.id])).sources.length);
});

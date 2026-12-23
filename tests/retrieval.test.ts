import test from "node:test";
import assert from "node:assert/strict";
import { splitPages, tokenize, retrieve, cosine } from "../src/lib/text";
import { chatEvents, markdown } from "../src/lib/client";
import { lines } from "../src/lib/ollama";
import type { Chunk } from "../src/lib/types";

function chunk(content: string, id = "one", vector?: number[]): Chunk {
  return {
    name: "paper.pdf",
    position: 1,
    page: 3,
    content,
    docId: id,
    vector,
  };
}

test("bilingual tokenizer retains short indices and Han pairs", () => {
  const tokens = tokenize("R95p和城区 rainfall 的 UI 与 VI");
  for (const s of ["r95p", "城区", "rainfall", "ui", "vi"])
    assert.ok(tokens.includes(s));
});

test("one-document BM25 still finds a single short source", () => {
  const passages = [chunk("长江流域的极端降雨量与湿度")];
  assert.equal(retrieve(passages, "降雨量是多少").sources[0].page, 3);
  assert.equal(retrieve(passages, "雨").sources.length, 1);
  assert.equal(retrieve(passages, "ocean temperature").sources.length, 0);
  assert.equal(retrieve([], "none").sources.length, 0);
});

test("overlap is bounded, Unicode-safe, and never crosses a page", () => {
  const parts = splitPages(
    [
      { page: 1, content: "云🌳".repeat(1000) },
      { page: 2, content: "End" },
    ],
    100,
    20,
  );
  assert.ok(parts.length > 15 && parts.length < 40);
  assert.ok(parts.every((p) => Array.from(p.content).length <= 100));
  assert.equal(
    Array.from(parts[0].content).slice(-20).join(""),
    Array.from(parts[1].content).slice(0, 20).join(""),
  );
  assert.deepEqual(parts.at(-1), { page: 2, content: "End" });
  assert.throws(() => splitPages([], 10, 10));
});

test("semantic fallback, dimension mismatch and source serialization", () => {
  const a = chunk("water", "one", [1, 0]);
  const b = chunk("降雨", "two", [0, 1]);
  assert.equal(cosine([0], [2]), 0);
  assert.equal(cosine([1, 0], [1]), 0);
  const result = retrieve([a, b], "precipitation", [0, 1]);
  assert.equal(result.mode, "hybrid");
  assert.deepEqual(
    result.sources.map((s) => s.docId),
    ["two"],
  );
  assert.ok(!("vector" in result.sources[0]));
  assert.equal(retrieve([a, b], "降雨", [0]).mode, "bm25");
  assert.equal(retrieve([a, b], "water").sources[0].content, "water");
});

test("valid UTF-8 and JSON survive arbitrary transport boundaries", async () => {
  function bytes(value: string) {
    const data = new TextEncoder().encode(value);
    return new ReadableStream<Uint8Array>({
      start(c) {
        for (const b of data) c.enqueue(Uint8Array.of(b));
        c.close();
      },
    });
  }
  const parsed = [];
  for await (const line of lines(bytes('{"response":"雨"}\n{"done":true}')))
    parsed.push(JSON.parse(line));
  assert.deepEqual(parsed, [{ response: "雨" }, { done: true }]);
  const output = [];
  for await (const item of chatEvents(
    new Response(
      bytes(
        'data: {"type":"token","text":"云☀"}\r\n\r\ndata: {"type":"done","generated":true}\n\n',
      ),
    ),
  ))
    output.push(item);
  assert.deepEqual(output, [
    { type: "token", text: "云☀" },
    { type: "done", generated: true },
  ]);
});

test("Markdown includes evidence and escapes embedded HTML", () => {
  const md = markdown([
    {
      question: "test",
      answer: "answer",
      sources: [chunk("<div>observed</div>")],
    },
  ]);
  assert.match(md, /第 3 页/);
  assert.ok(md.includes("\\<div\\>observed"));
});

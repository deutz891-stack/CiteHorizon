import test from "node:test";
import assert from "node:assert/strict";
import { compare } from "../src/lib/compare";
import { demo } from "../src/lib/demo";
import { type Evidence } from "../src/lib/types";

const line = (content: string, docId = "a", position = 1): Evidence => ({
  docId,
  position,
  page: 2,
  name: docId + ".pdf",
  content,
});
const inspect = (a: string, b: string) => compare([line(a)], [line(b, "b")]);

test("demo shows sign, value and converted units in separate rows", () => {
  const changes = inspect(demo[0].text, demo[1].text);
  assert.deepEqual(
    changes.map((c) => c.state),
    ["sign", "value", "converted", "same", "same", "same", "same"],
  );
  for (const c of changes)
    for (const q of [c.a!, c.b!]) {
      assert.equal(q.line.slice(q.start, q.end), q.raw);
      assert.equal(q.source.page, 2);
    }
});
test("units, percent, groups and scientific notation", () => {
  for (const [a, b, status] of [
    ["+0.82 °C", "−0.82 ℃", "sign"],
    ["422.0 mm", "0.422 m", "converted"],
    ["−8.3E-3", "8.3e-3", "sign"],
    ["2,321", "2321", "same"],
    ["15％", "15.0%", "same"],
    ["2%", "2 个", "unit"],
    ["1 ha", "10000 m²", "converted"],
    ["3 mm", "3 cm", "unit"],
    ["20 秒", "1 min", "unit"],
    ["0.4", "0.40001", "value"],
  ]) {
    const res = inspect("观测指标为 " + a + "。", "观测指标为 " + b + "。");
    assert.equal(res.length, 1, JSON.stringify({ a, b }));
    assert.equal(res[0].state, status, a + " vs " + b);
  }
});
test("changed qualifiers, different years and differing threshold operators stay unpaired", () => {
  for (const [a, b] of [
    ["城区降雨量为 130 mm。", "郊区降雨量为 120 mm。"],
    ["2014 年降雨量为 110 mm。", "2018 年降雨量为 80 mm。"],
    ["Rainfall p < 0.05", "Rainfall p > 0.05"],
  ]) {
    const result = inspect(a, b);
    assert.ok(result.length >= 2);
    assert.ok(result.every((p) => p.state === "unpaired"));
  }
});
test("ambiguous repeated indicators are never forced into pairs", () => {
  const result = inspect("温度为 2 °C。温度为 3 °C。", "温度为 4 °C。");
  assert.equal(result.length, 3);
  assert.ok(result.every((p) => p.state === "unpaired"));
});
test("multiple values retain their order without turning R95p into a measurement", () => {
  const x = inspect(
    "The R95p range was 3.1 to 5.2 mm.",
    "The R95p range was 3.1 to 5.7 mm.",
  );
  assert.equal(x.length, 2);
  assert.equal(x[0].a!.raw, "5.2 mm");
  assert.equal(x[1].state, "same");
});
test("adjacent overlapping chunks do not duplicate a match", () => {
  const r = compare(
    [line("温度为 3 °C。"), line("温度为 3 °C。", "a", 2)],
    [line("温度为 4 °C。", "b")],
  );
  assert.deepEqual(
    r.map((x) => x.state),
    ["value"],
  );
});

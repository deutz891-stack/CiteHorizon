import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { audit } from "../src/lib/audit";
import { aliases } from "../src/lib/audit-model";
import { examplePaper } from "../src/lib/demo";
import { splitPages } from "../src/lib/text";

function scan(content: string, rules = "") {
  return audit({
    docs: [{ id: randomUUID(), parts: splitPages([{ page: null, content }]) }],
    rules,
  });
}
test("the teaching paper contains six deliberate conflicts, five matches and no fabricated sources", () => {
  const result = scan(examplePaper.text);
  assert.equal(result.rows.filter((r) => r.status === "check").length, 6);
  assert.deepEqual(
    result.rows
      .filter((r) => r.status === "match")
      .map((r) => r.label)
      .sort(),
    ["图 1", "表 1", "文献 [1]", "植被覆盖率", "年均降水量"].sort(),
  );
  assert.equal(result.rows[0].reason, "正负号不同");
  for (const row of result.rows)
    for (const spot of row.places)
      assert.ok(examplePaper.text.includes(spot.quote));
});
test("numbers and ranges work across Chinese and English headings and per-page source links", () => {
  const docs = [
    {
      id: randomUUID(),
      parts: [
        {
          page: 1,
          content:
            "Abstract\nWe studied 144 cities from 2000 to 2019. The sample size was 2,880.",
        },
        {
          page: 7,
          content:
            "2. 方法\n覆盖 140 个城市，时间跨度为 2000–2018 年。n=2,800。",
        },
      ],
    },
  ];
  const result = audit({ docs, rules: "" });
  assert.equal(result.rows.length, 3);
  for (const r of result.rows) {
    assert.equal(r.status, "check");
    assert.deepEqual(
      r.places.map((p) => [p.page, p.position, p.section]),
      [
        [1, 1, "摘要"],
        [7, 2, "方法"],
      ],
    );
  }
  assert.deepEqual(
    result.rows.find((r) => r.label === "样本量")?.places.map((p) => p.value),
    ["2,880", "2,800"],
  );
});
test("literal user aliases link a supplement and keep a stable decision until evidence changes", () => {
  const main = {
    id: randomUUID(),
    parts: [{ page: null, content: "摘要\n河流深度为 10 mm。" }],
  };
  const supplement = {
    id: randomUUID(),
    parts: [{ page: null, content: "River (X)+ depth (cm) | 1" }],
  };
  const run = () =>
    audit({ docs: [main, supplement], rules: "河流深度 = River (X)+ depth" });
  const first = run().rows[0];
  assert.equal(first.reason, "换算后相同");
  assert.equal(first.key, run().rows[0].key);
  assert.equal(first.places[1].section, "表格");
  supplement.parts[0].content = "River (X)+ depth (cm) | 2";
  const next = run().rows[0];
  assert.equal(next.status, "check");
  assert.notEqual(next.key, first.key);
  assert.throws(() => aliases("one = rain\ntwo = rain"));
  assert.throws(() => aliases("=="));
});
test("subgroups, years, decimals, temperature, rates and missing units", () => {
  const r = scan(
    "对照组样本量为 30，实验组样本量为 45。\n2020年降水量为 400 mm。\n2021年降水量为 440 mm。\n平均气温为 +0.34 ℃。\nMean temperature was −0.34 °C.\n年均降水量为 100 mm/year。\n年均降水量为 100 mm/day。\n径流量为 12 mm。\n径流量为 12。",
  ).rows;
  assert.equal(r.find((x) => x.label === "平均气温")?.reason, "正负号不同");
  assert.equal(
    r.find((x) => x.label === "年均降水量")?.reason,
    "单位不同或缺失",
  );
  assert.equal(r.find((x) => x.label === "径流量")?.reason, "单位不同或缺失");
  assert.equal(r.filter((x) => x.status === "single").length, 4);
});
test("captions, ranges and numbered bibliography never consume measurements in references", () => {
  const result = scan(
    "Figures 1–3 show the areas [1,3–5].\nFig. 1. Sample sites\nFigure 2. Sites\n图3 城市\n图3 重复标题\n参考文献\n[1] 样本量为 320\n[3] Text\n[5] Other",
  );
  assert.equal(
    result.rows.find((r) => r.label === "图 3")?.reason,
    "图题或表题重复出现",
  );
  assert.equal(
    result.rows.find((r) => r.label === "文献 [4]")?.reason,
    "未找到对应的编号条目",
  );
  assert.equal(result.rows.filter((r) => r.status === "check").length, 2);
  assert.equal(result.rows.filter((r) => r.topic === "数值与单位").length, 0);
  assert.equal(scan("See [1–9999].").skippedRanges, 1);
});
test("overlapping windows count a caption once, even after astral characters", () => {
  const body =
    "摘要\n参考图 1。\n" +
    "🌿".repeat(745) +
    "\n图 1. 位置\n" +
    "x".repeat(200);
  const r = scan(body).rows.find((r) => r.label === "图 1")!;
  assert.equal(r.total, 2);
  assert.equal(r.status, "match");
});
test("a Chinese and English expansion are not mistaken for two conflicting definitions", () => {
  const r = scan(
    "植被覆盖度（FVC）\nFractional vegetation cover (FVC)\n植被覆盖度（FVC）\nThe forest volume coefficient (FVC)",
  );
  assert.deepEqual(
    r.rows.map((x) => x.status),
    ["check", "match"],
  );
});
test("no repeated quantities is not an all-clear", () => {
  assert.equal(scan("Abstract\nNo measurements").rows.length, 0);
  assert.equal(scan("The sample size was 500.").rows[0].status, "single");
});

test("figure lists, supplementary identifiers and captions after the reference list", () => {
  const r = scan(
    "As shown in Figures 1, 2 and 3 and Tables S1–S2.\n参考文献\n[1] Example\nFigure captions\nFig. 1. A\n图 2. B\nFigure 3. C\nTable S1. D\nTable S2. E",
  );
  const figures = r.rows.filter((p) => p.topic === "图表编号");
  assert.equal(figures.length, 5);
  assert.equal(figures.filter((p) => p.status === "match").length, 5);
});

test("longitudinal and subgroup denominators stay distinct", () => {
  const r = scan(
    "We studied 120 cities from 2012–2021. 16 cities were identified with changes.\nEarly stage (N = 50). Low Group (N = 30). High Group (N = 40).\nInitial period (2012–2014) and ending period (2019–2021).",
  );
  assert.equal(r.rows.filter((row) => row.status === "check").length, 0);
});
test("English author years resolve dual authors and flag missing entries", () => {
  const r = scan(
    "See (Moss and Bay, 2011; Moss et al., 2011; Vale, 2014).\nReferences\nMoss, A., Bay, B., 2011. Test\nMoss, C., May, D., Fay, E., 2011. Test",
  );
  assert.deepEqual(
    r.rows.filter((x) => x.status === "check").map((x) => x.label),
    ["Vale (2014)"],
  );
  assert.equal(r.rows.filter((x) => x.status === "match").length, 2);
});

test("table keys include the column and table identifier", () => {
  const report = scan(
    "See Tables 1 and 2.\nTable 1. First\nBand | Count | Rate\nCoastal | 21 | 32\nTable 2. Second\nBand | Count | Rate\nCoastal | 44 | 23",
  );
  assert.equal(report.rows.filter((r) => r.status === "check").length, 0);
  assert.equal(
    report.rows.filter((r) => r.label.includes("Coastal")).length,
    4,
  );
});

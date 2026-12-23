import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { cpus } from "node:os";
import { SearchIndex } from "../src/lib/text";
import { retrieve as linear } from "../tests/reference";
import type { Chunk } from "../src/lib/types";

const places = ["青浦", "月川", "岚山", "宁港", "星湾", "雁江", "芦洲", "东河"];
const metrics = [
  "地表温度",
  "夜间气温",
  "植被覆盖率",
  "雨季降水量",
  "风速",
  "相对湿度",
  "径流深",
  "土壤含水量",
  "辐射强度",
  "极端天气",
];
const queries = [
  "夜间气温",
  "soil moisture",
  "月川 径流深",
  "rainfall estuary",
  "case019",
  "R95p",
  "雁江 植被覆盖率",
  "albedo",
  "无匹配词",
  "河口",
  "case097",
  "样本",
];
export function synthetic(size: number): Chunk[] {
  return Array.from({ length: size }, (_, i) => {
    const id = "case" + String(Math.floor(i / 20)).padStart(3, "0");
    const site = places[(i * 17 + Math.floor(i / 10)) % places.length];
    const topic = metrics[(i * 7 + Math.floor(i / 11)) % metrics.length];
    const content = Array.from(
      { length: 4 },
      (_, j) =>
        `${site}样本 ${id}，第 ${i + j} 次调查记录。${topic}变化为 ${(i % 80) + j / 10}。${i % 9 === 0 ? "河口观测站" : "固定监测点"}按月汇总结果，剔除缺测日期。 ${["Rainfall in the estuary.", "Urban surface albedo.", "Observed soil moisture.", "Wet day index R95p."][i % 4]} Seasonal summaries use a fixed sampling window.`,
    ).join("\n");
    return {
      name: id + ".txt",
      docId: id,
      page: null,
      position: (i % 20) + 1,
      content,
    };
  });
}
function quantile(values: number[], pct: number) {
  return +[...values]
    .sort((a, b) => a - b)
    [Math.ceil(pct * values.length) - 1].toFixed(3);
}
function check(size: number, rounds: number) {
  const data = synthetic(size);
  const start = performance.now();
  const index = new SearchIndex(data);
  const buildMs = performance.now() - start;
  const all = new Set(data.map((c) => c.docId));
  const slow: number[] = [],
    fast: number[] = [];
  for (const query of queries.slice(0, 2)) {
    linear(data, query);
    index.search(query, all, 5);
  }
  for (let i = 0; i < rounds; i++)
    for (const q of queries) {
      const t = performance.now();
      const a = linear(data, q);
      const next = performance.now();
      const b = index.search(q, all, 5);
      const end = performance.now();
      assert.deepEqual(b, a, q);
      slow.push(next - t);
      fast.push(end - next);
    }
  console.log(
    JSON.stringify({
      size,
      charsPerPassage: Math.round(
        data.reduce((s, c) => s + c.content.length, 0) / data.length,
      ),
      buildMs: +buildMs.toFixed(1),
      queries: fast.length,
      linearMedianMs: quantile(slow, 0.5),
      indexedMedianMs: quantile(fast, 0.5),
      linearP95Ms: quantile(slow, 0.95),
      indexedP95Ms: quantile(fast, 0.95),
      identicalTopFive: true,
    }),
  );
}
if (process.argv[1]?.match(/(?:^|[\\/])benchmark\.(ts|js|mjs)$/)) {
  console.log(process.version, process.platform, cpus()[0].model);
  for (const n of [200, 1000, 4000]) check(n, 3);
}

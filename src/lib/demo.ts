// Both documents are fictional. Each change is deliberate.
export const demo = [
  {
    name: "雾湾河口观测 · 初稿.md",
    text: [
      "# 雾湾河口观测简报 · 初稿",
      "教学示例，以下地名和记录均为虚构。",
      "夜间气温距平为 +0.36 °C。雨季累计降水量为 420 mm。",
      "河口年均径流深为 268 mm。植被覆盖率为 38.5%。",
      "水文监测站共 18 座。采样间隔为 30 分钟。",
      "监测范围仅限于河口平原。雨量站缺测时不使用临近站代填。",
      "The field team sampled the estuary plain at 30 minute intervals.",
    ].join("\n\n"),
  },
  {
    name: "雾湾河口观测 · 修订稿.txt",
    text: [
      "雾湾河口观测简报 · 修订稿",
      "教学示例，以下地名和记录均为虚构。",
      "夜间气温距平为 −0.36 °C。雨季累计降水量为 42 cm。",
      "河口年均径流深为 286 mm。植被覆盖率为 38.5%。",
      "水文监测站共 18 座。采样间隔为 30 分钟。",
      "监测范围仅限于河口平原。剔除受潮汐倒灌影响的异常测次。",
      "The field team sampled the estuary plain at 30 minute intervals.",
    ].join("\n\n"),
  },
];
export const suggestions = [
  "夜间气温距平",
  "年均径流深",
  "监测范围",
  "estuary plain",
];

export const examplePaper = {
  name: "雾湾河口 · 全文检查示例.md",
  text: `# 雾湾河口的降水与夜间气温
虚构教学稿。地名、数值和参考条目均为模拟内容，特意保留了多处差异。

## 摘要
2010—2020 年，研究覆盖 18 个监测站。夜间气温距平为 +0.36 °C。
年均降水量为 420 mm。植被覆盖率为 38.5%。

## 方法
研究时段为 2010–2021 年。站点数为 16。选址方法见图 1 和文献 [1, 2]。
We calculated the leaf area index (LAI) for each station.

## 结果
夜间气温距平为 −0.36 °C，空间分布见图 2。主要指标见表 1。
We also report the local aridity index (LAI).
图 1. 雾湾河口站点分布
表 1. 汇总结果
| 指标 | 数值 |
| 年均降水量 | 42 cm |
| 植被覆盖率 | 38.5% |

## 参考文献
[1] 示例作者. 雾湾观测设计（虚构条目）.`,
};
export const sampleComments = `Reviewer #1
1. The abstract reports a positive temperature anomaly, but the results show a negative value. Please verify the sign.
2. How many monitoring stations were included in the analysis?
Please explain the selection criteria.

审稿人 2
意见 1：请核对摘要和方法中的观测时段。
意见 2：文中提到图 2，请补充相应图题或更正引用。`;

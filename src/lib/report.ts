import { literal, quote } from "./export";
import type { AuditReport } from "./audit-model";
import { type Source, toEvidence } from "./workspace";
import { where } from "./client";
export function auditMarkdown(
  report: AuditReport,
  docs: Map<string, Source>,
  marked: Set<string>,
) {
  const lines = [
    "# 天衡 · 论文全文一致性检查",
    "按规则提取，供人工复核。未检查图片和无法提取的内容。支持方括号数字与部分英文作者年份引文。缺失条目、组别差异与表格排版都需回到原件确认。",
    "## 检查范围",
  ];
  for (const [n, id] of report.sources.entries()) {
    const doc = docs.get(id)!;
    lines.push(
      (n === 0 ? "主稿" : "补充材料") +
        "　" +
        literal(doc.name) +
        "  \nSHA-256 `" +
        doc.hash +
        "`",
    );
  }
  if (report.rules.trim()) lines.push("### 自定义指标", quote(report.rules));
  if (report.skippedRanges)
    lines.push("未展开的编号范围共 " + report.skippedRanges + " 处。");
  const kinds = {
    check: "待核查",
    match: "相符",
    single: "单次出现",
    checked: "已核查",
  };
  for (const [id, label] of Object.entries(kinds)) {
    const list = report.rows.filter(
      (row) => (marked.has(row.key) ? "checked" : row.status) === id,
    );
    lines.push("## " + label + "（" + list.length + "）");
    for (const row of list) {
      lines.push(
        "### " + row.topic + " · " + literal(row.label) + " · " + row.reason,
      );
      if (row.total > row.places.length)
        lines.push(
          "共 " + row.total + " 处，列出其中 " + row.places.length + " 处。",
        );
      for (const place of row.places) {
        const source = toEvidence(docs.get(place.docId)!, place.position);
        lines.push(
          "**" +
            literal(place.value) +
            "** · " +
            place.section +
            " · " +
            literal(source.name) +
            " · " +
            where(source),
          quote(place.quote),
        );
      }
    }
  }
  return lines.join("\n\n") + "\n";
}

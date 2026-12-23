import { where, markdown, type Turn } from "./client";
import { type Source, type Pin, toEvidence } from "./workspace";
import { captions, type Pair } from "./compare";

export function save(
  name: string,
  content: string | ArrayBuffer,
  format = "text/markdown",
) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([content], {
      type: format + (typeof content === "string" ? ";charset=utf-8" : ""),
    }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export const literal = (text: string) =>
  text.replace(/[\\`*_[\]<>#!|]/gu, "\\$&").replace(/^\s*[-+>]/gmu, "\\$&");
export const quote = (text: string) =>
  "> " + literal(text).replace(/\r?\n/gu, "\n> ");
export function evidenceText(docs: Source[], pins: Pin[], turns: Turn[]) {
  const files = new Map(docs.map((d) => [d.id, d]));
  const notes: string[] = ["# CiteHorizon · 证据笔记"];
  for (const [i, pin] of pins.entries()) {
    const source = files.get(pin.docId);
    if (!source) continue;
    const ref = toEvidence(source, pin.position);
    notes.push(
      `## ${i + 1}. ${literal(source.name)} · ${where(ref)}`,
      quote(ref.content),
    );
    if (pin.note.trim()) notes.push("**笔记**　" + literal(pin.note));
    notes.push("文件 SHA-256  `" + source.hash + "`");
  }
  if (turns.length)
    notes.push(
      "## 问答记录",
      markdown(turns)
        .replace(/^# CiteHorizon\s+/u, "")
        .replace(/^## /gmu, "### "),
    );
  return notes.join("\n\n") + "\n";
}

export function reviewText(a: Source, b: Source, pairs: Pair[]) {
  const lines = [
    "# CiteHorizon · 双稿核对",
    "自动配对只提供线索，请结合原文确认。此文件包含导出时筛选的项目。",
    "A · " + literal(a.name) + "  \nSHA-256 `" + a.hash + "`",
    "B · " + literal(b.name) + "  \nSHA-256 `" + b.hash + "`",
  ];
  pairs.forEach((row, i) => {
    lines.push(
      "## " +
        (i + 1) +
        ". " +
        literal((row.a ?? row.b)!.label) +
        " · " +
        captions[row.state],
    );
    for (const [letter, part] of [
      ["A", row.a],
      ["B", row.b],
    ] as const)
      if (part)
        lines.push(
          letter + " · **" + literal(part.raw) + "** · " + where(part.source),
          quote(part.line),
        );
  });
  return lines.join("\n\n") + "\n";
}

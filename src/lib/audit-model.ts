import type { Link } from "./desk";
import type { Source } from "./workspace";
export const topics = [
  "数值与单位",
  "研究时段",
  "图表编号",
  "文献引用",
  "缩写定义",
] as const;
export type Topic = (typeof topics)[number];
export type Place = Link & {
  section: string;
  page: number | null;
  value: string;
  hit?: string;
};
export type Finding = {
  key: string;
  topic: Topic;
  label: string;
  status: "check" | "match" | "single";
  reason: string;
  places: Place[];
  total: number;
};
export type AuditReport = {
  rows: Finding[];
  sources: string[];
  rules: string;
  sections: string[];
  characters: number;
  elapsed: number;
  skippedRanges: number;
};
export type AuditRequest = {
  docs: Pick<Source, "id" | "parts">[];
  rules: string;
};
export type AuditEvent =
  | { done: number; total: number }
  | { result: AuditReport }
  | { error: string };

export function aliases(text: string) {
  const mapped = new Map<string, string>();
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    if (!line) continue;
    const [name, rest, ...extra] = line.split(/[=＝]/u).map((s) => s.trim());
    if (
      !name ||
      extra.length ||
      (rest !== undefined && !rest) ||
      name.length > 40
    )
      throw new Error(
        "请每行写一个指标，格式如「年降水量 = 年雨量, annual precipitation」。",
      );
    for (const a of [name, ...(rest || "").split(/[,，、]/u)].filter((a) =>
      a.trim(),
    )) {
      const term = a
        .trim()
        .normalize("NFKC")
        .toLowerCase()
        .replace(/\s+/gu, " ");
      if (term.length > 60 || !/\p{L}/u.test(term))
        throw new Error("每个别名需包含文字且不超过 60 字。");
      if (mapped.has(term) && mapped.get(term) !== name)
        throw new Error("同一别名对应了两个指标，请检查「" + term + "」。");
      mapped.set(term, name);
      if (mapped.size > 60) throw new Error("自定义指标和别名合计最多 60 个。");
    }
  }
  return mapped;
}

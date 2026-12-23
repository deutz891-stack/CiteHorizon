import type { Evidence } from "./types";

export type Quantity = {
  raw: string;
  amount: number;
  unit: string;
  line: string;
  start: number;
  end: number;
  source: Evidence;
  label: string;
};
export type State =
  | "sign"
  | "value"
  | "unit"
  | "converted"
  | "same"
  | "unpaired";
export type Pair = { key: string; a?: Quantity; b?: Quantity; state: State };
export const captions: Record<State, string> = {
  sign: "正负号变化",
  value: "数值变化",
  unit: "单位待核对",
  converted: "换算后相同",
  same: "一致",
  unpaired: "未配对",
};
const priority: State[] = [
  "sign",
  "value",
  "unit",
  "converted",
  "unpaired",
  "same",
];
export const units: Record<string, [string, number]> = {
  mm: ["length", 1],
  毫米: ["length", 1],
  cm: ["length", 10],
  厘米: ["length", 10],
  m: ["length", 1000],
  米: ["length", 1000],
  km: ["length", 1e6],
  千米: ["length", 1e6],
  公里: ["length", 1e6],
  km2: ["area", 1e6],
  平方公里: ["area", 1e6],
  平方千米: ["area", 1e6],
  m2: ["area", 1],
  平方米: ["area", 1],
  公顷: ["area", 10000],
  ha: ["area", 10000],
  "%": ["percent", 1],
  "‰": ["percent", 0.1],
  "°c": ["celsius", 1],
  摄氏度: ["celsius", 1],
  h: ["time", 3600],
  小时: ["time", 3600],
  min: ["time", 60],
  分钟: ["time", 60],
  s: ["time", 1],
  秒: ["time", 1],
  g: ["mass", 1],
  克: ["mass", 1],
  kg: ["mass", 1000],
  千克: ["mass", 1000],
  mg: ["mass", 0.001],
  pa: ["pressure", 1],
  kpa: ["pressure", 1000],
  hpa: ["pressure", 100],
};
export const numberPattern =
  /(?<![A-Za-z_\d.])([+＋−–-]?\s*(?:(?:\d{1,3}(?:[,，]\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:[Ee][+-]?\d+)?)(?:[ \t]*(平方公里|平方千米|平方米|公顷|摄氏度|毫米|厘米|千米|公里|米|分钟|小时|秒|千克|克|百分点|个|人|组|天|年|月|日|座|次|站|%|％|‰|℃|°\s*[CF]|(?:km²|km2|m²|m2|ha|kg|mg|g|mm|cm|km|m|hPa|kPa|Pa|h|min|s)(?![a-zA-Z0-9]))|)/giu;

function pieces(content: string) {
  return content
    .replace(/\r\n?/gu, "\n")
    .split(/(?<=[。；;！？!?])|(?<=\.)\s+(?=[A-Z])|\n+|\s+\|\s+(?=[\p{L}])/gu);
}

// Match a quantity only when both versions have the same textual context, count
// and ordinal. Years, digit-bearing labels and threshold operators retain meaning.
function quantities(sources: Evidence[]) {
  const map = new Map<string, Quantity[]>();
  let total = 0;
  for (const source of sources) {
    for (const sentence of pieces(source.content)) {
      const line = sentence.trim().replace(/^[#>*]+\s*/u, "");
      if (!line || line.length > 440) continue;
      const matches = [...line.matchAll(numberPattern)].filter((m) => {
        const digits = m[1].trim();
        const index = m.index! + m[0].length - m[0].trimStart().length;
        if (
          !m[2] &&
          /^[12]\d{3}$/.test(digits) &&
          Number(digits) >= 1800 &&
          Number(digits) <= 2199
        )
          return false;
        if (/^[12]\d{3}$/.test(digits) && m[2] === "年") return false;
        if (m[2] === "月" || m[2] === "日") return false;
        if (
          index === 0 &&
          /^[1-9]\d*$/.test(digits) &&
          /^[.、)]/u.test(line.slice(m.index! + m[0].length))
        )
          return false;
        if (!m[2] && /^[A-Za-z_]/.test(line.slice(m.index! + m[0].length)))
          return false;
        return true;
      });
      if (!matches.length || matches.length > 8) continue;
      let context = line;
      for (const m of [...matches].reverse())
        context =
          context.slice(0, m.index) +
          "¤" +
          context.slice(m.index! + m[0].length);
      const anchor = context
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[\s:：。.,，;；!?、'"“”()（）【】]/gu, "");
      if ((anchor.match(/\p{L}/gu)?.length ?? 0) < 2) continue;
      for (const [i, m] of matches.entries()) {
        const amount = Number(
          m[1]
            .replace(/[,，\s]/gu, "")
            .replace(/[−–]/gu, "-")
            .replace("＋", "+"),
        );
        if (!Number.isFinite(amount)) continue;
        const start = m.index! + m[0].length - m[0].trimStart().length;
        const raw = m[0].trim();
        const unit = (m[2] ?? "")
          .normalize("NFKC")
          .toLowerCase()
          .replace(/\s/g, "");
        const key = anchor + "|" + i;
        const row: Quantity = {
          raw,
          amount,
          unit,
          line,
          start,
          end: start + raw.length,
          source,
          label: (
            line
              .slice(0, start)
              .replace(
                /(?:[\s:：=，,。]*(?:为|是|达|约)|\s+(?:of|was|is)|[\s:：=，,。]+)\s*$/iu,
                "",
              )
              .trim() || context.replace(/¤/gu, "…")
          ).slice(-50),
        };
        const list = map.get(key) ?? [];
        // Overlapping chunks often repeat the same sentence.
        const previous = list.at(-1);
        const overlap =
          previous &&
          previous.line === line &&
          previous.source.page === source.page &&
          source.position === previous.source.position + 1 &&
          source.content.slice(0, 110).includes(line) &&
          previous.source.content.slice(-110).includes(line);
        if (!overlap) {
          list.push(row);
          map.set(key, list);
          total++;
          if (total > 8000)
            throw new Error("每份稿件最多对照 8,000 个数值。请拆分文件。");
        }
      }
    }
  }
  return map;
}

function classify(a: Quantity, b: Quantity): State {
  const x = units[a.unit],
    y = units[b.unit];
  if (a.unit !== b.unit && (!x || !y || x[0] !== y[0])) return "unit";
  if (a.amount * b.amount < 0) return "sign";
  if (a.unit === b.unit) return a.amount === b.amount ? "same" : "value";
  const first = a.amount * x[1],
    second = b.amount * y[1];
  const equivalent =
    Math.abs(first - second) <=
    Number.EPSILON * 8 * Math.max(Math.abs(first), Math.abs(second));
  return equivalent ? "converted" : "unit";
}

export function compare(a: Evidence[], b: Evidence[]): Pair[] {
  const left = quantities(a),
    right = quantities(b);
  const pairs: Pair[] = [];
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const old = left.get(key) ?? [],
      current = right.get(key) ?? [];
    if (old.length === 1 && current.length === 1) {
      pairs.push({
        key,
        a: old[0],
        b: current[0],
        state: classify(old[0], current[0]),
      });
    } else {
      old.forEach((q, i) =>
        pairs.push({ key: key + ":a" + i, a: q, state: "unpaired" }),
      );
      current.forEach((q, i) =>
        pairs.push({ key: key + ":b" + i, b: q, state: "unpaired" }),
      );
    }
  }
  return pairs.sort(
    (x, y) => priority.indexOf(x.state) - priority.indexOf(y.state),
  );
}

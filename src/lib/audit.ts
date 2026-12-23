import {
  aliases,
  type AuditRequest,
  type AuditReport,
  type Finding,
  type Place,
  type Topic,
} from "./audit-model";
import { numberPattern, units } from "./compare";

type Observation = Place & {
  role?: "definition" | "mention";
  number?: number;
  unit?: string;
  kind?: string;
};
type Group = { label: string; topic: Topic; values: Observation[] };
const titles = [
  ["摘要", "摘要|abstract|summary"],
  ["引言", "引言|前言|introduction|background"],
  [
    "方法",
    "材料与方法|资料与方法|研究方法|数据与方法|方法|材料和方法|研究区与数据|研究区|数据来源|materials? and methods?|data and methods?|methods?|methodology|study area",
  ],
  ["结果", "结果与讨论|研究结果|结果|results?(?: and discussion)?|findings"],
  ["讨论", "讨论|discussion"],
  ["结论", "结论与展望|结论|conclusions?"],
  ["参考文献", "参考文献|引用文献|references|bibliography|literature cited"],
  [
    "图表标题",
    "图题|表题|图注|图表标题|figure captions?|figure legends?|tables? and figures?",
  ],
  [
    "补充材料",
    "附录|补充材料|补充信息|supporting information|supplementary (?:materials?|information|data)|appendix",
  ],
].map(([name, expr]) => ({
  name,
  re: new RegExp(
    "^(?:[0-9]+(?:[.][0-9]+)*[.、]?[ \\t]*)?(?:" + expr + ")(?=$|[:：.。\\s])",
    "iu",
  ),
}));
const ranges =
  /(?<!\d)((?:18|19|20|21)\d{2})\s*年?\s*(?:至|到|[-−–—~～]|to|through)\s*((?:18|19|20|21)\d{2})年?(?!\d)/giu;
const figure =
  /(?:\b(fig(?:ure)?s?|tables?)\.?|(图|表))\s*([sS]?\d{1,4})(?!\d)(?:[a-z]\b)?/giu;
const valueLabels: Record<string, string[]> = {
  样本量: [
    "样本数",
    "观测样本量",
    "总样本量",
    "总样本数",
    "sample size",
    "sample count",
    "total sample size",
    "n",
  ],
  观测数: ["观测值数量", "观测值数", "number of observations", "observations"],
  城市数: ["城市数量", "研究城市数量", "number of cities", "cities"],
  站点数: [
    "测站数",
    "监测站数",
    "站点数量",
    "观测站数量",
    "监测站数量",
    "number of stations",
    "stations",
  ],
  年降水量: ["年降雨量", "年雨量", "annual precipitation", "annual rainfall"],
  年均降水量: [
    "年均降雨量",
    "年平均降水量",
    "年平均降雨量",
    "mean annual rainfall",
    "mean annual precipitation",
  ],
  降水量: ["降雨量", "rainfall", "precipitation"],
  夜间气温距平: ["夜间温度距平", "nighttime temperature anomaly"],
  平均气温: ["平均温度", "mean temperature"],
  植被覆盖率: ["植被覆盖度", "vegetation cover", "fractional vegetation cover"],
  准确率: ["accuracy"],
  相关系数: ["correlation coefficient"],
  决定系数: ["r2", "r^2", "r²"],
  研究区面积: ["study area"],
  均方根误差: ["rmse", "root mean square error"],
  平均绝对误差: ["mae", "mean absolute error"],
  中位随访时间: ["median follow-up"],
};
const standard = new Map<string, string>();
for (const [label, words] of Object.entries(valueLabels))
  for (const word of [label, ...words])
    standard.set(word.normalize("NFKC").toLowerCase(), label);
const counts = new Set(["样本量", "观测数", "城市数", "站点数", "参与人数"]);
const simpleCount = [
  ["城市数", /^(?:个|座)?城市|^cities\b/iu],
  [
    "站点数",
    /^(?:个|座)?(?:监测站|观测站|气象站|测站|站点)|^(?:(?:monitoring|weather|observation)\s+)?stations?\b/iu,
  ],
  ["样本量", /^(?:个|份)?样本|^samples?\b/iu],
  ["观测数", /^(?:个|条|次)?观测值|^observations?\b/iu],
  [
    "参与人数",
    /^(?:名|位|个|例)?(?:受试者|参与者|患者)|^(?:participants|patients|subjects)\b/iu,
  ],
] as const;
const subgroup =
  /(?:对照组|实验组|试验组|观察组|治疗组|干预组|样本内|样本外|训练集|验证集|测试集|基准期|预测期|男性|女性|上游|下游|城区|郊区|春季|夏季|秋季|冬季|湿季|旱季|[A-Za-z一二三四五]组|(?:control|treatment|intervention|test|validation|training)\s+(?:group|set)|\bgroup [A-Z]\b)/giu;
function sub(line: string) {
  const scopes = [...line.matchAll(subgroup)];
  return scopes.length ? scopes.at(-1)![0].toLowerCase() : "";
}
const escapeRE = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
function matcher(map: Map<string, string>) {
  const terms = Array.from(map.keys())
    .sort((a, b) => b.length - a.length)
    .map((x) => (/^[a-z]/iu.test(x) ? "(?<![a-z])" : "") + escapeRE(x));
  return terms.length ? new RegExp("(?:" + terms.join("|") + ")$", "iu") : null;
}
const stdPattern = matcher(standard)!;
const tail =
  /(?:\s*(?:[|:=：＝]|约?为|约|共计|共|达到?|是|包括|包含|约有|有|近|分别为|\b(?:of|was|is|were|are|equals?|at|about|approximately|totaled|included))){1,4}\s*$/iu;
function labelFor(
  head: string,
  after: string,
  lookup: Map<string, string>,
  pattern: RegExp | null,
) {
  const normalized = head
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
  const expression = normalized.replace(tail, "").trim();
  if (/\(\s*n\s*\)$/iu.test(expression)) return "样本量";
  const custom = pattern?.exec(expression);
  if (custom) return lookup.get(custom[0]);
  const count = simpleCount.find(([, re]) => re.test(after));
  if (count) return count[0];
  const built = stdPattern.exec(expression);
  if (built) {
    const name = built[0];
    if (name === "n" && !/[=:]/u.test(normalized.slice(-3))) return;
    return standard.get(name);
  }
  // Literal labels are conservative. Do not collapse all p-values or all slopes together.
  const local = expression
    .split(/[。；，,;(（:|]/u)
    .at(-1)!
    .trim()
    .replace(
      /^(?:本研究(?:的)?|其中|the |该|其|我们发现|结果显示|整体|总体)/iu,
      "",
    );
  if (
    !local ||
    /^(?:p|r|t|f|z|β|or|hr|ci|sd|se|表|图|table|fig(?:ure)?|model|模型|组|为|是|为期|第|约|超过|至少|不低于|小于|高于|摘要|结果|引言|方法|讨论|结论|共计|共有|总计|研究期|研究时段|from|to|between|and|abstract|results?|methods?)$/iu.test(
      local,
    )
  )
    return;
  if (
    /^[\p{L}\w· -]{1,32}(?:系数|效应|斜率|指数|浓度|均值|总量|频率|比率|发生率|比例|温度|面积|距离|强度|变化率|增长率|增幅|误差|coefficient|index|concentration)$/iu.test(
      local,
    )
  )
    return local;
  if (
    normalized !== expression &&
    /^[\p{L}][\p{L}\d_ -]{1,27}$/u.test(local) &&
    !/[一-龥]{11}/u.test(local)
  )
    return local;
}

// A stable, local identifier for a decision. Source IDs and sightings are included
// so a changed supplement cannot silently inherit a previous "checked" flag.
function signature(text: string) {
  let a = 0x811c9dc5,
    b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 16777619);
    b = Math.imul(b ^ code, 2246822507);
  }
  return (
    (a >>> 0).toString(36).padStart(7, "0") +
    (b >>> 0).toString(36).padStart(7, "0")
  );
}
const same = (x: number, y: number) =>
  Math.abs(x - y) <= Number.EPSILON * 8 * Math.max(Math.abs(x), Math.abs(y));
function describe(g: Group, key: string): Finding | undefined {
  const v = g.values,
    n = v.length,
    defs = v.filter((p) => p.role === "definition").length;
  let reason = "各处表述一致",
    status: Finding["status"] = "match";
  if (g.label.endsWith(" · 未指明变量")) {
    status = "check";
    reason = "模型或变量未明确，请分项核对";
  } else if (g.topic === "图表编号" || g.topic === "文献引用") {
    const target =
      g.topic === "图表编号"
        ? "图题或表题"
        : g.label.startsWith("文献 [")
          ? "编号条目"
          : "作者年份条目";
    if (!defs) {
      status = "check";
      reason = "未找到对应的" + target;
    } else if (defs > 1) {
      status = "check";
      reason =
        target === "作者年份条目"
          ? "同姓同年多条，请核对作者及年份后缀"
          : target + "重复出现";
    } else if (n === defs) {
      status = "check";
      reason = "正文未见对应引用";
    } else reason = "引用与" + target + "对应";
  } else if (n < 2) {
    if (g.topic === "缩写定义") return;
    status = "single";
    reason = "仅找到一处，无法比对";
  } else if (g.topic === "数值与单位") {
    const base = v[0];
    if (v.some((e) => e.kind !== base.kind)) {
      status = "check";
      reason = "单位不同或缺失";
    } else if (v.some((e) => e.number! > 0) && v.some((e) => e.number! < 0)) {
      status = "check";
      reason = "正负号不同";
    } else if (v.some((e) => !same(base.number!, e.number!))) {
      status = "check";
      reason = v.some((e) => e.unit !== base.unit)
        ? "换算后数值不同"
        : "数值不同";
    } else if (v.some((e) => e.unit !== base.unit)) reason = "换算后相同";
  } else if (
    v.some((x) => x.value.toLowerCase() !== v[0].value.toLowerCase())
  ) {
    status = "check";
    reason = g.topic === "研究时段" ? "起止年份不同" : "同一缩写对应多个全称";
  }
  const representatives = [
    v[0],
    v.find((p) => p.number !== undefined && p.number < 0),
    v.find((p) => p.number !== undefined && p.number > 0),
    v.find((p) => p.kind !== v[0].kind),
    v.find((p) => p.role !== v[0].role),
    v.find((p) => p.value !== v[0].value),
  ].filter((p): p is Observation => !!p);
  const list =
    v.length > 32 ? [...new Set([...representatives, ...v])].slice(0, 32) : v;
  const places = list.map(
    ({ docId, position, page, quote, value, section, hit }) => ({
      docId,
      position,
      page,
      quote,
      value,
      section,
      hit,
    }),
  );
  return {
    key,
    topic: g.topic,
    label: g.label,
    total: n,
    places,
    reason,
    status,
  };
}

type Spot = Omit<Place, "value">;
function numeric(
  line: string,
  lookup: Map<string, string>,
  pattern: RegExp | null,
  emit: (
    label: string,
    topic: Topic,
    point: Partial<Observation> & Pick<Observation, "value">,
    index: number,
  ) => void,
) {
  if (!/\d/u.test(line)) return;
  for (const m of line.matchAll(ranges)) {
    const before = line.slice(Math.max(0, m.index - 55), m.index);
    if (/(?:参考|发表于|版权|copyright|doi|et al\.)/iu.test(before)) continue;
    if (/[a-z]$/iu.test(before)) continue;
    const after = line.slice(m.index + m[0].length, m.index + m[0].length + 76);
    const scope =
      (/^[^.]{0,65}\bbaseline\b/iu.test(after) ||
      /(?:baseline|reference period|基准期)[^.;]{0,14}$/iu.test(before)
        ? "基准期"
        : /(?:initial (?:period|stage)|初期)[^.;]{0,12}$/iu.test(before)
          ? "初期"
          : /(?:end(?:ing)? (?:period|stage)|末期)[^.;]{0,12}$/iu.test(before)
            ? "末期"
            : /^\s*vs\.?\s*\d{4}/iu.test(after)
              ? "对比前期 · " + (Number(m[2]) - Number(m[1]) + 1) + "年"
              : /vs\.?\s*$/iu.test(before)
                ? "对比后期 · " + (Number(m[2]) - Number(m[1]) + 1) + "年"
                : "") ||
      sub(before) ||
      before.match(
        /训练期|验证期|校准期|对照期|历史期|历史时期|基线期|baseline|validation|training|calibration/iu,
      )?.[0];
    emit(
      "研究时段" + (scope ? " · " + scope : ""),
      "研究时段",
      { value: m[1] + "–" + m[2], hit: m[0].trim() },
      m.index,
    );
  }
  for (const m of line.matchAll(numberPattern)) {
    const raw = m[0].trim();
    const digits = m[1]
      .replace(/[,，\s]/gu, "")
      .replace(/[−–]/gu, "-")
      .replace("＋", "+");
    const x = Number(digits);
    if (
      !Number.isFinite(x) ||
      ["月", "日"].includes(m[2]) ||
      (/^[12]\d{3}$/u.test(digits) &&
        x >= 1800 &&
        x <= 2199 &&
        (!m[2] || m[2] === "年") &&
        !/(?:样本量|n)\s*[:：=为]\s*$/iu.test(line.slice(0, m.index)))
    )
      continue;
    const start = m.index + m[0].length - m[0].trimStart().length;
    const head = line.slice(Math.max(0, start - 100), start),
      rest = line.slice(m.index + m[0].length).trimStart();
    if (/[<>=≤≥]\s*$/u.test(head) && !/(?<![<>=≤≥])=\s*$/u.test(head)) continue;
    if (/[【[(（]\s*$/u.test(head) && /^[\]】)）]/u.test(rest)) continue;
    if (
      /(?:\b(?:fig(?:ure)?|table|eq(?:uation)?|section|model|page)s?\.?|图|表|第|公式)\s*$/iu.test(
        head,
      )
    )
      continue;
    if (
      /^\s*[~～至到–\-−]\s*\d/u.test(rest) ||
      (/^\s*±/u.test(rest) && !m[2] && !head.trim())
    )
      continue;
    // Unit in a Markdown or Word table's first column, e.g. Rain (mm) | 12.
    const header = head.match(/[（(]([^()（）]{1,8})[)）]\s*[|\t:=：]*\s*$/u);
    const headerUnit = header?.[1]
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s/gu, "");
    const inHeader = headerUnit && Object.hasOwn(units, headerUnit);
    const context = inHeader ? head.slice(0, header!.index) : head;
    const label = labelFor(context, rest, lookup, pattern);
    if (!label) continue;
    let unit = (m[2] || (inHeader ? headerUnit : ""))
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s/gu, "");
    let value = raw + (!m[2] && inHeader ? " " + header![1] : "");
    if (counts.has(label) && /^(?:个|座|人|站|次)?$/u.test(unit)) {
      unit = "count";
      value = m[1].trim();
    }
    let [kind, factor] = units[unit] ?? [unit, 1];
    const denominator = m[2]
      ? rest.match(
          /^(?:\/|每|per\s+)\s*([A-Za-zμµ°²³0-9^]{1,14}|平方千米|平方米|立方米|千克|小时|分钟|毫升|十年|年|月|日|天|秒|升|克|米)/iu,
        )
      : null;
    if (denominator) {
      const per = denominator[1].normalize("NFKC").toLowerCase();
      const equivalent = /^(?:year|years|a|yr|年)$/u.test(per)
        ? "year"
        : /^(?:day|days|d|天|日)$/u.test(per)
          ? "day"
          : per;
      kind += "/" + equivalent;
      unit += "/" + per;
      value += denominator[0];
    } else if (!unit) {
      const other = rest.match(
        /^(?:[μµ]g|ppm|ppb|mL|L|dB|MPa|Hz|kWh|kW|W|mg|mm|cm|km|m[³3]|mmol|mol|nm|μm|µm|K)(?:\s*\/\s*[A-Za-zµμ²³0-9]+)?(?![A-Za-z0-9])/u,
      );
      if (other) {
        unit = kind = other[0].normalize("NFKC").replace(/\s/gu, "");
        value += " " + other[0];
      }
    }
    if (
      /^(?:with|providing\b.*|with a[n]? .*)$/iu.test(label) &&
      !lookup.has(label)
    )
      continue;
    const namedGroup =
      label === "样本量"
        ? head.match(
            /(?:^|\s)((?:[A-Z][\w-]+ ){0,2}[A-Z][\w-]+)\s*\(\s*[Nn]\s*=\s*$/u,
          )?.[1]
        : undefined;
    const qualifier =
      namedGroup ||
      (label === "城市数" &&
      /^cities\s+(?:were |are )?(?:identified|classified|exhibiting|with\b|showing)/iu.test(
        rest,
      )
        ? "筛选子集"
        : "") ||
      (/^coef(?:ficient)?$/iu.test(label) ? "未指明变量" : "") ||
      sub(head) ||
      sub(rest.split(/[，。；,;|]/u)[0].slice(0, 24)) ||
      (head
        .replace(ranges, "")
        .match(/(?:18|19|20|21)\d{2}年(?!\s*(?:到|至|[-–—]))/gu)
        ?.at(-1) ??
        "");
    emit(
      label + (qualifier ? " · " + qualifier : ""),
      "数值与单位",
      { number: x * factor, kind, unit, value, hit: raw },
      start,
    );
  }
}
function longForm(prefix: string, abbr: string) {
  const words = prefix
    .trim()
    .match(/[a-zA-Z]+(?:(?:[ -])[A-Za-z]+){1,16}$/u)?.[0]
    .split(/[ -]/u);
  if (words) {
    for (let n = 2; n <= Math.min(abbr.length + 4, words.length); n++) {
      const tail = words.slice(-n);
      if (
        [
          tail,
          tail.filter((w) => !/^(?:of|the|and|for|in|to|on|a)$/iu.test(w)),
        ].some(
          (list) =>
            list
              .map((w) => w[0])
              .join("")
              .toUpperCase() === abbr,
        )
      )
        return tail.join(" ");
    }
  }
  const han = prefix
    .split(
      /(?:称为|即|简称|分析|采用|使用|计算|测定|测量|定义|为|的|和|与|[\s、。，；：:;|])/u,
    )
    .at(-1);
  if (han && /^[\p{Script=Han}]{2,16}$/u.test(han)) return han;
}

function overlapLength(a: string, b: string) {
  // splitPages() trims white space from both ends of its 110-character overlap.
  const first = Array.from(b.slice(0, 220)).slice(0, 110).join("");
  const tail = a.slice(-220);
  if (tail.endsWith(first)) return first.length;
  for (let n = first.length - 1; n >= 16; n--)
    if (tail.endsWith(first.slice(0, n))) return n;
  return 0;
}
export function audit(
  { docs, rules }: AuditRequest,
  progress?: (done: number, total: number) => void,
): AuditReport {
  if (!docs.length) throw new Error("请先选择主稿。");
  const start = performance.now(),
    lookup = aliases(rules),
    pattern = matcher(lookup);
  const groups = new Map<string, Group>(),
    sections = new Set<string>();
  const total = docs.reduce((n, d) => n + d.parts.length, 0);
  let hits = 0,
    characters = 0,
    done = 0,
    skippedRanges = 0;
  for (const [order, doc] of docs.entries()) {
    let tableName = "",
      columns: string[] = [];
    let section = order === 0 ? "正文" : "补充材料";
    for (const [offset, part] of doc.parts.entries()) {
      const prev = doc.parts[offset - 1];
      const overlap =
        prev && prev.page === part.page
          ? overlapLength(prev.content, part.content)
          : 0;
      characters += part.content.length - overlap;
      let positionInPart = 0;
      for (const text of part.content.split("\n")) {
        const line = text
          .trim()
          .replace(/^[#>*\s]+/u, "")
          .replace(/\*+$/u, "")
          .trim();
        const origin = positionInPart + text.indexOf(line);
        positionInPart += text.length + 1;
        if (!line || origin + line.length <= overlap) continue;
        for (const t of titles)
          if (t.re.test(line)) {
            section = t.name;
            break;
          }
        if (
          section === "参考文献" &&
          /^(?:图|表|fig(?:ure)?\.?|table)\s*[sS]?\d{1,4}[.:：．\s]/iu.test(
            line,
          )
        )
          section = "图表标题";
        sections.add(section);
        const at = (idx: number, role = section): Spot => {
          let left = Math.max(0, idx - 70),
            right = Math.min(line.length, idx + 96);
          if (left && /[\uDC00-\uDFFF]/u.test(line[left])) left--;
          if (right < line.length && /[\uDC00-\uDFFF]/u.test(line[right]))
            right++;
          return {
            docId: doc.id,
            position: offset + 1,
            page: part.page,
            section: role,
            quote: line.slice(left, right),
          };
        };
        const add = (
          topic: Topic,
          label: string,
          idx: number,
          data: Partial<Observation> & Pick<Observation, "value">,
          slot?: string,
        ) => {
          const key = topic + "/" + label;
          const g = groups.get(key) ?? { topic, label, values: [] };
          const point = at(idx, slot);
          const last = g.values.at(-1);
          if (
            origin + idx < overlap &&
            last?.docId === doc.id &&
            last.position === offset &&
            last.value === data.value &&
            last.role === data.role
          )
            return;
          g.values.push({ ...point, ...data });
          groups.set(key, g);
          if (++hits > 60000 || groups.size > 6000)
            throw new Error("匹配内容过多，请缩小检查范围或拆分文稿。");
        };
        const cite = (number: string, idx: number, definition = false) => {
          if (+number > 0)
            add("文献引用", "文献 [" + Number(number) + "]", idx, {
              role: definition ? "definition" : "mention",
              value: definition ? "文末条目" : "正文引用",
              hit: definition
                ? line.match(/^[^\s]{1,7}/u)?.[0]
                : line.slice(idx).match(/^[\[【][^\]】]+[\]】]/u)?.[0],
            });
        };
        const author = (
          surname: string,
          year: string,
          index: number,
          hit: string,
          definition: boolean,
        ) => {
          add("文献引用", surname + " (" + year + ")", index, {
            role: definition ? "definition" : "mention",
            value: definition ? "文末条目" : "正文引用",
            hit,
          });
        };
        if (section === "参考文献") {
          const entry =
            /^(\p{Lu}[\p{L}'’\-]+),\s+[A-Z]\.[^()]{0,480}?\b((?:19|20)\d{2}[a-z]?)\b/u.exec(
              line,
            );
          if (entry) {
            const names = [
              ...entry[0].matchAll(/(\p{Lu}[\p{L}'’\-]+),\s+[A-Z]\./gu),
            ];
            const key =
              names.length === 2 && !/others|et al\./iu.test(entry[0])
                ? entry[1] + " & " + names[1][1]
                : entry[1];
            author(key, entry[2], 0, entry[1], true);
          }
          const match =
            /^(?:[\[【(（](\d{1,4})[\]】)）]|(\d{1,4})[.、)](?:\s|(?=[^\d])))/u.exec(
              line,
            );
          if (match) cite(match[1] || match[2], 0, true);
          continue;
        }
        for (const a of line.matchAll(
          /(?:^|[;（(\s])(\p{Lu}[\p{L}'’\-]+)(?: et al\.?| (?:and|&) \p{Lu}[\p{L}'’\-]+)?(?:,\s*|\s+\()((?:19|20)\d{2}[a-z]?)(?=[);,，；）])/gu,
        )) {
          const idx = a.index + a[0].indexOf(a[1]);
          const second = a[0].match(/ (?:and|&) (\p{Lu}[\p{L}'’\-]+)/u);
          author(
            second ? a[1] + " & " + second[1] : a[1],
            a[2],
            idx,
            a[0].slice(idx - a.index),
            false,
          );
        }
        for (const m of line.matchAll(
          /[\[【]([\d \t,，、;；–—−-]{1,120})[\]】]/gu,
        )) {
          if (
            /\]\s*\(/u.test(
              line.slice(m.index + m[0].length - 1, m.index + m[0].length + 5),
            )
          )
            continue;
          for (const item of m[1].split(/[,，、;；]/u)) {
            const part = /^\s*(\d{1,4})(?:\s*[-–—−]\s*(\d{1,4}))?\s*$/u.exec(
              item,
            );
            if (!part) continue;
            const a = +part[1],
              b = +(part[2] || part[1]);
            if (b < a || b - a > 50) {
              skippedRanges++;
              continue;
            }
            for (let n = a; n <= b; n++) cite(String(n), m.index);
          }
        }
        let caption = false;
        for (const f of line.matchAll(figure)) {
          if (
            !f[1] &&
            f.index > 0 &&
            /(?:代表|表示|图表|报表|列表|发表|下表|附表)$/u.test(
              line.slice(Math.max(0, f.index - 1), f.index + 1),
            )
          )
            continue;
          const rest = line.slice(f.index + f[0].length);
          const isTitle =
            f.index === 0 &&
            !/s$/iu.test(f[1] ?? "") &&
            (!rest || /^[\s:：.．|]/u.test(rest)) &&
            !/^\s*[-–—至、,，和及]\s*[Ss]?\d/u.test(rest) &&
            !/^\s*(?:所示|显示|展示|说明|列出|给出|见|中|为|为例|shows?\b|reports?\b|illustrates?\b|lists?\b|summarizes?\b|presents?\b|depicts?\b|provides?\b|and\b|is\b|was\b)/iu.test(
              rest,
            );
          const title =
            (f[2] || (f[1].toLowerCase().startsWith("t") ? "表" : "图")) + " ";
          const role = isTitle ? "definition" : "mention",
            value = isTitle ? "图表标题" : "文中提及";
          if (isTitle && title === "表 ") {
            tableName = title + f[3].toUpperCase();
            columns = [];
          }
          caption ||= isTitle;
          add(
            "图表编号",
            title + f[3].toUpperCase(),
            f.index,
            { role, value, hit: f[0] },
            isTitle ? "图表标题" : section,
          );
          if (!isTitle) {
            let tail = rest,
              previous = f[3].toUpperCase();
            for (let i = 0; i < 24; i++) {
              const next =
                /^\s*([-–—至]|[,，、]\s*(?:and\s+)?|and\s+|和|与|及|&)\s*([Ss]?\d{1,4})(?![0-9]|\.[0-9])/iu.exec(
                  tail,
                );
              if (!next) break;
              const prefix = previous.startsWith("S") ? "S" : "",
                n = Number(next[2].replace(/^s/iu, "")),
                a = Number(previous.replace(/^S/u, ""));
              if (
                !n ||
                n >= 1800 ||
                (!prefix &&
                  next[2].toUpperCase().startsWith("S") &&
                  /^[-–—至]$/u.test(next[1]))
              )
                break;
              const isRange = /^[-–—至]$/u.test(next[1]);
              const combined =
                f[0] +
                rest.slice(0, rest.length - tail.length + next[0].length);
              const code = next[2].toUpperCase().startsWith("S") ? "S" : prefix;
              if (isRange && (n <= a || n - a > 30)) skippedRanges++;
              else
                for (let number = isRange ? a + 1 : n; number <= n; number++)
                  add("图表编号", title + code + number, f.index, {
                    role,
                    value,
                    hit: combined,
                  });
              previous = code + n;
              tail = tail.slice(next[0].length);
            }
          }
        }
        for (const abb of line.matchAll(/[（(]\s*([A-Z]{2,10})\s*[)）]/gu)) {
          const phrase = longForm(
            line.slice(Math.max(0, abb.index - 115), abb.index),
            abb[1],
          );
          if (phrase)
            add(
              "缩写定义",
              abb[1] +
                (/[\p{Script=Han}]/u.test(phrase) ? " · 中文" : " · 英文"),
              abb.index,
              { value: phrase },
            );
        }
        const slot = caption
          ? "图表标题"
          : /[\t|]/u.test(line)
            ? "表格"
            : section;
        // A multi-column row label is not the name of its first measurement.
        // Match cells only inside the same caption, row and column context.
        const cells = line
          .replace(/^\||\|$/gu, "")
          .split(/[|\t]/u)
          .map((x) => x.trim());
        if (cells.length >= 3) {
          if (cells.every((x) => /^:?-+:?$/u.test(x))) continue;
          if (cells.slice(1).every((x) => !/^[-+−]?(?:\d|\.\d)/u.test(x))) {
            columns = cells;
            continue;
          }
          if (!tableName || columns.length !== cells.length || !cells[0])
            continue;
          let cursor = line.indexOf(cells[0]) + cells[0].length;
          for (let c = 1; c < cells.length; c++) {
            const cell = cells[c];
            const idx = line.indexOf(cell, cursor);
            cursor = idx + cell.length;
            if (!columns[c] || !/^[-+−]?(?:\d|\.\d)/u.test(cell) || idx < 0)
              continue;
            const heading = "指标 = ";
            numeric(
              heading + cell,
              lookup,
              pattern,
              (_, topic, point, offset) => {
                if (topic === "数值与单位")
                  add(
                    topic,
                    [tableName, cells[0], columns[c]].join(" · "),
                    idx + offset - heading.length,
                    point,
                    "表格",
                  );
              },
            );
          }
          continue;
        }
        numeric(line, lookup, pattern, (label, topic, point, idx) =>
          add(topic, label, idx, point, slot),
        );
      }
      done++;
      if (done % Math.max(1, Math.ceil(total / 40)) === 0 || done === total)
        progress?.(done, total);
    }
  }
  const rows: Finding[] = [];
  for (const [key, g] of groups) {
    const id =
      docs[0].id +
      "/" +
      signature(
        key +
          JSON.stringify(
            g.values.map((p) => [p.docId, p.position, p.value, p.role]),
          ),
      );
    const row = describe(g, id);
    if (
      row &&
      docs.length === 1 &&
      row.topic === "图表编号" &&
      /^[图表] S\d+$/u.test(row.label) &&
      !g.values.some((p) => p.role === "definition")
    )
      row.reason = "未见补充标题，请纳入补充材料再核查";
    if (row) rows.push(row);
  }
  const rank = { check: 0, match: 1, single: 2 };
  rows.sort(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      Number(b.reason === "正负号不同") - Number(a.reason === "正负号不同"),
  );
  return {
    rows,
    sections: [...sections],
    rules,
    sources: docs.map((d) => d.id),
    characters,
    skippedRanges,
    elapsed: performance.now() - start,
  };
}

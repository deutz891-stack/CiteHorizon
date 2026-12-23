// Linear reference implementation used for performance and parity checks.
import type { Passage, Chunk, Evidence, Mode } from "../src/lib/types";

// Index each PDF page separately so a citation never silently crosses pages.
export function splitPages(
  pages: Passage[],
  width = 840,
  overlap = 110,
): Passage[] {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(overlap) ||
    width < 2 ||
    overlap < 0 ||
    overlap >= width / 2
  )
    throw new RangeError("Invalid chunk window");
  const result: Passage[] = [];
  for (const { content, page } of pages) {
    const chars = Array.from(
      content.replace(/\r\n?/g, "\n").replace(/\0/g, "").trim(),
    );
    for (let start = 0; start < chars.length; ) {
      let end = Math.min(start + width, chars.length);
      if (end < chars.length) {
        const floor = start + Math.ceil(width * 0.62);
        for (let i = end - 1; i >= floor; i--) {
          if (
            /[。！？.!?\n]/u.test(chars[i]) ||
            (i < end - 40 && /\s/u.test(chars[i]))
          ) {
            end = i + 1;
            break;
          }
        }
      }
      const text = chars.slice(start, end).join("").trim();
      if (text) result.push({ content: text, page });
      if (end === chars.length) break;
      start = end - overlap;
    }
  }
  return result;
}

const ignored = new Set(
  "the a an or to and of is in on at it can for by as from with what which were are was how do did does about this that than".split(
    " ",
  ),
);
const common = new Set(
  "什么 哪些 如何 多少 是否 为什么 怎么 请问 介绍 根据 分别 有何 之间 资料 文档 的是 哪个".split(
    " ",
  ),
);

export function tokenize(text: string): string[] {
  const words: string[] = [];
  const normalized = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u200b-\u200d]/gu, "");
  for (const match of normalized.matchAll(
    /\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+/gu,
  )) {
    const term = match[0];
    if (!/^\p{Script=Han}/u.test(term)) {
      if (!ignored.has(term)) words.push(term);
      continue;
    }
    const chars = Array.from(term);
    if (chars.length === 1 && !/[的了和为与是有吗呢在对从按把]/u.test(term))
      words.push(term);
    for (let n = 1; n < chars.length; n++) {
      const pair = chars[n - 1] + chars[n];
      if (!common.has(pair)) words.push(pair);
    }
  }
  return words;
}

export function cosine(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let aa = 0,
    bb = 0,
    cross = 0;
  for (let i = 0; i < a.length; i++) {
    aa += a[i] * a[i];
    bb += b[i] * b[i];
    cross += a[i] * b[i];
  }
  return aa && bb ? cross / Math.sqrt(aa * bb) : 0;
}

// BM25 document frequencies and average length are computed over the selected chunks.
export function retrieve(
  chunks: Chunk[],
  query: string,
  vector?: number[],
  limit = 5,
) {
  const terms = [...new Set(tokenize(query))];
  const single = terms.length === 1 && /^\p{Script=Han}$/u.test(terms[0]);
  const wanted = new Set(terms);
  const df = new Map<string, number>();
  let total = 0;
  const docs = chunks.map((chunk) => {
    const tokens = tokenize(chunk.content);
    const freq = new Map<string, number>();
    if (single) {
      const n = chunk.content.split(terms[0]).length - 1;
      if (n) freq.set(terms[0], n);
    } else {
      for (const term of tokens)
        if (wanted.has(term)) freq.set(term, (freq.get(term) ?? 0) + 1);
    }
    for (const term of freq.keys()) df.set(term, (df.get(term) ?? 0) + 1);
    total += tokens.length;
    return { chunk, freq, length: tokens.length, rank: 0, bm: 0, semantic: 0 };
  });
  const avg = total / docs.length || 1;
  const hybrid =
    !!vector?.length &&
    docs.some((d) => d.chunk.vector?.length === vector.length);
  const mode: Mode = hybrid ? "hybrid" : "bm25";
  for (const d of docs) {
    for (const [term, f] of d.freq) {
      const n = df.get(term)!;
      const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
      d.bm += (idf * f * 2.5) / (f + 1.5 * (0.25 + (0.75 * d.length) / avg));
    }
    if (vector && d.chunk.vector) d.semantic = cosine(vector, d.chunk.vector);
  }
  // Fuse ranks rather than mixing incomparable BM25 scores and cosine distances.
  for (const field of ["bm", "semantic"] as const) {
    docs
      .filter((d) => d[field] > (field === "bm" ? 0 : 0.38))
      .sort((a, b) => b[field] - a[field])
      .slice(0, 40)
      .forEach((d, i) => {
        d.rank += 1 / (20 + i);
      });
  }
  const ordered = docs
    .filter((d) => d.rank > 0)
    .sort((a, b) => b.rank - a.rank || b.bm - a.bm);
  const sources: Evidence[] = [];
  const seen = new Set<string>();
  // Give each matching document one place before filling remaining slots.
  for (const row of [
    ...ordered
      .filter((d) => {
        if (seen.has(d.chunk.docId)) return false;
        seen.add(d.chunk.docId);
        return true;
      })
      .slice(0, 3),
    ...ordered,
  ]) {
    if (sources.length >= limit) break;
    const { name, docId, content, page, position } = row.chunk;
    if (!sources.some((s) => s.docId === docId && s.position === position))
      sources.push({ name, docId, content, page, position });
  }
  return { mode, sources };
}

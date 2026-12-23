import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  Download,
  Search,
  FileSearch,
  Check,
  EqualApproximately,
  TriangleAlert,
  Split,
} from "lucide-react";
import { captions, compare, type Pair, type Quantity } from "@/lib/compare";
import { pieces, idFor, type Source } from "@/lib/workspace";
import { where } from "@/lib/client";
import { reviewText, save } from "@/lib/export";
import type { Evidence } from "@/lib/types";

export type Show = (source: Evidence, focus?: string) => void;
export type PinActions = { keys: Set<string>; toggle: (s: Evidence) => void };
export function PinButton({
  source,
  pins,
}: {
  source: Evidence;
  pins: PinActions;
}) {
  const active = pins.keys.has(idFor(source));
  const title = active ? "从证据夹移除" : "加入证据夹";
  return (
    <button
      className={"icon pin" + (active ? " active" : "")}
      title={title}
      aria-pressed={active}
      aria-label={title + " " + source.name + " " + source.position}
      onClick={() => pins.toggle(source)}
    >
      {active ? <BookmarkCheck /> : <Bookmark />}
    </button>
  );
}

function Cell({
  part,
  pins,
  show,
  side,
}: {
  part?: Quantity;
  pins: PinActions;
  show: Show;
  side: string;
}) {
  if (!part) return <div className="no-pair">未找到唯一对应句</div>;
  return (
    <div className="cell">
      <div className="bar">
        <button
          className="source-location"
          onClick={() => show(part.source, part.line)}
          title={part.source.name}
        >
          <span>{side}</span>
          {where(part.source)}
          <FileSearch />
        </button>
        <PinButton source={part.source} pins={pins} />
      </div>
      <button
        className="evidence-line"
        onClick={() => show(part.source, part.line)}
      >
        {part.line.slice(0, part.start)}
        <mark>{part.raw}</mark>
        {part.line.slice(part.end)}
      </button>
    </div>
  );
}

function choose(
  docs: Source[],
  id: string | undefined,
  other: string | undefined,
  side: string,
  label: string,
  set: (id: string) => void,
) {
  return (
    <label className="picker">
      <span>{side}</span>
      <select
        title={docs.find((s) => s.id === id)?.name}
        aria-label={label}
        value={id ?? ""}
        onChange={(e) => set(e.target.value)}
      >
        {docs.map((d) => (
          <option key={d.id} value={d.id} disabled={d.id === other}>
            {docs.some((f) => f.id !== d.id && f.name === d.name)
              ? d.hash.slice(0, 8) + " · "
              : ""}
            {d.name}
          </option>
        ))}
      </select>
      <ChevronDown />
    </label>
  );
}

type Filter = "focus" | "unpaired" | "same" | "all";
function category(p: Pair) {
  return p.state === "unpaired"
    ? "unpaired"
    : p.state === "same"
      ? "same"
      : "focus";
}
export default function Review({
  docs,
  show,
  pins,
  selectAll,
  attach,
  add,
  sample,
}: {
  docs: Source[];
  show: Show;
  pins: PinActions;
  selectAll?: () => void;
  attach: (pair: Pair) => void;
  add: () => void;
  sample: () => void;
}) {
  const [aId, setA] = useState("");
  const [bId, setB] = useState("");
  const [filter, chooseFilter] = useState<Filter | null>(null);
  const [keyword, setKeyword] = useState("");
  const [limit, setLimit] = useState(30);
  const a = docs.find((d) => d.id === aId) ?? docs.find((d) => d.id !== bId);
  const b =
    docs.find((d) => d.id === bId && d.id !== a?.id) ??
    docs.find((d) => d.id !== a?.id);
  const { rows, error } = useMemo(() => {
    if (!a || !b) return { rows: [] };
    try {
      return { rows: compare(pieces(a), pieces(b)) };
    } catch (err) {
      return { rows: [], error: String(err) };
    }
  }, [a, b]);

  if (!a || !b)
    return (
      <section className="center">
        <ArrowLeftRight />
        <h1>选择两份要核对的稿件</h1>
        <p>勾选初稿和修订稿，逐项查看同一表述下的数字和单位。</p>
        <div className="row">
          {selectAll ? (
            <button className="primary" onClick={selectAll}>
              选择已有资料
            </button>
          ) : (
            <button className="primary" onClick={add}>
              添加资料
            </button>
          )}
          <button className="light" onClick={sample}>
            体验双稿核对
          </button>
        </div>
      </section>
    );
  const tabs: [Filter, string][] = [
    ["focus", "变动"],
    ["same", "一致"],
    ["unpaired", "未配对"],
    ["all", "全部"],
  ];
  const counts = { focus: 0, same: 0, unpaired: 0, all: rows.length };
  for (const p of rows) counts[category(p)]++;
  const active = filter ?? (counts.focus ? "focus" : "all");
  const found = rows.filter(
    (p) =>
      (active === "all" || category(p) === active) &&
      [p.a, p.b].some((q) =>
        q?.line.toLowerCase().includes(keyword.toLowerCase().trim()),
      ),
  );
  const reset = () => {
    chooseFilter(null);
    setKeyword("");
    setLimit(30);
  };
  return (
    <section className="review">
      <div className="bar title-row">
        <div>
          <h1>双稿核对</h1>
          <p>按相同的文字上下文匹配数字。点击原句查看所在片段。</p>
        </div>
        <button
          className="light"
          title="导出当前筛选的全部条目"
          disabled={!found.length}
          onClick={() => save("citehorizon-review.md", reviewText(a, b, found))}
        >
          <Download />
          导出核对单
        </button>
      </div>
      <div className="pickers">
        {choose(docs, a.id, b.id, "A", "左侧稿件", (id) => {
          setA(id);
          reset();
        })}
        <button
          className="icon swap"
          aria-label="交换两个版本"
          onClick={() => {
            setA(b.id);
            setB(a.id);
          }}
        >
          <ArrowLeftRight />
        </button>
        {choose(docs, b.id, a.id, "B", "右侧稿件", (id) => {
          setB(id);
          reset();
        })}
      </div>
      <div className="bar filters">
        <div className="filters-list">
          {tabs.map(([id, title]) => (
            <button
              key={id}
              aria-pressed={active === id}
              onClick={() => {
                chooseFilter(id);
                setLimit(30);
              }}
            >
              {title}
              <span>{counts[id]}</span>
            </button>
          ))}
        </div>
        <label className="search filter">
          <Search />
          <input
            type="search"
            aria-label="筛选核对项"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setLimit(30);
            }}
            placeholder="筛选指标或数字"
          />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {!found.length && !error && (
        <p className="quiet">
          {!rows.length
            ? "没有提取到带上下文的数字。可在「查原文」中逐份查看。"
            : "当前筛选下没有条目。请尝试浏览全部。"}
        </p>
      )}
      <div className="pairs">
        {found.slice(0, limit).map((p) => {
          const Icon =
            p.state === "same"
              ? Check
              : p.state === "converted"
                ? EqualApproximately
                : p.state === "unpaired"
                  ? Split
                  : p.state === "sign"
                    ? TriangleAlert
                    : ArrowRight;
          return (
            <article key={p.key} className={"pair " + p.state}>
              <div className="bar pair-head">
                <strong>{(p.a ?? p.b)!.label}</strong>
                <button className="link pair-attach" onClick={() => attach(p)}>
                  关联审稿意见
                </button>
                <span className="change">
                  <Icon />
                  {captions[p.state]}
                </span>
              </div>
              <div className="duo">
                <Cell part={p.a} side="A" show={show} pins={pins} />
                <Cell part={p.b} side="B" show={show} pins={pins} />
              </div>
            </article>
          );
        })}
      </div>
      {found.length > limit && (
        <button className="light more" onClick={() => setLimit((n) => n + 30)}>
          查看更多（剩余 {found.length - limit}）
        </button>
      )}
      <p className="quiet disclaimer">
        配对按文本规则生成。单位换算只覆盖部分常见单位。句式改写、同名指标和表格可能导致漏配或误配，请回到原文确认。
      </p>
    </section>
  );
}

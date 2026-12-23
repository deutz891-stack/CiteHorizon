import { useMemo, useState, useEffect, useRef } from "react";
import {
  ArrowUpRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  LoaderCircle,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { suggestions } from "@/lib/demo";
import { type SearchIndex, tokenize } from "@/lib/text";
import { type Source, type Pin, idFor, toEvidence } from "@/lib/workspace";
import { MAX_QUERY, type Evidence, type Status } from "@/lib/types";
import { type Turn, where } from "@/lib/client";
import { save, evidenceText } from "@/lib/export";
import { type PinActions, type Show, PinButton } from "./Review";

function Highlights({ content, query }: { content: string; query: string }) {
  const tokens = [...new Set(tokenize(query))]
    .sort((a, b) => b.length - a.length)
    .slice(0, 40);
  if (!tokens.length) return <>{content}</>;
  const parts = content.split(new RegExp("(" + tokens.join("|") + ")", "giu"));
  if (parts.length > 1 && parts[0].length > 52)
    parts[0] = "…" + parts[0].slice(-42);
  return <>{parts.map((s, i) => (i % 2 ? <mark key={i}>{s}</mark> : s))}</>;
}

function Hit({
  refData: s,
  q,
  show,
  pins,
  n,
}: {
  refData: Evidence;
  q: string;
  show: Show;
  pins: PinActions;
  n: number;
}) {
  return (
    <article className="hit">
      <div className="bar">
        <button className="hit-title" onClick={() => show(s)}>
          <span>{n}</span>
          <strong>{s.name}</strong>
          <small>{where(s)}</small>
        </button>
        <PinButton pins={pins} source={s} />
      </div>
      <button className="snippet" onClick={() => show(s)}>
        <span>
          <Highlights
            content={s.content.replace(/^#+ /u, "").replace(/\s+/gu, " ")}
            query={q}
          />
        </span>
        <ChevronRight />
      </button>
    </article>
  );
}

type SearchProps = {
  index: SearchIndex;
  selected: Source[];
  show: Show;
  pins: PinActions;
  status: Status;
  query: string;
  setQuery: (q: string) => void;
  showDemo: boolean;
  pending: boolean;
  ask: (q: string) => void;
  turns: Turn[];
  stop: () => void;
  clear: () => void;
  openReview: () => void;
};
export function Research({
  index,
  selected,
  show,
  pins,
  status,
  query,
  setQuery,
  showDemo,
  pending,
  ask,
  turns,
  stop,
  clear,
  openReview,
}: SearchProps) {
  const matches = useMemo(() => {
    if (!query.trim() || !selected.length) return { sources: [], ms: 0 };
    const scope = new Set(selected.map((d) => d.id));
    const t = performance.now();
    const result = index.search(query, scope, 12);
    return { sources: result.sources, ms: performance.now() - t };
  }, [query, index, selected]);
  const ai = status.generate || status.vectors;
  const disabled = !query.trim() || pending || !selected.length;
  return (
    <section>
      <div className="bar title-row">
        <div>
          <h1>查原文</h1>
          <p>
            在已选的 {selected.length}{" "}
            份资料中即时查找，给短语加双引号可精确匹配。
          </p>
        </div>
        {selected.length >= 2 && (
          <button className="light" onClick={openReview}>
            对照两个版本
            <ArrowUpRight />
          </button>
        )}
      </div>
      <form
        className="query"
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled && ai) ask(query);
        }}
      >
        <Search />
        <input
          autoComplete="off"
          id="fast-search"
          aria-label="搜索原文或输入问题"
          placeholder={
            selected.length ? "输入关键词或问题…" : "请先勾选至少一份资料"
          }
          value={query}
          maxLength={MAX_QUERY}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing && e.key === "Enter")
              e.preventDefault();
          }}
        />
        {query && (
          <button
            type="button"
            className="icon"
            title="清空搜索"
            aria-label="清空搜索"
            onClick={() => setQuery("")}
          >
            <X />
          </button>
        )}
        {pending ? (
          <button type="button" onClick={stop} className="primary">
            <Square />
            停止
          </button>
        ) : ai ? (
          <button className="primary" disabled={disabled} type="submit">
            <Sparkles />
            {status.generate ? "问本机模型" : "混合检索"}
          </button>
        ) : !query ? (
          <kbd>Ctrl K</kbd>
        ) : null}
      </form>
      {showDemo && !query && !turns.length && (
        <div className="chips">
          {suggestions.map((q) => (
            <button key={q} onClick={() => setQuery(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
      {query.trim() && selected.length > 0 && (
        <div className="results">
          <div className="bar subtitle">
            <h2>相关原文</h2>
            <small>
              显示 {matches.sources.length} 条 ·{" "}
              {matches.ms < 0.1 ? "< 0.1" : matches.ms.toFixed(1)} ms
            </small>
          </div>
          {matches.sources.length ? (
            matches.sources.map((s, i) => (
              <Hit
                key={idFor(s)}
                n={i + 1}
                refData={s}
                q={query}
                show={show}
                pins={pins}
              />
            ))
          ) : (
            <div className="quiet">
              没有匹配的片段。请缩短关键词或调整勾选范围。
            </div>
          )}
        </div>
      )}
      {!query.trim() && !turns.length && selected.length > 0 && (
        <>
          <div className="bar subtitle">
            <h2>翻阅资料</h2>
            <small>点击打开首个片段</small>
          </div>
          <div className="reading">
            {selected.slice(0, 24).map((d) => (
              <button
                key={d.id}
                className="page-preview"
                onClick={() => show(toEvidence(d, 1))}
              >
                <FileText />
                <strong>{d.name}</strong>
                <p>{d.parts[0].content.replace(/^#+\s*/u, "").slice(0, 115)}</p>
                <small>
                  {d.pages ? d.pages + " 页 · " : ""}
                  {d.chunks} 个片段
                </small>
              </button>
            ))}
          </div>
        </>
      )}
      {turns.length > 0 && (
        <div className="thread">
          <div className="bar subtitle">
            <h2>问答记录</h2>
            <div className="row">
              <button
                className="plain"
                disabled={pending}
                onClick={() =>
                  save("citehorizon-answers.md", evidenceText([], [], turns))
                }
              >
                <Download />
                导出
              </button>
              <button
                className="icon"
                disabled={pending}
                onClick={clear}
                aria-label="清空问答"
              >
                <Trash2 />
              </button>
            </div>
          </div>
          {[...turns].reverse().map((t, i) => (
            <article className="answer" key={turns.length - i}>
              <h3>{t.question}</h3>
              <div className="answer-meta">
                <Sparkles />
                {t.mode === "hybrid"
                  ? "混合检索"
                  : t.mode
                    ? "关键词检索"
                    : "正在检索"}
                {t.pending && <LoaderCircle className="spin" />}
                {!t.pending && t.answer && <CopyButton text={t.answer} />}
              </div>
              {t.answer && (
                <div className="prose">
                  {t.answer.split(/(\[\d+\])/gu).map((x, k) => {
                    const n = /^\[\d+\]$/u.test(x) ? Number(x.slice(1, -1)) : 0;
                    return n && t.sources[n - 1] ? (
                      <button
                        className="cite"
                        key={k}
                        onClick={() => show(t.sources[n - 1])}
                      >
                        {n}
                      </button>
                    ) : (
                      x
                    );
                  })}
                </div>
              )}
              {t.note && <p>{t.note}</p>}
              {t.sources.map((s, n) => (
                <Hit
                  refData={s}
                  show={show}
                  pins={pins}
                  key={idFor(s)}
                  n={n + 1}
                  q={t.question}
                />
              ))}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function CopyButton({ text }: { text: string }) {
  const [label, set] = useState("复制");
  return (
    <button
      className="plain"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set("已复制");
        } catch {
          set("请手动复制");
        }
        setTimeout(() => set("复制"), 1800);
      }}
    >
      <Copy />
      {label}
    </button>
  );
}

export function EvidenceBox({
  docs,
  notes,
  pins,
  show,
  setNote,
  turns,
  openSearch,
}: {
  docs: Source[];
  notes: Pin[];
  pins: PinActions;
  show: Show;
  setNote: (id: string, note: string) => void;
  turns: Turn[];
  openSearch: () => void;
}) {
  const byId = new Map(docs.map((d) => [d.id, d]));
  return (
    <section>
      <div className="bar title-row">
        <div>
          <h1>证据夹</h1>
          <p>
            已收录 {notes.length}{" "}
            个片段。导出时附上文件指纹、原文位置、批注和本页问答。
          </p>
        </div>
        <button
          className="light"
          disabled={(!notes.length && !turns.length) || !!turns.at(-1)?.pending}
          onClick={() =>
            save("citehorizon-evidence.md", evidenceText(docs, notes, turns))
          }
        >
          <Download />
          导出笔记
        </button>
      </div>
      {!notes.length ? (
        <div className="center">
          <BookOpen />
          <h2>还没有摘录</h2>
          <p>在检索结果或核对单中点击书签，把原文放进证据夹。</p>
          <button className="primary" onClick={openSearch}>
            去查原文
          </button>
        </div>
      ) : (
        notes.map((p, i) => {
          const doc = byId.get(p.docId);
          if (!doc) return null;
          const s = toEvidence(doc, p.position);
          return (
            <article className="pin-note" key={idFor(p)}>
              <Hit refData={s} n={i + 1} q="" pins={pins} show={show} />
              <textarea
                aria-label={"摘录批注 " + (i + 1)}
                placeholder="记录这段原文可以支持什么结论…"
                maxLength={1000}
                value={p.note}
                onChange={(e) => setNote(idFor(p), e.target.value)}
              />
            </article>
          );
        })
      )}
    </section>
  );
}

export function Reader({
  s,
  focus,
  doc,
  show,
  pins,
}: {
  s: Evidence;
  focus?: string;
  doc: Source;
  show: Show;
  pins: PinActions;
}) {
  const at = focus ? s.content.indexOf(focus) : -1;
  const marked = useRef<HTMLElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      marked.current?.scrollIntoView({ block: "center" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [focus, s]);
  return (
    <>
      <div className="bar">
        <h3>{s.name}</h3>
        <PinButton source={s} pins={pins} />
      </div>
      <div className="bar reader-info">
        <small>
          {where(s)} / {doc.chunks}
        </small>
        <CopyButton
          text={
            s.content +
            "\n\n" +
            s.name +
            " · " +
            where(s) +
            "\nSHA-256 " +
            doc.hash
          }
        />
      </div>
      <blockquote key={s.position}>
        {focus && at >= 0 ? (
          <>
            {s.content.slice(0, at)}
            <mark ref={marked}>{focus}</mark>
            {s.content.slice(at + focus.length)}
          </>
        ) : (
          s.content
        )}
      </blockquote>
      <div className="bar">
        <button
          className="light"
          disabled={s.position === 1}
          onClick={() => show(toEvidence(doc, s.position - 1))}
        >
          <ChevronLeft />
          上一段
        </button>
        <small title={doc.hash}>SHA-256 {doc.hash.slice(0, 10)}…</small>
        <button
          className="light"
          disabled={s.position >= doc.chunks}
          onClick={() => show(toEvidence(doc, s.position + 1))}
        >
          下一段
          <ChevronRight />
        </button>
      </div>
    </>
  );
}

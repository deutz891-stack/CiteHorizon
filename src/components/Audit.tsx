import { useState, useRef, useEffect, useMemo } from "react";
import {
  Check,
  ArrowRight,
  FileSearch,
  Download,
  ScanSearch,
  SlidersHorizontal,
  Flag,
  ChevronDown,
  LoaderCircle,
  Undo2,
  BookOpenCheck,
  X,
} from "lucide-react";
import {
  aliases,
  topics,
  type Finding,
  type Place,
  type AuditReport,
  type AuditEvent,
} from "@/lib/audit-model";
import { type Source, toEvidence } from "@/lib/workspace";
import { where } from "@/lib/client";
import { save } from "@/lib/export";
import { auditMarkdown } from "@/lib/report";
import { moduleUrl } from "@/lib/processor";
import type { Desk, Item } from "@/lib/desk";
import type { Show } from "./Review";

type Scope = "check" | "match" | "single" | "checked" | "all";
type Props = {
  docs: Source[];
  desk: Desk;
  onSave: (d: Desk) => void;
  busy: boolean;
  sample: () => void;
  add: () => void;
  selectAll?: () => void;
  report?: AuditReport;
  onReport: (r?: AuditReport) => void;
  auto: string;
  finishAuto: () => void;
  show: Show;
  create: (row: Finding, existing?: Item) => void;
};
const scopes: [Scope, string][] = [
  ["check", "待核查"],
  ["match", "相符"],
  ["single", "单次出现"],
  ["checked", "已核查"],
  ["all", "全部"],
];
function sourceTitle(doc: Source, docs: Source[]) {
  return docs.some((d) => d.id !== doc.id && d.name === doc.name)
    ? doc.hash.slice(0, 8) + " · " + doc.name
    : doc.name;
}

function Cite({
  point,
  doc,
  show,
  multi,
}: {
  point: Place;
  doc: Source;
  show: Show;
  multi: boolean;
}) {
  const source = toEvidence(doc, point.position);
  const highlight = point.hit || point.value;
  const i = point.quote.indexOf(highlight);
  return (
    <button
      className="sighting"
      title={doc.name + " · " + where(source)}
      onClick={() => show(source, point.quote)}
    >
      <span className="spot-top">
        <b>{point.section}</b>
        <span>
          {multi ? doc.name + " · " : ""}
          {where(source)}
        </span>
        <FileSearch />
      </span>
      <span className="sight-text">
        {i >= 0 ? (
          <>
            {point.quote.slice(0, i)}
            <mark>{highlight}</mark>
            {point.quote.slice(i + highlight.length)}
          </>
        ) : (
          point.quote
        )}
      </span>
    </button>
  );
}
function Card({
  row,
  files,
  show,
  checked,
  toggle,
  existing,
  create,
  busy,
}: {
  row: Finding;
  files: Map<string, Source>;
  show: Show;
  checked: boolean;
  toggle: () => void;
  existing?: Item;
  create: Props["create"];
  busy: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const diff = row.places.find((p) => p.value !== row.places[0].value);
  const shown = expanded
    ? row.places
    : [row.places[0], diff ?? row.places[1]].filter(Boolean);
  const active = checked ? "checked" : row.status;
  return (
    <article className={"finding result-" + active}>
      <div className="bar finding-head">
        <div>
          {row.label !== row.topic && <small>{row.topic}</small>}
          <h3>{row.label}</h3>
        </div>
        <strong className="decision">
          {checked ? <Check /> : null}
          {checked ? "已核查 · " : ""}
          {row.reason}
        </strong>
      </div>
      <div className="citations">
        {shown.map((p, i) => (
          <Cite
            key={i}
            point={p}
            doc={files.get(p.docId)!}
            show={show}
            multi={files.size > 1}
          />
        ))}
      </div>
      <div className="bar finding-end">
        {row.places.length > 2 ? (
          <button className="link" onClick={() => setExpanded(!expanded)}>
            {expanded ? "收起" : "展开 " + row.places.length + " 处"}
            <ChevronDown />
          </button>
        ) : (
          <small>{row.total} 处依据</small>
        )}
        {row.total > row.places.length && (
          <small>
            共 {row.total} 处，展示其中 {row.places.length} 处
          </small>
        )}
        <div className="row wrap">
          {row.status !== "match" && (
            <button className="plain" disabled={busy} onClick={toggle}>
              {checked ? <Undo2 /> : <Check />}
              {checked ? "撤销核查" : "标为已核查"}
            </button>
          )}
          <button
            className="link"
            disabled={busy}
            onClick={() => create(row, existing)}
          >
            <Flag />
            {existing ? "查看任务 · " + existing.stage : "转为返修任务"}
          </button>
        </div>
      </div>
    </article>
  );
}
export function Audit({
  docs,
  desk,
  onSave,
  busy,
  sample,
  add,
  selectAll,
  report,
  onReport,
  auto,
  finishAuto,
  show,
  create,
}: Props) {
  const [main, setMain] = useState(auto || report?.sources[0] || "");
  const [extra, setExtra] = useState<string[]>(report?.sources.slice(1) ?? []);
  const [rules, setRules] = useState(desk.rules);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<string>();
  const [topic, setTopic] = useState("");
  const [view, setView] = useState<Scope>("check");
  const [term, setTerm] = useState("");
  const [limit, setLimit] = useState(20);
  const worker = useRef<{ instance: Worker; url: string } | undefined>(
    undefined,
  );
  const source = docs.find((d) => d.id === main) ?? docs[0];
  const selected = source
    ? [source, ...docs.filter((d) => d !== source && extra.includes(d.id))]
    : [];
  const scopeKey = selected.map((d) => d.id).join("/");
  const files = new Map(selected.map((d) => [d.id, d]));
  const current =
    report?.sources.join("/") === scopeKey && report?.rules === rules
      ? report
      : undefined;
  const checked = useMemo(() => new Set(desk.checked), [desk.checked]);
  const tasks = useMemo(
    () => new Map(desk.items.filter((i) => i.check).map((i) => [i.check, i])),
    [desk.items],
  );
  const status = (r: Finding) => (checked.has(r.key) ? "checked" : r.status);
  const rows = current?.rows ?? [];
  const counts = {
    all: rows.length,
    check: 0,
    match: 0,
    single: 0,
    checked: 0,
  };
  for (const r of rows) counts[status(r)]++;
  const key = term.trim().toLowerCase();
  const found = rows.filter(
    (r) =>
      (view === "all" || status(r) === view) &&
      (!topic || topic === r.topic) &&
      (!key ||
        [r.label, r.reason, ...r.places.map((p) => p.quote)].some((t) =>
          t.toLowerCase().includes(key),
        )),
  );
  function dispose() {
    if (worker.current) {
      worker.current.instance.terminate();
      URL.revokeObjectURL(worker.current.url);
      worker.current = undefined;
    }
  }
  function stop() {
    dispose();
    setProgress(undefined);
  }
  function run() {
    if (!source || worker.current) return;
    setError("");
    try {
      aliases(rules);
      if (rules !== desk.rules) onSave({ ...desk, rules });
      setOpen(false);
      setTopic("");
      setTerm("");
      setLimit(20);
      setProgress("准备中");
      onReport(undefined);
      const url = moduleUrl("audit-data");
      let instance: Worker;
      try {
        instance = new Worker(url);
      } catch (e) {
        URL.revokeObjectURL(url);
        throw e;
      }
      worker.current = { instance, url };
      instance.onmessage = ({ data }: MessageEvent<AuditEvent>) => {
        if (worker.current?.instance !== instance) return;
        if ("done" in data) {
          setProgress(Math.floor((100 * data.done) / data.total) + "%");
          return;
        }
        stop();
        if ("error" in data) setError(data.error);
        else {
          onReport(data.result);
          setView(
            data.result.rows.some((row) => status(row) === "check")
              ? "check"
              : "all",
          );
        }
      };
      instance.onerror = () => {
        stop();
        setError("检查线程无法启动。请使用新版浏览器打开完整的天衡文件。");
      };
      instance.postMessage({
        docs: selected.map(({ id, parts }) => ({ id, parts })),
        rules,
      });
    } catch (e) {
      stop();
      setError(e instanceof Error ? e.message : "请检查指标设置。");
    }
  }
  useEffect(() => {
    stop();
    return dispose;
  }, [scopeKey]);
  useEffect(() => {
    if (auto && source?.id === auto && !busy) {
      finishAuto();
      run();
    }
  }, [auto, source?.id, busy]);
  function toggle(k: string) {
    try {
      onSave({
        ...desk,
        checked: checked.has(k)
          ? desk.checked.filter((x) => x !== k)
          : [...desk.checked, k],
      });
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <section className="audit-page">
      <div className="bar title-row wrap">
        <div>
          <h1>论文全文一致性检查</h1>
          <p>核对摘要、正文、图表与补充材料。点击原句可回到出处。</p>
        </div>
        {current && (
          <button
            className="light"
            onClick={() =>
              save(
                "citehorizon-check.md",
                auditMarkdown(current, files, checked),
              )
            }
          >
            <Download />
            导出完整报告
          </button>
        )}
      </div>
      {source && (
        <div className="audit-config">
          <div className="config-row">
            <label className="paper-select">
              <span>主稿</span>
              <select
                value={source.id}
                aria-label="检查主稿"
                disabled={!!progress}
                onChange={(e) => {
                  setMain(e.target.value);
                  setExtra([]);
                  setError("");
                }}
              >
                {docs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {sourceTitle(d, docs)}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="light"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              disabled={!!progress}
            >
              <SlidersHorizontal />
              范围与指标
              {selected.length > 1 ? " +" + (selected.length - 1) : ""}
            </button>
            {progress ? (
              <button className="light" onClick={stop}>
                <X />
                取消检查
              </button>
            ) : (
              <button className="primary" onClick={run} disabled={busy}>
                <ScanSearch />
                {current ? "重新检查" : "开始检查"}
              </button>
            )}
          </div>
          {open && (
            <div className="config-detail">
              <h3>同时核对的补充材料</h3>
              <small>
                仅选同一版稿件的附录、表格或补充文件。不同版本请用「双稿核对」。
              </small>
              <div className="scope-docs">
                {docs
                  .filter((d) => d !== source)
                  .map((d) => (
                    <label key={d.id} className="tick">
                      <input
                        type="checkbox"
                        checked={extra.includes(d.id)}
                        onChange={(e) =>
                          setExtra(
                            e.target.checked
                              ? [...extra, d.id]
                              : extra.filter((i) => i !== d.id),
                          )
                        }
                      />
                      {sourceTitle(d, docs)}
                    </label>
                  ))}
              </div>
              <button className="link" onClick={add} disabled={busy}>
                添加补充材料
              </button>
              <label className="field">
                自定义指标与别名（可选）
                <textarea
                  value={rules}
                  maxLength={1500}
                  rows={3}
                  onChange={(e) => setRules(e.target.value)}
                  placeholder={
                    "径流深 = 年均径流深, runoff depth\n绿地覆盖率 = green cover"
                  }
                />
              </label>
              <small>
                每行一个指标。按文字匹配紧随其后的数字，开始检查时保存设置。
              </small>
            </div>
          )}
          {error && (
            <p className="desk-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      {progress && (
        <div role="status" className="scan-busy">
          <LoaderCircle className="spin" />
          正在检查 {progress}
        </div>
      )}
      {!current && !progress && (
        <div className="intro-card">
          <BookOpenCheck />
          <h2>{source ? "将检查五类内容" : "选择要检查的论文"}</h2>
          <p>
            {source
              ? "优先核查同名指标。数值会按部分常见单位换算。"
              : "可导入 PDF、DOCX、TXT 或 Markdown，在资料库中勾选主稿。"}
          </p>
          <div className="topic-list">
            {topics.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          <div className="row wrap">
            {!source && (
              <button
                className="primary"
                disabled={busy}
                onClick={selectAll ?? add}
              >
                {selectAll ? "选择已有资料" : "导入稿件"}
              </button>
            )}
            <button className="light" onClick={sample} disabled={busy}>
              体验全文检查
              <ArrowRight />
            </button>
          </div>
          <small>示例会导入一份虚构稿件，包含有意设置的差异。</small>
        </div>
      )}
      {current && (
        <>
          <div className="bar check-meta wrap" role="status">
            <span>
              {selected.length} 份资料 · 约{" "}
              {current.characters.toLocaleString("zh-CN")} 字符 · 规则扫描{" "}
              {Math.ceil(current.elapsed)} ms
            </span>
            <details>
              <summary>识别区域与限制</summary>
              <div>
                识别到{current.sections.join("、")}
                。图表按行首标题匹配，引用支持方括号数字和常见英文作者年份格式。缩写核对重复定义。图片、公式及分栏可能漏读。
                {current.skippedRanges > 0 &&
                  "另有 " + current.skippedRanges + " 处范围未展开。"}
              </div>
            </details>
          </div>
          <div className="bar report-filters wrap">
            <div className="filters-list wrap">
              {scopes.map(([s, t]) => (
                <button
                  key={s}
                  aria-pressed={s === view}
                  onClick={() => {
                    setView(s);
                    setLimit(20);
                  }}
                >
                  {t}
                  <span>{counts[s]}</span>
                </button>
              ))}
            </div>
            <div className="row wrap">
              <select
                className="compact"
                aria-label="检查类别"
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value);
                  setLimit(20);
                }}
              >
                <option value="">全部类别</option>
                {topics.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <input
                className="compact"
                type="search"
                aria-label="筛选检查结果"
                value={term}
                placeholder="筛选指标或原句"
                onChange={(e) => {
                  setTerm(e.target.value);
                  setLimit(20);
                }}
              />
            </div>
          </div>
          {found.slice(0, limit).map((row) => (
            <Card
              key={row.key}
              row={row}
              files={files}
              checked={checked.has(row.key)}
              toggle={() => toggle(row.key)}
              existing={tasks.get(row.key)}
              show={show}
              create={create}
              busy={busy}
            />
          ))}
          {!found.length && (
            <p className="empty-list">
              {!rows.length
                ? "没有识别到可核对的内容。可添加指标别名，或检查导入文字是否完整。"
                : view === "check" && !counts.check
                  ? "当前没有待核查项。可查看「全部」并抽查原句。"
                  : "此筛选条件下没有结果。"}
            </p>
          )}
          {found.length > limit && (
            <button className="light more" onClick={() => setLimit(limit + 20)}>
              查看更多（剩余 {found.length - limit}）
            </button>
          )}
        </>
      )}
      <p className="quiet disclaimer">
        结果供人工复核。不同组别和统计口径可能产生合理差异，未提示的内容也需要检查。天衡不会更改稿件。
      </p>
    </section>
  );
}

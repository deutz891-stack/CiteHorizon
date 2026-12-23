import { useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Flag,
  ListPlus,
  MessageSquareText,
  Pencil,
  Plus,
  Search,
  Link2,
} from "lucide-react";
import {
  type Desk,
  type Item,
  type Link,
  states,
  parseComments,
  parseLetter,
  prepareBatch,
  newItem,
  maxItems,
} from "@/lib/desk";
import { type Source, toEvidence } from "@/lib/workspace";
import { wordText } from "@/lib/processor";
import { sampleComments } from "@/lib/demo";
import {
  responseSheet,
  responseMarkdown,
  responseDocx,
  type Options,
} from "@/lib/responses";
import { save } from "@/lib/export";
import { where } from "@/lib/client";
import type { Show } from "./Review";
import { Dialog } from "./Dialogs";
import { useGuard, makeItem } from "./ItemEditor";

type Shared = { desk: Desk; change: (value: Desk) => void; close: () => void };
function Importer({
  desk,
  change,
  close,
  initial,
  round: current,
}: { initial: string; round: number } & Shared) {
  const [letter, setLetter] = useState(false);
  const [general, setGeneral] = useState(false);
  const [include, setInclude] = useState(false);
  const [text, setText] = useState(initial);
  const [round, setRound] = useState(current);
  const [name, setName] = useState("审稿人 1");
  const [error, setError] = useState("");
  const cancel = useGuard(!!text.trim() && text !== initial, close);
  const parsed = useMemo(() => {
    try {
      return {
        rows: prepareBatch(
          letter && text.trim()
            ? parseLetter(text, name, general)
            : parseComments(text, name),
          round,
          desk.items,
        ),
        problem: "",
      };
    } catch (e) {
      return { rows: [], problem: e instanceof Error ? e.message : String(e) };
    }
  }, [text, name, desk.items, round, letter, general]);
  const [excluded, setExcluded] = useState<number[]>([]);
  const rows = parsed.rows.filter(
    (r, i) => !r.duplicate && !excluded.includes(i),
  );
  const duplicates = parsed.rows.filter((r) => r.duplicate).length;
  function confirm() {
    const items = rows.map(({ reviewer, number, comment, reply }) =>
      newItem({
        reviewer,
        number,
        comment,
        round,
        ...(include && letter && reply
          ? { en: reply, stage: "待核查" as const }
          : {}),
      }),
    );
    try {
      change({ ...desk, items: desk.items.concat(items) });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const problem =
    parsed.problem ||
    (!Number.isInteger(round) || round < 1 || round > 99
      ? "轮次应为 1 到 99 的整数。"
      : desk.items.length + rows.length > maxItems
        ? "超过 500 条上限，请减少条数。"
        : rows.some((r) => r.comment.length > 12000)
          ? "单条超过 12,000 字，请分段。"
          : include &&
              letter &&
              rows.some((r) => (r.reply?.length ?? 0) > 16000)
            ? "回复超过 16,000 字，请缩短后导入。"
            : error);
  function refresh() {
    setError("");
    setExcluded([]);
  }
  return (
    <Dialog title="批量导入审稿意见" close={cancel}>
      <div className="response-fields">
        <label className="field">
          导入轮次
          <input
            type="number"
            min={1}
            max={99}
            value={round || ""}
            onChange={(e) => {
              setRound(Number(e.target.value));
              refresh();
            }}
          />
        </label>
        <label className="field">
          默认审稿人
          <input
            maxLength={80}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              refresh();
            }}
          />
        </label>
      </div>
      <label className="field">
        读取审稿信（本地 Word 或 UTF-8 文本）
        <input
          type="file"
          accept=".doc,.docx,.txt,.md"
          aria-label="读取审稿信"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (text.trim() && !window.confirm("替换当前预览中的文字吗？"))
              return;
            try {
              if (file.size > 20 * 1024 * 1024)
                throw new Error("文件超过 20 MiB。");
              const data = new Uint8Array(await file.arrayBuffer());
              const word = /\.docx?$/iu.test(file.name);
              if (word && (data[0] !== 80 || data[1] !== 75))
                throw new Error(
                  "旧版二进制 DOC 请另存为 DOCX，或直接粘贴文字。",
                );
              const raw = word
                ? wordText(data)
                : new TextDecoder("utf8", { fatal: true }).decode(data);
              if (raw.length > 500000)
                throw new Error("请拆分到 50 万字以内。");
              setText(raw);
              setLetter(
                /^(?:response to (?:the )?(?:editor|reviewers?)|回复审稿人)/imu.test(
                  raw,
                ) ||
                  /^(?:we (?:thank|appreciate)|thank you for|作者回复[:：])/imu.test(
                    raw,
                  ),
              );
              setInclude(false);
              setGeneral(false);
              refresh();
            } catch (err) {
              setError(err instanceof Error ? err.message : "读取失败");
            }
          }}
        />
      </label>
      <label className="tick">
        <input
          type="checkbox"
          checked={letter}
          onChange={(e) => {
            setLetter(e.target.checked);
            setInclude(false);
            refresh();
          }}
        />
        已写回复的信件，分离编号意见与作者回复
      </label>
      {letter && (
        <div className="privacy-note">
          默认提取编号意见。请核对前言及未编号内容。按回复开头分段，表格会转成文字。检测到{" "}
          {parsed.rows.filter((r) => r.reply).length} 条回复，请检查分界。
          <label className="tick">
            <input
              type="checkbox"
              checked={general}
              onChange={(e) => {
                setGeneral(e.target.checked);
                refresh();
              }}
            />
            另取每位审稿人的编号前总评（请核对）
          </label>
          <label className="tick">
            <input
              type="checkbox"
              checked={include}
              onChange={(e) => setInclude(e.target.checked)}
            />
            同时带入英文回复，标为待核查
          </label>
        </div>
      )}
      <label className="field">
        粘贴原始意见
        <textarea
          rows={7}
          maxLength={500000}
          placeholder={
            "Reviewer #1\n1. Please clarify the methods.\n审稿人 2\n意见 1：请说明数据来源。"
          }
          value={text}
          onChange={(e) => {
            if (
              !text.trim() &&
              /^(?:response to (?:the )?(?:editor|reviewers?)|回复审稿人)/imu.test(
                e.target.value,
              )
            )
              setLetter(true);
            setText(e.target.value);
            refresh();
          }}
        />
        <small>
          支持中英文审稿人标题、数字编号与项目符号。无编号的续行并入上一条。请核对预览后导入。
        </small>
      </label>
      <div className="bar wrap">
        <b>拆分预览 · {parsed.rows.length} 条</b>
        {duplicates > 0 && (
          <small>已跳过 {duplicates} 条同轮次、同审稿人的重复内容</small>
        )}
        {!text && (
          <button
            className="link"
            onClick={() => {
              setText(sampleComments);
              refresh();
            }}
          >
            填入虚构示例
          </button>
        )}
      </div>
      {!!parsed.rows.length && (
        <div className="batch-list">
          {parsed.rows.map((r, i) => (
            <label className="tick" key={i}>
              <input
                type="checkbox"
                disabled={r.duplicate}
                checked={!r.duplicate && !excluded.includes(i)}
                onChange={(e) =>
                  setExcluded(
                    e.target.checked
                      ? excluded.filter((n) => n !== i)
                      : excluded.concat(i),
                  )
                }
              />
              <span>
                <b>
                  {r.reviewer} · #{r.number}
                  {r.duplicate ? " · 重复" : ""}
                </b>
                <span>{r.comment}</span>
                {letter && (
                  <small>
                    {r.reply
                      ? "回复预览（" +
                        r.reply.length +
                        " 字） " +
                        r.reply.slice(0, 85) +
                        "…"
                      : "未识别回复，请核查"}
                  </small>
                )}
              </span>
            </label>
          ))}
        </div>
      )}
      {problem && (
        <div role="alert" className="desk-error">
          {problem}
        </div>
      )}
      <div className="row end">
        <button className="light" onClick={cancel}>
          取消
        </button>
        <button
          className="primary"
          disabled={!rows.length || !!problem}
          onClick={confirm}
        >
          导入 {rows.length} 条意见
        </button>
      </div>
    </Dialog>
  );
}
function Exporter({
  items,
  round,
  close,
}: {
  items: Item[];
  round: number;
  close: () => void;
}) {
  const external = items.filter((r) => r.kind === "external");
  const rounds = [...new Set(external.map((r) => r.round))].sort(
    (a, b) => b - a,
  );
  const [options, update] = useState<Options>({
    round: rounds.includes(round) ? round : rounds[0],
    locale: "both",
    excerpts: false,
    title: "",
  });
  const sheet = useMemo(() => responseSheet(items, options), [items, options]);
  const prefix =
    "citehorizon-responses-" +
    (options.round ? "R" + options.round : "all") +
    "-" +
    options.locale;
  const [error, setError] = useState("");
  const download = (docx: boolean) => {
    try {
      if (docx)
        save(
          prefix + ".docx",
          responseDocx(sheet),
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        );
      else save(prefix + ".md", responseMarkdown(sheet));
      setError("");
    } catch {
      setError("导出失败，请按单个轮次重试。");
    }
  };
  return (
    <Dialog title="导出回复表" close={close}>
      <label className="field">
        稿件标题或编号（可选）
        <input
          maxLength={300}
          value={options.title}
          onChange={(e) => update({ ...options, title: e.target.value })}
        />
      </label>
      <div className="response-fields">
        <label className="field">
          导出轮次
          <select
            aria-label="导出轮次"
            value={options.round}
            onChange={(e) => update({ ...options, round: +e.target.value })}
          >
            {rounds.map((n) => (
              <option value={n} key={n}>
                第 {n} 轮
              </option>
            ))}
            <option value={0}>所有轮次</option>
          </select>
        </label>
        <label className="field">
          回复语言
          <select
            aria-label="回复语言"
            value={options.locale}
            onChange={(e) =>
              update({
                ...options,
                locale: e.target.value as Options["locale"],
              })
            }
          >
            <option value="both">中英双语</option>
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>
      <label className="tick">
        <input
          type="checkbox"
          checked={options.excerpts}
          onChange={(e) => update({ ...options, excerpts: e.target.checked })}
        />
        附上已关联的修改前后原句
      </label>
      <div className="privacy-note">
        导出所选轮次的全部外部意见（{sheet.count}{" "}
        条），按审稿人分组，保留意见原文。列表筛选不影响导出。内部自查、私人备注及附件文件名不会写入。
      </div>
      {sheet.missing > 0 ? (
        <p className="warn">
          {sheet.missing}{" "}
          条尚未完成、缺少所选语言的回复或修改位置，文件将标为工作草稿。请在提交前核查。
        </p>
      ) : (
        <p>已填写所选语言的回复与修改依据。提交前请核查原文和页码。</p>
      )}
      {error && (
        <div className="desk-error" role="alert">
          {error}
        </div>
      )}
      <div className="row end wrap">
        <button
          className="light"
          disabled={!sheet.count}
          onClick={() => download(false)}
        >
          <FileText />
          Markdown
        </button>
        <button
          className="primary"
          disabled={!sheet.count}
          onClick={() => download(true)}
        >
          <Download />
          Word 回复表
        </button>
      </div>
    </Dialog>
  );
}
function Anchor({
  doc,
  refLink,
  label,
  show,
}: {
  doc?: Source;
  refLink: Link;
  label: string;
  show: Show;
}) {
  if (!doc) return null;
  const source = toEvidence(doc, refLink.position);
  return (
    <button
      className="ref-link"
      onClick={() => show(source, refLink.quote)}
      title={source.name}
    >
      <b>
        <Link2 />
        {label} · {where(source)}
      </b>
      <span>{refLink.quote}</span>
    </button>
  );
}
type Props = {
  desk: Desk;
  change: (value: Desk) => void;
  docs: Source[];
  busy: boolean;
  edit: (item: Item) => void;
  show: Show;
  demo: boolean;
  finishDemo: () => void;
  openAudit: () => void;
};
export function Board({
  desk,
  change,
  docs,
  busy,
  edit,
  show,
  demo,
  finishDemo,
  openAudit,
}: Props) {
  const { items } = desk;
  const [panel, setPanel] = useState<"import" | "export" | undefined>(
    demo ? "import" : undefined,
  );
  const [example, setExample] = useState(demo);
  const [round, setRound] = useState(0);
  const [reviewer, setReviewer] = useState("");
  const [stage, setStage] = useState("");
  const [filter, setFilter] = useState("");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(20);
  const reset = () => {
    setRound(0);
    setReviewer("");
    setFilter("");
    setQ("");
    setStage("");
    setLimit(20);
  };
  const byId = new Map(docs.map((d) => [d.id, d]));
  const external = items.filter((r) => r.kind === "external");
  const allRounds = [...new Set(items.map((r) => r.round))].sort(
    (a, b) => b - a,
  );
  const allNames = [...new Set(items.map((r) => r.reviewer))];
  const term = q.trim().toLowerCase(),
    scope = allRounds.includes(round) ? round : 0,
    name = allNames.includes(reviewer) ? reviewer : "";
  const base = items.filter(
    (r) =>
      (!scope || scope === r.round) &&
      (!name || name === r.reviewer) &&
      (!filter ||
        filter === r.kind ||
        (filter === "priority" && r.priority) ||
        (filter === "empty" &&
          r.kind === "external" &&
          !r.zh.trim() &&
          !r.en.trim())) &&
      (!term ||
        [r.number, r.reviewer, r.comment, r.zh, r.en, r.location, r.notes].some(
          (t) => t.toLowerCase().includes(term),
        )),
  );
  const found = base
    .filter((r) => !stage || stage === r.stage)
    .sort(
      (a, b) => Number(b.priority) - Number(a.priority) || b.round - a.round,
    );
  const done = base.filter((r) => r.stage === "已完成").length;
  const close = () => {
    setPanel(undefined);
    setExample(false);
    finishDemo();
  };
  const add = () =>
    edit(
      makeItem(
        external,
        scope,
        name && external.some((r) => r.reviewer === name) ? name : undefined,
      ),
    );
  return (
    <section className="board">
      <div className="bar title-row wrap">
        <div>
          <h1>审稿意见管理</h1>
          <p>逐条记录回复、修改位置和原文依据。</p>
        </div>
        <div className="row actions wrap">
          <button
            className="light"
            disabled={busy}
            onClick={() => setPanel("import")}
          >
            <ListPlus />
            批量导入
          </button>
          {external.length > 0 && (
            <button
              className="light"
              disabled={busy}
              onClick={() => setPanel("export")}
            >
              <Download />
              导出回复表
            </button>
          )}
          <button className="primary" disabled={busy} onClick={add}>
            <Plus />
            新增意见
          </button>
        </div>
      </div>
      {!items.length ? (
        <div className="intro-card">
          <ClipboardList />
          <h2>从第一轮意见开始</h2>
          <p>粘贴审稿意见，预览拆分结果。也可以从全文检查添加内部返修任务。</p>
          <div className="row wrap">
            <button
              className="primary"
              disabled={busy}
              onClick={() => {
                setExample(true);
                setPanel("import");
              }}
            >
              体验审稿意见
              <ArrowRight />
            </button>
            <button className="light" onClick={openAudit}>
              打开全文检查
            </button>
          </div>
          <small>
            示例预览包含两位虚构审稿人、四条意见。确认导入后才会保存。
          </small>
        </div>
      ) : (
        <>
          <div className="status-overview">
            <div className="bar">
              <div className="row">
                <CheckCircle2 />
                <b>
                  已完成 {done} / {base.length}
                </b>
              </div>
              <span>
                {base.length ? Math.round((done / base.length) * 100) : 0}%
              </span>
            </div>
            <progress
              max={base.length || 1}
              value={done}
              aria-label="完成进度"
            />
            <div className="filters-list wrap">
              {["", ...states].map((s) => (
                <button
                  key={s}
                  aria-pressed={stage === s}
                  onClick={() => {
                    setStage(s);
                    setLimit(20);
                  }}
                >
                  {s || "全部"}
                  <span>
                    {s ? base.filter((r) => r.stage === s).length : base.length}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="board-filters">
            <select
              className="compact"
              aria-label="按轮次筛选"
              value={scope}
              onChange={(e) => {
                setRound(Number(e.target.value));
                setLimit(20);
              }}
            >
              <option value={0}>全部轮次</option>
              {allRounds.map((n) => (
                <option key={n} value={n}>
                  第 {n} 轮
                </option>
              ))}
            </select>
            <select
              className="compact"
              aria-label="按审稿人筛选"
              value={name}
              onChange={(e) => {
                setReviewer(e.target.value);
                setLimit(20);
              }}
            >
              <option value="">全部审稿人</option>
              {allNames.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
            <select
              className="compact"
              aria-label="按来源筛选"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setLimit(20);
              }}
            >
              <option value="">全部任务</option>
              <option value="external">外部意见</option>
              <option value="internal">内部自查</option>
              <option value="priority">优先处理</option>
              <option value="empty">未写回复</option>
            </select>
            <label className="search">
              <Search />
              <input
                type="search"
                aria-label="搜索意见"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setLimit(20);
                }}
                placeholder="搜索意见、回复或备注"
              />
            </label>
          </div>
          {!found.length && (
            <div className="empty-list">
              没有符合条件的意见。{" "}
              <button className="link" onClick={reset}>
                清除筛选
              </button>
            </div>
          )}
          {found.slice(0, limit).map((item) => (
            <article className="review-item" key={item.id}>
              <div className="bar wrap">
                <div className="item-info">
                  <b>第 {item.round} 轮</b>
                  <strong>
                    {item.reviewer} · #{item.number}
                  </strong>
                  {item.priority && (
                    <small className="priority">
                      <Flag /> 优先
                    </small>
                  )}
                  {item.kind === "internal" && <small>仅内部</small>}
                </div>
                <div className="row">
                  <select
                    className={"stage s" + states.indexOf(item.stage)}
                    aria-label={item.reviewer + " " + item.number + " 的状态"}
                    value={item.stage}
                    disabled={busy}
                    onChange={(e) =>
                      change({
                        ...desk,
                        items: items.map((r) =>
                          r.id === item.id
                            ? { ...r, stage: e.target.value as Item["stage"] }
                            : r,
                        ),
                      })
                    }
                  >
                    {states.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                  <button
                    className="plain"
                    onClick={() => edit(item)}
                    disabled={busy}
                  >
                    <Pencil />
                    编辑
                  </button>
                </div>
              </div>
              <button
                className="item-comment"
                onClick={() => edit(item)}
                disabled={busy}
              >
                {item.comment}
              </button>
              {(item.zh || item.en) && (
                <details className="response-body">
                  <summary>
                    查看回复{item.zh && item.en ? " · 双语" : ""}
                  </summary>
                  {item.zh && <p>{item.zh}</p>}
                  {item.en && <p>{item.en}</p>}
                </details>
              )}
              <div className="item-details">
                {item.kind === "external" && !item.zh && !item.en && (
                  <small>
                    <MessageSquareText />
                    尚未填写回复
                  </small>
                )}
                {item.location && <small>修改位置　{item.location}</small>}
                {item.notes && <small>含内部备注</small>}
              </div>
              {!!item.evidence?.length && (
                <div className="linked-passages">
                  {item.evidence.map((p, i) => (
                    <Anchor
                      key={i}
                      refLink={p}
                      doc={byId.get(p.docId)}
                      label={p.section + " · " + p.value}
                      show={show}
                    />
                  ))}
                </div>
              )}
              {(item.before || item.after) && (
                <div className="linked-passages">
                  {item.before && (
                    <Anchor
                      refLink={item.before}
                      doc={byId.get(item.before.docId)}
                      label="修改前"
                      show={show}
                    />
                  )}
                  {item.after && (
                    <Anchor
                      refLink={item.after}
                      doc={byId.get(item.after.docId)}
                      label="修改后"
                      show={show}
                    />
                  )}
                </div>
              )}
            </article>
          ))}
          {found.length > limit && (
            <button className="light more" onClick={() => setLimit(limit + 20)}>
              查看更多（剩余 {found.length - limit}）
            </button>
          )}
          <p className="quiet disclaimer">
            完成进度按当前轮次、审稿人、任务类型和搜索范围计算。导出只包含所选轮次的外部意见。
          </p>
        </>
      )}
      {panel === "import" && (
        <Importer
          desk={desk}
          change={(value) => {
            change(value);
            reset();
          }}
          close={close}
          round={scope || allRounds[0] || 1}
          initial={example ? sampleComments : ""}
        />
      )}
      {panel === "export" && (
        <Exporter items={items} close={close} round={scope} />
      )}
    </section>
  );
}

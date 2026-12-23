import { useState, useEffect, useRef } from "react";
import { Check, Flag, Link2, Trash2, X } from "lucide-react";
import { Dialog } from "./Dialogs";
import {
  type Desk,
  type Item,
  type Link,
  states,
  link,
  newItem,
  numberFor,
} from "@/lib/desk";
import { type Source, toEvidence } from "@/lib/workspace";
import { where } from "@/lib/client";
import { connected } from "@/lib/bridge";

export type Editing = { item: Item; pair?: { before?: Link; after?: Link } };
export const makeItem = (items: Item[], round?: number, reviewer?: string) => {
  const last = items.findLast((r) => r.kind === "external");
  const r = round || last?.round || 1,
    who = reviewer || last?.reviewer || "审稿人 1";
  return newItem({ round: r, reviewer: who, number: numberFor(items, who, r) });
};
export function useGuard(dirty: boolean, close: () => void) {
  useEffect(() => {
    if (!dirty) return;
    const protect = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);
  return () => {
    if (!dirty || window.confirm("有尚未保存的内容。确定放弃本次编辑吗？"))
      close();
  };
}
function Excerpt({
  label,
  docs,
  current,
  set,
}: {
  label: string;
  docs: Source[];
  current?: Link;
  set: (ref?: Link) => void;
}) {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState(current?.docId || "");
  const [q, search] = useState("");
  const [pos, jump] = useState(current?.position ?? 1);
  const [selection, select] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const doc = docs.find((d) => d.id === id) ?? docs[0];
  const target = docs.find((d) => d.id === current?.docId);
  const term = q.trim().toLowerCase();
  const choices =
    open && doc
      ? doc.parts
          .map((p, i) => ({ i: i + 1, p }))
          .filter(({ p }) => !term || p.content.toLowerCase().includes(term))
      : [];
  const place = choices.find(({ i }) => i === pos) ?? choices[0];
  const reset = () => {
    search("");
    select("");
    setOpen(false);
  };
  return (
    <div className="excerpt-box">
      <div className="bar wrap">
        <b>{label}</b>
        <div className="row">
          {doc && (
            <button
              type="button"
              className="link"
              onClick={() => {
                if (open) reset();
                else setOpen(true);
              }}
            >
              <Link2 />
              {open ? "收起" : current ? "更换原句" : "关联原句"}
            </button>
          )}
          {current && (
            <button
              type="button"
              className="icon"
              aria-label={"解除" + label + "关联"}
              onClick={() => {
                set(undefined);
                reset();
              }}
            >
              <X />
            </button>
          )}
        </div>
      </div>
      {current && target ? (
        <>
          <small>
            {target.name} · {where(toEvidence(target, current.position))}
          </small>
          <p>{current.quote}</p>
        </>
      ) : (
        !open && <small>尚未关联</small>
      )}
      {open && doc && (
        <div className="excerpt-fields">
          <select
            className="compact"
            aria-label={label + "资料"}
            value={doc.id}
            onChange={(e) => {
              setId(e.target.value);
              jump(1);
              select("");
            }}
          >
            {docs.map((d) => (
              <option value={d.id} key={d.id}>
                {d.name} · {d.hash.slice(0, 6)}
              </option>
            ))}
          </select>
          <input
            className="compact"
            type="search"
            placeholder="在稿件内查找原句"
            aria-label={label + "搜索"}
            value={q}
            onChange={(e) => {
              search(e.target.value);
              jump(1);
              select("");
            }}
          />
          {place ? (
            <>
              <select
                className="compact"
                aria-label={label + "片段"}
                value={place.i}
                onChange={(e) => {
                  jump(Number(e.target.value));
                  select("");
                }}
              >
                {choices.map(({ i, p }) => (
                  <option key={i} value={i}>
                    {where(toEvidence(doc, i))} · {p.content.slice(0, 42)}
                  </option>
                ))}
              </select>
              <textarea
                ref={area}
                className="compact"
                aria-label={label + "原文"}
                readOnly
                rows={5}
                value={place.p.content}
                onSelect={(e) =>
                  select(
                    e.currentTarget.value
                      .slice(
                        e.currentTarget.selectionStart,
                        e.currentTarget.selectionEnd,
                      )
                      .trim(),
                  )
                }
              />
              <small>可在原文中选取所需句子，未选时关联整个片段。</small>
              <button
                type="button"
                className="light"
                onClick={() => {
                  set(
                    link(
                      toEvidence(doc, place.i),
                      selection || place.p.content,
                    ),
                  );
                  reset();
                }}
              >
                {selection ? "使用所选原句" : "使用整个片段"}
              </button>
            </>
          ) : (
            <small>未找到片段，请调整搜索词。</small>
          )}
        </div>
      )}
    </div>
  );
}
export function ItemEditor({
  draft,
  desk,
  save,
  docs,
  close,
}: {
  draft: Editing;
  desk: Desk;
  save: (next: Desk) => void;
  docs: Source[];
  close: () => void;
}) {
  const merge = (base: Item) => ({
    ...base,
    ...(draft.pair?.before ? { before: draft.pair.before } : {}),
    ...(draft.pair?.after ? { after: draft.pair.after } : {}),
  });
  const [row, setRow] = useState<Item>(() => merge(draft.item));
  const [dirty, change] = useState(false);
  const [error, setError] = useState("");
  const cancel = useGuard(dirty, close);
  const existing = desk.items.find((i) => i.id === row.id);
  const internal = row.kind === "internal";
  function update(patch: Partial<Item>) {
    setRow({ ...row, ...patch });
    change(true);
    setError("");
  }
  function commit(remove = false) {
    if (
      !remove &&
      (!row.comment.trim() ||
        !row.reviewer.trim() ||
        !row.number.trim() ||
        !Number.isInteger(row.round) ||
        row.round < 1 ||
        row.round > 99)
    ) {
      setError("请填写轮次（1–99）、审稿人、编号和原始意见。");
      return;
    }
    if (remove && !window.confirm("确定删除这条意见及其回复吗？原稿会保留。"))
      return;
    const final = {
      ...row,
      comment: row.comment.trim(),
      reviewer: row.reviewer.trim(),
      number: row.number.trim(),
    };
    const items = remove
      ? desk.items.filter((i) => i.id !== row.id)
      : existing
        ? desk.items.map((i) => (i.id === row.id ? final : i))
        : [...desk.items, final];
    try {
      save({ ...desk, items });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  const reviewerLabel = internal ? "任务来源" : "审稿人";
  const protectedLinks = !!(
    existing &&
    draft.pair &&
    ((existing.before && draft.pair.before) ||
      (existing.after && draft.pair.after))
  );
  return (
    <Dialog
      title={
        draft.pair
          ? "关联审稿意见"
          : existing
            ? internal
              ? "编辑返修任务"
              : "编辑审稿意见"
            : internal
              ? "添加返修任务"
              : "新增审稿意见"
      }
      close={cancel}
    >
      <div className="edit-item">
        {draft.pair && (
          <label className="field">
            关联到
            <select
              value={existing?.id || ""}
              onChange={(e) => {
                const record =
                  desk.items.find((item) => item.id === e.target.value) ??
                  draft.item;
                if (
                  dirty &&
                  !window.confirm("切换记录会放弃未保存的编辑，是否继续？")
                )
                  return;
                setRow(merge(record));
                change(false);
                setError("");
              }}
            >
              <option value="">新建审稿意见</option>
              {desk.items.map((r) => (
                <option key={r.id} value={r.id}>
                  第 {r.round} 轮 · {r.reviewer} #{r.number}　
                  {r.comment.slice(0, 70)}
                </option>
              ))}
            </select>
            <small>
              左侧稿件作为修改前，右侧稿件作为修改后。
              {protectedLinks && "保存后会替换这条意见中相应的原句。"}
            </small>
          </label>
        )}
        {internal && (
          <div className="privacy-note">
            来自全文检查。此任务只用于内部核查，回复表将自动排除它。
          </div>
        )}
        <div className="entry-grid">
          <label className="field">
            轮次
            <input
              aria-label="轮次"
              type="number"
              min={1}
              max={99}
              value={row.round || ""}
              onChange={(e) => update({ round: Number(e.target.value) })}
            />
          </label>
          <label className="field">
            {reviewerLabel}
            <input
              aria-label={reviewerLabel}
              value={row.reviewer}
              maxLength={80}
              onChange={(e) => update({ reviewer: e.target.value })}
            />
          </label>
          <label className="field">
            编号
            <input
              aria-label="编号"
              value={row.number}
              maxLength={32}
              onChange={(e) => update({ number: e.target.value })}
            />
          </label>
          <label className="field">
            状态
            <select
              aria-label="状态"
              value={row.stage}
              onChange={(e) =>
                update({ stage: e.target.value as Item["stage"] })
              }
            >
              {states.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        {desk.items.some(
          (x) =>
            x.id !== row.id &&
            x.round === row.round &&
            x.reviewer === row.reviewer &&
            x.number === row.number,
        ) && (
          <small className="warn">
            同一轮次和审稿人已有此编号。请确认是否需要调整。
          </small>
        )}
        <label className="field">
          {internal ? "核查内容" : "原始意见"}
          <textarea
            aria-label={internal ? "核查内容" : "原始意见"}
            rows={3}
            placeholder="保留原文，方便逐条回复"
            maxLength={12000}
            value={row.comment}
            onChange={(e) => update({ comment: e.target.value })}
          />
        </label>
        {row.evidence?.length ? (
          <details className="audit-links" open>
            <summary>核查依据（{row.evidence.length} 处）</summary>
            <div className="response-fields">
              {row.evidence.map((p, i) => {
                const source = docs.find((d) => d.id === p.docId)!;
                return (
                  <div className="excerpt-box" key={i}>
                    <b>
                      {p.section} · {p.value}
                    </b>
                    <p>{p.quote}</p>
                    <small>
                      {source.name} · {where(toEvidence(source, p.position))}
                    </small>
                  </div>
                );
              })}
            </div>
          </details>
        ) : null}
        {!internal && (
          <div className="response-fields">
            <label className="field">
              中文回复
              <textarea
                aria-label="中文回复"
                rows={4}
                value={row.zh}
                maxLength={16000}
                placeholder="说明采取的修改或保留原文的理由"
                onChange={(e) => update({ zh: e.target.value })}
              />
            </label>
            <label className="field">
              英文回复
              <textarea
                aria-label="英文回复"
                rows={4}
                lang="en"
                value={row.en}
                maxLength={16000}
                placeholder="Response to reviewer"
                onChange={(e) => update({ en: e.target.value })}
              />
            </label>
          </div>
        )}
        <label className="field">
          修改位置
          <input
            aria-label="修改位置"
            value={row.location}
            maxLength={1000}
            placeholder="例如 Methods, p. 4, lines 82–86"
            onChange={(e) => update({ location: e.target.value })}
          />
        </label>
        {docs.length > 0 && (
          <div className="response-fields">
            <Excerpt
              label="修改前"
              docs={docs}
              current={row.before}
              set={(before) => update({ before })}
            />
            <Excerpt
              label="修改后"
              docs={docs}
              current={row.after}
              set={(after) => update({ after })}
            />
          </div>
        )}
        <label className="field">
          内部备注（不导出）
          <textarea
            aria-label="内部备注（不导出）"
            rows={2}
            value={row.notes}
            maxLength={4000}
            placeholder="复核依据、待办或合作者分工"
            onChange={(e) => update({ notes: e.target.value })}
          />
        </label>
        <label className="tick">
          <input
            type="checkbox"
            checked={row.priority}
            onChange={(e) => update({ priority: e.target.checked })}
          />
          <Flag />
          优先处理
        </label>
        {!connected && (
          <small>
            单文件模式仅在本页保留。保存意见后，关闭页面前请下载工作区。
          </small>
        )}
      </div>
      <div className="edit-footer">
        {error && (
          <div className="desk-error" role="alert">
            {error}
          </div>
        )}
        <div className="bar wrap">
          {existing && !draft.pair ? (
            <button className="plain delete-item" onClick={() => commit(true)}>
              <Trash2 />
              删除
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="light" onClick={cancel}>
              取消
            </button>
            <button className="primary" onClick={() => commit()}>
              <Check />
              {internal ? "保存任务" : "保存意见"}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

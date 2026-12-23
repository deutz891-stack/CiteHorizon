import { useEffect, useRef, type ReactNode } from "react";
import { RefreshCw, X } from "lucide-react";
import type { Status } from "@/lib/types";

export function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal-body">
        <div className="bar">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="关闭">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function ModelInfo({
  state,
  refresh,
}: {
  state?: Status;
  refresh: () => void;
}) {
  return (
    <>
      <p>
        资料和摘录保存在本机
        SQLite。只在点击问答或构建向量索引时，才会把文字交给本机模型。
      </p>
      <dl>
        <dt>Ollama</dt>
        <dd>{state?.online ? "已连接" : "未连接"}</dd>
        <dt>问答模型</dt>
        <dd>
          {state?.model} · {state?.generate ? "就绪" : "不可用"}
        </dd>
        <dt>向量模型</dt>
        <dd>
          {state?.embed} · {state?.vectors ? "就绪" : "不可用"}
        </dd>
      </dl>
      <p>
        可用 <code>OLLAMA_MODEL</code> 和 <code>OLLAMA_EMBED_MODEL</code>{" "}
        选择已下载的本机模型。修改环境变量后请重启服务。
      </p>
      <button className="primary" onClick={refresh}>
        <RefreshCw />
        重新检测
      </button>
    </>
  );
}

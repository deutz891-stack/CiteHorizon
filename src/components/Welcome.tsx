import {
  ArrowRight,
  Columns2,
  FolderOpen,
  Plus,
  Telescope,
  ScanSearch,
  MessagesSquare,
} from "lucide-react";

export function Mark() {
  return (
    <svg
      className="horizon-mark"
      aria-hidden="true"
      width="40"
      height="40"
      viewBox="0 0 48 48"
      fill="none"
    >
      <rect width="48" height="48" rx="13" fill="#143b3b" />
      <circle cx="24" cy="21" r="10.5" fill="#ff9863" />
      <path
        d="M6 24h36M10 30h28M16 36h16"
        stroke="#fdf9e9"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path d="M11 27h26" stroke="#143b3b" strokeWidth="3" />
    </svg>
  );
}

function Horizon() {
  return (
    <svg
      className="landscape"
      aria-hidden="true"
      viewBox="0 0 800 240"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
    >
      <defs>
        <linearGradient id="sun" x1=".4" y1="0" x2=".4" y2="1">
          <stop stopColor="#fc8953" />
          <stop offset="1" stopColor="#ffc17c" />
        </linearGradient>
        <linearGradient id="wash">
          <stop stopColor="#f6f6ef" />
          <stop offset=".38" stopColor="#f6f6ef" stopOpacity=".87" />
          <stop offset=".65" stopColor="#f6f6ef" stopOpacity="0" />
        </linearGradient>
        <clipPath id="sunclip">
          <circle cx="622" cy="108" r="64" />
        </clipPath>
      </defs>
      <g stroke="#376c61" strokeWidth=".7" opacity=".23">
        <path d="M622 0v166M377 108h413" strokeDasharray="2 4" />
        {[88, 110, 132].map((r) => (
          <circle key={r} cx="622" cy="108" r={r} />
        ))}
        {Array.from({ length: 60 }, (_, i) => (
          <path
            d={i % 5 ? "M622 19v4" : "M622 14v9"}
            transform={`rotate(${i * 6} 622 108)`}
            key={i}
          />
        ))}
      </g>
      <circle cx="622" cy="108" r="64" fill="url(#sun)" />
      <g clipPath="url(#sunclip)" stroke="#fcf5df">
        {Array.from({ length: 12 }, (_, i) => (
          <path
            d={`M552 ${109 + i * 5}h140`}
            key={i}
            strokeWidth={0.45 + i * 0.19}
          />
        ))}
      </g>
      <path
        d="M120 197L349 154L444 122L468 133L500 118L584 158L669 139L746 92L770 107L818 83V255H120Z"
        fill="#bfd4c5"
      />
      <path
        d="M50 224Q280 202 411 153T663 164L808 110V255H50Z"
        fill="#8db6a7"
      />
      <path d="M240 240Q411 140 550 177T825 133V250H240Z" fill="#508d80" />
      <path d="M284 251L391 205Q465 174 595 204T823 158V251Z" fill="#235d55" />
      {Array.from({ length: 36 }, (_, i) => (
        <path
          key={i}
          stroke="#fcfae9"
          strokeWidth=".7"
          opacity=".46"
          d={`M230 ${204 + i * 2} Q390 ${116 + i * 3.7} 528 ${157 + i * 1.65} T822 ${92 + i * 3.6}`}
        />
      ))}
      <g fill="#22594e">
        <circle cx="532" cy="58" r="3" />
        <circle cx="708" cy="126" r="3" />
        <circle cx="493" cy="88" r="2" />
      </g>
      <path
        d="M475 62h30m-15-15v30m237-24h18m-9-9v18"
        stroke="#3f6f62"
        strokeWidth=".8"
      />
      <rect width="800" height="240" fill="url(#wash)" />
    </svg>
  );
}

export default function Welcome({
  add,
  sample,
  paper,
  batch,
  restore,
  busy,
}: {
  add: () => void;
  sample: () => void;
  paper: () => void;
  batch: () => void;
  restore?: () => void;
  busy: boolean;
}) {
  return (
    <section className="welcome">
      <div className="scenery">
        <Horizon />
        <div className="headline">
          <div className="eyebrow">
            <Telescope /> 本地文献工作台
          </div>
          <h1>从原文中找到依据</h1>
          <p>核对论文全文，追踪每一条审稿回复。</p>
          <div className="row">
            <button className="primary" onClick={add} disabled={busy}>
              <Plus />
              导入文件
            </button>
            {restore && (
              <button className="light" onClick={restore} disabled={busy}>
                <FolderOpen />
                打开工作区
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="feature-launch">
        <button onClick={paper} disabled={busy} aria-label="体验全文检查">
          <ScanSearch />
          <span>
            <strong>全文一致性检查</strong>
            <small>查看一份有 6 处疑点的虚构稿件</small>
          </span>
          <ArrowRight />
        </button>
        <button onClick={batch} disabled={busy} aria-label="体验审稿意见">
          <MessagesSquare />
          <span>
            <strong>审稿意见管理</strong>
            <small>预览中英文意见的拆分与回复</small>
          </span>
          <ArrowRight />
        </button>
      </div>
      <div className="example-head">
        <div>
          <Columns2 />
          <h2>试试双稿核对</h2>
        </div>
        <span>虚构示例 · 雾湾河口观测</span>
      </div>
      <button
        className="sample-card"
        onClick={sample}
        disabled={busy}
        aria-label="体验双稿核对"
      >
        <div className="sample-top">
          <span>初稿</span>
          <span>修订稿</span>
        </div>
        <div className="sample-body">
          <p>
            夜间气温距平为 <em>+0.36 °C</em>。
          </p>
          <p>
            夜间气温距平为 <em>−0.36 °C</em>。
          </p>
        </div>
        <div className="sample-bottom">
          <span>
            <i />
            正负号变化
          </span>
          <strong>
            打开示例核对单 <ArrowRight />
          </strong>
        </div>
      </button>
      <p className="local-hint">
        示例包含两份虚构观测记录。点击后将添加到当前资料库。
      </p>
    </section>
  );
}

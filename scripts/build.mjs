import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
mkdirSync("dist", { recursive: true });
const utf8 = (file) => readFileSync(file, "utf8");
const b64 = (data) => Buffer.from(data).toString("base64");
const pack = (data) => b64(deflateSync(data, { level: 9 }));
const sha = (text) => createHash("sha256").update(text).digest("base64");
const pdf = "node_modules/pdfjs-dist";
const bundled = [
  ["React", "react"],
  ["React DOM", "react-dom"],
  ["Scheduler", "scheduler"],
  ["Lucide", "lucide-react"],
  ["fflate", "fflate"],
  ["PDF.js", "pdfjs-dist"],
  ["Adobe CMaps", "pdfjs-dist/cmaps"],
];
const notices =
  bundled
    .map(([label, folder]) => {
      const version = JSON.parse(
        utf8("node_modules/" + folder.split("/")[0] + "/package.json"),
      ).version;
      return (
        label +
        " " +
        version +
        "\n\n" +
        utf8("node_modules/" + folder + "/LICENSE").trim()
      );
    })
    .join("\n\n" + "─".repeat(64) + "\n\n") + "\n";
writeFileSync("THIRD_PARTY_NOTICES.txt", notices);
writeFileSync("dist/THIRD_PARTY_NOTICES.txt", notices);
const result = await build({
  entryPoints: ["src/main.tsx"],
  bundle: true,
  write: false,
  minify: true,
  format: "iife",
  outdir: "dist",
  target: ["chrome126", "firefox130", "safari18"],
  jsx: "automatic",
  legalComments: "inline",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
const js = result.outputFiles
  .find((f) => f.path.endsWith(".js"))
  .text.replace(/<\/script/gi, "<\\/script");
const css = result.outputFiles.find((f) => f.path.endsWith(".css"))?.text || "";
const maps = Object.fromEntries(
  readdirSync(pdf + "/cmaps")
    .filter((f) => f.endsWith(".bcmap"))
    .sort()
    .map((f) => [f, b64(readFileSync(pdf + "/cmaps/" + f))]),
);
const license = utf8("LICENSE");
writeFileSync("dist/LICENSE", license);
const worker = await build({
  entryPoints: ["src/audit-worker.ts"],
  bundle: true,
  write: false,
  minify: true,
  format: "iife",
  target: "es2022",
});
const assets = {
  "audit-data": worker.outputFiles[0].contents,
  license: license,
  "pdf-data": readFileSync(pdf + "/build/pdf.min.mjs"),
  "worker-data": readFileSync(pdf + "/build/pdf.worker.min.mjs"),
  "cmaps-data": JSON.stringify(maps),
  "third-party": notices,
};
const csp = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
  "script-src 'sha256-" + sha(js) + "' blob:",
  "style-src 'sha256-" + sha(css) + "'",
  "img-src data:",
  "worker-src blob:",
  "connect-src 'none'",
].join("; ");
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<!--\n${license}-->
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#f6f5f0">
<meta name="citehorizon-token" content="">
<title>天衡 · CiteHorizon</title>
<link rel="icon" href="data:image/svg+xml;base64,${b64(utf8("src/mark.svg"))}">
<style>${css}</style></head>
<body><div id="root"><p>正在打开天衡… 请在新版 Edge 或 Chrome 中打开完整 HTML 文件。</p></div>
<script>${js}</script>
${Object.entries(assets)
  .map(
    ([id, data]) =>
      '<script type="application/octet-stream" id="' +
      id +
      '">' +
      pack(data) +
      "</script>",
  )
  .join("\n")}
</body></html>`;
writeFileSync("dist/CiteHorizon.html", html);
console.log(
  "CiteHorizon.html",
  Buffer.byteLength(html),
  "bytes. Standalone UI",
  Buffer.byteLength(js) + Buffer.byteLength(css),
  "bytes.",
);
await build({
  entryPoints: ["src/server.ts"],
  bundle: true,
  platform: "node",
  banner: { js: "/*\n" + license + "*/" },
  target: "node24",
  format: "esm",
  outfile: "dist/server.mjs",
});
writeFileSync("dist/README.txt", utf8("docs/portable.txt"));

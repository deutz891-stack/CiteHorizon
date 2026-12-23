import assert from "node:assert/strict";
import test from "node:test";
import { extract, validateFile } from "../src/lib/processor";

test("unsupported and malformed files are rejected", async () => {
  assert.throws(() => validateFile("../untrusted.txt", 5));
  assert.throws(() => validateFile("large.pdf", 21 * 1024 * 1024));
  assert.throws(() => validateFile("table.xls", 20));
  for (const name of ["empty.txt", "bad.docx", "bad.pdf"])
    await assert.rejects(extract(name, new TextEncoder().encode("    ")));
  await assert.rejects(extract("binary.md", new Uint8Array([255, 0, 255])));
});
test("plain text keeps Unicode and uses chunk locations", async () => {
  const result = await extract(
    "研究.MD",
    new TextEncoder().encode("河口变化 🌎"),
  );
  assert.equal(result.parts[0].content, "河口变化 🌎");
  assert.equal(result.pages, null);
});

/* tests/userscript.test.mjs — Node built-in test, no npm packages */
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const BUILD_SCRIPT = path.join(ROOT, "scripts", "build-userscript.mjs");
const MANIFEST_PATH = path.join(ROOT, "extension", "manifest.json");

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dr-preview-us-"));
const outPath = path.join(tmpDir, "dt-preview.user.js");
let content = "";

before(() => {
  execFileSync(process.execPath, [BUILD_SCRIPT, outPath], { stdio: "pipe" });
  content = fs.readFileSync(outPath, "utf8");
});

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("userscript bundler", () => {
  it("writes a valid ==UserScript== header matching manifest.json", () => {
    const headerMatch = content.match(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==/);
    assert.ok(headerMatch, "missing ==UserScript== header block");
    const header = headerMatch[0];

    assert.match(header, new RegExp(`// @version\\s+${manifest.version.replace(/\./g, "\\.")}\\b`));
    assert.match(header, /\/\/ @match\s+https:\/\/desmantranslate\.ddns\.net\/\*/);
    assert.match(header, /\/\/ @grant\s+none\b/);
    assert.ok(!/\/\/ @grant\s+GM_/.test(header), "should not request GM_* grants");
    assert.ok(!/\/\/ @connect\b/.test(header), "should not declare @connect");
    assert.match(
      header,
      /\/\/ @updateURL\s+https:\/\/github\.com\/Lazy-Desman\/dt-preview\/releases\/download\/latest\/dt-preview\.user\.js/
    );
    assert.match(
      header,
      /\/\/ @downloadURL\s+https:\/\/github\.com\/Lazy-Desman\/dt-preview\/releases\/download\/latest\/dt-preview\.user\.js/
    );
  });

  it("generates syntactically valid JavaScript (node --check)", () => {
    execFileSync(process.execPath, ["--check", outPath], { stdio: "pipe" });
  });

  it("inlines CSS, DRPreviewEngine, jsDelivr CDN URL, and __DR_PREVIEW_EXT__ localStorage shim", () => {
    assert.ok(content.includes("#dr-preview-root"), "expected inline CSS from content.css");
    assert.ok(content.includes("dr-preview-us-css"), "expected style element id");
    assert.ok(content.includes("DRPreviewEngine"), "expected bundled engine");
    assert.ok(
      content.includes("cdn.jsdelivr.net/gh/Lazy-Desman/dt-preview@main/extension/"),
      "expected jsDelivr CDN base URL"
    );
    assert.ok(
      content.includes("raw.githubusercontent.com/Lazy-Desman/dt-preview/main/extension/"),
      "expected raw.githubusercontent.com fallback URL"
    );
    assert.ok(
      content.includes("globalThis.__DR_PREVIEW_EXT__ = shim"),
      "expected unconditional __DR_PREVIEW_EXT__ shim assignment"
    );
    assert.ok(content.includes("dr_preview_us_storage"), "expected storage shim key");
    assert.ok(content.includes("localStorage"), "expected localStorage backing");
    assert.ok(!content.includes("GM_getValue"), "should not reference GM_getValue");
    assert.ok(!content.includes("GM_setValue"), "should not reference GM_setValue");
    assert.ok(!content.includes("GM_xmlhttpRequest"), "should not reference GM_xmlhttpRequest");
    assert.ok(content.includes("onChanged"), "expected storage.onChanged shim");
    assert.ok(content.includes("__DR_PREVIEW_LOADED__"), "expected double-load guard");
  });
});

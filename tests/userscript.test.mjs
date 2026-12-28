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

  it("inlines CSS, DRPreviewEngine, JSON data, base64 TTF fonts, and __DR_PREVIEW_EXT__ localStorage shim with zero external CDNs", () => {
    assert.ok(content.includes("#dr-preview-root"), "expected inline CSS from content.css");
    assert.ok(content.includes("dr-preview-us-css"), "expected style element id");
    assert.ok(content.includes("DRPreviewEngine"), "expected bundled engine");
    assert.ok(
      !content.includes("cdn.jsdelivr.net"),
      "should not reference cdn.jsdelivr.net"
    );
    assert.ok(
      !content.includes("raw.githubusercontent.com"),
      "should not reference raw.githubusercontent.com"
    );
    assert.ok(content.includes("INLINE_JSON"), "expected INLINE_JSON map");
    assert.ok(content.includes('"data/fonts.json"'), "expected embedded data/fonts.json");
    assert.ok(content.includes('"data/en.json"'), "expected embedded data/en.json");
    assert.ok(content.includes('"data/subs.json"'), "expected embedded data/subs.json");
    assert.ok(content.includes("INLINE_ASSETS"), "expected INLINE_ASSETS map");
    assert.ok(
      content.includes('"assets/fonts/fnt_mainbig.ttf":"data:font/ttf;base64,'),
      "expected embedded base64 fnt_mainbig.ttf"
    );
    assert.ok(
      content.includes('"assets/fonts/fnt_main.ttf":"data:font/ttf;base64,'),
      "expected embedded base64 fnt_main.ttf"
    );
    assert.ok(
      content.includes('"assets/fonts/8bitOperatorPlus-Regular.ttf":"data:font/ttf;base64,'),
      "expected embedded base64 8bitOperatorPlus-Regular.ttf"
    );
    assert.ok(
      content.includes("__inlineJson: INLINE_JSON"),
      "expected shim.__inlineJson exposure"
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
    assert.ok(
      content.includes(`version: ${JSON.stringify(String(manifest.version))}`),
      "expected getManifest().version to match manifest.json"
    );
  });

  it("supports --version flag for header and getManifest().version", () => {
    const versionedPath = path.join(tmpDir, "dt-preview-v42.user.js");
    execFileSync(process.execPath, [BUILD_SCRIPT, versionedPath, "--version", "42"], {
      stdio: "pipe",
    });
    const versionedContent = fs.readFileSync(versionedPath, "utf8");
    const headerMatch = versionedContent.match(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==/);
    assert.ok(headerMatch, "missing ==UserScript== header block");
    assert.match(headerMatch[0], /\/\/ @version\s+42\b/);
    assert.ok(
      versionedContent.includes('version: "42"'),
      'expected shim.runtime.getManifest() to return version "42"'
    );
    execFileSync(process.execPath, ["--check", versionedPath], { stdio: "pipe" });
  });
});

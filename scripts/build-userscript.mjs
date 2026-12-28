#!/usr/bin/env node
/*
 * Zero-dependency Userscript bundler for DELTARUNE Preview.
 * Bundles extension/manifest.json (version), extension/src/content.css,
 * extension/src/engine.js, and extension/src/content.js into a single .user.js
 * compatible with iOS Safari (Userscripts / Stay / Tampermonkey),
 * Android (Tampermonkey / Violentmonkey / Firefox / Kiwi), and Desktop.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const EXT_DIR = path.join(ROOT, "extension");

const MANIFEST_PATH = path.join(EXT_DIR, "manifest.json");
const CSS_PATH = path.join(EXT_DIR, "src", "content.css");
const ENGINE_PATH = path.join(EXT_DIR, "src", "engine.js");
const CONTENT_PATH = path.join(EXT_DIR, "src", "content.js");

let outArg = null;
let versionOverride = null;
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg === "--version") {
    versionOverride = process.argv[++i] ?? null;
  } else if (arg.startsWith("--version=")) {
    versionOverride = arg.slice("--version=".length);
  } else if (!outArg) {
    outArg = arg;
  }
}
const outPath = outArg
  ? path.resolve(process.cwd(), outArg)
  : path.join(ROOT, "dt-preview.user.js");

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
const version = versionOverride ? String(versionOverride).trim() : String(manifest.version);
const css = fs.readFileSync(CSS_PATH, "utf8");
const engineJs = fs.readFileSync(ENGINE_PATH, "utf8");
const contentJs = fs.readFileSync(CONTENT_PATH, "utf8");

const DATA_FILES = ["fonts.json", "en.json", "subs.json"];
const inlineJsonObj = {};
for (const file of DATA_FILES) {
  const raw = fs.readFileSync(path.join(EXT_DIR, "data", file), "utf8");
  inlineJsonObj[`data/${file}`] = JSON.parse(raw);
}

const FONTS_DIR = path.join(EXT_DIR, "assets", "fonts");
const inlineAssetsObj = {};
for (const file of fs.readdirSync(FONTS_DIR).sort()) {
  if (!file.toLowerCase().endsWith(".ttf")) continue;
  const b64 = fs.readFileSync(path.join(FONTS_DIR, file)).toString("base64");
  inlineAssetsObj[`assets/fonts/${file}`] = `data:font/ttf;base64,${b64}`;
}

const header = `// ==UserScript==
// @name        DELTARUNE Preview — DesmanTranslate
// @namespace   https://github.com/Lazy-Desman/dt-preview
// @version     ${version}
// @description Предпросмотр строк DELTARUNE в редакторе desmantranslate.ddns.net
// @match       https://desmantranslate.ddns.net/*
// @run-at      document-idle
// @grant       none
// @updateURL   https://github.com/Lazy-Desman/dt-preview/releases/download/latest/dt-preview.user.js
// @downloadURL https://github.com/Lazy-Desman/dt-preview/releases/download/latest/dt-preview.user.js
// ==/UserScript==
`;

const bundle = `${header}
(function () {
  "use strict";

  // Guard against double-loading (e.g. if the browser extension is already active).
  if (globalThis.__DR_PREVIEW_LOADED__) return;
  globalThis.__DR_PREVIEW_LOADED__ = true;

  // Inject content.css into <head>.
  const CSS_TEXT = ${JSON.stringify(css)};
  function injectStyles() {
    if (document.getElementById("dr-preview-us-css")) return true;
    const target = document.head || document.documentElement;
    if (!target) return false;
    const style = document.createElement("style");
    style.id = "dr-preview-us-css";
    style.textContent = CSS_TEXT;
    target.appendChild(style);
    return true;
  }
  if (!injectStyles()) {
    document.addEventListener("DOMContentLoaded", injectStyles, { once: true });
  }

  // Self-contained inline data + base64 fonts + localStorage shim on __DR_PREVIEW_EXT__.
  // Works with private GitHub repos and offline on iOS Safari Userscripts & Android.
  {
    const INLINE_JSON = ${JSON.stringify(inlineJsonObj)};
    const INLINE_ASSETS = ${JSON.stringify(inlineAssetsObj)};
    const STORAGE_KEY = "dr_preview_us_storage";
    const changeListeners = new Set();

    function readStore() {
      let raw = null;
      try {
        raw = globalThis.localStorage?.getItem(STORAGE_KEY) ?? null;
      } catch (_) {
        raw = null;
      }
      if (!raw) return {};
      try {
        const parsed = JSON.parse(String(raw));
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch (_) {
        return {};
      }
    }

    function writeStore(data) {
      try {
        globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch (_) {
        // Ignore storage quota / privacy mode errors.
      }
    }

    const storageLocal = {
      get(defaults) {
        const store = readStore();
        if (defaults == null) return Promise.resolve({ ...store });
        if (typeof defaults === "string") {
          return Promise.resolve(
            Object.prototype.hasOwnProperty.call(store, defaults)
              ? { [defaults]: store[defaults] }
              : {}
          );
        }
        if (Array.isArray(defaults)) {
          const out = {};
          for (const key of defaults) {
            if (Object.prototype.hasOwnProperty.call(store, key)) {
              out[key] = store[key];
            }
          }
          return Promise.resolve(out);
        }
        const out = { ...defaults };
        for (const key of Object.keys(store)) {
          if (store[key] !== undefined) out[key] = store[key];
        }
        return Promise.resolve(out);
      },

      set(patch) {
        if (!patch || typeof patch !== "object") return Promise.resolve();
        const store = readStore();
        const changes = {};
        for (const [key, value] of Object.entries(patch)) {
          changes[key] = { oldValue: store[key], newValue: value };
          store[key] = value;
        }
        writeStore(store);
        for (const listener of Array.from(changeListeners)) {
          try {
            listener(changes, "local");
          } catch (_) {
            // Isolate listener errors.
          }
        }
        return Promise.resolve();
      },
    };

    const shim = {
      __inlineJson: INLINE_JSON,
      runtime: {
        getManifest() {
          return { version: ${JSON.stringify(version)} };
        },
        getURL(relPath) {
          const cleanPath = String(relPath || "").replace(/^\\/+/, "");
          return Object.prototype.hasOwnProperty.call(INLINE_ASSETS, cleanPath)
            ? INLINE_ASSETS[cleanPath]
            : cleanPath;
        },
      },
      storage: {
        local: storageLocal,
        onChanged: {
          addListener(fn) {
            if (typeof fn === "function") changeListeners.add(fn);
          },
          removeListener(fn) {
            changeListeners.delete(fn);
          },
        },
      },
    };

    globalThis.__DR_PREVIEW_EXT__ = shim;
  }

  /* ── Bundled: extension/src/engine.js ── */
${engineJs}

  /* ── Bundled: extension/src/content.js ── */
${contentJs}
})();
`;

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, bundle, "utf8");
console.log(`Built userscript: ${outPath} (${Buffer.byteLength(bundle, "utf8")} bytes)`);

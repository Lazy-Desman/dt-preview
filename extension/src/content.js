/* DELTARUNE Preview — content script for desmantranslate.ddns.net */
(function () {
  "use strict";

  const ext = globalThis.browser || globalThis.chrome;
  if (!ext) return;

  const engine = globalThis.DRPreviewEngine;
  if (!engine) return;

  const CTX_ORDER = ["dw", "lw", "battle", "balloon", "shop", "shop_music", "ui"];
  const CTX_LABELS = {
    dw: "Тёмный мир",
    lw: "Светлый мир",
    battle: "Боевой текст",
    balloon: "Боевое облако",
    shop: "Магазин",
    shop_music: "Магазин (музыка)",
    ui: "Интерфейс",
  };

  const FALLBACK_BUNDLED_TTF_FONTS = {
    fnt_mainbig: { file: "fnt_mainbig.ttf", pt: 24, px: 32, label: "fnt_mainbig (24pt)" },
    fnt_main: { file: "fnt_main.ttf", pt: 12, px: 16, label: "fnt_main (12pt)" },
    fnt_dotumche: { file: "fnt_dotumche.ttf", pt: 12, px: 16, label: "fnt_dotumche (12pt)" },
    fnt_8bit: { file: "fnt_8bit.ttf", pt: 12, px: 16, label: "fnt_8bit (12pt)" },
    fnt_comicsans: { file: "fnt_comicsans.ttf", pt: 10, px: 13, label: "fnt_comicsans (10pt)" },
    fnt_legend: { file: "fnt_legend.ttf", pt: 12, px: 16, label: "fnt_legend (12pt)" },
    fnt_main_mono: { file: "fnt_main_mono.ttf", pt: 12, px: 16, label: "fnt_main_mono (12pt)" },
    fnt_mainbig_mono: { file: "fnt_mainbig_mono.ttf", pt: 24, px: 32, label: "fnt_mainbig_mono (24pt)" },
    fnt_small: { file: "fnt_small.ttf", pt: 6, px: 8, label: "fnt_small (6pt)" },
    fnt_tinynoelle: { file: "fnt_tinynoelle.ttf", pt: 7, px: 9, label: "fnt_tinynoelle (7pt)" },
  };

  const COG_SVG_PATH =
    "M487.4 315.7l-42.6-24.6c4.3-23.2 4.3-47 0-70.2l42.6-24.6c4.9-2.8 7.1-8.6 5.5-14-11.1-35.6-30-67.8-54.7-94.6-3.8-4.1-10-5.1-14.8-2.3L380.8 110c-17.9-15.4-38.5-27.3-60.8-35.1V25.8c0-5.6-3.9-10.5-9.4-11.7-36.7-8.2-74.3-7.8-109.2 0-5.5 1.2-9.4 6.1-9.4 11.7V75c-22.2 7.9-42.8 19.8-60.8 35.1L88.7 85.5c-4.9-2.8-11-1.9-14.8 2.3-24.7 26.7-43.6 58.9-54.7 94.6-1.7 5.4.6 11.2 5.5 14L67.3 221c-4.3 23.2-4.3 47 0 70.2l-42.6 24.6c-4.9 2.8-7.1 8.6-5.5 14 11.1 35.6 30 67.8 54.7 94.6 3.8 4.1 10 5.1 14.8 2.3l42.6-24.6c17.9 15.4 38.5 27.3 60.8 35.1v49.2c0 5.6 3.9 10.5 9.4 11.7 36.7 8.2 74.3 7.8 109.2 0 5.5-1.2 9.4-6.1 9.4-11.7v-49.2c22.2-7.9 42.8-19.8 60.8-35.1l42.6 24.6c4.9 2.8 11 1.9 14.8-2.3 24.7-26.7 43.6-58.9 54.7-94.6 1.5-5.5-.7-11.3-5.6-14.1zM256 336c-44.1 0-80-35.9-80-80s35.9-80 80-80 80 35.9 80 80-35.9 80-80 80z";

  const SELF_SELECTOR =
    "#dr-preview-root, #dr-settings-modal, [data-dr-settings-btn], [data-dr-filter-panel], [data-dr-preview-btn], [data-dr-overflow-badge]";
  const CLICK_IGNORE_SELECTOR =
    "#dr-preview-root, #dr-settings-modal, [data-dr-settings-btn], [data-dr-filter-panel], [data-dr-preview-btn]";

  let fontsData = null;
  let enData = null;
  let subsData = null;
  let bitmapFonts = null; // loaded once at init
  let settings = { fontMode: "ttf", ...engine.DEFAULT_SETTINGS };
  let keyOverrides = {};
  let operatorFontLoaded = false;
  let customFontLoaded = false;
  let activeCustomFace = null;
  const loadedBundledFonts = new Map(); // fontKey -> Promise<string|null> (family name)
  const resolvedBundledFamilies = new Map(); // fontKey -> family name

  let lastKey = "";
  let lastUrl = location.href;
  let lastRowId = "";
  let renderSeq = 0;
  let widgetRefs = null;
  let ctxOverride = "auto";
  let faceOverride = "auto";
  let fontOverride = "auto";
  let previewMode = "translation"; // "translation" | "editor" | "variant"
  let selectedVariantIndex = -1;
  let selectedVariantText = "";
  let debounceTimer = null;
  let mo = null;
  let boundTextarea = null;
  let filterOverflowOnly = false;
  let filterCtxType = "all";
  let lastOverflowRowCount = 0;
  let modalEl = null;
  let modalRefs = null;
  let modalEscBound = false;
  const measureCtxCache = new Map();
  const checkCache = new Map();

  /* ── Safe engine helpers ───────────────────────────────────── */

  function getBundledTtfFonts() {
    return engine.BUNDLED_TTF_FONTS || FALLBACK_BUNDLED_TTF_FONTS;
  }

  function getBundledFontLabel(fontKey, entry) {
    if (!entry) return fontKey;
    if (entry.label) return entry.label;
    if (entry.name) return entry.name;
    return entry.pt ? `${fontKey} (${entry.pt}pt)` : fontKey;
  }

  function getVectorFontPx(ctxDef, fontKey) {
    if (typeof engine.getVectorFontPx === "function") {
      return engine.getVectorFontPx(ctxDef, fontKey);
    }
    const bundled = getBundledTtfFonts();
    if (fontKey && bundled[fontKey] && bundled[fontKey].px) {
      return bundled[fontKey].px;
    }
    return Math.round(((ctxDef && ctxDef.vspace) || 18) * 0.72);
  }

  function parseImportedConfig(jsonText) {
    if (typeof engine.parseImportedConfig === "function") {
      return engine.parseImportedConfig(jsonText);
    }
    const data = JSON.parse(jsonText);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Неверный формат JSON");
    }
    const result = { settings: {}, keyOverrides: {} };
    if (data.settings && typeof data.settings === "object") {
      const s = data.settings;
      if (["ttf", "operator", "custom", "bitmap"].includes(s.fontMode)) {
        result.settings.fontMode = s.fontMode;
      }
      if (["px", "chars"].includes(s.wrapMode)) {
        result.settings.wrapMode = s.wrapMode;
      }
      if (s.letterSpacing !== undefined && Number.isFinite(Number(s.letterSpacing))) {
        result.settings.letterSpacing = Math.max(-4, Math.min(8, Number(s.letterSpacing)));
      }
      if (typeof s.showEnRef === "boolean") {
        result.settings.showEnRef = s.showEnRef;
      }
    }
    if (data.keyOverrides && typeof data.keyOverrides === "object" && !Array.isArray(data.keyOverrides)) {
      const bundled = getBundledTtfFonts();
      for (const [k, v] of Object.entries(data.keyOverrides)) {
        if (!v || typeof v !== "object" || Array.isArray(v)) continue;
        const entry = {};
        if (typeof v.ctx === "string" && v.ctx !== "auto" && engine.DEFAULT_CTX[v.ctx]) {
          entry.ctx = v.ctx;
        }
        if (v.face === "portrait" || v.face === "none") {
          entry.face = v.face;
        }
        if (
          typeof v.font === "string" &&
          v.font !== "auto" &&
          (bundled[v.font] || v.font === "operator" || v.font === "custom")
        ) {
          entry.font = v.font;
        }
        if (Object.keys(entry).length > 0) {
          result.keyOverrides[k] = entry;
        }
      }
    }
    return result;
  }

  /* ── DOM utility helpers ───────────────────────────────────── */

  function setTextIfChanged(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function setTitleIfChanged(el, title) {
    if (el && el.title !== title) el.title = title;
  }

  function toggleClassIfChanged(el, cls, force) {
    const next = !!force;
    if (el && el.classList.contains(cls) !== next) el.classList.toggle(cls, next);
  }

  function matchesSelector(node, selector) {
    if (!node) return false;
    if (node.nodeType === 1) {
      return node.matches(selector) || !!node.closest(selector);
    }
    if (node.nodeType === 3) {
      return !!(node.parentElement && node.parentElement.closest(selector));
    }
    return false;
  }

  function isSelfNode(n) {
    return matchesSelector(n, SELF_SELECTOR);
  }

  function isSelfMutation(m) {
    if (m.target && isSelfNode(m.target)) return true;
    const added = m.addedNodes || [];
    const removed = m.removedNodes || [];
    if (added.length === 0 && removed.length === 0) return false;
    for (const n of added) {
      if (!isSelfNode(n)) return false;
    }
    for (const n of removed) {
      if (!isSelfNode(n)) return false;
    }
    return true;
  }

  /* ── Data & storage loading ────────────────────────────────── */

  async function loadData() {
    try {
      const [f, e, s] = await Promise.all([
        fetch(ext.runtime.getURL("data/fonts.json")).then((r) => r.json()),
        fetch(ext.runtime.getURL("data/en.json")).then((r) => r.json()),
        fetch(ext.runtime.getURL("data/subs.json")).then((r) => r.json()),
      ]);
      fontsData = f;
      enData = e;
      subsData = s;
    } catch (e) {
      console.warn("[DRPreview] data load error:", e);
    }
  }

  async function loadSettings() {
    const stored = await ext.storage.local.get({
      ...engine.DEFAULT_SETTINGS,
      keyOverrides: {},
    });
    const nextSettings = { ...engine.DEFAULT_SETTINGS };
    for (const k of Object.keys(engine.DEFAULT_SETTINGS)) {
      if (stored[k] !== undefined) nextSettings[k] = stored[k];
    }
    settings = nextSettings;
    keyOverrides =
      stored.keyOverrides && typeof stored.keyOverrides === "object" && !Array.isArray(stored.keyOverrides)
        ? stored.keyOverrides
        : {};
    return settings;
  }

  function getOverrideForKey(key) {
    const ov = key && keyOverrides[key];
    return ov && typeof ov === "object" ? ov : {};
  }

  function loadOverridesIntoState(key) {
    const ov = getOverrideForKey(key);
    ctxOverride = ov.ctx || "auto";
    faceOverride = ov.face || "auto";
    fontOverride = ov.font || "auto";
  }

  async function persistCurrentKeyOverride(key) {
    if (!key) return;
    const entry = {};
    if (ctxOverride && ctxOverride !== "auto") entry.ctx = ctxOverride;
    if (faceOverride && faceOverride !== "auto") entry.face = faceOverride;
    if (fontOverride && fontOverride !== "auto") entry.font = fontOverride;

    const next = { ...keyOverrides };
    if (Object.keys(entry).length > 0) {
      next[key] = entry;
    } else {
      delete next[key];
    }
    keyOverrides = next;
    checkCache.clear();
    updateModalOverrideCount();
    try {
      await ext.storage.local.set({ keyOverrides });
    } catch (err) {
      console.warn("[DRPreview] save keyOverrides error:", err);
    }
  }

  /* ── Font loading ──────────────────────────────────────────── */

  async function loadFontFaceFromUrl(family, url) {
    const resp = await fetch(url);
    const buf = await resp.arrayBuffer();
    const ff = new FontFace(family, buf);
    await ff.load();
    document.fonts.add(ff);
    return ff;
  }

  async function ensureOperatorFont() {
    if (operatorFontLoaded) return "DR8BitOperator";
    try {
      await loadFontFaceFromUrl(
        "DR8BitOperator",
        ext.runtime.getURL("assets/fonts/8bitOperatorPlus-Regular.ttf")
      );
      operatorFontLoaded = true;
      return "DR8BitOperator";
    } catch (e) {
      console.warn("[DRPreview] operator font load error:", e);
      return null;
    }
  }

  async function ensureCustomFont() {
    if (!settings.customFontDataUrl) return null;
    if (customFontLoaded && activeCustomFace) return "DRCustomFont";
    try {
      if (activeCustomFace) {
        document.fonts.delete(activeCustomFace);
        activeCustomFace = null;
      }
      activeCustomFace = await loadFontFaceFromUrl("DRCustomFont", settings.customFontDataUrl);
      customFontLoaded = true;
      return "DRCustomFont";
    } catch (e) {
      console.warn("[DRPreview] custom font load error:", e);
      return null;
    }
  }

  function ensureBundledFont(fontKey) {
    const bundled = getBundledTtfFonts();
    const entry = bundled[fontKey];
    if (!entry || !entry.file) return Promise.resolve(null);
    if (loadedBundledFonts.has(fontKey)) return loadedBundledFonts.get(fontKey);

    const family = "DRFont_" + fontKey;
    const p = loadFontFaceFromUrl(family, ext.runtime.getURL("assets/fonts/" + entry.file))
      .then(() => {
        resolvedBundledFamilies.set(fontKey, family);
        return family;
      })
      .catch((e) => {
        console.warn("[DRPreview] bundled font load error:", fontKey, e);
        loadedBundledFonts.delete(fontKey);
        return null;
      });
    loadedBundledFonts.set(fontKey, p);
    return p;
  }

  async function ensureVectorFont() {
    if (settings.fontMode === "operator") {
      await ensureOperatorFont();
    } else if (settings.fontMode === "custom" && settings.customFontDataUrl) {
      await ensureCustomFont();
    }
  }

  function resolveFontSelectionSync(ctxDef, ovFont) {
    const bundled = getBundledTtfFonts();
    const chosen = ovFont && ovFont !== "auto" ? ovFont : null;

    if (chosen === "operator") {
      if (!operatorFontLoaded) ensureOperatorFont();
      return {
        fontKey: "operator",
        vectorFamily: operatorFontLoaded ? "DR8BitOperator" : null,
        useBitmap: false,
      };
    }

    if (chosen === "custom" && settings.customFontDataUrl) {
      if (!customFontLoaded) ensureCustomFont();
      return {
        fontKey: "custom",
        vectorFamily: customFontLoaded ? "DRCustomFont" : null,
        useBitmap: false,
      };
    }

    if (chosen && bundled[chosen]) {
      const fam = resolvedBundledFamilies.get(chosen) || null;
      if (!fam && !loadedBundledFonts.has(chosen)) {
        ensureBundledFont(chosen).then(() => {
          measureCtxCache.clear();
          checkCache.clear();
          debouncedRender(50);
        });
      }
      return { fontKey: chosen, vectorFamily: fam, useBitmap: false };
    }

    // Auto based on global fontMode
    if (settings.fontMode === "operator") {
      if (!operatorFontLoaded) ensureOperatorFont();
      return {
        fontKey: "operator",
        vectorFamily: operatorFontLoaded ? "DR8BitOperator" : null,
        useBitmap: false,
      };
    }
    if (settings.fontMode === "custom" && settings.customFontDataUrl) {
      if (!customFontLoaded) ensureCustomFont();
      return {
        fontKey: "custom",
        vectorFamily: customFontLoaded ? "DRCustomFont" : null,
        useBitmap: false,
      };
    }
    if (settings.fontMode === "bitmap") {
      return { fontKey: ctxDef.font, vectorFamily: null, useBitmap: true };
    }

    // Default: "ttf" bundled DeltaruneRus fonts
    const defaultKey = bundled[ctxDef.font] ? ctxDef.font : "fnt_main";
    const fam = resolvedBundledFamilies.get(defaultKey) || null;
    if (!fam && !loadedBundledFonts.has(defaultKey)) {
      ensureBundledFont(defaultKey).then(() => {
        measureCtxCache.clear();
        checkCache.clear();
        debouncedRender(50);
      });
    }
    return { fontKey: defaultKey, vectorFamily: fam, useBitmap: false };
  }

  async function ensureFontSelectionReady(ctxDef, ovFont) {
    const bundled = getBundledTtfFonts();
    const chosen = ovFont && ovFont !== "auto" ? ovFont : null;

    if (chosen === "operator") {
      await ensureOperatorFont();
    } else if (chosen === "custom" && settings.customFontDataUrl) {
      await ensureCustomFont();
    } else if (chosen && bundled[chosen]) {
      await ensureBundledFont(chosen);
    } else if (settings.fontMode === "ttf") {
      const defaultKey = bundled[ctxDef.font] ? ctxDef.font : "fnt_main";
      await ensureBundledFont(defaultKey);
    } else if (settings.fontMode === "operator") {
      await ensureOperatorFont();
    } else if (settings.fontMode === "custom" && settings.customFontDataUrl) {
      await ensureCustomFont();
    }
    return resolveFontSelectionSync(ctxDef, ovFont);
  }

  /* ── DOM helpers ───────────────────────────────────────────── */

  function findEditorPanel() {
    const cols = document.querySelectorAll(".col-md-4");
    for (const col of cols) {
      const ta = col.querySelector('textarea.form-control[placeholder*="перевод"]');
      if (ta) return { col, ta };
    }
    for (const col of document.querySelectorAll(".col-md-4")) {
      const ta = col.querySelector("textarea.form-control");
      if (ta) return { col, ta };
    }
    return null;
  }

  function findAddButton(panelCol) {
    const btns = panelCol.querySelectorAll("button.btn-outline-success");
    for (const b of btns) {
      if (b.textContent && b.textContent.trim().indexOf("Добавить перевод") >= 0) {
        return b;
      }
    }
    return panelCol.querySelector("button.btn-outline-success");
  }

  function findActiveRow() {
    const rows = document.querySelectorAll('div[id^="str"]');
    for (const row of rows) {
      let bg = row.style.backgroundColor;
      if (bg) bg = bg.replace(/\s+/g, "").toLowerCase();
      if (bg === "rgb(240,240,240)" || bg === "#f0f0f0") {
        return row;
      }
    }
    return null;
  }

  function findActiveKey() {
    const row = findActiveRow();
    if (!row) return null;
    const italic = row.querySelector('div[style*="font-style: italic"]:not(.cutoff)');
    if (italic && italic.textContent) {
      return italic.textContent.trim();
    }
    return null;
  }

  function getActiveRowTranslation() {
    const row = findActiveRow();
    if (!row) return null;
    const cols = row.querySelectorAll(":scope > .col");
    const transCol = cols[cols.length - 1];
    if (!transCol) return null;
    const items = transCol.querySelectorAll(".border-top");
    let fallback = null;
    for (const item of items) {
      const textEl = item.querySelector(".text-left.text-break");
      if (!textEl || !textEl.textContent) continue;
      const authorEl = item.querySelector(".cutoff");
      const entry = {
        text: textEl.textContent,
        author: authorEl ? authorEl.textContent.trim() : "",
      };
      if (!fallback) fallback = entry;
      if (item.style.opacity === "1" || getComputedStyle(item).opacity === "1") {
        return entry;
      }
    }
    return fallback;
  }

  function findVariantCards(panelCol) {
    const cards = panelCol.querySelectorAll("div.border.rounded.container");
    const result = [];
    for (const card of cards) {
      const textEl = card.querySelector("div[readonly].border.rounded");
      if (!textEl) continue;
      let author = "";
      for (const div of card.querySelectorAll("div")) {
        if (div.children.length === 0 && div.textContent && div.textContent.trim().startsWith("Автор:")) {
          author = div.textContent.trim().replace(/^Автор:\s*/, "");
          break;
        }
      }
      result.push({
        card,
        text: textEl.textContent || "",
        author,
      });
    }
    return result;
  }

  function findMatchingVariantIndex(variants, activeTrans) {
    if (!variants.length || !activeTrans) return -1;
    const targetText = activeTrans.text;
    const exactIdx = variants.findIndex((v) => v.text === targetText);
    if (exactIdx >= 0) return exactIdx;
    const trimmedTarget = (targetText || "").trim();
    if (trimmedTarget) {
      const trimIdx = variants.findIndex((v) => (v.text || "").trim() === trimmedTarget);
      if (trimIdx >= 0) return trimIdx;
    }
    return -1;
  }

  function syncVariantButtons(panelCol, key, activeTrans) {
    const variants = findVariantCards(panelCol);
    let highlightedIdx = -1;
    if (previewMode === "variant") {
      highlightedIdx = selectedVariantIndex;
    } else if (previewMode === "translation" && activeTrans) {
      highlightedIdx = findMatchingVariantIndex(variants, activeTrans);
      if (highlightedIdx < 0 && variants.length > 0 && activeTrans === variants[0]) {
        highlightedIdx = 0;
      }
    }

    variants.forEach((v, idx) => {
      const directDivs = v.card.querySelectorAll(":scope > div");
      const actionRow = directDivs[directDivs.length - 1];
      if (!actionRow) return;

      let btn = v.card.querySelector("button[data-dr-preview-btn]");
      const isActive = idx === highlightedIdx;

      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("data-dr-preview-btn", "1");
        btn.className = "dr-variant-preview-btn";
        btn.title = "Показать этот вариант в игровом предпросмотре";
        actionRow.appendChild(btn);
      }

      setTextIfChanged(btn, "Предпросмотр");
      toggleClassIfChanged(btn, "dr-variant-preview-btn-active", isActive);
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        previewMode = "variant";
        selectedVariantIndex = idx;
        selectedVariantText = v.text;
        render();
        const root = document.getElementById("dr-preview-root");
        if (root) {
          const rect = root.getBoundingClientRect();
          if (rect.top < 0 || rect.bottom > window.innerHeight) {
            root.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        }
      };

      if (key) {
        const res = checkOverflowForText(key, v.text);
        syncOverflowBadge(actionRow, res);
      }
    });
    return variants;
  }

  function findInsertionPoint(addBtn, panelCol) {
    let node = addBtn;
    while (node && node.parentElement && node.parentElement !== panelCol) {
      node = node.parentElement;
    }
    return node && node.parentElement === panelCol ? node : null;
  }

  /* ── Measure context & overflow checking ───────────────────── */

  function buildMeasureCtx(ctxDef, fontKey, vectorFamily) {
    if (!vectorFamily) return null;
    const vp = getVectorFontPx(ctxDef, fontKey);
    const cacheKey = `${vectorFamily}:${vp}`;
    if (measureCtxCache.has(cacheKey)) return measureCtxCache.get(cacheKey);
    const offscreen = document.createElement("canvas");
    const mctx = offscreen.getContext("2d");
    if (!mctx) return null;
    mctx.font = `${vp}px "${vectorFamily}", monospace`;
    const wrapped = {
      fontFamily: vectorFamily,
      measureText: (ch) => mctx.measureText(ch),
    };
    measureCtxCache.set(cacheKey, wrapped);
    return wrapped;
  }

  function getSettingsCacheKey() {
    return [
      settings.fontMode,
      settings.customFontName || "",
      settings.wrapMode,
      settings.pipeMode,
      settings.letterSpacing,
    ].join("|");
  }

  function resolveCtxKeyForKey(key, sampleText) {
    const ov = getOverrideForKey(key);
    if (ov.ctx && engine.DEFAULT_CTX[ov.ctx]) return ov.ctx;
    const enText = enData ? enData[key] || "" : "";
    return engine.guessCtx(key, sampleText || "", enText);
  }

  function checkOverflowForText(key, text) {
    const ov = getOverrideForKey(key);
    const sk = getSettingsCacheKey();
    const ovKey = `${ov.ctx || ""}|${ov.face || ""}|${ov.font || ""}`;
    const ckey = `${sk}\0${ovKey}\0${key}\0${text}`;
    if (checkCache.has(ckey)) return checkCache.get(ckey);

    const enText = enData[key] || "";
    const ctxKey = ov.ctx && engine.DEFAULT_CTX[ov.ctx] ? ov.ctx : engine.guessCtx(key, text, enText);
    const ctxDef = engine.DEFAULT_CTX[ctxKey] || engine.DEFAULT_CTX.dw;
    if (!ctxDef.wrap) {
      const res = { overflow: false, reason: "", ctxKey };
      checkCache.set(ckey, res);
      return res;
    }

    const faceGuess = ctxDef.faceX > 0 ? engine.guessFace(text, enText, ctxDef) : false;
    const face =
      ov.face === "portrait"
        ? ctxDef.faceX > 0
        : ov.face === "none"
          ? false
          : faceGuess;

    const expanded = engine.expandSubs(key, text, subsData);
    const fontInfo = resolveFontSelectionSync(ctxDef, ov.font);
    const bitmapFont =
      fontInfo.useBitmap && bitmapFonts
        ? bitmapFonts[ctxDef.font] || bitmapFonts.fnt_main
        : null;
    const measureCtx = buildMeasureCtx(ctxDef, fontInfo.fontKey, fontInfo.vectorFamily);

    const runs = engine.formatText(expanded, ctxDef, face, settings, bitmapFont, measureCtx);
    const lay = engine.layoutText(runs, ctxDef, face, settings, bitmapFont, measureCtx);

    const overflow = !!(lay.overflowX || lay.overflowY);
    const reasons = [];
    if (lay.overflowY) reasons.push(`строк: ${lay.lines.length}/${ctxDef.lines}`);
    if (lay.overflowX) reasons.push("выходит за ширину");
    const res = { overflow, reason: reasons.join(", "), ctxKey };
    if (checkCache.size > 2000) checkCache.clear();
    checkCache.set(ckey, res);
    return res;
  }

  function syncOverflowBadge(container, checkRes, insertFirst) {
    let badge = container.querySelector("[data-dr-overflow-badge]");
    if (checkRes && checkRes.overflow) {
      if (!badge) {
        badge = document.createElement("span");
        badge.setAttribute("data-dr-overflow-badge", "1");
        badge.className = "dr-row-overflow-badge";
        if (insertFirst && container.firstChild) {
          container.insertBefore(badge, container.firstChild);
        } else {
          container.appendChild(badge);
        }
      }
      setTextIfChanged(badge, "⚠ Вылезает");
      setTitleIfChanged(
        badge,
        checkRes.reason ? `Вылезает (${checkRes.reason})` : "Текст вылезает за пределы окна"
      );
    } else if (badge) {
      badge.remove();
    }
  }

  /* ── DT Filter dropdown injection ──────────────────────────── */

  function findFilterDropdown() {
    const path = document.querySelector('div.dropdown button svg path[d^="M487.976 0H24.028"]');
    return path ? path.closest("div.dropdown") : null;
  }

  function syncFilterDropdown(overflowRowCount) {
    const dd = findFilterDropdown();
    if (!dd) return;
    const menu = dd.querySelector(":scope > form.form-inline > .dropdown-menu");
    if (!menu) return;

    // Hook DT's Reset button inside the filter menu once
    const actionBar = menu.querySelector(".justify-content-around");
    if (actionBar) {
      const buttons = actionBar.querySelectorAll("button");
      for (const b of buttons) {
        if (b.dataset.drResetBound === "1") continue;
        const text = (b.textContent || "").trim().toLowerCase();
        const isReset =
          (b.getAttribute("type") !== "submit" && text.length > 0) ||
          text.includes("reset") ||
          text.includes("сброс") ||
          text.includes("очист");
        if (isReset) {
          b.dataset.drResetBound = "1";
          b.addEventListener("click", () => {
            filterOverflowOnly = false;
            filterCtxType = "all";
            checkAllRowsOnPage();
          });
        }
      }
    }

    let panel = menu.querySelector("[data-dr-filter-panel]");
    if (!panel) {
      panel = document.createElement("div");
      panel.setAttribute("data-dr-filter-panel", "1");
      panel.className = "dr-filter-panel";

      // Overflow checkbox row
      const ovGroup = document.createElement("div");
      ovGroup.className = "input-group";
      ovGroup.style.marginBottom = "5px";

      const ovCheckWrap = document.createElement("div");
      ovCheckWrap.className = "input-group-text";
      const ovCheck = document.createElement("input");
      ovCheck.type = "checkbox";
      ovCheck.className = "form-check-input mt-0";
      ovCheck.setAttribute("data-dr-filter-overflow", "1");
      ovCheck.addEventListener("change", () => {
        filterOverflowOnly = ovCheck.checked;
        checkAllRowsOnPage();
      });
      ovCheckWrap.appendChild(ovCheck);

      const ovLabel = document.createElement("span");
      ovLabel.className = "input-group-text dr-filter-overflow-label";
      ovLabel.setAttribute("data-dr-filter-overflow-label", "1");
      ovGroup.appendChild(ovCheckWrap);
      ovGroup.appendChild(ovLabel);

      // Context type select row
      const ctxGroup = document.createElement("div");
      ctxGroup.className = "input-group";
      ctxGroup.style.marginBottom = "5px";

      const ctxLabel = document.createElement("span");
      ctxLabel.className = "input-group-text";
      ctxLabel.textContent = "Тип строки";

      const ctxSelect = document.createElement("select");
      ctxSelect.className = "form-select";
      ctxSelect.setAttribute("data-dr-filter-ctx", "1");
      const allOpt = document.createElement("option");
      allOpt.value = "all";
      allOpt.textContent = "Все";
      ctxSelect.appendChild(allOpt);
      for (const c of CTX_ORDER) {
        const opt = document.createElement("option");
        opt.value = c;
        opt.textContent = CTX_LABELS[c];
        ctxSelect.appendChild(opt);
      }
      ctxSelect.addEventListener("change", () => {
        filterCtxType = ctxSelect.value;
        checkAllRowsOnPage();
      });

      ctxGroup.appendChild(ctxLabel);
      ctxGroup.appendChild(ctxSelect);

      panel.appendChild(ovGroup);
      panel.appendChild(ctxGroup);

      if (actionBar && actionBar.parentNode === menu) {
        menu.insertBefore(panel, actionBar);
      } else {
        menu.appendChild(panel);
      }
    }

    const ovCheckEl = panel.querySelector("[data-dr-filter-overflow]");
    if (ovCheckEl && ovCheckEl.checked !== filterOverflowOnly) {
      ovCheckEl.checked = filterOverflowOnly;
    }
    const ovLabelEl = panel.querySelector("[data-dr-filter-overflow-label]");
    setTextIfChanged(ovLabelEl, `Вылезает (${overflowRowCount})`);
    const ctxSelectEl = panel.querySelector("[data-dr-filter-ctx]");
    if (ctxSelectEl && ctxSelectEl.value !== filterCtxType) {
      ctxSelectEl.value = filterCtxType;
    }
  }

  function checkAllRowsOnPage() {
    if (!enData || !fontsData) return;
    const rows = document.querySelectorAll('div[id^="str"]');
    let overflowRowCount = 0;

    for (const row of rows) {
      const keyEl = row.querySelector('div[style*="font-style: italic"]:not(.cutoff)');
      const rowKey = keyEl && keyEl.textContent ? keyEl.textContent.trim() : "";
      if (!rowKey) {
        const hide = filterOverflowOnly || filterCtxType !== "all";
        toggleClassIfChanged(row, "dr-row-hidden", hide);
        continue;
      }

      const cols = row.querySelectorAll(":scope > .col");
      const transCol = cols[cols.length - 1];
      if (!transCol) {
        const rowCtx = resolveCtxKeyForKey(rowKey, "");
        const hide =
          filterOverflowOnly || (filterCtxType !== "all" && rowCtx !== filterCtxType);
        toggleClassIfChanged(row, "dr-row-hidden", hide);
        continue;
      }

      let rowHasOverflow = false;
      let sampleText = "";
      const items = transCol.querySelectorAll(".border-top");
      for (const item of items) {
        const textEl = item.querySelector(".text-left.text-break");
        if (!textEl || !textEl.textContent) continue;
        if (!sampleText) sampleText = textEl.textContent;
        const hstack = item.querySelector(".hstack");
        if (!hstack) continue;
        const res = checkOverflowForText(rowKey, textEl.textContent);
        if (res.overflow) rowHasOverflow = true;
        syncOverflowBadge(hstack, res, true);
      }

      const rowCtx = resolveCtxKeyForKey(rowKey, sampleText);
      if (rowHasOverflow) overflowRowCount++;

      const hideByOverflow = filterOverflowOnly && !rowHasOverflow;
      const hideByCtx = filterCtxType !== "all" && rowCtx !== filterCtxType;
      toggleClassIfChanged(row, "dr-row-hidden", hideByOverflow || hideByCtx);
    }

    lastOverflowRowCount = overflowRowCount;
    syncFilterDropdown(overflowRowCount);
  }

  /* ── Purple Settings Button + In-Page Settings Modal ───────── */

  function findDtSettingsButton() {
    const header = document.querySelector(
      ".bg-white.py-1.border-bottom.d-flex.flex-wrap.justify-content-between.container-fluid"
    );
    const scope = header || document;
    const path = scope.querySelector('button svg path[d^="M487.4 315.7"]');
    return path ? path.closest("button") : null;
  }

  function createCogSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("stroke-width", "0");
    svg.setAttribute("viewBox", "0 0 512 512");
    svg.setAttribute("height", "1em");
    svg.setAttribute("width", "1em");
    svg.style.marginBottom = "3px";
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", COG_SVG_PATH);
    svg.appendChild(path);
    return svg;
  }

  function syncSettingsButton() {
    const dtBtn = findDtSettingsButton();
    if (!dtBtn) return;
    const spanWrap = dtBtn.parentElement;
    const container = spanWrap && spanWrap.parentElement;
    if (!container) return;

    let btn = container.querySelector("button[data-dr-settings-btn]");
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-dr-settings-btn", "1");
      btn.className = "btn dr-dt-settings-btn";
      btn.title = "Настройки предпросмотра DELTARUNE";
      btn.appendChild(createCogSvg());
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openSettingsModal();
      });
      container.insertBefore(btn, spanWrap);
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("Ошибка чтения файла"));
      reader.readAsDataURL(file);
    });
  }

  function setModalStatus(el, text, kind) {
    if (!el) return;
    el.textContent = text;
    el.classList.remove("ok", "error");
    if (kind === "ok") el.classList.add("ok");
    if (kind === "error") el.classList.add("error");
  }

  function updateModalOverrideCount() {
    if (modalRefs && modalRefs.overrideCount) {
      const n = Object.keys(keyOverrides || {}).length;
      modalRefs.overrideCount.textContent = `Сохранено настроек строк: ${n}`;
    }
  }

  function syncModalFields() {
    if (!modalRefs) return;
    modalRefs.fontRadios.forEach((r) => {
      r.checked = r.value === settings.fontMode;
    });
    modalRefs.customSection.classList.toggle("dr-hidden", settings.fontMode !== "custom");
    if (settings.customFontName) {
      setModalStatus(modalRefs.fontStatus, `Загружен: ${settings.customFontName}`, "ok");
    } else {
      setModalStatus(modalRefs.fontStatus, "Шрифт не выбран", "");
    }
    modalRefs.wrapMode.value = settings.wrapMode || "px";
    modalRefs.letterSpacing.value = settings.letterSpacing || 0;
    modalRefs.showEnRef.checked = !!settings.showEnRef;
    updateModalOverrideCount();
  }

  function closeSettingsModal() {
    if (modalEl && modalEl.isConnected) {
      modalEl.remove();
    }
    modalEl = null;
    modalRefs = null;
  }

  function buildSettingsModal() {
    const overlay = document.createElement("div");
    overlay.id = "dr-settings-modal";
    overlay.setAttribute("data-dr-settings-modal", "1");

    const card = document.createElement("div");
    card.className = "dr-modal-card";

    // Header
    const header = document.createElement("div");
    header.className = "dr-modal-header";
    const title = document.createElement("h3");
    title.className = "dr-modal-title";
    title.textContent = "Настройки DELTARUNE Preview";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "dr-modal-close";
    closeBtn.textContent = "×";
    closeBtn.title = "Закрыть";
    closeBtn.addEventListener("click", closeSettingsModal);
    header.appendChild(title);
    header.appendChild(closeBtn);
    card.appendChild(header);

    // Font mode section
    const fontSec = document.createElement("div");
    fontSec.className = "dr-modal-section";
    const fontLabel = document.createElement("div");
    fontLabel.className = "dr-modal-label";
    fontLabel.textContent = "Режим шрифта";
    fontSec.appendChild(fontLabel);

    const fontModes = [
      ["ttf", "Шрифты DeltaruneRus TTF (по умолчанию)"],
      ["operator", "8-bit Operator Plus"],
      ["custom", "Свой шрифт (.ttf / .otf / .woff / .woff2)"],
      ["bitmap", "Растровые шрифты LineChecker"],
    ];
    const fontRadios = [];
    for (const [val, labelText] of fontModes) {
      const lbl = document.createElement("label");
      lbl.className = "dr-modal-radio";
      const inp = document.createElement("input");
      inp.type = "radio";
      inp.name = "dr-modal-font-mode";
      inp.value = val;
      inp.addEventListener("change", async () => {
        if (!inp.checked) return;
        settings.fontMode = val;
        measureCtxCache.clear();
        checkCache.clear();
        await ext.storage.local.set({ fontMode: val });
        syncModalFields();
        await ensureVectorFont();
        render();
      });
      lbl.appendChild(inp);
      lbl.appendChild(document.createTextNode(labelText));
      fontSec.appendChild(lbl);
      fontRadios.push(inp);
    }

    const customSection = document.createElement("div");
    customSection.className = "dr-hidden";
    customSection.style.marginTop = "6px";
    customSection.style.display = "flex";
    customSection.style.flexDirection = "column";
    customSection.style.gap = "6px";

    const fontFile = document.createElement("input");
    fontFile.type = "file";
    fontFile.accept = ".ttf,.otf,.woff,.woff2";
    fontFile.className = "dr-modal-file";

    const fontStatus = document.createElement("div");
    fontStatus.className = "dr-modal-status";

    const removeFontBtn = document.createElement("button");
    removeFontBtn.type = "button";
    removeFontBtn.className = "dr-modal-btn dr-modal-btn-danger";
    removeFontBtn.style.alignSelf = "flex-start";
    removeFontBtn.textContent = "Удалить шрифт";

    fontFile.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 3 * 1024 * 1024) {
        setModalStatus(fontStatus, "⚠ Файл слишком большой (макс. 3 МБ)", "error");
        fontFile.value = "";
        return;
      }

      let validatedFace;
      try {
        const buf = await file.arrayBuffer();
        validatedFace = new FontFace("DRCustomFont", buf);
        await validatedFace.load();
      } catch (err) {
        console.warn("[DRPreview] invalid custom font:", err);
        setModalStatus(
          fontStatus,
          "⚠ Не удалось загрузить шрифт (файл повреждён или формат не поддерживается)",
          "error"
        );
        fontFile.value = "";
        return;
      }

      let dataUrl;
      try {
        dataUrl = await readFileAsDataUrl(file);
      } catch (err) {
        console.warn("[DRPreview] font read error:", err);
        setModalStatus(fontStatus, "⚠ Ошибка чтения файла шрифта", "error");
        fontFile.value = "";
        return;
      }

      try {
        await ext.storage.local.set({
          customFontName: file.name,
          customFontDataUrl: dataUrl,
          fontMode: "custom",
        });
      } catch (err) {
        console.warn("[DRPreview] storage quota error:", err);
        setModalStatus(fontStatus, "⚠ Не удалось сохранить шрифт (превышен лимит хранилища)", "error");
        fontFile.value = "";
        return;
      }

      if (activeCustomFace) {
        document.fonts.delete(activeCustomFace);
        activeCustomFace = null;
      }
      document.fonts.add(validatedFace);
      activeCustomFace = validatedFace;
      customFontLoaded = true;
      settings.customFontName = file.name;
      settings.customFontDataUrl = dataUrl;
      settings.fontMode = "custom";
      measureCtxCache.clear();
      checkCache.clear();
      syncModalFields();
      render();
    });

    removeFontBtn.addEventListener("click", async () => {
      if (activeCustomFace) {
        document.fonts.delete(activeCustomFace);
        activeCustomFace = null;
      }
      customFontLoaded = false;
      fontFile.value = "";
      settings.customFontName = "";
      settings.customFontDataUrl = "";
      settings.fontMode = "ttf";
      if (fontOverride === "custom") {
        fontOverride = "auto";
        await persistCurrentKeyOverride(lastKey);
      }
      measureCtxCache.clear();
      checkCache.clear();
      try {
        await ext.storage.local.set({
          customFontName: "",
          customFontDataUrl: "",
          fontMode: "ttf",
        });
      } catch (err) {
        console.warn("[DRPreview] removeFont error:", err);
      }
      syncModalFields();
      setModalStatus(fontStatus, "Шрифт удалён", "");
      render();
    });

    customSection.appendChild(fontFile);
    customSection.appendChild(fontStatus);
    customSection.appendChild(removeFontBtn);
    fontSec.appendChild(customSection);
    card.appendChild(fontSec);

    // Wrap mode section
    const wrapSec = document.createElement("div");
    wrapSec.className = "dr-modal-section";
    const wrapLabel = document.createElement("div");
    wrapLabel.className = "dr-modal-label";
    wrapLabel.textContent = "Режим переноса";
    const wrapMode = document.createElement("select");
    wrapMode.className = "dr-modal-input";
    for (const [v, t] of [
      ["px", "По пикселям (px)"],
      ["chars", "По символам (chars)"],
    ]) {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = t;
      wrapMode.appendChild(opt);
    }
    wrapMode.addEventListener("change", async () => {
      settings.wrapMode = wrapMode.value;
      checkCache.clear();
      await ext.storage.local.set({ wrapMode: settings.wrapMode });
      render();
    });
    wrapSec.appendChild(wrapLabel);
    wrapSec.appendChild(wrapMode);
    card.appendChild(wrapSec);

    // Letter spacing section
    const lsSec = document.createElement("div");
    lsSec.className = "dr-modal-section";
    const lsLabel = document.createElement("div");
    lsLabel.className = "dr-modal-label";
    lsLabel.textContent = "Межбуквенный интервал (-4..8)";
    const letterSpacing = document.createElement("input");
    letterSpacing.type = "number";
    letterSpacing.className = "dr-modal-input";
    letterSpacing.min = "-4";
    letterSpacing.max = "8";
    letterSpacing.step = "1";
    letterSpacing.addEventListener("input", async () => {
      const n = Number(letterSpacing.value);
      settings.letterSpacing = Number.isFinite(n) ? Math.max(-4, Math.min(8, n)) : 0;
      checkCache.clear();
      await ext.storage.local.set({ letterSpacing: settings.letterSpacing });
      render();
    });
    lsSec.appendChild(lsLabel);
    lsSec.appendChild(letterSpacing);
    card.appendChild(lsSec);

    // Show EN ref checkbox
    const enSec = document.createElement("div");
    enSec.className = "dr-modal-section";
    const enLbl = document.createElement("label");
    enLbl.className = "dr-modal-checkbox";
    const showEnRef = document.createElement("input");
    showEnRef.type = "checkbox";
    showEnRef.addEventListener("change", async () => {
      settings.showEnRef = showEnRef.checked;
      await ext.storage.local.set({ showEnRef: settings.showEnRef });
      render();
    });
    enLbl.appendChild(showEnRef);
    enLbl.appendChild(document.createTextNode("Показывать оригинал EN под превью"));
    enSec.appendChild(enLbl);
    card.appendChild(enSec);

    // Export / Import overrides section
    const ioSec = document.createElement("div");
    ioSec.className = "dr-modal-section";
    const ioLabel = document.createElement("div");
    ioLabel.className = "dr-modal-label";
    ioLabel.textContent = "Экспорт / Импорт типов строк и шрифтов";
    const overrideCount = document.createElement("div");
    overrideCount.className = "dr-modal-status";

    const btnRow = document.createElement("div");
    btnRow.className = "dr-modal-btn-row";

    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "dr-modal-btn";
    exportBtn.textContent = "Экспортировать JSON";
    exportBtn.addEventListener("click", () => {
      const payload = {
        version: 1,
        settings: {
          fontMode: settings.fontMode,
          wrapMode: settings.wrapMode,
          letterSpacing: settings.letterSpacing,
          showEnRef: settings.showEnRef,
        },
        keyOverrides,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "deltarune-preview-overrides.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setModalStatus(ioStatus, "Экспортировано в deltarune-preview-overrides.json", "ok");
    });

    const importLabel = document.createElement("label");
    importLabel.className = "dr-modal-btn dr-modal-btn-secondary";
    importLabel.textContent = "Импортировать JSON";
    const importInput = document.createElement("input");
    importInput.type = "file";
    importInput.accept = ".json,application/json";
    importInput.className = "dr-hidden";
    importInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = parseImportedConfig(text);
        if (parsed && parsed.ok === false) {
          throw new Error(parsed.error || "Неверный формат JSON");
        }
        const importedCount = Object.keys(parsed.keyOverrides || {}).length;
        keyOverrides = { ...keyOverrides, ...(parsed.keyOverrides || {}) };
        const toSave = { keyOverrides };
        if (parsed.settings && typeof parsed.settings === "object") {
          for (const [k, v] of Object.entries(parsed.settings)) {
            if (v !== undefined) {
              settings[k] = v;
              toSave[k] = v;
            }
          }
        }
        await ext.storage.local.set(toSave);
        if (lastKey) loadOverridesIntoState(lastKey);
        measureCtxCache.clear();
        checkCache.clear();
        syncModalFields();
        setModalStatus(ioStatus, `Импортировано переопределений: ${importedCount}`, "ok");
        await ensureVectorFont();
        render();
      } catch (err) {
        console.warn("[DRPreview] import error:", err);
        setModalStatus(ioStatus, `⚠ Ошибка импорта: ${err.message || err}`, "error");
      } finally {
        importInput.value = "";
      }
    });
    importLabel.appendChild(importInput);

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "dr-modal-btn dr-modal-btn-danger";
    resetBtn.textContent = "Сбросить все переопределения";
    resetBtn.addEventListener("click", async () => {
      if (!confirm("Сбросить все сохранённые типы строк, портреты и шрифты?")) return;
      keyOverrides = {};
      ctxOverride = "auto";
      faceOverride = "auto";
      fontOverride = "auto";
      checkCache.clear();
      await ext.storage.local.set({ keyOverrides: {} });
      syncModalFields();
      setModalStatus(ioStatus, "Все переопределения сброшены", "ok");
      render();
    });

    const ioStatus = document.createElement("div");
    ioStatus.className = "dr-modal-status";

    btnRow.appendChild(exportBtn);
    btnRow.appendChild(importLabel);
    btnRow.appendChild(resetBtn);

    ioSec.appendChild(ioLabel);
    ioSec.appendChild(overrideCount);
    ioSec.appendChild(btnRow);
    ioSec.appendChild(ioStatus);
    card.appendChild(ioSec);

    overlay.appendChild(card);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeSettingsModal();
    });

    modalRefs = {
      fontRadios,
      customSection,
      fontStatus,
      wrapMode,
      letterSpacing,
      showEnRef,
      overrideCount,
    };

    return overlay;
  }

  function openSettingsModal() {
    closeSettingsModal();
    modalEl = buildSettingsModal();
    document.body.appendChild(modalEl);
    syncModalFields();
    if (!modalEscBound) {
      modalEscBound = true;
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && modalEl) {
          closeSettingsModal();
        }
      });
    }
  }

  /* ── Widget rendering (in-place update) ────────────────────── */

  function populateFontSelect(fontSelect, autoFontName) {
    const bundled = getBundledTtfFonts();
    const desired = [
      ["auto", `Авто (${autoFontName || "fnt_main"})`],
      ...Object.keys(bundled).map((fk) => [fk, getBundledFontLabel(fk, bundled[fk])]),
      ["operator", "8-bit Operator Plus"],
    ];
    if (settings.customFontDataUrl) {
      desired.push(["custom", `Свой (${settings.customFontName || "шрифт"})`]);
    }

    const sig = desired.map(([v, l]) => `${v}=${l}`).join("\n");
    if (fontSelect.dataset.drSig === sig) return;
    fontSelect.dataset.drSig = sig;
    fontSelect.innerHTML = "";
    for (const [v, l] of desired) {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = l;
      fontSelect.appendChild(opt);
    }
  }

  function createWidgetShell() {
    const root = document.createElement("div");
    root.id = "dr-preview-root";
    root.className = "dr-card";

    // 1. Canvas container (on TOP)
    const canvasWrap = document.createElement("div");
    canvasWrap.className = "dr-canvas-wrap";
    const canvas = document.createElement("canvas");
    canvas.className = "dr-preview-canvas";
    canvasWrap.appendChild(canvas);
    root.appendChild(canvasWrap);

    // 2. Bottom bar (status badge left, controls right)
    const bottomBar = document.createElement("div");
    bottomBar.className = "dr-bottom-bar";

    const badge = document.createElement("span");
    badge.className = "dr-status dr-badge-ok";
    bottomBar.appendChild(badge);

    const controls = document.createElement("div");
    controls.className = "dr-controls";

    const ctxSelect = document.createElement("select");
    ctxSelect.className = "dr-select";
    ctxSelect.title = "Тип строки";
    const ctxOpts = ["auto", ...CTX_ORDER];
    for (const o of ctxOpts) {
      const opt = document.createElement("option");
      opt.value = o;
      opt.textContent = o === "auto" ? "Авто" : CTX_LABELS[o] || o;
      ctxSelect.appendChild(opt);
    }
    ctxSelect.addEventListener("change", async () => {
      ctxOverride = ctxSelect.value;
      await persistCurrentKeyOverride(lastKey);
      render();
    });

    const faceSelect = document.createElement("select");
    faceSelect.className = "dr-select";
    faceSelect.title = "Портрет";
    for (const [v, l] of [
      ["auto", "Авто"],
      ["portrait", "Портрет"],
      ["none", "Без портрета"],
    ]) {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = l;
      faceSelect.appendChild(opt);
    }
    faceSelect.addEventListener("change", async () => {
      faceOverride = faceSelect.value;
      await persistCurrentKeyOverride(lastKey);
      render();
    });

    const fontSelect = document.createElement("select");
    fontSelect.className = "dr-select";
    fontSelect.title = "Шрифт";
    populateFontSelect(fontSelect, "fnt_main");
    fontSelect.addEventListener("change", async () => {
      fontOverride = fontSelect.value;
      await persistCurrentKeyOverride(lastKey);
      render();
    });

    const collapseBtn = document.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.className = "dr-btn";
    collapseBtn.title = "Свернуть/развернуть";
    collapseBtn.addEventListener("click", () => {
      settings.collapsed = !settings.collapsed;
      ext.storage.local.set({ collapsed: settings.collapsed });
      render();
    });

    controls.appendChild(ctxSelect);
    controls.appendChild(faceSelect);
    controls.appendChild(fontSelect);
    controls.appendChild(collapseBtn);
    bottomBar.appendChild(controls);
    root.appendChild(bottomBar);

    // 3. Footer (EN ref)
    const footer = document.createElement("div");
    footer.className = "dr-footer";
    footer.style.display = "none";
    const enRef = document.createElement("div");
    enRef.className = "dr-enref";
    footer.appendChild(enRef);
    root.appendChild(footer);

    return {
      root,
      badge,
      ctxSelect,
      faceSelect,
      fontSelect,
      collapseBtn,
      canvasWrap,
      canvas,
      footer,
      enRef,
    };
  }

  function updateWidgetInPlace(key, text, enText, insertParent, insertBeforeNode, fontInfo) {
    if (!widgetRefs || !widgetRefs.root || !widgetRefs.root.isConnected) {
      const existing = document.getElementById("dr-preview-root");
      if (existing) existing.remove();
      widgetRefs = createWidgetShell();
    }

    const refs = widgetRefs;
    if (!refs.root.isConnected || refs.root.parentNode !== insertParent) {
      if (insertBeforeNode && insertBeforeNode.parentNode === insertParent) {
        insertParent.insertBefore(refs.root, insertBeforeNode);
      } else {
        insertParent.appendChild(refs.root);
      }
    }

    const ctxGuess = engine.guessCtx(key, text, enText);
    const ctx = ctxOverride !== "auto" && engine.DEFAULT_CTX[ctxOverride] ? ctxOverride : ctxGuess;
    const ctxDef = engine.DEFAULT_CTX[ctx] || engine.DEFAULT_CTX.dw;

    const faceGuess = ctxDef.faceX > 0 ? engine.guessFace(text, enText, ctxDef) : false;
    const face =
      faceOverride !== "auto" ? faceOverride === "portrait" && ctxDef.faceX > 0 : faceGuess;

    const expanded = engine.expandSubs(key, text, subsData);
    const fi = fontInfo || resolveFontSelectionSync(ctxDef, fontOverride);

    let bitmapFont = null;
    if (fi.useBitmap && bitmapFonts) {
      bitmapFont = bitmapFonts[ctxDef.font] || bitmapFonts.fnt_main;
    }

    const measureCtx = buildMeasureCtx(ctxDef, fi.fontKey, fi.vectorFamily);

    const runs = engine.formatText(expanded, ctxDef, face, settings, bitmapFont, measureCtx);
    const lay = engine.layoutText(runs, ctxDef, face, settings, bitmapFont, measureCtx);

    const badgeOk = !lay.overflowX && !lay.overflowY;
    const badgeCls = badgeOk ? "dr-status dr-badge-ok" : "dr-status dr-badge-warn";
    if (refs.badge.className !== badgeCls) refs.badge.className = badgeCls;
    setTextIfChanged(refs.badge, badgeOk ? "✓ Влезает" : "⚠ Вылезает");

    const autoCtxLabel = `Авто (${CTX_LABELS[ctxGuess] || ctxGuess})`;
    const firstCtxOpt = refs.ctxSelect.options[0];
    if (firstCtxOpt && firstCtxOpt.textContent !== autoCtxLabel) {
      firstCtxOpt.textContent = autoCtxLabel;
    }
    if (refs.ctxSelect.value !== ctxOverride) {
      refs.ctxSelect.value = ctxOverride;
    }

    const autoFaceLabel = `Авто (${faceGuess ? "да" : "нет"})`;
    const firstFaceOpt = refs.faceSelect.options[0];
    if (firstFaceOpt && firstFaceOpt.textContent !== autoFaceLabel) {
      firstFaceOpt.textContent = autoFaceLabel;
    }
    if (refs.faceSelect.value !== faceOverride) {
      refs.faceSelect.value = faceOverride;
    }

    populateFontSelect(refs.fontSelect, ctxDef.font);
    const desiredFontVal =
      fontOverride === "custom" && !settings.customFontDataUrl ? "auto" : fontOverride;
    if (refs.fontSelect.value !== desiredFontVal) {
      refs.fontSelect.value = desiredFontVal;
    }

    setTextIfChanged(refs.collapseBtn, settings.collapsed ? "+" : "−");

    const wrapDisplay = settings.collapsed ? "none" : "";
    if (refs.canvasWrap.style.display !== wrapDisplay) {
      refs.canvasWrap.style.display = wrapDisplay;
    }

    engine.drawPreview(refs.canvas, {
      ctx: ctxDef,
      face: face,
      lay: lay,
      bitmapFont: bitmapFont,
      vectorFontFamily: fi.vectorFamily,
      vectorFontPx: getVectorFontPx(ctxDef, fi.fontKey),
      fontKey: fi.fontKey,
      settings: settings,
    });

    if (settings.showEnRef && enText && !settings.collapsed) {
      if (refs.footer.style.display !== "") refs.footer.style.display = "";
      setTextIfChanged(refs.enRef, "EN: " + enText);
    } else if (refs.footer.style.display !== "none") {
      refs.footer.style.display = "none";
    }
  }

  /* ── Main render (in-place update) ─────────────────────────── */

  function removeExisting() {
    if (widgetRefs && widgetRefs.root && widgetRefs.root.isConnected) {
      widgetRefs.root.remove();
    }
    widgetRefs = null;
    const old = document.getElementById("dr-preview-root");
    if (old) old.remove();
  }

  function resetRowState() {
    lastKey = "";
    lastRowId = "";
    ctxOverride = "auto";
    faceOverride = "auto";
    fontOverride = "auto";
    previewMode = "translation";
    selectedVariantIndex = -1;
    selectedVariantText = "";
  }

  function checkNavigation() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      filterOverflowOnly = false;
      filterCtxType = "all";
      resetRowState();
      removeExisting();
    }
  }

  async function render() {
    if (!fontsData || !enData) return;
    const seq = ++renderSeq;
    checkNavigation();
    syncSettingsButton();
    await ensureVectorFont();
    if (seq !== renderSeq) return;
    checkAllRowsOnPage();

    const panel = findEditorPanel();
    if (!panel) return;
    attachListeners();
    const { col, ta } = panel;
    const addBtn = findAddButton(col);
    if (!addBtn) return;

    const activeRow = findActiveRow();
    if (activeRow) {
      lastRowId = activeRow.id || "";
    } else if (lastRowId && !document.getElementById(lastRowId)) {
      resetRowState();
      removeExisting();
      return;
    }

    const activeKey = findActiveKey();
    const key = activeKey || lastKey;
    if (!key) {
      removeExisting();
      return;
    }

    if (key !== lastKey) {
      loadOverridesIntoState(key);
      previewMode = "translation";
      selectedVariantIndex = -1;
      selectedVariantText = "";
    }
    lastKey = key;

    const preVariants = findVariantCards(col);
    const activeTrans = getActiveRowTranslation() || (preVariants.length > 0 ? preVariants[0] : null);
    const enText = enData[key] || "";

    let text = ta.value || "";
    if (previewMode === "variant" && selectedVariantIndex >= 0) {
      const currentV = preVariants[selectedVariantIndex];
      text = currentV ? currentV.text : selectedVariantText;
    } else if (previewMode === "translation" && activeTrans && activeTrans.text) {
      text = activeTrans.text;
    }

    const ctxGuess = engine.guessCtx(key, text, enText);
    const ctxKey = ctxOverride !== "auto" && engine.DEFAULT_CTX[ctxOverride] ? ctxOverride : ctxGuess;
    const ctxDef = engine.DEFAULT_CTX[ctxKey] || engine.DEFAULT_CTX.dw;
    const fontInfo = await ensureFontSelectionReady(ctxDef, fontOverride);
    if (seq !== renderSeq) return;

    syncVariantButtons(col, key, activeTrans);

    const insertBefore = findInsertionPoint(addBtn, col) || addBtn.parentElement;
    const insertParent = insertBefore && insertBefore.parentNode ? insertBefore.parentNode : col;
    const beforeNode = insertBefore && insertBefore.parentNode ? insertBefore : addBtn;

    updateWidgetInPlace(key, text, enText, insertParent, beforeNode, fontInfo);
  }

  /* ── Events ────────────────────────────────────────────────── */

  function debouncedRender(delay) {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(render, delay || 120);
  }

  function attachListeners() {
    const panel = findEditorPanel();
    if (!panel || !panel.ta) return;
    if (panel.ta !== boundTextarea) {
      boundTextarea = panel.ta;
      boundTextarea.addEventListener("input", () => {
        previewMode = "editor";
        selectedVariantIndex = -1;
        debouncedRender(100);
      });
      boundTextarea.addEventListener("keyup", () => {
        if (previewMode === "editor") debouncedRender(100);
      });
      boundTextarea.addEventListener("change", () => {
        previewMode = "editor";
        selectedVariantIndex = -1;
        debouncedRender(100);
      });
    }
  }

  function setupObserver() {
    if (mo) mo.disconnect();
    mo = new MutationObserver((mutations) => {
      if (mutations.every(isSelfMutation)) return;
      // Inject filter panel immediately if DT just opened its Filter dropdown
      syncFilterDropdown(lastOverflowRowCount);
      syncSettingsButton();
      debouncedRender(200);
    });
    mo.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style"],
    });
    document.addEventListener(
      "click",
      (e) => {
        if (matchesSelector(e.target, CLICK_IGNORE_SELECTOR)) return;
        debouncedRender(80);
      },
      true
    );
  }

  /* ── Storage changes ───────────────────────────────────────── */

  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    let changed = false;
    for (const k of Object.keys(engine.DEFAULT_SETTINGS)) {
      if (changes[k]) {
        const nextVal =
          changes[k].newValue === undefined ? engine.DEFAULT_SETTINGS[k] : changes[k].newValue;
        if (nextVal !== settings[k]) {
          settings[k] = nextVal;
          changed = true;
        }
      }
    }
    if (changes.keyOverrides) {
      const nextOv = changes.keyOverrides.newValue;
      keyOverrides =
        nextOv && typeof nextOv === "object" && !Array.isArray(nextOv) ? nextOv : {};
      if (lastKey) loadOverridesIntoState(lastKey);
      updateModalOverrideCount();
      changed = true;
    }
    if (changes.customFontDataUrl) {
      customFontLoaded = false;
      if (activeCustomFace) {
        document.fonts.delete(activeCustomFace);
        activeCustomFace = null;
      }
      measureCtxCache.clear();
      checkCache.clear();
      syncModalFields();
      ensureVectorFont().then(() => debouncedRender(100));
      return;
    }
    if (changes.fontMode || changed) {
      measureCtxCache.clear();
      checkCache.clear();
      syncModalFields();
      ensureVectorFont().then(() => debouncedRender(100));
    }
  });

  /* ── Init ──────────────────────────────────────────────────── */

  async function init() {
    try {
      await loadData();
      await loadSettings();
      if (fontsData) {
        bitmapFonts = engine.loadBitmapFonts(fontsData);
        await bitmapFonts.ready;
      }
      await ensureVectorFont();
      syncSettingsButton();
      attachListeners();
      setupObserver();
      debouncedRender(300);
    } catch (e) {
      console.warn("[DRPreview] init error:", e);
    }
  }

  if (document.readyState === "complete" || document.readyState === "interactive") {
    init();
  } else {
    window.addEventListener("DOMContentLoaded", init);
  }
})();

/* DELTARUNE Preview — content script for desmantranslate.ddns.net */
(function () {
  "use strict";

  const ext = globalThis.__DR_PREVIEW_EXT__ || globalThis.browser || globalThis.chrome;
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
    "#dr-settings-page, [data-dr-settings-heading], #dr-section-filter-list, #dr-section-pagination, #dr-preview-root, [data-dr-settings-btn], [data-dr-filter-panel], [data-dr-filter-clear], [data-dr-preview-btn], [data-dr-overflow-badge]";
  const CLICK_IGNORE_SELECTOR =
    "#dr-settings-page, [data-dr-settings-heading], #dr-section-filter-list, #dr-section-pagination, #dr-preview-root, [data-dr-settings-btn], [data-dr-filter-panel], [data-dr-filter-clear], [data-dr-preview-btn]";

  let fontsData = null;
  let enData = null;
  let subsData = null;
  let bitmapFonts = null;
  let settings = {
    ...engine.DEFAULT_SETTINGS,
    fontMode: "ttf",
    defaultFont: "auto",
    customFonts: [],
  };
  let keyOverrides = {};
  let operatorFontLoaded = false;
  const loadedBundledFonts = new Map(); // fontKey -> Promise<string|null>
  const resolvedBundledFamilies = new Map(); // fontKey -> family name
  const loadedCustomFaces = new Map(); // id -> { face, family, dataUrl }
  const customFontPromises = new Map(); // id -> Promise<string|null>

  let lastKey = "";
  let lastUrl = location.href;
  let lastPathname = location.pathname;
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

  const COMMENT_SVG_PATH =
    "M448 0H64C28.7 0 0 28.7 0 64v288c0 35.3 28.7 64 64 64h96v84c0 7.1 5.8 12 12 12 2.4 0 4.9-.7 7.1-2.4L304 416h144c35.3 0 64-28.7 64-64V64c0-35.3-28.7-64-64-64zm16 352c0 8.8-7.2 16-16 16H288l-12.8 9.6L208 428v-60H64c-8.8 0-16-7.2-16-16V64c0-8.8 7.2-16 16-16h384c8.8 0 16 7.2 16 16v288z";

  // Filter state
  let filterOverflowOnly = false;
  let filterTypeEnabled = false;
  let filterCtxType = "dw";
  let sectionCacheKey = "";
  let sectionStringsCache = null;
  let sectionLoadingPromise = null;
  let sectionFilterSeq = 0;
  let filteredStrings = [];
  let filteredPage = 1;
  let filteredPageWindow = 1;
  let activeFilteredString = null;
  let filterFallbackMode = false;
  let refreshStringTimer = null;
  let mobileStringsRequestedKey = "";

  // Author username cache (per project)
  let userCacheProjectId = "";
  const userNameCache = new Map(); // String(userId) -> username
  const userFetchInFlight = new Map(); // String(userId) -> Promise<string|null>
  let projectMembersPromise = null;

  // Per-project guard cache (only activate for projects whose handle contains "deltaruna")
  const deltaruneProjectCache = new Map(); // projectId -> Promise<boolean>
  let activeProjectAllowed = false;
  let activeProjectIdChecked = "";

  const UPDATE_API_URL = "https://api.github.com/repos/Lazy-Desman/dt-preview/releases/tags/latest";
  const UPDATE_DOWNLOAD_BASE = "https://github.com/Lazy-Desman/dt-preview/releases/download/latest/";
  const UPDATE_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;

  // In-page settings view state
  let settingsPageOpen = false;
  let settingsPageEl = null;
  let settingsPageRefs = null;
  let settingsEscBound = false;
  let ignoringDtCogClick = false;
  let savedHeaderH3 = null;
  let syntheticHeaderH3 = null;

  // Update checker state
  let lastUpdateCheck = 0;
  let latestRemoteVersion = 0;
  let updateCheckInFlight = null;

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

  function normalizeCustomFonts(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (f) => f && typeof f.id === "string" && typeof f.name === "string" && typeof f.dataUrl === "string" && f.dataUrl
    );
  }

  function getDefaultFontValue() {
    return "ttf";
  }

  function fontModeFromDefaultFont() {
    return "ttf";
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
      if (typeof s.defaultFont === "string") {
        result.settings.defaultFont = s.defaultFont;
      }
      if (["px", "chars"].includes(s.wrapMode)) {
        result.settings.wrapMode = s.wrapMode;
      }
      if (s.letterSpacing !== undefined && Number.isFinite(Number(s.letterSpacing))) {
        result.settings.letterSpacing = Math.max(-4, Math.min(8, Number(s.letterSpacing)));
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
          (bundled[v.font] || v.font === "operator" || v.font === "custom" || v.font.startsWith("custom:"))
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

  function isFilterActive() {
    return filterOverflowOnly || filterTypeEnabled;
  }

  function isSectionFilterActive() {
    return isFilterActive() && !filterFallbackMode;
  }

  /* ── Data & storage loading ────────────────────────────────── */

  async function fetchExtensionJson(relPath) {
    const cleanPath = String(relPath || "").replace(/^\/+/, "");
    if (ext.__inlineJson && ext.__inlineJson[cleanPath] !== undefined) {
      return ext.__inlineJson[cleanPath];
    }
    const url = ext.runtime.getURL(cleanPath);
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
    return await resp.json();
  }

  async function loadData() {
    try {
      const [f, e, s] = await Promise.all([
        fetchExtensionJson("data/fonts.json"),
        fetchExtensionJson("data/en.json"),
        fetchExtensionJson("data/subs.json"),
      ]);
      fontsData = f || {};
      enData = e || {};
      subsData = s || {};
    } catch (e) {
      console.warn("[DRPreview] data load error:", e);
      fontsData = fontsData || {};
      enData = enData || {};
      subsData = subsData || {};
    }
  }

  async function loadSettings() {
    const stored = await ext.storage.local.get({
      ...engine.DEFAULT_SETTINGS,
      customFonts: [],
      defaultFont: "",
      customFontName: "",
      customFontDataUrl: "",
      keyOverrides: {},
      _lastUpdateCheck: 0,
      _latestRemoteVersion: 0,
    });

    lastUpdateCheck = Number(stored._lastUpdateCheck) || 0;
    latestRemoteVersion = parseInt(String(stored._latestRemoteVersion || "0"), 10) || 0;

    const nextSettings = {
      ...engine.DEFAULT_SETTINGS,
      customFonts: normalizeCustomFonts(stored.customFonts),
      defaultFont: typeof stored.defaultFont === "string" ? stored.defaultFont : "",
    };
    for (const k of Object.keys(engine.DEFAULT_SETTINGS)) {
      if (stored[k] !== undefined) nextSettings[k] = stored[k];
    }

    // Auto-migrate legacy single custom font
    let migrated = false;
    if (stored.customFontDataUrl && nextSettings.customFonts.length === 0) {
      const id = "legacy_" + Date.now().toString(36);
      nextSettings.customFonts = [
        {
          id,
          name: stored.customFontName || "custom-font.ttf",
          dataUrl: stored.customFontDataUrl,
        },
      ];
      if (stored.fontMode === "custom") {
        nextSettings.defaultFont = `custom:${id}`;
      }
      migrated = true;
    }

    nextSettings.defaultFont = "auto";
    nextSettings.fontMode = "ttf";

    settings = nextSettings;
    keyOverrides =
      stored.keyOverrides && typeof stored.keyOverrides === "object" && !Array.isArray(stored.keyOverrides)
        ? stored.keyOverrides
        : {};

    if (migrated) {
      try {
        await ext.storage.local.set({
          customFonts: settings.customFonts,
          defaultFont: settings.defaultFont,
          fontMode: settings.fontMode,
        });
      } catch (err) {
        console.warn("[DRPreview] migration save error:", err);
      }
    }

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
    updateSettingsPageOverrideCount();
    try {
      await ext.storage.local.set({ keyOverrides });
    } catch (err) {
      console.warn("[DRPreview] save keyOverrides error:", err);
    }
  }

  /* ── Font loading ──────────────────────────────────────────── */

  function dataUrlToUint8Array(url) {
    const commaIdx = url.indexOf(",");
    const base64 = commaIdx >= 0 ? url.slice(commaIdx + 1) : url;
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function loadFontFaceFromUrl(family, url) {
    let source;
    if (typeof url === "string" && /^data:[^,]*;base64,/i.test(url)) {
      source = dataUrlToUint8Array(url);
    } else {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for font ${family}`);
      source = await resp.arrayBuffer();
    }
    const ff = new FontFace(family, source);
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

  function ensureCustomFontById(id) {
    const entry = settings.customFonts.find((f) => f.id === id);
    if (!entry) return Promise.resolve(null);
    const cached = loadedCustomFaces.get(id);
    if (cached && cached.dataUrl === entry.dataUrl) {
      return Promise.resolve(cached.family);
    }
    if (customFontPromises.has(id)) return customFontPromises.get(id);

    if (cached) {
      document.fonts.delete(cached.face);
      loadedCustomFaces.delete(id);
    }
    const family = "DRCustom_" + id;
    const p = loadFontFaceFromUrl(family, entry.dataUrl)
      .then((face) => {
        loadedCustomFaces.set(id, { face, family, dataUrl: entry.dataUrl });
        customFontPromises.delete(id);
        return family;
      })
      .catch((e) => {
        console.warn("[DRPreview] custom font load error:", id, e);
        customFontPromises.delete(id);
        return null;
      });
    customFontPromises.set(id, p);
    return p;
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
    const df = getDefaultFontValue();
    if (df === "operator") {
      await ensureOperatorFont();
    } else if (df.startsWith("custom:")) {
      await ensureCustomFontById(df.slice(7));
    } else if (df === "ttf") {
      await ensureBundledFont(engine.DEFAULT_CTX.dw.font || "fnt_mainbig");
    }
  }

  async function ensureCoreFontsForFilter() {
    const tasks = [
      ensureBundledFont("fnt_mainbig"),
      ensureBundledFont("fnt_main"),
      ensureBundledFont("fnt_dotumche"),
    ];
    const df = getDefaultFontValue();
    if (df === "operator") tasks.push(ensureOperatorFont());
    if (df.startsWith("custom:")) tasks.push(ensureCustomFontById(df.slice(7)));
    await Promise.all(tasks);
  }

  function resolveCustomIdFromToken(token) {
    if (!token) return null;
    if (token.startsWith("custom:")) {
      const id = token.slice(7);
      return settings.customFonts.some((f) => f.id === id) ? id : null;
    }
    if (token === "custom" && settings.customFonts.length > 0) {
      return settings.customFonts[0].id;
    }
    return null;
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

    const chosenCustomId = chosen ? resolveCustomIdFromToken(chosen) : null;
    if (chosenCustomId) {
      const cached = loadedCustomFaces.get(chosenCustomId);
      if (!cached && !customFontPromises.has(chosenCustomId)) {
        ensureCustomFontById(chosenCustomId).then(() => {
          measureCtxCache.clear();
          checkCache.clear();
          debouncedRender(50);
        });
      }
      return {
        fontKey: "custom",
        vectorFamily: cached ? cached.family : null,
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

    // Auto based on defaultFont
    const df = getDefaultFontValue();
    if (df === "operator") {
      if (!operatorFontLoaded) ensureOperatorFont();
      return {
        fontKey: "operator",
        vectorFamily: operatorFontLoaded ? "DR8BitOperator" : null,
        useBitmap: false,
      };
    }
    if (df.startsWith("custom:")) {
      const id = df.slice(7);
      const cached = loadedCustomFaces.get(id);
      if (!cached && !customFontPromises.has(id)) {
        ensureCustomFontById(id).then(() => {
          measureCtxCache.clear();
          checkCache.clear();
          debouncedRender(50);
        });
      }
      return {
        fontKey: "custom",
        vectorFamily: cached ? cached.family : null,
        useBitmap: false,
      };
    }
    if (df === "bitmap") {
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
    const chosenCustomId = chosen ? resolveCustomIdFromToken(chosen) : null;
    const df = getDefaultFontValue();

    if (chosen === "operator") {
      await ensureOperatorFont();
    } else if (chosenCustomId) {
      await ensureCustomFontById(chosenCustomId);
    } else if (chosen && bundled[chosen]) {
      await ensureBundledFont(chosen);
    } else if (df === "ttf") {
      const defaultKey = bundled[ctxDef.font] ? ctxDef.font : "fnt_main";
      await ensureBundledFont(defaultKey);
    } else if (df === "operator") {
      await ensureOperatorFont();
    } else if (df.startsWith("custom:")) {
      await ensureCustomFontById(df.slice(7));
    }
    return resolveFontSelectionSync(ctxDef, ovFont);
  }

  /* ── DOM helpers ───────────────────────────────────────────── */

  function findHeaderBar() {
    return document.querySelector(
      ".bg-white.py-1.border-bottom.d-flex.flex-wrap.justify-content-between.container-fluid"
    );
  }

  function findMainAppRoot() {
    const header = findHeaderBar();
    if (header && header.parentElement) return header.parentElement;
    return document.querySelector('div[style*="height: 100vh"]');
  }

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
    const ta =
      document.querySelector('textarea.form-control[placeholder*="перевод"]') ||
      document.querySelector("textarea.form-control");
    if (ta) {
      let el = ta.parentElement;
      while (el && el !== document.body && el !== document.documentElement) {
        if (el.querySelector("button.btn-outline-success")) {
          return { col: el, ta };
        }
        el = el.parentElement;
      }
      if (ta.parentElement) return { col: ta.parentElement, ta };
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
    if (isSectionFilterActive() && activeFilteredString && activeFilteredString.key) {
      return activeFilteredString.key;
    }
    const row = findActiveRow();
    if (!row) return null;
    const italic = row.querySelector('div[style*="font-style: italic"]:not(.cutoff)');
    if (italic && italic.textContent) {
      return italic.textContent.trim();
    }
    return null;
  }

  function getActiveDtPageNumber() {
    const ul = findDtPagination();
    if (!ul) return 1;
    const active = ul.querySelector(".page-item.active");
    const num = active ? parseInt((active.textContent || "").trim(), 10) : 1;
    return Number.isFinite(num) && num >= 1 ? num : 1;
  }

  function matchStringInList(list, taText, firstVariantText) {
    if (!Array.isArray(list) || !list.length) return null;
    const taTrim = taText.trim();
    const varTrim = firstVariantText.trim();

    if (taText) {
      for (const s of list) {
        if (s && s.text === taText) return s;
      }
    }
    if (taTrim) {
      for (const s of list) {
        if (s && typeof s.text === "string" && s.text.trim() === taTrim) return s;
      }
    }
    if (firstVariantText) {
      for (const s of list) {
        const trs = s && Array.isArray(s.translations) ? s.translations : null;
        if (trs && trs.some((tr) => tr && tr.text === firstVariantText)) return s;
      }
    }
    if (varTrim) {
      for (const s of list) {
        const trs = s && Array.isArray(s.translations) ? s.translations : null;
        if (trs && trs.some((tr) => tr && typeof tr.text === "string" && tr.text.trim() === varTrim)) {
          return s;
        }
      }
    }
    return null;
  }

  function resolveMobileActiveKey(panelCol, ta) {
    const route = parseEditorRoute();
    if (!sectionStringsCache) {
      if (route && mobileStringsRequestedKey !== route.cacheKey) {
        mobileStringsRequestedKey = route.cacheKey;
        loadSectionStrings().then(() => {
          debouncedRender(100);
        });
      }
      return "";
    }

    const hashId = (location.hash || "").replace(/^#/, "").trim();
    if (hashId) {
      const byId = sectionStringsCache.find((s) => s && String(s.id) === hashId);
      if (byId && byId.key) return byId.key;
    }

    const taText = ta && typeof ta.value === "string" ? ta.value : "";
    const variants = panelCol ? findVariantCards(panelCol) : [];
    const firstVariantText = variants.length > 0 && variants[0].text ? variants[0].text : "";

    const pageNum = getActiveDtPageNumber();
    const pageSize = getPageSize();
    const start = (pageNum - 1) * pageSize;
    const pageSlice = sectionStringsCache.slice(start, start + pageSize);

    const matched =
      matchStringInList(pageSlice, taText, firstVariantText) ||
      matchStringInList(sectionStringsCache, taText, firstVariantText);
    return matched && matched.key ? matched.key : "";
  }

  function getActiveRowTranslation() {
    if (isSectionFilterActive() && activeFilteredString) {
      const sorted = sortTranslationsForDisplay(activeFilteredString.translations);
      if (sorted.length > 0 && sorted[0].text != null) {
        return {
          text: sorted[0].text,
          author: getCachedAuthorName(sorted[0].author_id, sorted[0].author),
        };
      }
      return null;
    }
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
      getDefaultFontValue(),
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

    const enText = enData ? enData[key] || "" : "";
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
    if (checkCache.size > 20000) checkCache.clear();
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

  /* ── Section API Loading & Section-Wide Filtering ──────────── */

  function parseProjectId() {
    const m = location.pathname.match(/\/projects\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function isCurrentProjectAllowed() {
    const pid = parseProjectId();
    return !!pid && activeProjectAllowed && activeProjectIdChecked === pid;
  }

  function isDeltaruneProject(projectId) {
    if (!projectId) return Promise.resolve(false);
    const pid = String(projectId);
    if (deltaruneProjectCache.has(pid)) {
      return deltaruneProjectCache.get(pid);
    }
    if (/deltaruna/i.test(pid)) {
      const p = Promise.resolve(true);
      deltaruneProjectCache.set(pid, p);
      return p;
    }
    const p = (async () => {
      try {
        const resp = await fetch(`/api/projects/${encodeURIComponent(pid)}`);
        if (!resp.ok) return false;
        const data = await resp.json();
        const handle = String((data && (data.handle || (data.project && data.project.handle))) || "");
        return /deltaruna/i.test(handle);
      } catch (err) {
        console.warn("[DRPreview] isDeltaruneProject check failed:", err);
        return false;
      }
    })();
    deltaruneProjectCache.set(pid, p);
    return p;
  }

  function parseEditorRoute() {
    const m = location.pathname.match(/\/projects\/([^/]+)\/editor\/([^/?#]+)/);
    if (!m) return null;
    return {
      projectId: m[1],
      sectionsList: m[2],
      cacheKey: `${m[1]}:${m[2]}`,
    };
  }

  async function loadSectionStrings() {
    const route = parseEditorRoute();
    if (!route) return null;

    if (sectionCacheKey === route.cacheKey && Array.isArray(sectionStringsCache)) {
      return sectionStringsCache;
    }
    if (sectionCacheKey === route.cacheKey && sectionLoadingPromise) {
      return sectionLoadingPromise;
    }

    sectionCacheKey = route.cacheKey;
    sectionStringsCache = null;

    sectionLoadingPromise = (async () => {
      try {
        let all = [];
        if (route.sectionsList === "all") {
          const resp = await fetch(
            `/api/projects/${route.projectId}/sections?fetch_strings=true&fetch_translations=true&fetch_votes=true&fetch_comments=true`
          );
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const sections = await resp.json();
          if (Array.isArray(sections)) {
            for (const sec of sections) {
              const secId = sec && sec.id;
              const list = sec && Array.isArray(sec.strings) ? sec.strings : [];
              for (const s of list) {
                all.push({ ...s, section_id: secId, _drSectionId: secId });
              }
            }
          }
        } else {
          const ids = route.sectionsList
            .split("_")
            .map((s) => parseInt(s, 16))
            .filter(Number.isFinite);
          if (!ids.length) throw new Error("No valid section IDs");
          const parts = await Promise.all(
            ids.map(async (secId) => {
              const resp = await fetch(
                `/api/projects/${route.projectId}/sections/${secId}/strings?fetch_translations=true&fetch_votes=true`
              );
              if (!resp.ok) throw new Error(`HTTP ${resp.status} for section ${secId}`);
              const list = await resp.json();
              return Array.isArray(list)
                ? list.map((s) => ({ ...s, section_id: secId, _drSectionId: secId }))
                : [];
            })
          );
          for (const part of parts) all = all.concat(part);
        }

        // Assign 1-based display index matching DT
        all.forEach((s, i) => {
          s._drIndex = i + 1;
        });

        if (sectionCacheKey === route.cacheKey) {
          sectionStringsCache = all;
        }
        return all;
      } catch (err) {
        console.warn("[DRPreview] loadSectionStrings failed:", err);
        if (sectionCacheKey === route.cacheKey) {
          sectionStringsCache = null;
        }
        return null;
      } finally {
        if (sectionCacheKey === route.cacheKey) {
          sectionLoadingPromise = null;
        }
      }
    })();

    return sectionLoadingPromise;
  }

  function findListContainer() {
    const existingList = document.getElementById("dr-section-filter-list");
    if (existingList && existingList.parentElement) return existingList.parentElement;
    const firstRow = document.querySelector('div[id^="str"]');
    if (firstRow && firstRow.parentElement) return firstRow.parentElement;
    const mobileCols = document.querySelectorAll(".border-bottom.col");
    for (const col of mobileCols) {
      if (col.closest("#dr-settings-page, #dr-preview-root")) continue;
      if (col.classList.contains("col-md-4") || col.querySelector("textarea.form-control")) continue;
      if (col.querySelector('div[id^="str"], .border.d-flex.justify-content-between.container-fluid')) {
        return col;
      }
    }
    return null;
  }

  function findDtPagination() {
    const uls = document.querySelectorAll("ul.pagination");
    for (const ul of uls) {
      if (!ul.closest("#dr-section-pagination")) return ul;
    }
    return null;
  }

  function hideDtOriginalRowsAndPagination(container) {
    const target = container || findListContainer();
    if (target) {
      for (const child of Array.from(target.children)) {
        if (child.id === "dr-section-filter-list") continue;
        toggleClassIfChanged(child, "dr-row-hidden", true);
      }
    }
    const dtUl = findDtPagination();
    if (dtUl) toggleClassIfChanged(dtUl, "dr-row-hidden", true);
    return dtUl;
  }

  function restoreDtListAndPagination() {
    const listEl = document.getElementById("dr-section-filter-list");
    if (listEl) listEl.remove();

    const pgEl = document.getElementById("dr-section-pagination");
    if (pgEl) pgEl.remove();

    for (const el of document.querySelectorAll(".dr-row-hidden")) {
      el.classList.remove("dr-row-hidden");
    }
  }

  function selectFilteredString(s, listEl) {
    if (!s) return;
    activeFilteredString = s;
    const list = listEl || document.getElementById("dr-section-filter-list");
    if (list) {
      const targetId = String(s.id);
      for (const r of list.querySelectorAll(".dr-filtered-row")) {
        const isTarget = r.dataset.drStringId === targetId;
        toggleClassIfChanged(r, "dr-sf-active", isTarget);
        const bg = isTarget ? "rgb(240, 240, 240)" : "white";
        if (r.style.backgroundColor !== bg) r.style.backgroundColor = bg;
      }
    }
    previewMode = "translation";
    selectedVariantIndex = -1;
    selectedVariantText = "";
    const targetHash = "#" + String(s.id);
    if (window.location.hash !== targetHash) {
      window.location.hash = String(s.id);
    }
    debouncedRender(60);
    updateFilterNavInWidget();
  }

  function stepFilteredString(delta) {
    if (!isSectionFilterActive() || !filteredStrings.length) return;
    const total = filteredStrings.length;
    const activeId = activeFilteredString ? String(activeFilteredString.id) : "";
    let idx = activeId
      ? filteredStrings.findIndex((item) => item && item.s && String(item.s.id) === activeId)
      : -1;
    if (idx < 0) {
      idx = delta > 0 ? 0 : total - 1;
    } else {
      idx = Math.max(0, Math.min(total - 1, idx + delta));
    }
    const target = filteredStrings[idx] && filteredStrings[idx].s;
    if (!target) return;

    const pageSize = getPageSize();
    const targetPage = Math.floor(idx / pageSize) + 1;
    if (targetPage !== filteredPage) {
      filteredPage = targetPage;
      filteredPageWindow = targetPage;
    }

    selectFilteredString(target);
    if (document.getElementById("dr-section-filter-list")) {
      renderSectionFilterUI(false);
    }
    updateFilterNavInWidget();
  }

  function updateFilterNavInWidget() {
    if (!widgetRefs || !widgetRefs.filterNav) return;
    const show = isSectionFilterActive() && filteredStrings.length > 0;
    const nextDisplay = show ? "flex" : "none";
    if (widgetRefs.filterNav.style.display !== nextDisplay) {
      widgetRefs.filterNav.style.display = nextDisplay;
    }
    if (!show) return;

    const total = filteredStrings.length;
    const activeId = activeFilteredString ? String(activeFilteredString.id) : "";
    const idx = activeId
      ? filteredStrings.findIndex((item) => item && item.s && String(item.s.id) === activeId)
      : -1;
    const currentNum = idx >= 0 ? idx + 1 : 0;
    setTextIfChanged(widgetRefs.filterNavCounter, `${currentNum} / ${total}`);
    widgetRefs.prevFilteredBtn.disabled = idx === 0;
    widgetRefs.nextFilteredBtn.disabled = idx >= total - 1;
  }

  function scheduleActiveStringRefresh(targetString) {
    if (!targetString || !isSectionFilterActive()) return;
    const captured = targetString;
    clearTimeout(refreshStringTimer);
    refreshStringTimer = setTimeout(() => {
      refreshSingleFilteredString(captured);
    }, 700);
  }

  async function refreshSingleFilteredString(targetString) {
    if (!isSectionFilterActive() || !targetString) return;
    const route = parseEditorRoute();
    const secId = targetString._drSectionId ?? targetString.section_id;
    if (!route || secId == null || secId === "" || targetString.id == null) return;
    try {
      const url = `/api/projects/${route.projectId}/sections/${secId}/strings/${targetString.id}?fetch_translations=true&fetch_votes=true`;
      const resp = await fetch(url);
      if (!resp.ok) return;
      const updated = await resp.json();
      if (!updated || typeof updated !== "object") return;
      const newTranslations = Array.isArray(updated.translations) ? updated.translations : [];

      if (Array.isArray(sectionStringsCache)) {
        const cached = sectionStringsCache.find((item) => String(item.id) === String(targetString.id));
        if (cached) {
          cached.translations = newTranslations;
          if (updated.updated_at !== undefined) cached.updated_at = updated.updated_at;
          if (Array.isArray(updated.comments)) cached.comments = updated.comments;
        }
      }

      targetString.translations = newTranslations;
      if (updated.updated_at !== undefined) targetString.updated_at = updated.updated_at;
      if (Array.isArray(updated.comments)) targetString.comments = updated.comments;

      const entry = filteredStrings.find((it) => it && it.s && String(it.s.id) === String(targetString.id));
      if (entry) {
        const key = entry.s.key || "";
        const nextChecks = new Map();
        for (const tr of newTranslations) {
          nextChecks.set(tr, checkOverflowForText(key, tr.text || ""));
        }
        entry.trChecks = nextChecks;
      }

      if (!isSectionFilterActive()) return;

      const listEl = document.getElementById("dr-section-filter-list");
      const scrollContainer = listEl && listEl.parentElement;
      const savedScrollTop = scrollContainer ? scrollContainer.scrollTop : 0;
      renderSectionFilterUI(false);
      if (scrollContainer) scrollContainer.scrollTop = savedScrollTop;

      debouncedRender(60);
    } catch (err) {
      console.warn("[DRPreview] refreshSingleFilteredString failed:", err);
    }
  }

  function getPageSize() {
    const n = Number(localStorage.getItem("pageSize"));
    return Number.isFinite(n) && n > 0 ? Math.max(10, Math.min(200, Math.round(n))) : 50;
  }

  function ensureUserCacheForProject(projectId) {
    const pid = String(projectId || "");
    if (!pid) return;
    if (userCacheProjectId !== pid) {
      userCacheProjectId = pid;
      userNameCache.clear();
      userFetchInFlight.clear();
      projectMembersPromise = null;
    }
  }

  function updateAuthorCellsInList(userId, username) {
    if (!username) return;
    const listEl = document.getElementById("dr-section-filter-list");
    if (!listEl) return;
    const cells = listEl.querySelectorAll(`.cutoff[data-dr-author-id="${CSS.escape(String(userId))}"]`);
    for (const cell of cells) {
      if (cell.textContent !== username) {
        cell.textContent = username;
      }
    }
  }

  function loadProjectMembers(projectId) {
    const pid = String(projectId || "");
    if (!pid) return Promise.resolve();
    ensureUserCacheForProject(pid);
    if (projectMembersPromise) return projectMembersPromise;
    projectMembersPromise = (async () => {
      try {
        const resp = await fetch(`/api/projects/${pid}?fetch_members=true`);
        if (!resp.ok) return;
        const data = await resp.json();
        const members = data && Array.isArray(data.members) ? data.members : [];
        for (const m of members) {
          const u = m && m.user;
          if (u && u.id != null && u.username) {
            const uid = String(u.id);
            userNameCache.set(uid, u.username);
            updateAuthorCellsInList(uid, u.username);
          }
        }
      } catch (err) {
        console.warn("[DRPreview] loadProjectMembers failed:", err);
      }
    })();
    return projectMembersPromise;
  }

  function fetchSingleUser(userId) {
    const uid = String(userId);
    if (userNameCache.has(uid)) return Promise.resolve(userNameCache.get(uid));
    if (userFetchInFlight.has(uid)) return userFetchInFlight.get(uid);
    const p = (async () => {
      try {
        const resp = await fetch(`/api/users/${encodeURIComponent(uid)}`);
        if (!resp.ok) return null;
        const u = await resp.json();
        const name = u && u.username ? u.username : "noname";
        userNameCache.set(uid, name);
        updateAuthorCellsInList(uid, name);
        return name;
      } catch {
        return null;
      } finally {
        userFetchInFlight.delete(uid);
      }
    })();
    userFetchInFlight.set(uid, p);
    return p;
  }

  function getCachedAuthorName(authorId, fallbackObj) {
    if (fallbackObj && typeof fallbackObj === "string") return fallbackObj;
    if (fallbackObj && fallbackObj.username) return fallbackObj.username;
    if (authorId == null || authorId === "") return "";
    const uid = String(authorId);
    if (userNameCache.has(uid)) return userNameCache.get(uid);
    return "";
  }

  function scheduleMissingAuthorFetches(strings) {
    const route = parseEditorRoute();
    if (route) ensureUserCacheForProject(route.projectId);
    const missing = new Set();
    for (const item of strings) {
      const trs = item && item.s && Array.isArray(item.s.translations) ? item.s.translations : [];
      for (const tr of trs) {
        if (tr.author_id == null || tr.author_id === "") continue;
        const uid = String(tr.author_id);
        if (!userNameCache.has(uid)) missing.add(uid);
      }
    }
    if (missing.size === 0) return;

    const fetchRest = () => {
      for (const uid of missing) {
        if (!userNameCache.has(uid)) fetchSingleUser(uid);
      }
    };

    if (route) {
      loadProjectMembers(route.projectId).then(fetchRest);
    } else {
      fetchRest();
    }
  }

  function sortTranslationsForDisplay(translations) {
    if (!Array.isArray(translations) || translations.length <= 1) {
      return Array.isArray(translations) ? translations.slice() : [];
    }
    const statusRank = (st) => (st === 1 ? 0 : st === -1 ? 2 : 1);
    const voteScore = (tr) => {
      const plus = Array.isArray(tr.votes_plus) ? tr.votes_plus.length : 0;
      const minus = Array.isArray(tr.votes_minus) ? tr.votes_minus.length : 0;
      return plus - minus;
    };
    return translations.slice().sort((a, b) => {
      const ra = statusRank(a && a.status);
      const rb = statusRank(b && b.status);
      if (ra !== rb) return ra - rb;
      const va = voteScore(a || {});
      const vb = voteScore(b || {});
      if (va !== vb) return vb - va;
      const ta = a && a.updated_at ? String(a.updated_at) : "";
      const tb = b && b.updated_at ? String(b.updated_at) : "";
      if (ta !== tb) return tb > ta ? 1 : -1;
      return 0;
    });
  }

  function createCommentBubbleSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("stroke-width", "0");
    svg.setAttribute("viewBox", "0 0 512 512");
    svg.setAttribute("height", "1em");
    svg.setAttribute("width", "1em");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", COMMENT_SVG_PATH);
    svg.appendChild(path);
    return svg;
  }

  function renderSectionFilterUI(loading) {
    const container = findListContainer();
    if (!container) return;

    // Hide all DT's original rows/children and pagination
    const dtUl = hideDtOriginalRowsAndPagination(container);

    let listEl = document.getElementById("dr-section-filter-list");
    if (!listEl || listEl.parentElement !== container) {
      if (listEl) listEl.remove();
      listEl = document.createElement("div");
      listEl.id = "dr-section-filter-list";
      container.insertBefore(listEl, container.firstChild);
    }
    listEl.innerHTML = "";

    if (loading) {
      const msg = document.createElement("div");
      msg.className = "dr-sf-status";
      msg.textContent = "Загрузка и проверка всех строк секции...";
      listEl.appendChild(msg);
      const oldPg = document.getElementById("dr-section-pagination");
      if (oldPg) oldPg.remove();
      return;
    }

    const total = filteredStrings.length;
    const pageSize = getPageSize();
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (filteredPage > totalPages) filteredPage = totalPages;
    if (filteredPage < 1) filteredPage = 1;

    if (total === 0) {
      const msg = document.createElement("div");
      msg.className = "dr-sf-status";
      msg.textContent = "Ничего не найдено по выбранным фильтрам.";
      listEl.appendChild(msg);
    } else {
      const start = (filteredPage - 1) * pageSize;
      const slice = filteredStrings.slice(start, start + pageSize);
      const activeId = activeFilteredString ? String(activeFilteredString.id) : "";
      const activeOnPage = activeId && slice.some((item) => String(item.s.id) === activeId);
      let autoSelectFirst = false;
      if (!activeOnPage && slice.length > 0) {
        activeFilteredString = slice[0].s;
        autoSelectFirst = true;
      }
      const effectiveActiveId = activeFilteredString ? String(activeFilteredString.id) : "";

      for (const item of slice) {
        const s = item.s;
        const isSelected = String(s.id) === effectiveActiveId;
        const row = document.createElement("div");
        row.className =
          "border d-flex justify-content-between container-fluid dr-filtered-row" +
          (isSelected ? " dr-sf-active" : "");
        row.dataset.drStringId = String(s.id);
        row.style.margin = "0px";
        row.style.padding = "0px";
        row.style.backgroundColor = isSelected ? "rgb(240, 240, 240)" : "white";

        // Left 4% column: spacer + comment bubble + count
        const iconCol = document.createElement("div");
        iconCol.className = "col";
        iconCol.style.maxWidth = "4%";
        iconCol.style.display = "flex";
        iconCol.style.flexFlow = "column";

        const spacer = document.createElement("div");
        spacer.style.flexGrow = "1";
        iconCol.appendChild(spacer);

        const iconCenter = document.createElement("div");
        iconCenter.style.width = "100%";
        iconCenter.style.display = "flex";
        iconCenter.style.justifyContent = "center";

        const iconWrap = document.createElement("div");
        iconWrap.style.marginBottom = "10px";
        iconWrap.style.marginTop = "10px";
        iconWrap.appendChild(createCommentBubbleSvg());

        const commentCount = Array.isArray(s.comments) ? s.comments.length : 0;
        const commentSpan = document.createElement("span");
        commentSpan.style.fontSize = "smaller";
        commentSpan.style.color = "orange";
        commentSpan.textContent = commentCount > 0 ? ` ${commentCount}` : " ";
        iconWrap.appendChild(commentSpan);

        iconCenter.appendChild(iconWrap);
        iconCol.appendChild(iconCenter);

        // Middle 50% column: original text + key + #index link
        const midCol = document.createElement("div");
        midCol.className = "col";
        midCol.style.marginRight = "0px";
        midCol.style.minWidth = "50%";
        midCol.style.marginLeft = "0px";
        midCol.style.paddingBottom = "4px";

        const midInner = document.createElement("div");
        midInner.className = "border-end border-start vstack";
        midInner.style.height = "100%";
        midInner.style.position = "relative";
        midInner.style.whiteSpace = "pre-wrap";
        midInner.style.paddingLeft = "5px";

        const origDiv = document.createElement("div");
        origDiv.setAttribute("readonly", "");
        origDiv.className = "text-left text-break";
        origDiv.style.paddingTop = "2px";
        origDiv.textContent = s.text || "";
        midInner.appendChild(origDiv);

        const metaDiv = document.createElement("div");
        metaDiv.className = "text-left text-break";
        metaDiv.style.position = "relative";
        metaDiv.style.bottom = "0px";

        const keyDiv = document.createElement("div");
        keyDiv.style.color = "rgb(148, 148, 148)";
        keyDiv.style.fontStyle = "italic";
        keyDiv.textContent = s.key || "";
        metaDiv.appendChild(keyDiv);

        const idxWrap = document.createElement("div");
        const idxLink = document.createElement("a");
        idxLink.href = `${location.pathname}#${s.id}`;
        idxLink.target = "_blank";
        idxLink.textContent = `#${s._drIndex || s.id}`;
        idxLink.addEventListener("click", (e) => {
          e.stopPropagation();
        });
        idxWrap.appendChild(idxLink);
        metaDiv.appendChild(idxWrap);

        midInner.appendChild(metaDiv);
        midCol.appendChild(midInner);

        // Right column: translations matching DT order, opacity, backgroundColor & author
        const rightCol = document.createElement("div");
        rightCol.className = "col";

        const rightInner = document.createElement("div");
        rightInner.className = "border-start vstack";
        rightInner.style.height = "100%";
        rightInner.style.whiteSpace = "pre-wrap";

        const sortedTrs = sortTranslationsForDisplay(s.translations);
        const firstTr = sortedTrs.length > 0 ? sortedTrs[0] : null;
        if (sortedTrs.length > 0) {
          for (let i = 0; i < sortedTrs.length; i++) {
            const tr = sortedTrs[i];
            const trBox = document.createElement("div");
            trBox.className = "border-top";
            trBox.style.paddingLeft = "5px";

            // Exact DT opacity formula: (idx === 0 ? 1 : 0.5) * (status === -1 ? 0.5 : 1)
            const opacity = (i === 0 ? 1 : 0.5) * (tr.status === -1 ? 0.5 : 1);
            trBox.style.opacity = String(opacity);

            // Exact DT backgroundColor rules from main.8d7b8f2c_DLVI.js
            let bgColor = "";
            if (tr.status === 1) {
              bgColor = "#8eff7242";
            } else if (
              firstTr &&
              firstTr.status === 1 &&
              tr.status === 0 &&
              tr.updated_at &&
              firstTr.updated_at &&
              tr.updated_at > firstTr.updated_at
            ) {
              bgColor = "#ffb30042";
            } else if (tr.updated_at && s.updated_at && tr.updated_at < s.updated_at) {
              bgColor = "rgba(255, 114, 114, 0.19)";
            }
            if (bgColor) trBox.style.backgroundColor = bgColor;

            const vstack = document.createElement("div");
            vstack.className = "vstack";

            const trTextDiv = document.createElement("div");
            trTextDiv.className = "text-left text-break";
            trTextDiv.style.paddingTop = "2px";
            trTextDiv.textContent = tr.text || "";
            vstack.appendChild(trTextDiv);

            const hstack = document.createElement("div");
            hstack.className = "hstack";

            const trCheck = item.trChecks.get(tr) || checkOverflowForText(s.key, tr.text || "");
            if (trCheck.overflow) {
              const badge = document.createElement("span");
              badge.setAttribute("data-dr-overflow-badge", "1");
              badge.className = "dr-row-overflow-badge";
              badge.textContent = "⚠ Вылезает";
              badge.title = trCheck.reason
                ? `Вылезает (${trCheck.reason})`
                : "Текст вылезает за пределы окна";
              hstack.appendChild(badge);
            }

            const authorDiv = document.createElement("div");
            authorDiv.className = "cutoff";
            authorDiv.style.color = "rgb(148, 148, 148)";
            authorDiv.style.fontStyle = "italic";
            authorDiv.style.width = "100%";
            if (tr.author_id != null && tr.author_id !== "") {
              authorDiv.setAttribute("data-dr-author-id", String(tr.author_id));
            }
            authorDiv.textContent = getCachedAuthorName(tr.author_id, tr.author);
            hstack.appendChild(authorDiv);

            vstack.appendChild(hstack);
            trBox.appendChild(vstack);
            rightInner.appendChild(trBox);
          }
        }
        rightCol.appendChild(rightInner);

        const hr = document.createElement("hr");
        hr.style.padding = "0px";
        hr.style.margin = "0px";

        row.appendChild(iconCol);
        row.appendChild(midCol);
        row.appendChild(rightCol);
        row.appendChild(hr);

        row.addEventListener("click", () => {
          selectFilteredString(s, listEl);
        });
        listEl.appendChild(row);
      }

      if (autoSelectFirst && activeFilteredString) {
        selectFilteredString(activeFilteredString, listEl);
      }

      scheduleMissingAuthorFetches(slice);
    }

    renderSectionPagination(dtUl, total, totalPages);
    updateFilterNavInWidget();
  }

  function computeDtPageSquareStyle(pageNum, pageSize, isActive) {
    const start = (pageNum - 1) * pageSize;
    const slice = filteredStrings.slice(start, start + pageSize);
    const stats = slice.reduce(
      (acc, item) => {
        const s = item && item.s ? item.s : {};
        const trs = Array.isArray(s.translations) ? s.translations : [];
        return {
          str_am: acc.str_am + 1,
          tr_am: acc.tr_am + (trs.length > 0 ? 1 : 0),
          ap_am: acc.ap_am + (trs.find((tr) => tr && tr.status == 1) ? 1 : 0),
          init_am: acc.init_am + (!trs.find((tr) => tr && tr.status != -1) ? 1 : 0),
          unread_am: acc.unread_am + (s.read === false || s.unread_am > 0 ? 1 : 0),
        };
      },
      { str_am: 0, tr_am: 0, ap_am: 0, init_am: 0, unread_am: 0 }
    );

    const noGradient = localStorage.getItem("noPageGradient") === "true";
    const denom = Math.max(1, stats.str_am);
    let background;
    if (noGradient) {
      background =
        stats.tr_am < stats.str_am
          ? "rgb(255, 109, 109)"
          : stats.init_am > 0
            ? "rgb(255, 245, 135)"
            : stats.ap_am < stats.str_am
              ? "rgb(83, 214, 69)"
              : "rgb(0, 100, 5)";
    } else {
      const p1 = 100 - (stats.tr_am / denom) * 100;
      const p2 = (stats.init_am / denom) * 100;
      const p3 = ((stats.tr_am - stats.ap_am) / Math.max(1, stats.tr_am)) * 100;
      background = `linear-gradient(rgb(255, 109, 109) 0% ${p1}%, rgb(255, 245, 135) ${p1}% ${p2}%, rgb(83, 214, 69) ${p2}% ${p3}%, rgb(0, 100, 5) ${p3}% 100%)`;
    }

    const padCh = Math.max(0.5, (4 - String(pageNum).length) / 2);
    return {
      background,
      color: "rgb(0, 0, 0)",
      opacity: isActive ? "1" : "0.35",
      paddingLeft: `${padCh}ch`,
      paddingRight: `${padCh}ch`,
      borderColor: stats.unread_am > 0 ? "orange" : "",
    };
  }

  function renderSectionPagination(dtUl, total, totalPages) {
    const slot = dtUl && dtUl.parentElement;
    if (!slot) return;

    let wrap = document.getElementById("dr-section-pagination");
    if (!wrap || wrap.parentElement !== slot) {
      if (wrap) wrap.remove();
      wrap = document.createElement("div");
      wrap.id = "dr-section-pagination";
      slot.appendChild(wrap);
    }
    wrap.innerHTML = "";

    if (totalPages <= 1) return;

    const pageSize = getPageSize();
    const ul = document.createElement("ul");
    ul.className = "pagination";
    ul.style.margin = "0px";

    function addNavItem(symbol, srLabel, onClick) {
      const li = document.createElement("li");
      li.className = "page-item";
      const el = document.createElement("a");
      el.className = "page-link";
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", "0");
      el.href = "#";
      el.addEventListener("click", (e) => {
        e.preventDefault();
        onClick();
      });
      const aria = document.createElement("span");
      aria.setAttribute("aria-hidden", "true");
      aria.textContent = symbol;
      const sr = document.createElement("span");
      sr.className = "visually-hidden";
      sr.textContent = srLabel;
      el.appendChild(aria);
      el.appendChild(sr);
      li.appendChild(el);
      ul.appendChild(li);
    }

    function addNumberItem(p) {
      const isActive = p === filteredPage;
      const li = document.createElement("li");
      li.className = "page-item" + (isActive ? " active" : "");
      const el = document.createElement(isActive ? "span" : "a");
      el.className = "page-link";
      const st = computeDtPageSquareStyle(p, pageSize, isActive);
      el.style.background = st.background;
      el.style.color = st.color;
      el.style.opacity = st.opacity;
      el.style.paddingLeft = st.paddingLeft;
      el.style.paddingRight = st.paddingRight;
      if (st.borderColor) {
        el.style.borderColor = st.borderColor;
      }
      const b = document.createElement("b");
      b.textContent = String(p);
      el.appendChild(b);
      if (!isActive) {
        el.setAttribute("role", "button");
        el.setAttribute("tabindex", "0");
        el.href = "#";
        el.addEventListener("click", (e) => {
          e.preventDefault();
          filteredPage = p;
          filteredPageWindow = p;
          renderSectionFilterUI(false);
          const listEl = document.getElementById("dr-section-filter-list");
          if (listEl && listEl.parentElement) listEl.parentElement.scrollTop = 0;
        });
      }
      li.appendChild(el);
      ul.appendChild(li);
    }

    // Exact DT sliding window (y = 11): 1, ‹, window, ›, totalPages
    const DT_WINDOW_THRESHOLD = 11;
    if (totalPages > DT_WINDOW_THRESHOLD) {
      filteredPageWindow = Math.max(1, Math.min(totalPages, filteredPageWindow || filteredPage));
      addNumberItem(1);
      let start = Math.max(2, filteredPageWindow - 3);
      let end = Math.min(totalPages - 1, filteredPageWindow + 3);
      if (end - start < 7) {
        if (start - 1 < totalPages - end) {
          end = start + 7;
        } else {
          start = end - 7;
        }
      }
      start = Math.max(2, start);
      end = Math.min(totalPages - 1, end);

      addNavItem("‹", "Previous", () => {
        filteredPageWindow = Math.max(1, filteredPageWindow - 6);
        renderSectionPagination(dtUl, total, totalPages);
      });
      for (let p = start; p <= end; p++) {
        addNumberItem(p);
      }
      addNavItem("›", "Next", () => {
        filteredPageWindow = Math.min(totalPages, filteredPageWindow + 6);
        renderSectionPagination(dtUl, total, totalPages);
      });
      addNumberItem(totalPages);
    } else {
      for (let p = 1; p <= totalPages; p++) {
        addNumberItem(p);
      }
    }

    wrap.appendChild(ul);
  }

  async function applySectionFilter(resetPage) {
    if (!enData || !fontsData || !isCurrentProjectAllowed()) return;

    syncFilterButtonState();

    if (!isFilterActive()) {
      filterFallbackMode = false;
      filteredStrings = [];
      activeFilteredString = null;
      restoreDtListAndPagination();
      checkAllRowsOnPage();
      updateFilterNavInWidget();
      return;
    }

    if (resetPage) {
      filteredPage = 1;
      filteredPageWindow = 1;
    }
    const seq = ++sectionFilterSeq;

    // Show loading banner if not yet cached
    if (!sectionStringsCache) {
      renderSectionFilterUI(true);
    }

    await ensureCoreFontsForFilter();
    const strings = await loadSectionStrings();
    if (seq !== sectionFilterSeq || !isFilterActive()) return;

    if (!strings) {
      // Graceful fallback to current-page DOM filtering
      filterFallbackMode = true;
      restoreDtListAndPagination();
      checkAllRowsOnPage();
      updateFilterNavInWidget();
      return;
    }

    filterFallbackMode = false;
    const nextFiltered = [];
    for (const s of strings) {
      const key = s && s.key ? s.key : "";
      const translations = s && Array.isArray(s.translations) ? s.translations : [];
      const sampleText = translations.length > 0 && translations[0].text ? translations[0].text : "";
      const ctxKey = resolveCtxKeyForKey(key, sampleText);

      if (filterTypeEnabled && ctxKey !== filterCtxType) continue;

      const trChecks = new Map();
      let anyOverflow = false;
      if (translations.length > 0) {
        for (const tr of translations) {
          const res = checkOverflowForText(key, tr.text || "");
          trChecks.set(tr, res);
          if (res.overflow) anyOverflow = true;
        }
      }

      if (filterOverflowOnly && !anyOverflow) continue;
      nextFiltered.push({ s, trChecks });
    }

    filteredStrings = nextFiltered;
    renderSectionFilterUI(false);
  }

  /* ── DT Filter dropdown injection (SteamHappy yellow) ──────── */

  function findFilterDropdown() {
    const path = document.querySelector('div.dropdown button svg path[d^="M487.976 0H24.028"]');
    return path ? path.closest("div.dropdown") : null;
  }

  function syncFilterButtonState() {
    const dd = findFilterDropdown();
    if (!dd) return;
    const btn = dd.querySelector("button");
    const active = isFilterActive();
    let clearEl = dd.parentElement
      ? dd.parentElement.querySelector("[data-dr-filter-clear]")
      : document.querySelector("[data-dr-filter-clear]");

    if (active) {
      if (btn && !btn.classList.contains("btn-primary")) {
        btn.classList.remove("btn-outline-primary");
        btn.classList.add("btn-primary");
        btn.setAttribute("data-dr-filter-btn-active", "1");
      }
      if (!clearEl && dd.parentElement) {
        clearEl = document.createElement("abbr");
        clearEl.setAttribute("data-dr-filter-clear", "1");
        clearEl.title = "Сбросить фильтры";
        clearEl.className = "dr-filter-clear-abbr";
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "btn-close";
        closeBtn.setAttribute("aria-label", "Close");
        closeBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          filterOverflowOnly = false;
          filterTypeEnabled = false;
          filterCtxType = "dw";
          syncFilterDropdown();
          syncFilterButtonState();
          applySectionFilter(true);
        });
        clearEl.appendChild(closeBtn);
        dd.insertAdjacentElement("afterend", clearEl);
      }
    } else {
      if (btn && btn.hasAttribute("data-dr-filter-btn-active")) {
        btn.classList.remove("btn-primary");
        btn.classList.add("btn-outline-primary");
        btn.removeAttribute("data-dr-filter-btn-active");
      }
      if (clearEl) clearEl.remove();
    }
  }

  function syncFilterDropdown() {
    if (!isCurrentProjectAllowed()) return;
    syncFilterButtonState();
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
            filterTypeEnabled = false;
            filterCtxType = "dw";
            syncFilterDropdown();
            applySectionFilter(true);
          });
        }
      }
    }

    let panel = menu.querySelector("[data-dr-filter-panel]");
    if (!panel) {
      panel = document.createElement("div");
      panel.setAttribute("data-dr-filter-panel", "1");
      panel.className = "dr-filter-panel";

      // Row 1 — Вылезает (NO count, exact DT "Только текущие переводы" markup + SteamHappy yellow)
      const ovGroup = document.createElement("div");
      ovGroup.className = "input-group dr-filter-row-yellow";
      ovGroup.style.marginBottom = "5px";

      const ovCheckWrap = document.createElement("div");
      ovCheckWrap.className = "input-group-text dr-filter-yellow-addon";
      const ovCheck = document.createElement("input");
      ovCheck.type = "checkbox";
      ovCheck.className = "form-check-input mt-0";
      ovCheck.id = "dr-filter-overflow-cb";
      ovCheck.addEventListener("change", () => {
        filterOverflowOnly = ovCheck.checked;
        applySectionFilter(true);
      });
      ovCheckWrap.appendChild(ovCheck);

      const ovLabel = document.createElement("small");
      ovLabel.className = "form-text dr-filter-yellow-label";
      ovLabel.style.margin = "5px";
      ovLabel.textContent = "Вылезает";
      ovLabel.addEventListener("click", () => {
        ovCheck.checked = !ovCheck.checked;
        filterOverflowOnly = ovCheck.checked;
        applySectionFilter(true);
      });

      ovGroup.appendChild(ovCheckWrap);
      ovGroup.appendChild(ovLabel);

      // Row 2 — Тип строки (checkbox on left, NO "Все" option, default "dw")
      const ctxGroup = document.createElement("div");
      ctxGroup.className = "input-group dr-filter-row-yellow";
      ctxGroup.style.marginBottom = "5px";

      const ctxCheckWrap = document.createElement("div");
      ctxCheckWrap.className = "input-group-text dr-filter-yellow-addon";
      const ctxCheck = document.createElement("input");
      ctxCheck.type = "checkbox";
      ctxCheck.className = "form-check-input mt-0";
      ctxCheck.id = "dr-filter-type-cb";
      ctxCheck.addEventListener("change", () => {
        filterTypeEnabled = ctxCheck.checked;
        applySectionFilter(true);
      });
      ctxCheckWrap.appendChild(ctxCheck);

      const ctxSelect = document.createElement("select");
      ctxSelect.className = "form-select dr-filter-yellow-select";
      ctxSelect.setAttribute("data-dr-filter-ctx", "1");
      for (const c of CTX_ORDER) {
        const opt = document.createElement("option");
        opt.value = c;
        opt.textContent = CTX_LABELS[c];
        ctxSelect.appendChild(opt);
      }
      ctxSelect.value = filterCtxType;
      ctxSelect.addEventListener("change", () => {
        filterCtxType = ctxSelect.value;
        if (filterTypeEnabled) {
          applySectionFilter(true);
        }
      });

      ctxGroup.appendChild(ctxCheckWrap);
      ctxGroup.appendChild(ctxSelect);

      panel.appendChild(ovGroup);
      panel.appendChild(ctxGroup);

      if (actionBar && actionBar.parentNode === menu) {
        menu.insertBefore(panel, actionBar);
      } else {
        menu.appendChild(panel);
      }
    }

    const ovCheckEl = panel.querySelector("#dr-filter-overflow-cb");
    if (ovCheckEl && ovCheckEl.checked !== filterOverflowOnly) {
      ovCheckEl.checked = filterOverflowOnly;
    }
    const ctxCheckEl = panel.querySelector("#dr-filter-type-cb");
    if (ctxCheckEl && ctxCheckEl.checked !== filterTypeEnabled) {
      ctxCheckEl.checked = filterTypeEnabled;
    }
    const ctxSelectEl = panel.querySelector("[data-dr-filter-ctx]");
    if (ctxSelectEl && ctxSelectEl.value !== filterCtxType) {
      ctxSelectEl.value = filterCtxType;
    }
  }

  function checkAllRowsOnPage() {
    if (!enData || !fontsData || !isCurrentProjectAllowed()) return;

    // When section-wide filter is active and NOT in fallback mode, keep DT rows hidden & badges only on our list
    if (isSectionFilterActive()) {
      const listEl = document.getElementById("dr-section-filter-list");
      const pgEl = document.getElementById("dr-section-pagination");
      if (!listEl || !pgEl) {
        renderSectionFilterUI(!!sectionLoadingPromise && !sectionStringsCache);
      } else {
        hideDtOriginalRowsAndPagination(listEl.parentElement);
      }
      syncFilterDropdown();
      return;
    }

    const rows = document.querySelectorAll('div[id^="str"]');
    for (const row of rows) {
      const keyEl = row.querySelector('div[style*="font-style: italic"]:not(.cutoff)');
      const rowKey = keyEl && keyEl.textContent ? keyEl.textContent.trim() : "";
      if (!rowKey) {
        const hide = filterOverflowOnly || filterTypeEnabled;
        toggleClassIfChanged(row, "dr-row-hidden", hide);
        continue;
      }

      const cols = row.querySelectorAll(":scope > .col");
      const transCol = cols[cols.length - 1];
      if (!transCol) {
        const rowCtx = resolveCtxKeyForKey(rowKey, "");
        const hide = filterOverflowOnly || (filterTypeEnabled && rowCtx !== filterCtxType);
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
      const hideByOverflow = filterOverflowOnly && !rowHasOverflow;
      const hideByCtx = filterTypeEnabled && rowCtx !== filterCtxType;
      toggleClassIfChanged(row, "dr-row-hidden", hideByOverflow || hideByCtx);
    }

    syncFilterDropdown();
  }

  /* ── Yellow Settings Button + Full In-Page Settings View ───── */

  function findDtSettingsButton() {
    const header = findHeaderBar();
    const scope = header || document;
    const paths = scope.querySelectorAll('button svg path[d^="M487.4 315.7"]');
    for (const p of paths) {
      const btn = p.closest("button");
      if (btn && !btn.hasAttribute("data-dr-settings-btn")) return btn;
    }
    return null;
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

  function isDtNativeSettingsOpen() {
    const dtBtn = findDtSettingsButton();
    if (dtBtn && dtBtn.classList.contains("active")) return true;
    const header = findHeaderBar();
    const root = findMainAppRoot();
    if (!header || !root) return false;
    const hasEditorRow =
      !!root.querySelector('div[style*="height: 80%"]') ||
      !!findDtPagination();
    if (hasEditorRow) return false;
    let passedHeader = false;
    for (const child of Array.from(root.children)) {
      if (child === header) {
        passedHeader = true;
        continue;
      }
      if (!passedHeader) continue;
      if (child.id === "dr-settings-page") continue;
      if (child.querySelector && child.querySelector("form")) return true;
    }
    return false;
  }

  function applySettingsHeaderTitle() {
    const header = findHeaderBar();
    if (!header) return;
    if (syntheticHeaderH3 && syntheticHeaderH3.isConnected) return;

    let targetH3 = null;
    for (const h of header.querySelectorAll("h3")) {
      if (!h.hasAttribute("data-dr-settings-heading")) {
        targetH3 = h;
        break;
      }
    }
    if (!targetH3) return;

    savedHeaderH3 = targetH3;
    toggleClassIfChanged(targetH3, "dr-dt-hidden-for-settings", true);

    const h3 = document.createElement("h3");
    h3.className = "pt-1";
    h3.setAttribute("data-dr-settings-heading", "1");
    h3.textContent = "Настройки предпросмотра";
    if (targetH3.parentNode) {
      targetH3.parentNode.insertBefore(h3, targetH3);
    }
    syntheticHeaderH3 = h3;
  }

  function restoreSettingsHeaderTitle() {
    if (syntheticHeaderH3 && syntheticHeaderH3.isConnected) {
      syntheticHeaderH3.remove();
    }
    syntheticHeaderH3 = null;
    if (savedHeaderH3) {
      savedHeaderH3.classList.remove("dr-dt-hidden-for-settings");
      savedHeaderH3 = null;
    }
    for (const el of document.querySelectorAll("[data-dr-settings-heading]")) {
      el.remove();
    }
  }

  function syncSettingsButton() {
    if (!isCurrentProjectAllowed()) return;
    const dtBtn = findDtSettingsButton();
    if (!dtBtn) return;

    if (dtBtn.dataset.drCloseHooked !== "1") {
      dtBtn.dataset.drCloseHooked = "1";
      dtBtn.addEventListener("click", () => {
        if (ignoringDtCogClick) return;
        if (settingsPageOpen) closeSettingsPage();
      });
    }

    const spanWrap = dtBtn.parentElement;
    const container = spanWrap && spanWrap.parentElement;
    if (!container) return;

    let btn = container.querySelector("button[data-dr-settings-btn]");
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-dr-settings-btn", "1");
      btn.className = "btn dr-dt-settings-btn";
      btn.title = "Настройки предпросмотра";
      btn.appendChild(createCogSvg());
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (settingsPageOpen) {
          closeSettingsPage();
        } else if (isDtNativeSettingsOpen()) {
          const currentDtBtn = findDtSettingsButton();
          if (currentDtBtn) {
            ignoringDtCogClick = true;
            currentDtBtn.click();
            setTimeout(() => {
              ignoringDtCogClick = false;
              openSettingsPage();
            }, 0);
          } else {
            openSettingsPage();
          }
        } else {
          openSettingsPage();
        }
      });
      container.insertBefore(btn, spanWrap);
    }
    toggleClassIfChanged(btn, "dr-dt-settings-btn-active", settingsPageOpen);
    syncUpdateBadge(btn);
  }

  function getCurrentVersion() {
    try {
      const v = ext.runtime && ext.runtime.getManifest && ext.runtime.getManifest().version;
      return String(v || "1");
    } catch (_) {
      return "1";
    }
  }

  function getUpdateDownloadUrl() {
    if (globalThis.__DR_PREVIEW_EXT__) {
      return UPDATE_DOWNLOAD_BASE + "dt-preview.user.js";
    }
    if (typeof navigator !== "undefined" && String(navigator.userAgent || "").includes("Firefox")) {
      return UPDATE_DOWNLOAD_BASE + "dt-preview-firefox.zip";
    }
    return UPDATE_DOWNLOAD_BASE + "dt-preview-chrome.zip";
  }

  function isUpdateAvailable(remoteVer) {
    const curVer = parseInt(getCurrentVersion(), 10) || 0;
    const remVer = parseInt(String(remoteVer || "0"), 10) || 0;
    return remVer > curVer;
  }

  function syncUpdateBadge(btn) {
    if (!btn) return;
    const hasUpdate = isUpdateAvailable(latestRemoteVersion);
    toggleClassIfChanged(btn, "dr-dt-settings-btn-update", hasUpdate);
    setTitleIfChanged(
      btn,
      hasUpdate
        ? `Настройки предпросмотра (доступна версия ${latestRemoteVersion})`
        : "Настройки предпросмотра"
    );
  }

  function updateSettingsPageUpdateUI() {
    if (!settingsPageRefs || !settingsPageRefs.updateStatus || !settingsPageRefs.updateDownloadLink) return;
    const curStr = getCurrentVersion();
    if (isUpdateAvailable(latestRemoteVersion)) {
      setSettingsStatus(settingsPageRefs.updateStatus, `Доступна версия ${latestRemoteVersion}`, "ok");
      settingsPageRefs.updateDownloadLink.href = getUpdateDownloadUrl();
      settingsPageRefs.updateDownloadLink.classList.remove("dr-hidden");
    } else if (latestRemoteVersion > 0) {
      setSettingsStatus(settingsPageRefs.updateStatus, `Установлена последняя версия (${curStr})`, "ok");
      settingsPageRefs.updateDownloadLink.classList.add("dr-hidden");
    }
  }

  function fetchLatestReleaseVersion() {
    if (updateCheckInFlight) return updateCheckInFlight;
    updateCheckInFlight = (async () => {
      const resp = await fetch(UPDATE_API_URL, {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store",
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const body = String((data && data.body) || "");
      const m = body.match(/Версия:\s*(\d+)/);
      if (!m) throw new Error("Не удалось найти номер версии в описании релиза");
      const remoteVer = parseInt(m[1], 10);
      if (!Number.isFinite(remoteVer) || remoteVer <= 0) {
        throw new Error("Некорректный номер версии");
      }
      lastUpdateCheck = Date.now();
      latestRemoteVersion = remoteVer;
      try {
        await ext.storage.local.set({
          _lastUpdateCheck: lastUpdateCheck,
          _latestRemoteVersion: latestRemoteVersion,
        });
      } catch (err) {
        console.warn("[DRPreview] save update check error:", err);
      }
      const btn = document.querySelector("button[data-dr-settings-btn]");
      syncUpdateBadge(btn);
      return remoteVer;
    })().finally(() => {
      updateCheckInFlight = null;
    });
    return updateCheckInFlight;
  }

  function maybeCheckUpdatesQuietly() {
    if (Date.now() - lastUpdateCheck < UPDATE_CHECK_INTERVAL_MS) return;
    fetchLatestReleaseVersion()
      .then(() => updateSettingsPageUpdateUI())
      .catch(() => {
        // Silent background check failure
      });
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("Ошибка чтения файла"));
      reader.readAsDataURL(file);
    });
  }

  function setSettingsStatus(el, text, kind) {
    if (!el) return;
    el.textContent = text;
    el.classList.remove("ok", "error");
    if (kind === "ok") el.classList.add("ok");
    if (kind === "error") el.classList.add("error");
  }

  function updateSettingsPageOverrideCount() {
    if (settingsPageRefs && settingsPageRefs.overrideCount) {
      const n = Object.keys(keyOverrides || {}).length;
      settingsPageRefs.overrideCount.textContent = `Сохранено настроек строк: ${n}`;
    }
  }

  function renderSettingsCustomFontsList(listEl) {
    if (!listEl) return;
    listEl.innerHTML = "";
    if (!settings.customFonts.length) {
      const empty = document.createElement("div");
      empty.className = "dr-sp-empty";
      empty.textContent = "Свои шрифты не загружены";
      listEl.appendChild(empty);
      return;
    }
    for (const f of settings.customFonts) {
      const row = document.createElement("div");
      row.className = "dr-sp-font-row";
      const name = document.createElement("span");
      name.className = "dr-sp-font-name";
      name.textContent = f.name;
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-outline-danger";
      delBtn.textContent = "Удалить";
      delBtn.addEventListener("click", () => removeCustomFont(f.id));
      row.appendChild(name);
      row.appendChild(delBtn);
      listEl.appendChild(row);
    }
  }

  async function removeCustomFont(id) {
    const cached = loadedCustomFaces.get(id);
    if (cached) {
      document.fonts.delete(cached.face);
      loadedCustomFaces.delete(id);
    }

    const ref = `custom:${id}`;
    const nextFonts = settings.customFonts.filter((f) => f.id !== id);
    const nextDefault = "auto";
    const nextMode = "ttf";

    const nextOverrides = { ...keyOverrides };
    let overridesChanged = false;
    for (const [k, v] of Object.entries(nextOverrides)) {
      if (v && (v.font === ref || (v.font === "custom" && nextFonts.length === 0))) {
        const entry = { ...v };
        delete entry.font;
        if (Object.keys(entry).length > 0) nextOverrides[k] = entry;
        else delete nextOverrides[k];
        overridesChanged = true;
      }
    }

    if (fontOverride === ref || (fontOverride === "custom" && nextFonts.length === 0)) {
      fontOverride = "auto";
    }

    settings.customFonts = nextFonts;
    settings.defaultFont = nextDefault;
    settings.fontMode = nextMode;
    keyOverrides = nextOverrides;
    measureCtxCache.clear();
    checkCache.clear();

    const toSave = {
      customFonts: nextFonts,
      defaultFont: nextDefault,
      fontMode: nextMode,
    };
    if (overridesChanged) toSave.keyOverrides = nextOverrides;

    try {
      await ext.storage.local.set(toSave);
    } catch (err) {
      console.warn("[DRPreview] removeCustomFont storage error:", err);
    }

    syncSettingsPageFields();
    if (settingsPageRefs && settingsPageRefs.fontStatus) {
      setSettingsStatus(settingsPageRefs.fontStatus, "Шрифт удалён", "");
    }
    if (isFilterActive()) applySectionFilter(false);
    debouncedRender(60);
  }

  function syncSettingsPageFields() {
    if (!settingsPageRefs) return;
    renderSettingsCustomFontsList(settingsPageRefs.fontsList);
    settingsPageRefs.wrapMode.value = settings.wrapMode || "px";
    settingsPageRefs.letterSpacing.value = settings.letterSpacing || 0;
    updateSettingsPageOverrideCount();
  }

  function hideDtSiblingsForSettings() {
    const header = findHeaderBar();
    const root = findMainAppRoot();
    if (!root || !header) return;
    let passedHeader = false;
    for (const child of Array.from(root.children)) {
      if (child === header) {
        passedHeader = true;
        continue;
      }
      if (!passedHeader) continue;
      if (child.id === "dr-settings-page") continue;
      toggleClassIfChanged(child, "dr-dt-hidden-for-settings", true);
    }
  }

  function restoreDtSiblingsAfterSettings() {
    for (const el of document.querySelectorAll(".dr-dt-hidden-for-settings")) {
      el.classList.remove("dr-dt-hidden-for-settings");
    }
  }

  function closeSettingsPage() {
    settingsPageOpen = false;
    if (settingsPageEl && settingsPageEl.isConnected) {
      settingsPageEl.remove();
    }
    settingsPageEl = null;
    settingsPageRefs = null;
    restoreSettingsHeaderTitle();
    restoreDtSiblingsAfterSettings();
    syncSettingsButton();
  }

  function buildSettingsPage() {
    const page = document.createElement("div");
    page.id = "dr-settings-page";
    page.setAttribute("data-dr-settings-page", "1");

    const form = document.createElement("form");
    form.addEventListener("submit", (e) => e.preventDefault());

    // Row 1: Свои шрифты
    const customGroup = document.createElement("div");
    customGroup.className = "row mb-4";
    const customLbl = document.createElement("div");
    customLbl.className = "form-label col-form-label col-sm-5";
    customLbl.textContent = "Свои шрифты (.ttf / .otf / .woff / .woff2)";
    const customCol = document.createElement("div");
    customCol.className = "col-sm-7";

    const fontFile = document.createElement("input");
    fontFile.type = "file";
    fontFile.accept = ".ttf,.otf,.woff,.woff2";
    fontFile.className = "form-control";

    const fontsList = document.createElement("div");
    fontsList.className = "dr-sp-font-list";

    const fontStatus = document.createElement("div");
    fontStatus.className = "dr-sp-status";

    fontFile.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 3 * 1024 * 1024) {
        setSettingsStatus(fontStatus, "⚠ Файл слишком большой (макс. 3 МБ)", "error");
        fontFile.value = "";
        return;
      }

      const id = Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
      const family = "DRCustom_" + id;
      let validatedFace;
      try {
        const buf = await file.arrayBuffer();
        validatedFace = new FontFace(family, buf);
        await validatedFace.load();
      } catch (err) {
        console.warn("[DRPreview] invalid custom font:", err);
        setSettingsStatus(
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
        setSettingsStatus(fontStatus, "⚠ Ошибка чтения файла шрифта", "error");
        fontFile.value = "";
        return;
      }

      const nextFonts = [...settings.customFonts, { id, name: file.name, dataUrl }];
      try {
        await ext.storage.local.set({ customFonts: nextFonts });
      } catch (err) {
        console.warn("[DRPreview] storage quota error:", err);
        setSettingsStatus(
          fontStatus,
          "⚠ Не удалось сохранить шрифт (превышен лимит хранилища)",
          "error"
        );
        fontFile.value = "";
        return;
      }

      document.fonts.add(validatedFace);
      loadedCustomFaces.set(id, { face: validatedFace, family, dataUrl });
      settings.customFonts = nextFonts;
      fontFile.value = "";
      syncSettingsPageFields();
      setSettingsStatus(fontStatus, `Добавлен шрифт: ${file.name}`, "ok");
      debouncedRender(60);
    });

    customCol.appendChild(fontFile);
    customCol.appendChild(fontsList);
    customCol.appendChild(fontStatus);
    customGroup.appendChild(customLbl);
    customGroup.appendChild(customCol);
    form.appendChild(customGroup);

    // Row 3: Режим переноса
    const wrapGroup = document.createElement("div");
    wrapGroup.className = "row mb-3";
    const wrapLbl = document.createElement("label");
    wrapLbl.className = "form-label col-form-label col-sm-5";
    wrapLbl.textContent = "Режим переноса";
    const wrapCol = document.createElement("div");
    wrapCol.className = "col-sm-7";
    const wrapMode = document.createElement("select");
    wrapMode.className = "form-select";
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
      if (isFilterActive()) applySectionFilter(false);
      debouncedRender(60);
    });
    wrapCol.appendChild(wrapMode);
    wrapGroup.appendChild(wrapLbl);
    wrapGroup.appendChild(wrapCol);
    form.appendChild(wrapGroup);

    // Row 4: Межбуквенный интервал
    const lsGroup = document.createElement("div");
    lsGroup.className = "row mb-4";
    const lsLbl = document.createElement("label");
    lsLbl.className = "form-label col-form-label col-sm-5";
    lsLbl.textContent = "Межбуквенный интервал (-4..8)";
    const lsCol = document.createElement("div");
    lsCol.className = "col-sm-4";
    const letterSpacing = document.createElement("input");
    letterSpacing.type = "number";
    letterSpacing.className = "form-control";
    letterSpacing.min = "-4";
    letterSpacing.max = "8";
    letterSpacing.step = "1";
    letterSpacing.addEventListener("input", async () => {
      const n = Number(letterSpacing.value);
      settings.letterSpacing = Number.isFinite(n) ? Math.max(-4, Math.min(8, n)) : 0;
      checkCache.clear();
      await ext.storage.local.set({ letterSpacing: settings.letterSpacing });
      if (isFilterActive()) applySectionFilter(false);
      debouncedRender(60);
    });
    lsCol.appendChild(letterSpacing);
    lsGroup.appendChild(lsLbl);
    lsGroup.appendChild(lsCol);
    form.appendChild(lsGroup);

    // Row 5: Экспорт / Импорт типов строк и выбора шрифтов (JSON)
    const ioGroup = document.createElement("div");
    ioGroup.className = "row mb-3";
    const ioLbl = document.createElement("div");
    ioLbl.className = "form-label col-form-label col-sm-5";
    ioLbl.textContent = "Типы строк и шрифты (JSON)";
    const ioCol = document.createElement("div");
    ioCol.className = "col-sm-7";

    const overrideCount = document.createElement("div");
    overrideCount.className = "dr-sp-status";
    overrideCount.style.marginTop = "0";
    overrideCount.style.marginBottom = "8px";

    const btnRow = document.createElement("div");
    btnRow.className = "dr-sp-btn-row";

    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "btn dr-sp-btn-yellow";
    exportBtn.textContent = "Экспортировать JSON";
    exportBtn.addEventListener("click", () => {
      const payload = {
        version: 1,
        settings: {
          fontMode: settings.fontMode,
          defaultFont: getDefaultFontValue(),
          wrapMode: settings.wrapMode,
          letterSpacing: settings.letterSpacing,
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
      setSettingsStatus(ioStatus, "Экспортировано в deltarune-preview-overrides.json", "ok");
    });

    const importLabel = document.createElement("label");
    importLabel.className = "btn btn-outline-secondary";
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
            if (v !== undefined && k !== "showEnRef" && k !== "fontMode" && k !== "defaultFont") {
              settings[k] = v;
              toSave[k] = v;
            }
          }
          settings.fontMode = "ttf";
          settings.defaultFont = "auto";
          toSave.fontMode = "ttf";
          toSave.defaultFont = "auto";
        }
        await ext.storage.local.set(toSave);
        if (lastKey) loadOverridesIntoState(lastKey);
        measureCtxCache.clear();
        checkCache.clear();
        syncSettingsPageFields();
        setSettingsStatus(ioStatus, `Импортировано переопределений: ${importedCount}`, "ok");
        await ensureVectorFont();
        if (isFilterActive()) applySectionFilter(false);
        debouncedRender(60);
      } catch (err) {
        console.warn("[DRPreview] import error:", err);
        setSettingsStatus(ioStatus, `⚠ Ошибка импорта: ${err.message || err}`, "error");
      } finally {
        importInput.value = "";
      }
    });
    importLabel.appendChild(importInput);

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "btn btn-outline-danger";
    resetBtn.textContent = "Сбросить переопределения";
    resetBtn.addEventListener("click", async () => {
      if (!confirm("Сбросить все сохранённые типы строк, портреты и шрифты?")) return;
      keyOverrides = {};
      ctxOverride = "auto";
      faceOverride = "auto";
      fontOverride = "auto";
      checkCache.clear();
      await ext.storage.local.set({ keyOverrides: {} });
      syncSettingsPageFields();
      setSettingsStatus(ioStatus, "Все переопределения сброшены", "ok");
      if (isFilterActive()) applySectionFilter(false);
      debouncedRender(60);
    });

    const ioStatus = document.createElement("div");
    ioStatus.className = "dr-sp-status";

    btnRow.appendChild(exportBtn);
    btnRow.appendChild(importLabel);
    btnRow.appendChild(resetBtn);
    ioCol.appendChild(overrideCount);
    ioCol.appendChild(btnRow);
    ioCol.appendChild(ioStatus);
    ioGroup.appendChild(ioLbl);
    ioGroup.appendChild(ioCol);
    form.appendChild(ioGroup);

    // Row 6: Обновления
    const updGroup = document.createElement("div");
    updGroup.className = "row mb-3";
    const updLbl = document.createElement("div");
    updLbl.className = "form-label col-form-label col-sm-5";
    updLbl.textContent = "Обновления";
    const updCol = document.createElement("div");
    updCol.className = "col-sm-7";

    const curVersionText = document.createElement("div");
    curVersionText.className = "dr-sp-status";
    curVersionText.style.marginTop = "0";
    curVersionText.style.marginBottom = "8px";
    curVersionText.textContent = `Текущая версия: ${getCurrentVersion()}`;

    const updBtnRow = document.createElement("div");
    updBtnRow.className = "dr-sp-btn-row";

    const checkUpdateBtn = document.createElement("button");
    checkUpdateBtn.type = "button";
    checkUpdateBtn.className = "btn btn-outline-secondary";
    checkUpdateBtn.textContent = "Проверить обновления";

    const updateDownloadLink = document.createElement("a");
    updateDownloadLink.className = "btn dr-sp-btn-yellow dr-hidden";
    updateDownloadLink.href = getUpdateDownloadUrl();
    updateDownloadLink.target = "_blank";
    updateDownloadLink.rel = "noopener noreferrer";
    updateDownloadLink.textContent = "Скачать обновление";

    const updateStatus = document.createElement("div");
    updateStatus.className = "dr-sp-status";

    checkUpdateBtn.addEventListener("click", async () => {
      checkUpdateBtn.disabled = true;
      updateDownloadLink.classList.add("dr-hidden");
      setSettingsStatus(updateStatus, "Проверка обновлений...", "");
      try {
        const remoteVer = await fetchLatestReleaseVersion();
        const curStr = getCurrentVersion();
        if (isUpdateAvailable(remoteVer)) {
          setSettingsStatus(updateStatus, `Доступна версия ${remoteVer}`, "ok");
          updateDownloadLink.href = getUpdateDownloadUrl();
          updateDownloadLink.classList.remove("dr-hidden");
        } else {
          setSettingsStatus(updateStatus, `Установлена последняя версия (${curStr})`, "ok");
        }
      } catch (err) {
        console.warn("[DRPreview] update check error:", err);
        setSettingsStatus(updateStatus, "Не удалось проверить обновления", "error");
      } finally {
        checkUpdateBtn.disabled = false;
      }
    });

    updBtnRow.appendChild(checkUpdateBtn);
    updBtnRow.appendChild(updateDownloadLink);
    updCol.appendChild(curVersionText);
    updCol.appendChild(updBtnRow);
    updCol.appendChild(updateStatus);
    updGroup.appendChild(updLbl);
    updGroup.appendChild(updCol);
    form.appendChild(updGroup);

    page.appendChild(form);

    settingsPageRefs = {
      fontsList,
      fontStatus,
      wrapMode,
      letterSpacing,
      overrideCount,
      updateStatus,
      updateDownloadLink,
    };

    updateSettingsPageUpdateUI();

    return page;
  }

  function openSettingsPage() {
    const header = findHeaderBar();
    const root = findMainAppRoot();
    if (!header || !root) return;

    settingsPageOpen = true;
    applySettingsHeaderTitle();
    hideDtSiblingsForSettings();

    if (settingsPageEl && settingsPageEl.isConnected) {
      settingsPageEl.remove();
    }
    settingsPageEl = buildSettingsPage();
    if (header.nextSibling) {
      root.insertBefore(settingsPageEl, header.nextSibling);
    } else {
      root.appendChild(settingsPageEl);
    }
    syncSettingsPageFields();
    syncSettingsButton();

    if (!settingsEscBound) {
      settingsEscBound = true;
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && settingsPageOpen) {
          closeSettingsPage();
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
      ...settings.customFonts.map((f) => [`custom:${f.id}`, `Свой: ${f.name}`]),
    ];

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
      if (isFilterActive()) applySectionFilter(false);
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
      if (isFilterActive()) applySectionFilter(false);
      render();
    });

    const fontSelect = document.createElement("select");
    fontSelect.className = "dr-select";
    fontSelect.title = "Шрифт";
    populateFontSelect(fontSelect, "fnt_main");
    fontSelect.addEventListener("change", async () => {
      fontOverride = fontSelect.value;
      await persistCurrentKeyOverride(lastKey);
      if (isFilterActive()) applySectionFilter(false);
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

    const filterNav = document.createElement("div");
    filterNav.className = "dr-filter-nav";
    filterNav.style.display = "none";

    const prevFilteredBtn = document.createElement("button");
    prevFilteredBtn.type = "button";
    prevFilteredBtn.className = "dr-btn dr-filter-nav-btn";
    prevFilteredBtn.textContent = "‹ Пред";
    prevFilteredBtn.title = "Предыдущая отфильтрованная строка";
    prevFilteredBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      stepFilteredString(-1);
    });

    const filterNavCounter = document.createElement("span");
    filterNavCounter.className = "dr-filter-nav-counter";

    const nextFilteredBtn = document.createElement("button");
    nextFilteredBtn.type = "button";
    nextFilteredBtn.className = "dr-btn dr-filter-nav-btn";
    nextFilteredBtn.textContent = "След ›";
    nextFilteredBtn.title = "Следующая отфильтрованная строка";
    nextFilteredBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      stepFilteredString(1);
    });

    filterNav.appendChild(prevFilteredBtn);
    filterNav.appendChild(filterNavCounter);
    filterNav.appendChild(nextFilteredBtn);
    root.appendChild(filterNav);

    return {
      root,
      badge,
      ctxSelect,
      faceSelect,
      fontSelect,
      collapseBtn,
      canvasWrap,
      canvas,
      filterNav,
      prevFilteredBtn,
      filterNavCounter,
      nextFilteredBtn,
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
    const validCustom = resolveCustomIdFromToken(fontOverride);
    const desiredFontVal =
      (fontOverride === "custom" || fontOverride.startsWith("custom:")) && !validCustom
        ? "auto"
        : fontOverride === "custom" && validCustom
          ? `custom:${validCustom}`
          : fontOverride;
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

    updateFilterNavInWidget();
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

  function cleanupAllExtensionUI() {
    clearTimeout(refreshStringTimer);
    filterOverflowOnly = false;
    filterTypeEnabled = false;
    filterCtxType = "dw";
    filteredStrings = [];
    filteredPage = 1;
    filteredPageWindow = 1;
    activeFilteredString = null;
    filterFallbackMode = false;
    sectionCacheKey = "";
    sectionStringsCache = null;
    mobileStringsRequestedKey = "";

    if (settingsPageOpen) {
      closeSettingsPage();
    } else {
      restoreSettingsHeaderTitle();
      restoreDtSiblingsAfterSettings();
    }
    restoreDtListAndPagination();
    removeExisting();

    for (const btn of document.querySelectorAll("[data-dr-filter-btn-active]")) {
      btn.classList.remove("btn-primary");
      btn.classList.add("btn-outline-primary");
      btn.removeAttribute("data-dr-filter-btn-active");
    }

    for (const el of document.querySelectorAll(
      "#dr-preview-root, #dr-settings-page, [data-dr-settings-btn], [data-dr-filter-panel], [data-dr-filter-clear], [data-dr-preview-btn], [data-dr-overflow-badge], #dr-section-filter-list, #dr-section-pagination, [data-dr-settings-heading]"
    )) {
      el.remove();
    }

    for (const el of document.querySelectorAll(".dr-dt-hidden-for-settings")) {
      el.classList.remove("dr-dt-hidden-for-settings");
    }
    for (const el of document.querySelectorAll(".dr-row-hidden")) {
      el.classList.remove("dr-row-hidden");
    }

    resetRowState();
  }

  function checkNavigation() {
    if (location.pathname !== lastPathname) {
      lastPathname = location.pathname;
      lastUrl = location.href;
      activeProjectAllowed = false;
      activeProjectIdChecked = "";
      cleanupAllExtensionUI();
    } else if (location.href !== lastUrl) {
      lastUrl = location.href;
    }
  }

  async function render() {
    if (!fontsData) fontsData = {};
    if (!enData) enData = {};
    if (!subsData) subsData = {};
    const seq = ++renderSeq;
    checkNavigation();

    const pid = parseProjectId();
    if (!pid) {
      activeProjectIdChecked = "";
      activeProjectAllowed = false;
      cleanupAllExtensionUI();
      return;
    }

    const allowed = await isDeltaruneProject(pid);
    if (seq !== renderSeq || parseProjectId() !== pid) return;
    activeProjectIdChecked = pid;
    activeProjectAllowed = allowed;
    if (!allowed) {
      cleanupAllExtensionUI();
      return;
    }

    syncSettingsButton();
    if (settingsPageOpen) {
      applySettingsHeaderTitle();
      hideDtSiblingsForSettings();
      return;
    }
    await ensureVectorFont();
    if (seq !== renderSeq || !isCurrentProjectAllowed()) return;
    checkAllRowsOnPage();

    const panel = findEditorPanel();
    if (!panel) return;
    attachListeners();
    const { col, ta } = panel;
    const addBtn = findAddButton(col);
    if (!addBtn) return;

    const activeRow = findActiveRow();
    const hasLeftRows = document.querySelectorAll('div[id^="str"]').length > 0;
    if (activeRow) {
      lastRowId = activeRow.id || "";
    } else if (hasLeftRows && !activeFilteredString && lastRowId && !document.getElementById(lastRowId)) {
      resetRowState();
      removeExisting();
      return;
    }

    let activeKey = findActiveKey() || (activeFilteredString && activeFilteredString.key) || "";
    if (!activeKey && !hasLeftRows) {
      activeKey = resolveMobileActiveKey(col, ta);
    }
    const key = activeKey || lastKey || "";
    if (!key && hasLeftRows) {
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
    const activeFilteredTr =
      activeFilteredString &&
      activeFilteredString.key === key &&
      Array.isArray(activeFilteredString.translations) &&
      activeFilteredString.translations.length > 0
        ? { text: activeFilteredString.translations[0].text || "", author: "" }
        : null;
    const activeTrans =
      getActiveRowTranslation() ||
      activeFilteredTr ||
      (preVariants.length > 0 ? preVariants[0] : null);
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
      const pathnameChanged = location.pathname !== lastPathname;
      if (pathnameChanged || isCurrentProjectAllowed()) {
        if (!pathnameChanged) {
          syncFilterDropdown();
          syncSettingsButton();
          if (settingsPageOpen) {
            applySettingsHeaderTitle();
            hideDtSiblingsForSettings();
            return;
          }
          if (isSectionFilterActive()) {
            const listEl = document.getElementById("dr-section-filter-list");
            const container = findListContainer();
            if (container && (!listEl || listEl.parentElement !== container)) {
              renderSectionFilterUI(!!sectionLoadingPromise && !sectionStringsCache);
            } else {
              hideDtOriginalRowsAndPagination();
            }
          }
        }
        debouncedRender(pathnameChanged ? 100 : 200);
      } else if (!parseProjectId() && document.querySelector(SELF_SELECTOR)) {
        cleanupAllExtensionUI();
      }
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
        const pathnameChanged = location.pathname !== lastPathname;
        if (!pathnameChanged && !isCurrentProjectAllowed()) return;
        if (isSectionFilterActive() && activeFilteredString) {
          const btn = e.target && e.target.closest ? e.target.closest("button") : null;
          if (btn && !isSelfNode(btn) && btn.closest(".col-md-4")) {
            const text = (btn.textContent || "").trim();
            const isAdd = text.includes("Добавить перевод") || btn.classList.contains("btn-outline-success");
            const isVote = !!btn.closest("div.border.rounded.container") && !btn.hasAttribute("data-dr-preview-btn");
            if (isAdd || isVote) {
              scheduleActiveStringRefresh(activeFilteredString);
            }
          }
        }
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
    if (changes.customFonts) {
      const nextFonts = normalizeCustomFonts(changes.customFonts.newValue);
      const nextIds = new Set(nextFonts.map((f) => f.id));
      for (const [id, entry] of loadedCustomFaces.entries()) {
        if (!nextIds.has(id)) {
          document.fonts.delete(entry.face);
          loadedCustomFaces.delete(id);
        }
      }
      settings.customFonts = nextFonts;
      changed = true;
    }
    if (changes.defaultFont) {
      settings.defaultFont = "auto";
      settings.fontMode = "ttf";
      changed = true;
    }
    if (changes.keyOverrides) {
      const nextOv = changes.keyOverrides.newValue;
      keyOverrides =
        nextOv && typeof nextOv === "object" && !Array.isArray(nextOv) ? nextOv : {};
      if (lastKey) loadOverridesIntoState(lastKey);
      updateSettingsPageOverrideCount();
      changed = true;
    }
    if (changed) {
      measureCtxCache.clear();
      checkCache.clear();
      syncSettingsPageFields();
      if (isCurrentProjectAllowed()) {
        ensureVectorFont().then(() => {
          if (!isCurrentProjectAllowed()) return;
          if (isFilterActive()) applySectionFilter(false);
          debouncedRender(100);
        });
      }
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
      setupObserver();
      debouncedRender(300);
      maybeCheckUpdatesQuietly();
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

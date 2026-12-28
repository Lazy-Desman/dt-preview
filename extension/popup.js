/* Popup script — multi-font settings + live mini preview + JSON export/import */
(function () {
  "use strict";

  const ext = globalThis.browser || globalThis.chrome;
  if (!ext) return;

  const engine = globalThis.DRPreviewEngine;
  if (!engine) return;

  const SAMPLE_TEXT = "* Привет, Крис! Как дела в Тёмном мире?";

  const FALLBACK_BUNDLED_TTF_FONTS = {
    fnt_mainbig: { file: "fnt_mainbig.ttf", pt: 24, px: 32 },
    fnt_main: { file: "fnt_main.ttf", pt: 12, px: 16 },
    fnt_dotumche: { file: "fnt_dotumche.ttf", pt: 12, px: 16 },
    fnt_8bit: { file: "fnt_8bit.ttf", pt: 12, px: 16 },
    fnt_comicsans: { file: "fnt_comicsans.ttf", pt: 10, px: 13 },
    fnt_legend: { file: "fnt_legend.ttf", pt: 12, px: 16 },
    fnt_main_mono: { file: "fnt_main_mono.ttf", pt: 12, px: 16 },
    fnt_mainbig_mono: { file: "fnt_mainbig_mono.ttf", pt: 24, px: 32 },
    fnt_small: { file: "fnt_small.ttf", pt: 6, px: 8 },
    fnt_tinynoelle: { file: "fnt_tinynoelle.ttf", pt: 7, px: 9 },
  };

  const els = {
    defaultFont: document.getElementById("default-font"),
    popupUploadHint: document.getElementById("popup-upload-hint"),
    openTabBtn: document.getElementById("open-tab-btn"),
    tabUploadBox: document.getElementById("tab-upload-box"),
    fontFile: document.getElementById("font-file"),
    customFontsList: document.getElementById("custom-fonts-list"),
    fontStatus: document.getElementById("font-status"),
    wrapMode: document.getElementById("wrap-mode"),
    letterSpacing: document.getElementById("letter-spacing"),
    overridesCount: document.getElementById("overrides-count"),
    exportJsonBtn: document.getElementById("export-json-btn"),
    importJsonFile: document.getElementById("import-json-file"),
    resetOverridesBtn: document.getElementById("reset-overrides-btn"),
    ioStatus: document.getElementById("io-status"),
    miniPreview: document.getElementById("mini-preview"),
  };

  const isTabMode =
    new URLSearchParams(location.search).get("tab") === "1" ||
    window.innerWidth > 420;
  document.body.classList.toggle("tab-mode", isTabMode);

  let settings = {
    fontMode: "ttf",
    defaultFont: "ttf",
    customFonts: [],
    ...engine.DEFAULT_SETTINGS,
  };
  let keyOverrides = {};
  let fontsData = null;
  let bitmapFonts = null;
  let operatorFontLoaded = false;
  const loadedBundledFonts = new Map();
  const loadedCustomFaces = new Map(); // id -> { face, family, dataUrl }

  function getBundledTtfFonts() {
    return engine.BUNDLED_TTF_FONTS || FALLBACK_BUNDLED_TTF_FONTS;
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
    const df = settings.defaultFont;
    if (df === "ttf" || df === "operator" || df === "bitmap") return df;
    if (typeof df === "string" && df.startsWith("custom:")) {
      const id = df.slice(7);
      if (settings.customFonts.some((f) => f.id === id)) return df;
    }
    if (settings.fontMode === "operator" || settings.fontMode === "bitmap") {
      return settings.fontMode;
    }
    return "ttf";
  }

  function fontModeFromDefaultFont(df) {
    if (df === "operator") return "operator";
    if (df === "bitmap") return "bitmap";
    if (typeof df === "string" && df.startsWith("custom:")) return "custom";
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

  function setStatus(el, text, kind) {
    if (!el) return;
    el.textContent = text;
    el.classList.remove("ok", "error");
    if (kind === "ok") el.classList.add("ok");
    if (kind === "error") el.classList.add("error");
  }

  function setFontStatus(text, kind) {
    setStatus(els.fontStatus, text, kind || "");
  }

  function updateOverridesCount() {
    if (!els.overridesCount) return;
    const n = Object.keys(keyOverrides || {}).length;
    els.overridesCount.textContent = `Сохранено настроек строк: ${n}`;
  }

  function populateDefaultFontSelect() {
    if (!els.defaultFont) return;
    els.defaultFont.innerHTML = "";
    const opts = [
      ["ttf", "Авто (шрифты DeltaruneRus)"],
      ["operator", "8-bit Operator Plus"],
      ...settings.customFonts.map((f) => [`custom:${f.id}`, `Свой: ${f.name}`]),
      ["bitmap", "Растровые шрифты LineChecker"],
    ];
    for (const [v, l] of opts) {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = l;
      els.defaultFont.appendChild(opt);
    }
    els.defaultFont.value = getDefaultFontValue();
  }

  function renderCustomFontsList() {
    if (!els.customFontsList) return;
    els.customFontsList.innerHTML = "";
    if (!settings.customFonts.length) {
      const empty = document.createElement("div");
      empty.className = "font-status";
      empty.textContent = "Свои шрифты не загружены";
      els.customFontsList.appendChild(empty);
      return;
    }
    for (const f of settings.customFonts) {
      const row = document.createElement("div");
      row.className = "custom-font-row";
      const name = document.createElement("span");
      name.className = "custom-font-name";
      name.textContent = f.name;
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-danger btn-danger-sm";
      delBtn.textContent = "Удалить";
      delBtn.addEventListener("click", () => removeCustomFont(f.id));
      row.appendChild(name);
      row.appendChild(delBtn);
      els.customFontsList.appendChild(row);
    }
  }

  function applySettingsToUI() {
    if (els.popupUploadHint && els.tabUploadBox) {
      els.popupUploadHint.classList.toggle("hidden", isTabMode);
      els.tabUploadBox.classList.toggle("hidden", !isTabMode);
    }
    populateDefaultFontSelect();
    renderCustomFontsList();
    els.wrapMode.value = settings.wrapMode || "px";
    els.letterSpacing.value = settings.letterSpacing || 0;
    updateOverridesCount();
  }

  /* ── Load & Migration ──────────────────────────────────────── */

  async function load() {
    const stored = await ext.storage.local.get({
      ...engine.DEFAULT_SETTINGS,
      customFonts: [],
      defaultFont: "",
      customFontName: "",
      customFontDataUrl: "",
      keyOverrides: {},
    });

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

    if (!nextSettings.defaultFont) {
      nextSettings.defaultFont =
        nextSettings.fontMode === "operator" || nextSettings.fontMode === "bitmap"
          ? nextSettings.fontMode
          : "ttf";
    }
    nextSettings.fontMode = fontModeFromDefaultFont(nextSettings.defaultFont);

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

    applySettingsToUI();
    await loadFontsData();
    await ensureVectorFont();
    drawMiniPreview();
  }

  async function loadFontsData() {
    try {
      const r = await fetch(ext.runtime.getURL("data/fonts.json"));
      fontsData = await r.json();
      bitmapFonts = engine.loadBitmapFonts(fontsData);
      await bitmapFonts.ready;
    } catch (e) {
      console.warn("[DRPreview] fonts load error:", e);
    }
  }

  async function loadFontFaceFromUrl(family, url) {
    const resp = await fetch(url);
    const buf = await resp.arrayBuffer();
    const ff = new FontFace(family, buf);
    await ff.load();
    document.fonts.add(ff);
    return ff;
  }

  async function ensureBundledFont(fontKey) {
    const bundled = getBundledTtfFonts();
    const entry = bundled[fontKey];
    if (!entry || !entry.file) return null;
    if (loadedBundledFonts.has(fontKey)) return loadedBundledFonts.get(fontKey);

    const family = "DRFont_" + fontKey;
    try {
      await loadFontFaceFromUrl(family, ext.runtime.getURL("assets/fonts/" + entry.file));
      loadedBundledFonts.set(fontKey, family);
      return family;
    } catch (e) {
      console.warn("[DRPreview] bundled font load error:", fontKey, e);
      return null;
    }
  }

  async function ensureCustomFontById(id) {
    const entry = settings.customFonts.find((f) => f.id === id);
    if (!entry) return null;
    const cached = loadedCustomFaces.get(id);
    if (cached && cached.dataUrl === entry.dataUrl) return cached.family;
    if (cached) {
      document.fonts.delete(cached.face);
      loadedCustomFaces.delete(id);
    }
    const family = "DRCustom_" + id;
    try {
      const face = await loadFontFaceFromUrl(family, entry.dataUrl);
      loadedCustomFaces.set(id, { face, family, dataUrl: entry.dataUrl });
      return family;
    } catch (e) {
      console.warn("[DRPreview] custom font load error:", id, e);
      return null;
    }
  }

  async function ensureVectorFont() {
    const df = getDefaultFontValue();
    if (df === "ttf") {
      await ensureBundledFont(engine.DEFAULT_CTX.dw.font || "fnt_mainbig");
      return;
    }
    if (df === "operator") {
      if (!operatorFontLoaded) {
        try {
          await loadFontFaceFromUrl(
            "DR8BitOperator",
            ext.runtime.getURL("assets/fonts/8bitOperatorPlus-Regular.ttf")
          );
          operatorFontLoaded = true;
        } catch (e) {
          console.warn("[DRPreview] operator font load error:", e);
        }
      }
      return;
    }
    if (df.startsWith("custom:")) {
      await ensureCustomFontById(df.slice(7));
    }
  }

  /* ── Mini preview ──────────────────────────────────────────── */

  function drawMiniPreview() {
    const canvas = els.miniPreview;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;

    const ctxDef = engine.DEFAULT_CTX.dw;
    const face = engine.guessFace(SAMPLE_TEXT, SAMPLE_TEXT);
    const df = getDefaultFontValue();

    let bitmapFont = null;
    if (df === "bitmap" && bitmapFonts) {
      bitmapFont = bitmapFonts[ctxDef.font] || bitmapFonts.fnt_main;
    }

    let fontKey = ctxDef.font;
    let vectorFont = null;
    if (df === "ttf") {
      vectorFont = loadedBundledFonts.get(ctxDef.font) || null;
    } else if (df === "operator" && operatorFontLoaded) {
      fontKey = "operator";
      vectorFont = "DR8BitOperator";
    } else if (df.startsWith("custom:")) {
      const id = df.slice(7);
      const cached = loadedCustomFaces.get(id);
      if (cached) {
        fontKey = "custom";
        vectorFont = cached.family;
      }
    }

    let measureCtx = null;
    if (vectorFont) {
      const mctx = document.createElement("canvas").getContext("2d");
      if (mctx) {
        const vp = getVectorFontPx(ctxDef, fontKey);
        mctx.font = `${vp}px "${vectorFont}", monospace`;
        measureCtx = { fontFamily: vectorFont, measureText: (ch) => mctx.measureText(ch) };
      }
    }

    const runs = engine.formatText(SAMPLE_TEXT, ctxDef, face, settings, bitmapFont, measureCtx);
    const lay = engine.layoutText(runs, ctxDef, face, settings, bitmapFont, measureCtx);

    g.clearRect(0, 0, canvas.width, canvas.height);
    engine.drawPreview(canvas, {
      ctx: { ...ctxDef, paper: "#000000" },
      face: face,
      lay: lay,
      bitmapFont: bitmapFont,
      vectorFontFamily: vectorFont,
      vectorFontPx: getVectorFontPx(ctxDef, fontKey),
      fontKey: fontKey,
      settings: settings,
    });
  }

  /* ── Actions ───────────────────────────────────────────────── */

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("Ошибка чтения файла"));
      reader.readAsDataURL(file);
    });
  }

  async function removeCustomFont(id) {
    const cached = loadedCustomFaces.get(id);
    if (cached) {
      document.fonts.delete(cached.face);
      loadedCustomFaces.delete(id);
    }

    const ref = `custom:${id}`;
    const nextFonts = settings.customFonts.filter((f) => f.id !== id);
    let nextDefault = settings.defaultFont;
    if (nextDefault === ref) nextDefault = "ttf";
    const nextMode = fontModeFromDefaultFont(nextDefault);

    const nextOverrides = { ...keyOverrides };
    let overridesChanged = false;
    for (const [k, v] of Object.entries(nextOverrides)) {
      if (v && v.font === ref) {
        const entry = { ...v };
        delete entry.font;
        if (Object.keys(entry).length > 0) nextOverrides[k] = entry;
        else delete nextOverrides[k];
        overridesChanged = true;
      }
    }

    settings.customFonts = nextFonts;
    settings.defaultFont = nextDefault;
    settings.fontMode = nextMode;
    keyOverrides = nextOverrides;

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

    applySettingsToUI();
    setFontStatus("Шрифт удалён", "");
    await ensureVectorFont();
    drawMiniPreview();
  }

  /* ── Events ────────────────────────────────────────────────── */

  if (els.defaultFont) {
    els.defaultFont.addEventListener("change", async () => {
      settings.defaultFont = els.defaultFont.value;
      settings.fontMode = fontModeFromDefaultFont(settings.defaultFont);
      await ext.storage.local.set({
        defaultFont: settings.defaultFont,
        fontMode: settings.fontMode,
      });
      await ensureVectorFont();
      drawMiniPreview();
    });
  }

  if (els.openTabBtn) {
    els.openTabBtn.addEventListener("click", () => {
      const url = ext.runtime.getURL("popup.html?tab=1");
      if (ext.tabs && ext.tabs.create) {
        ext.tabs.create({ url });
      } else {
        window.open(url, "_blank");
      }
      window.close();
    });
  }

  if (els.fontFile) {
    els.fontFile.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 3 * 1024 * 1024) {
        setFontStatus("⚠ Файл слишком большой (макс. 3 МБ)", "error");
        els.fontFile.value = "";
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
        setFontStatus(
          "⚠ Не удалось загрузить шрифт (файл повреждён или формат не поддерживается)",
          "error"
        );
        els.fontFile.value = "";
        return;
      }

      let dataUrl;
      try {
        dataUrl = await readFileAsDataUrl(file);
      } catch (err) {
        console.warn("[DRPreview] font read error:", err);
        setFontStatus("⚠ Ошибка чтения файла шрифта", "error");
        els.fontFile.value = "";
        return;
      }

      const nextFonts = [...settings.customFonts, { id, name: file.name, dataUrl }];
      try {
        await ext.storage.local.set({ customFonts: nextFonts });
      } catch (err) {
        console.warn("[DRPreview] storage.local.set quota error:", err);
        setFontStatus("⚠ Не удалось сохранить шрифт (превышен лимит хранилища)", "error");
        els.fontFile.value = "";
        return;
      }

      document.fonts.add(validatedFace);
      loadedCustomFaces.set(id, { face: validatedFace, family, dataUrl });
      settings.customFonts = nextFonts;
      els.fontFile.value = "";
      applySettingsToUI();
      setFontStatus(`Добавлен шрифт: ${file.name}`, "ok");
      drawMiniPreview();
    });
  }

  els.wrapMode.addEventListener("change", async () => {
    settings.wrapMode = els.wrapMode.value;
    await ext.storage.local.set({ wrapMode: settings.wrapMode });
    drawMiniPreview();
  });

  els.letterSpacing.addEventListener("input", async () => {
    const n = Number(els.letterSpacing.value);
    settings.letterSpacing = Number.isFinite(n) ? Math.max(-4, Math.min(8, n)) : 0;
    await ext.storage.local.set({ letterSpacing: settings.letterSpacing });
    drawMiniPreview();
  });

  if (els.exportJsonBtn) {
    els.exportJsonBtn.addEventListener("click", () => {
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
      setStatus(els.ioStatus, "Экспортировано в deltarune-preview-overrides.json", "ok");
    });
  }

  if (els.importJsonFile) {
    els.importJsonFile.addEventListener("change", async (e) => {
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
            if (v !== undefined && k !== "showEnRef") {
              settings[k] = v;
              toSave[k] = v;
            }
          }
          if (parsed.settings.defaultFont) {
            settings.fontMode = fontModeFromDefaultFont(parsed.settings.defaultFont);
            toSave.fontMode = settings.fontMode;
          }
        }
        await ext.storage.local.set(toSave);
        applySettingsToUI();
        setStatus(els.ioStatus, `Импортировано переопределений: ${importedCount}`, "ok");
        await ensureVectorFont();
        drawMiniPreview();
      } catch (err) {
        console.warn("[DRPreview] import error:", err);
        setStatus(els.ioStatus, `⚠ Ошибка импорта: ${err.message || err}`, "error");
      } finally {
        els.importJsonFile.value = "";
      }
    });
  }

  if (els.resetOverridesBtn) {
    els.resetOverridesBtn.addEventListener("click", async () => {
      if (!confirm("Сбросить все сохранённые типы строк, портреты и шрифты?")) return;
      keyOverrides = {};
      await ext.storage.local.set({ keyOverrides: {} });
      updateOverridesCount();
      setStatus(els.ioStatus, "Все переопределения сброшены", "ok");
    });
  }

  ext.storage.onChanged.addListener(async (changes, area) => {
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
      settings.customFonts = normalizeCustomFonts(changes.customFonts.newValue);
      changed = true;
    }
    if (changes.defaultFont) {
      settings.defaultFont =
        typeof changes.defaultFont.newValue === "string" ? changes.defaultFont.newValue : "ttf";
      settings.fontMode = fontModeFromDefaultFont(settings.defaultFont);
      changed = true;
    }
    if (changes.keyOverrides) {
      const nextOv = changes.keyOverrides.newValue;
      keyOverrides =
        nextOv && typeof nextOv === "object" && !Array.isArray(nextOv) ? nextOv : {};
      updateOverridesCount();
    }
    if (!changed) return;
    applySettingsToUI();
    await ensureVectorFont();
    drawMiniPreview();
  });

  load();
})();

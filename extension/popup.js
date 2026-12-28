/* Popup script — settings + live mini preview + JSON export/import */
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
    fontMode: document.querySelectorAll('input[name="fontMode"]'),
    customSection: document.getElementById("custom-font-section"),
    popupUploadHint: document.getElementById("popup-upload-hint"),
    openTabBtn: document.getElementById("open-tab-btn"),
    tabUploadBox: document.getElementById("tab-upload-box"),
    fontFile: document.getElementById("font-file"),
    fontStatus: document.getElementById("font-status"),
    removeFont: document.getElementById("remove-font-btn"),
    wrapMode: document.getElementById("wrap-mode"),
    letterSpacing: document.getElementById("letter-spacing"),
    showEnRef: document.getElementById("show-en-ref"),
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

  let settings = { fontMode: "ttf", ...engine.DEFAULT_SETTINGS };
  let keyOverrides = {};
  let fontsData = null;
  let bitmapFonts = null;
  let operatorFontLoaded = false;
  let activeCustomFace = null;
  const loadedBundledFonts = new Map();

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

  function setStatus(el, text, kind) {
    if (!el) return;
    el.textContent = text;
    el.classList.remove("ok", "error");
    if (kind === "ok") el.classList.add("ok");
    if (kind === "error") el.classList.add("error");
  }

  function setFontStatus(text, isError) {
    setStatus(els.fontStatus, text, isError ? "error" : "");
  }

  function updateOverridesCount() {
    if (!els.overridesCount) return;
    const n = Object.keys(keyOverrides || {}).length;
    els.overridesCount.textContent = `Сохранено настроек строк: ${n}`;
  }

  /* ── Load ──────────────────────────────────────────────────── */

  async function load() {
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
    applySettingsToUI();
    await loadFontsData();
    await ensureVectorFont();
    drawMiniPreview();
  }

  function applySettingsToUI() {
    els.fontMode.forEach((r) => {
      r.checked = r.value === settings.fontMode;
    });
    els.customSection.classList.toggle("hidden", settings.fontMode !== "custom");
    if (els.popupUploadHint && els.tabUploadBox) {
      els.popupUploadHint.classList.toggle("hidden", isTabMode);
      els.tabUploadBox.classList.toggle("hidden", !isTabMode);
    }
    if (settings.customFontName) {
      setFontStatus(`Загружен: ${settings.customFontName}`, false);
    } else {
      setFontStatus("Шрифт не выбран", false);
    }
    els.wrapMode.value = settings.wrapMode || "px";
    els.letterSpacing.value = settings.letterSpacing || 0;
    els.showEnRef.checked = !!settings.showEnRef;
    updateOverridesCount();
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

  async function ensureVectorFont() {
    if (settings.fontMode === "ttf") {
      await ensureBundledFont(engine.DEFAULT_CTX.dw.font || "fnt_mainbig");
      return;
    }
    if (settings.fontMode === "operator") {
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
    if (settings.fontMode === "custom" && settings.customFontDataUrl) {
      try {
        if (activeCustomFace) {
          document.fonts.delete(activeCustomFace);
          activeCustomFace = null;
        }
        activeCustomFace = await loadFontFaceFromUrl("DRCustomFont", settings.customFontDataUrl);
      } catch (e) {
        console.warn("[DRPreview] custom font load error:", e);
      }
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

    let bitmapFont = null;
    if (settings.fontMode === "bitmap" && bitmapFonts) {
      bitmapFont = bitmapFonts[ctxDef.font] || bitmapFonts.fnt_main;
    }

    let fontKey = ctxDef.font;
    let vectorFont = null;
    if (settings.fontMode === "ttf") {
      vectorFont = loadedBundledFonts.get(ctxDef.font) || null;
    } else if (settings.fontMode === "operator" && operatorFontLoaded) {
      fontKey = "operator";
      vectorFont = "DR8BitOperator";
    } else if (settings.fontMode === "custom" && activeCustomFace) {
      fontKey = "custom";
      vectorFont = "DRCustomFont";
    }

    let measureCtx = null;
    if (vectorFont && canvas) {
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

  /* ── Events ────────────────────────────────────────────────── */

  els.fontMode.forEach((r) => {
    r.addEventListener("change", async () => {
      settings.fontMode = r.value;
      await ext.storage.local.set({ fontMode: settings.fontMode });
      els.customSection.classList.toggle("hidden", settings.fontMode !== "custom");
      await ensureVectorFont();
      drawMiniPreview();
    });
  });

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

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("Ошибка чтения файла"));
      reader.readAsDataURL(file);
    });
  }

  els.fontFile.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setFontStatus("⚠ Файл слишком большой (макс. 3 МБ)", true);
      els.fontFile.value = "";
      return;
    }

    let validatedFace;
    try {
      const buf = await file.arrayBuffer();
      validatedFace = new FontFace("DRCustomFont", buf);
      await validatedFace.load();
    } catch (err) {
      console.warn("[DRPreview] invalid custom font:", err);
      setFontStatus(
        "⚠ Не удалось загрузить шрифт (файл повреждён или формат не поддерживается)",
        true
      );
      els.fontFile.value = "";
      return;
    }

    let dataUrl;
    try {
      dataUrl = await readFileAsDataUrl(file);
    } catch (err) {
      console.warn("[DRPreview] font read error:", err);
      setFontStatus("⚠ Ошибка чтения файла шрифта", true);
      els.fontFile.value = "";
      return;
    }

    const prevName = settings.customFontName;
    const prevUrl = settings.customFontDataUrl;
    const prevMode = settings.fontMode;

    try {
      await ext.storage.local.set({
        customFontName: file.name,
        customFontDataUrl: dataUrl,
        fontMode: "custom",
      });
    } catch (err) {
      console.warn("[DRPreview] storage.local.set quota error:", err);
      settings.customFontName = prevName;
      settings.customFontDataUrl = prevUrl;
      settings.fontMode = prevMode;
      setFontStatus("⚠ Не удалось сохранить шрифт (превышен лимит хранилища)", true);
      els.fontFile.value = "";
      return;
    }

    if (activeCustomFace) {
      document.fonts.delete(activeCustomFace);
      activeCustomFace = null;
    }
    document.fonts.add(validatedFace);
    activeCustomFace = validatedFace;

    settings.customFontName = file.name;
    settings.customFontDataUrl = dataUrl;
    settings.fontMode = "custom";
    setFontStatus(`Загружен: ${file.name}`, false);
    els.fontMode.forEach((r) => {
      r.checked = r.value === "custom";
    });
    els.customSection.classList.remove("hidden");
    drawMiniPreview();
  });

  els.removeFont.addEventListener("click", async () => {
    if (activeCustomFace) {
      document.fonts.delete(activeCustomFace);
      activeCustomFace = null;
    }
    if (els.fontFile) els.fontFile.value = "";

    settings.customFontName = "";
    settings.customFontDataUrl = "";
    settings.fontMode = "ttf";
    try {
      await ext.storage.local.set({
        customFontName: "",
        customFontDataUrl: "",
        fontMode: "ttf",
      });
    } catch (err) {
      console.warn("[DRPreview] removeFont storage error:", err);
    }
    setFontStatus("Шрифт удалён", false);
    els.fontMode.forEach((r) => {
      r.checked = r.value === "ttf";
    });
    els.customSection.classList.add("hidden");
    await ensureVectorFont();
    drawMiniPreview();
  });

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

  els.showEnRef.addEventListener("change", async () => {
    settings.showEnRef = els.showEnRef.checked;
    await ext.storage.local.set({ showEnRef: settings.showEnRef });
  });

  if (els.exportJsonBtn) {
    els.exportJsonBtn.addEventListener("click", () => {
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
            if (v !== undefined) {
              settings[k] = v;
              toSave[k] = v;
            }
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
    if (changes.keyOverrides) {
      const nextOv = changes.keyOverrides.newValue;
      keyOverrides =
        nextOv && typeof nextOv === "object" && !Array.isArray(nextOv) ? nextOv : {};
      updateOverridesCount();
    }
    if (changes.customFontDataUrl) {
      if (activeCustomFace) {
        document.fonts.delete(activeCustomFace);
        activeCustomFace = null;
      }
      changed = true;
    }
    if (!changed) return;
    applySettingsToUI();
    await ensureVectorFont();
    drawMiniPreview();
  });

  load();
})();

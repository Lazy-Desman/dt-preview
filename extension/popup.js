/* Popup script — settings + live mini preview */
(function () {
  "use strict";

  const ext = globalThis.browser || globalThis.chrome;
  if (!ext) return;

  const engine = globalThis.DRPreviewEngine;
  if (!engine) return;

  const SAMPLE_TEXT = "* Привет, Крис! Как дела в Тёмном мире?";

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
    miniPreview: document.getElementById("mini-preview"),
  };

  const isTabMode =
    new URLSearchParams(location.search).get("tab") === "1" ||
    window.innerWidth > 420;
  document.body.classList.toggle("tab-mode", isTabMode);

  let settings = { ...engine.DEFAULT_SETTINGS };
  let fontsData = null;
  let bitmapFonts = null;
  let operatorFontLoaded = false;
  let activeCustomFace = null;

  function setFontStatus(text, isError) {
    if (!els.fontStatus) return;
    els.fontStatus.textContent = text;
    els.fontStatus.classList.toggle("error", !!isError);
  }

  /* ── Load ──────────────────────────────────────────────────── */

  async function load() {
    const stored = await ext.storage.local.get(engine.DEFAULT_SETTINGS);
    settings = { ...engine.DEFAULT_SETTINGS, ...stored };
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

  async function ensureVectorFont() {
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

    // Build a real measureCtx for loaded vector fonts only
    const vectorFont =
      settings.fontMode === "operator" && operatorFontLoaded
        ? "DR8BitOperator"
        : settings.fontMode === "custom" && activeCustomFace
          ? "DRCustomFont"
          : null;

    let measureCtx = null;
    if (vectorFont && canvas) {
      const mctx = document.createElement("canvas").getContext("2d");
      if (mctx) {
        const vp = Math.round(ctxDef.vspace * 0.72);
        mctx.font = `${vp}px "${vectorFont}", monospace`;
        measureCtx = { fontFamily: vectorFont, measureText: (ch) => mctx.measureText(ch) };
      }
    }

    const runs = engine.formatText(SAMPLE_TEXT, ctxDef, face, settings, bitmapFont, measureCtx);
    const lay = engine.layoutText(runs, ctxDef, face, settings, bitmapFont, measureCtx);

    g.clearRect(0, 0, canvas.width, canvas.height);
    engine.drawPreview(canvas, {
      ctx: { ...ctxDef, paper: "#0a0a10" },
      face: face,
      lay: lay,
      bitmapFont: bitmapFont,
      vectorFontFamily: vectorFont,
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

    let buf;
    let validatedFace;
    try {
      buf = await file.arrayBuffer();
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
    settings.fontMode = "bitmap";
    try {
      await ext.storage.local.set({
        customFontName: "",
        customFontDataUrl: "",
        fontMode: "bitmap",
      });
    } catch (err) {
      console.warn("[DRPreview] removeFont storage error:", err);
    }
    setFontStatus("Шрифт удалён", false);
    els.fontMode.forEach((r) => {
      r.checked = r.value === "bitmap";
    });
    els.customSection.classList.add("hidden");
    drawMiniPreview();
  });

  els.wrapMode.addEventListener("change", async () => {
    settings.wrapMode = els.wrapMode.value;
    await ext.storage.local.set({ wrapMode: settings.wrapMode });
    drawMiniPreview();
  });

  els.letterSpacing.addEventListener("input", async () => {
    settings.letterSpacing = Number(els.letterSpacing.value) || 0;
    await ext.storage.local.set({ letterSpacing: settings.letterSpacing });
    drawMiniPreview();
  });

  els.showEnRef.addEventListener("change", async () => {
    settings.showEnRef = els.showEnRef.checked;
    await ext.storage.local.set({ showEnRef: settings.showEnRef });
  });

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

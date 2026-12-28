/* DELTARUNE Preview — content script for desmantranslate.ddns.net */
(function () {
  "use strict";

  const ext = globalThis.browser || globalThis.chrome;
  if (!ext) return;

  const engine = globalThis.DRPreviewEngine;
  if (!engine) return;

  let fontsData = null;
  let enData = null;
  let subsData = null;
  let bitmapFonts = null; // loaded once at init
  let settings = { ...engine.DEFAULT_SETTINGS };
  let vectorFontFamily = null;
  let operatorFontLoaded = false;
  let customFontLoaded = false;
  let activeCustomFace = null;
  let lastKey = "";
  let ctxOverride = "auto"; // per-string, in-memory only
  let faceOverride = "auto"; // per-string, in-memory only
  let previewMode = "translation"; // "translation" | "editor" | "variant"
  let selectedVariantIndex = -1;
  let selectedVariantText = "";
  let selectedVariantAuthor = "";
  let debounceTimer = null;
  let mo = null;
  let boundTextarea = null; // track the textarea node we've bound
  let filterOverflowOnly = false;
  const measureCtxCache = new Map();
  const checkCache = new Map();

  /* ── Data loading ──────────────────────────────────────────── */

  async function loadData() {
    const [f, e, s] = await Promise.all([
      fetch(ext.runtime.getURL("data/fonts.json")).then((r) => r.json()),
      fetch(ext.runtime.getURL("data/en.json")).then((r) => r.json()),
      fetch(ext.runtime.getURL("data/subs.json")).then((r) => r.json()),
    ]);
    fontsData = f;
    enData = e;
    subsData = s;
  }

  async function loadSettings() {
    const stored = await ext.storage.local.get(engine.DEFAULT_SETTINGS);
    settings = { ...engine.DEFAULT_SETTINGS, ...stored };
    return settings;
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
      vectorFontFamily = operatorFontLoaded ? "DR8BitOperator" : null;
      return;
    }
    if (settings.fontMode === "custom" && settings.customFontDataUrl) {
      if (!customFontLoaded) {
        try {
          if (activeCustomFace) {
            document.fonts.delete(activeCustomFace);
            activeCustomFace = null;
          }
          activeCustomFace = await loadFontFaceFromUrl("DRCustomFont", settings.customFontDataUrl);
          customFontLoaded = true;
        } catch (e) {
          console.warn("[DRPreview] custom font load error:", e);
        }
      }
      vectorFontFamily = customFontLoaded ? "DRCustomFont" : null;
      return;
    }
    vectorFontFamily = null;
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
    // Right column holds translations; the active/top one has opacity: 1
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

  function syncVariantButtons(panelCol, key) {
    const variants = findVariantCards(panelCol);
    variants.forEach((v, idx) => {
      // Find the bottom controls row (last direct child div of card)
      const directDivs = v.card.querySelectorAll(":scope > div");
      const actionRow = directDivs[directDivs.length - 1];
      if (!actionRow) return;

      let btn = v.card.querySelector("button[data-dr-preview-btn]");
      const isActive = previewMode === "variant" && selectedVariantIndex === idx;

      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("data-dr-preview-btn", "1");
        btn.className = "dr-variant-preview-btn";
        btn.title = "Показать этот вариант в игровом предпросмотре";
        actionRow.appendChild(btn);
      }

      btn.textContent = isActive ? "👁 В превью" : "👁 Превью";
      btn.classList.toggle("dr-variant-preview-btn-active", isActive);
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        previewMode = "variant";
        selectedVariantIndex = idx;
        selectedVariantText = v.text;
        selectedVariantAuthor = v.author;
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
    // Walk up from addBtn to the direct child of panelCol (.col-md-4)
    // so the preview is inserted as a full-width block ABOVE the button row.
    let node = addBtn;
    while (node && node.parentElement && node.parentElement !== panelCol) {
      node = node.parentElement;
    }
    return node && node.parentElement === panelCol ? node : null;
  }

  /* ── Build measure context ─────────────────────────────────── */

  function buildMeasureCtx(ctxDef) {
    if (
      settings.fontMode === "operator" ||
      (settings.fontMode === "custom" && vectorFontFamily)
    ) {
      const vp = Math.round(ctxDef.vspace * 0.72);
      const cacheKey = `${vectorFontFamily}:${vp}`;
      if (measureCtxCache.has(cacheKey)) return measureCtxCache.get(cacheKey);
      const offscreen = document.createElement("canvas");
      const mctx = offscreen.getContext("2d");
      if (mctx) {
        mctx.font = `${vp}px "${vectorFontFamily}", monospace`;
        const wrapped = {
          fontFamily: vectorFontFamily,
          measureText: (ch) => mctx.measureText(ch),
        };
        measureCtxCache.set(cacheKey, wrapped);
        return wrapped;
      }
    }
    return null;
  }

  function getSettingsCacheKey() {
    return [
      settings.fontMode,
      vectorFontFamily || "",
      settings.customFontName || "",
      settings.wrapMode,
      settings.pipeMode,
      settings.letterSpacing,
    ].join("|");
  }

  function checkOverflowForText(key, text) {
    const sk = getSettingsCacheKey();
    const ckey = `${sk}\0${key}\0${text}`;
    if (checkCache.has(ckey)) return checkCache.get(ckey);

    const enText = enData[key] || "";
    const ctxKey = engine.guessCtx(key, text, enText);
    const ctxDef = engine.DEFAULT_CTX[ctxKey] || engine.DEFAULT_CTX.dw;
    if (!ctxDef.wrap) {
      const res = { overflow: false, reason: "" };
      checkCache.set(ckey, res);
      return res;
    }

    const face = ctxDef.faceX > 0 ? engine.guessFace(text, enText, ctxDef) : false;
    const expanded = engine.expandSubs(key, text, subsData);
    const bitmapFont =
      settings.fontMode === "bitmap" && bitmapFonts
        ? bitmapFonts[ctxDef.font] || bitmapFonts.fnt_main
        : null;
    const measureCtx = buildMeasureCtx(ctxDef);

    const runs = engine.formatText(expanded, ctxDef, face, settings, bitmapFont, measureCtx);
    const lay = engine.layoutText(runs, ctxDef, face, settings, bitmapFont, measureCtx);

    const overflow = !!(lay.overflowX || lay.overflowY);
    const reasons = [];
    if (lay.overflowY) reasons.push(`строк: ${lay.lines.length}/${ctxDef.lines}`);
    if (lay.overflowX) reasons.push("выходит за ширину");
    const res = { overflow, reason: reasons.join(", ") };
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
      badge.textContent = "⚠ Вылезает";
      badge.title = checkRes.reason ? `Вылезает (${checkRes.reason})` : "Текст вылезает за пределы окна";
    } else if (badge) {
      badge.remove();
    }
  }

  function syncToolbarFilterButton(overflowRowCount) {
    const pagination = document.querySelector("ul.pagination");
    if (!pagination) return;
    const paginationCol = pagination.closest(".col");
    const toolbarCol = paginationCol && paginationCol.previousElementSibling;
    if (!toolbarCol) return;

    let btn = toolbarCol.querySelector("button[data-dr-filter-btn]");
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-dr-filter-btn", "1");
      btn.className = "dr-toolbar-filter-btn";
      btn.title = "Показать только строки, где перевод вылезает за границы окна";
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        filterOverflowOnly = !filterOverflowOnly;
        checkAllRowsOnPage();
      });
      toolbarCol.appendChild(btn);
    }

    btn.textContent = `⚠ Вылезает: ${overflowRowCount}`;
    btn.classList.toggle("dr-toolbar-filter-btn-active", filterOverflowOnly);
    btn.classList.toggle("dr-toolbar-filter-btn-has", overflowRowCount > 0);
  }

  function checkAllRowsOnPage() {
    if (!enData || !fontsData) return;
    const rows = document.querySelectorAll('div[id^="str"]');
    let overflowRowCount = 0;

    for (const row of rows) {
      const keyEl = row.querySelector('div[style*="font-style: italic"]:not(.cutoff)');
      const rowKey = keyEl && keyEl.textContent ? keyEl.textContent.trim() : "";
      if (!rowKey) continue;

      const cols = row.querySelectorAll(":scope > .col");
      const transCol = cols[cols.length - 1];
      if (!transCol) continue;

      let rowHasOverflow = false;
      const items = transCol.querySelectorAll(".border-top");
      for (const item of items) {
        const textEl = item.querySelector(".text-left.text-break");
        if (!textEl || !textEl.textContent) continue;
        const hstack = item.querySelector(".hstack");
        if (!hstack) continue;
        const res = checkOverflowForText(rowKey, textEl.textContent);
        if (res.overflow) rowHasOverflow = true;
        syncOverflowBadge(hstack, res, true);
      }

      if (rowHasOverflow) overflowRowCount++;
      row.classList.toggle("dr-row-hidden", filterOverflowOnly && !rowHasOverflow);
    }

    syncToolbarFilterButton(overflowRowCount);
  }

  /* ── Widget rendering (in-place update) ────────────────────── */

  function buildWidget(key, text, enText, sourceLabel) {
    const root = document.createElement("div");
    root.id = "dr-preview-root";
    root.className = "dr-card";

    const ctxGuess = engine.guessCtx(key, text, enText);
    const ctx = ctxOverride !== "auto" ? ctxOverride : ctxGuess;
    const ctxDef = engine.DEFAULT_CTX[ctx] || engine.DEFAULT_CTX.dw;

    const faceGuess = ctxDef.faceX > 0 ? engine.guessFace(text, enText, ctxDef) : false;
    const face = faceOverride !== "auto" ? (faceOverride === "portrait" && ctxDef.faceX > 0) : faceGuess;

    const expanded = engine.expandSubs(key, text, subsData);

    let bitmapFont = null;
    if (settings.fontMode === "bitmap" && bitmapFonts) {
      bitmapFont = bitmapFonts[ctxDef.font] || bitmapFonts.fnt_main;
    }

    const measureCtx = buildMeasureCtx(ctxDef);

    const runs = engine.formatText(expanded, ctxDef, face, settings, bitmapFont, measureCtx);
    const lay = engine.layoutText(runs, ctxDef, face, settings, bitmapFont, measureCtx);

    const badgeOk = !lay.overflowX && !lay.overflowY;

    // Header
    const header = document.createElement("div");
    header.className = "dr-header";

    const title = document.createElement("span");
    title.className = "dr-title";
    const badge = document.createElement("span");
    badge.className = badgeOk ? "dr-badge-ok" : "dr-badge-warn";
    badge.textContent = badgeOk ? "✓ Влезает" : "⚠ Вылезает";
    title.appendChild(badge);

    if (sourceLabel) {
      const srcPill = document.createElement("span");
      srcPill.className = "dr-source-pill";
      srcPill.textContent = sourceLabel;
      title.appendChild(srcPill);
    }
    header.appendChild(title);

    // Controls
    const controls = document.createElement("div");
    controls.className = "dr-controls";

    const ctxSelect = document.createElement("select");
    ctxSelect.className = "dr-select";
    const ctxOpts = ["auto", "dw", "lw", "battle", "shop", "balloon", "ui"];
    for (const o of ctxOpts) {
      const opt = document.createElement("option");
      opt.value = o;
      opt.textContent =
        o === "auto"
          ? `Авто (${ctxGuess})`
          : (engine.DEFAULT_CTX[o] && engine.DEFAULT_CTX[o].name) || o;
      if (ctxOverride === o) opt.selected = true;
      ctxSelect.appendChild(opt);
    }
    ctxSelect.addEventListener("change", () => {
      ctxOverride = ctxSelect.value;
      render();
    });

    const faceSelect = document.createElement("select");
    faceSelect.className = "dr-select";
    const faceOpts = [
      ["auto", `Авто (${faceGuess ? "да" : "нет"})`],
      ["portrait", "Портрет"],
      ["none", "Без портрета"],
    ];
    for (const [v, l] of faceOpts) {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = l;
      if (faceOverride === v) opt.selected = true;
      faceSelect.appendChild(opt);
    }
    faceSelect.addEventListener("change", () => {
      faceOverride = faceSelect.value;
      render();
    });

    const collapseBtn = document.createElement("button");
    collapseBtn.className = "dr-btn";
    collapseBtn.textContent = settings.collapsed ? "+" : "−";
    collapseBtn.title = "Свернуть/развернуть";
    collapseBtn.addEventListener("click", () => {
      settings.collapsed = !settings.collapsed;
      ext.storage.local.set({ collapsed: settings.collapsed });
      render();
    });

    controls.appendChild(ctxSelect);
    controls.appendChild(faceSelect);
    controls.appendChild(collapseBtn);
    header.appendChild(controls);
    root.appendChild(header);

    // Canvas container
    const canvasWrap = document.createElement("div");
    canvasWrap.className = "dr-canvas-wrap";
    if (settings.collapsed) canvasWrap.style.display = "none";

    const canvas = document.createElement("canvas");
    canvas.className = "dr-preview-canvas";

    engine.drawPreview(canvas, {
      ctx: ctxDef,
      face: face,
      lay: lay,
      bitmapFont: bitmapFont,
      vectorFontFamily: vectorFontFamily,
      settings: settings,
    });

    canvasWrap.appendChild(canvas);
    root.appendChild(canvasWrap);

    if (settings.showEnRef && enText && !settings.collapsed) {
      const footer = document.createElement("div");
      footer.className = "dr-footer";
      const enRef = document.createElement("div");
      enRef.className = "dr-enref";
      enRef.textContent = "EN: " + enText;
      footer.appendChild(enRef);
      root.appendChild(footer);
    }

    return root;
  }

  /* ── Main render (in-place update) ─────────────────────────── */

  function removeExisting() {
    const old = document.getElementById("dr-preview-root");
    if (old) old.remove();
  }

  async function render() {
    if (!fontsData || !enData) return;
    await ensureVectorFont();
    checkAllRowsOnPage();

    const panel = findEditorPanel();
    if (!panel) return;
    attachListeners();
    const { col, ta } = panel;
    const addBtn = findAddButton(col);
    if (!addBtn) return;

    const key = findActiveKey() || lastKey;
    if (!key) return;

    // Reset overrides & preview mode BEFORE updating lastKey
    if (key !== lastKey) {
      ctxOverride = "auto";
      faceOverride = "auto";
      previewMode = "translation";
      selectedVariantIndex = -1;
      selectedVariantText = "";
      selectedVariantAuthor = "";
    }
    lastKey = key;

    const variants = syncVariantButtons(col, key);
    const activeTrans = getActiveRowTranslation() || (variants.length > 0 ? variants[0] : null);
    const enText = enData[key] || "";

    let text = ta.value || "";
    let sourceLabel = "Поле ввода";

    if (previewMode === "variant" && selectedVariantIndex >= 0) {
      const currentV = variants[selectedVariantIndex];
      text = currentV ? currentV.text : selectedVariantText;
      const author = (currentV && currentV.author) || selectedVariantAuthor;
      sourceLabel = `Вариант #${selectedVariantIndex + 1}${author ? " · " + author : ""}`;
    } else if (previewMode === "translation" && activeTrans && activeTrans.text) {
      text = activeTrans.text;
      sourceLabel = `Перевод${activeTrans.author ? " · " + activeTrans.author : ""}`;
    }

    removeExisting();

    const widget = buildWidget(key, text, enText, sourceLabel);
    const insertBefore = findInsertionPoint(addBtn, col) || addBtn.parentElement;
    if (insertBefore && insertBefore.parentNode) {
      insertBefore.parentNode.insertBefore(widget, insertBefore);
    } else {
      col.insertBefore(widget, addBtn);
    }
  }

  /* ── Events ────────────────────────────────────────────────── */

  function debouncedRender(delay) {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(render, delay || 120);
  }

  function attachListeners() {
    const panel = findEditorPanel();
    if (!panel || !panel.ta) return;
    // Re-bind if React replaced the textarea
    if (panel.ta !== boundTextarea) {
      if (boundTextarea) {
        // Old listeners will be GC'd with the old node
      }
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
      // Ignore mutations inside #dr-preview-root to prevent feedback loop
      for (const m of mutations) {
        if (
          m.target &&
          (m.target.id === "dr-preview-root" ||
            (m.target.parentElement && m.target.parentElement.id === "dr-preview-root") ||
            (m.target.nodeType === 1 && m.target.closest("#dr-preview-root")))
        ) {
          return; // skip this batch
        }
        // Also skip if added/removed nodes are inside dr-preview-root
        if (m.addedNodes && m.addedNodes.length > 0) {
          let skip = false;
          for (const n of m.addedNodes) {
            if (
              n.nodeType === 1 &&
              (n.id === "dr-preview-root" ||
                n.hasAttribute?.("data-dr-preview-btn") ||
                n.hasAttribute?.("data-dr-overflow-badge") ||
                n.hasAttribute?.("data-dr-filter-btn") ||
                n.closest?.("#dr-preview-root"))
            ) {
              skip = true;
              break;
            }
          }
          if (skip) return;
        }
        if (m.removedNodes && m.removedNodes.length > 0) {
          let skip = false;
          for (const n of m.removedNodes) {
            if (
              n.nodeType === 1 &&
              (n.id === "dr-preview-root" ||
                n.hasAttribute?.("data-dr-preview-btn") ||
                n.hasAttribute?.("data-dr-overflow-badge") ||
                n.hasAttribute?.("data-dr-filter-btn") ||
                n.closest?.("#dr-preview-root"))
            ) {
              skip = true;
              break;
            }
          }
          if (skip) return;
        }
      }
      debouncedRender(200);
    });
    mo.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style"],
    });
    document.addEventListener("click", () => debouncedRender(80), true);
  }

  /* ── Storage changes ───────────────────────────────────────── */

  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    let changed = false;
    for (const k of Object.keys(engine.DEFAULT_SETTINGS)) {
      if (changes[k] && changes[k].newValue !== settings[k]) {
        settings[k] = changes[k].newValue;
        changed = true;
      }
    }
    // Hot-reload custom font when URL changes
    if (changes.customFontDataUrl) {
      customFontLoaded = false;
      measureCtxCache.clear();
      checkCache.clear();
      ensureVectorFont().then(() => debouncedRender(100));
      return;
    }
    if (changes.fontMode || changed) {
      measureCtxCache.clear();
      checkCache.clear();
      ensureVectorFont().then(() => debouncedRender(100));
    }
  });

  /* ── Init ──────────────────────────────────────────────────── */

  async function init() {
    await loadData();
    await loadSettings();
    bitmapFonts = engine.loadBitmapFonts(fontsData);
    await bitmapFonts.ready;
    await ensureVectorFont();
    attachListeners();
    setupObserver();
    debouncedRender(300);
  }

  if (document.readyState === "complete" || document.readyState === "interactive") {
    init();
  } else {
    window.addEventListener("DOMContentLoaded", init);
  }
})();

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
  let lastUrl = location.href;
  let lastRowId = "";
  let renderSeq = 0;
  let widgetRefs = null;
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
  const SELF_SELECTOR =
    "#dr-preview-root, [data-dr-preview-btn], [data-dr-overflow-badge], [data-dr-filter-btn]";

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

  function isSelfNode(n) {
    if (!n) return false;
    if (n.nodeType === 1) {
      return n.matches(SELF_SELECTOR) || !!n.closest(SELF_SELECTOR);
    }
    if (n.nodeType === 3) {
      return !!(n.parentElement && n.parentElement.closest(SELF_SELECTOR));
    }
    return false;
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

  function isInsidePreviewRoot(target) {
    if (!target) return false;
    if (target.nodeType === 1) return !!target.closest("#dr-preview-root");
    if (target.nodeType === 3) {
      return !!(target.parentElement && target.parentElement.closest("#dr-preview-root"));
    }
    return false;
  }

  /* ── Data loading ──────────────────────────────────────────── */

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

      setTextIfChanged(btn, isActive ? "👁 В превью" : "👁 Превью");
      toggleClassIfChanged(btn, "dr-variant-preview-btn-active", isActive);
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
      setTextIfChanged(badge, "⚠ Вылезает");
      setTitleIfChanged(
        badge,
        checkRes.reason ? `Вылезает (${checkRes.reason})` : "Текст вылезает за пределы окна"
      );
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

    setTextIfChanged(btn, `⚠ Вылезает: ${overflowRowCount}`);
    toggleClassIfChanged(btn, "dr-toolbar-filter-btn-active", filterOverflowOnly);
    toggleClassIfChanged(btn, "dr-toolbar-filter-btn-has", overflowRowCount > 0);
  }

  function checkAllRowsOnPage() {
    if (!enData || !fontsData) return;
    const rows = document.querySelectorAll('div[id^="str"]');
    let overflowRowCount = 0;

    for (const row of rows) {
      const keyEl = row.querySelector('div[style*="font-style: italic"]:not(.cutoff)');
      const rowKey = keyEl && keyEl.textContent ? keyEl.textContent.trim() : "";
      if (!rowKey) {
        if (!filterOverflowOnly) toggleClassIfChanged(row, "dr-row-hidden", false);
        continue;
      }

      const cols = row.querySelectorAll(":scope > .col");
      const transCol = cols[cols.length - 1];
      if (!transCol) {
        if (!filterOverflowOnly) toggleClassIfChanged(row, "dr-row-hidden", false);
        continue;
      }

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
      toggleClassIfChanged(row, "dr-row-hidden", filterOverflowOnly && !rowHasOverflow);
    }

    if (filterOverflowOnly && overflowRowCount === 0) {
      filterOverflowOnly = false;
      for (const row of rows) {
        toggleClassIfChanged(row, "dr-row-hidden", false);
      }
    }

    syncToolbarFilterButton(overflowRowCount);
  }

  /* ── Widget rendering (in-place update) ────────────────────── */

  function createWidgetShell() {
    const root = document.createElement("div");
    root.id = "dr-preview-root";
    root.className = "dr-card";

    // Header
    const header = document.createElement("div");
    header.className = "dr-header";

    const title = document.createElement("span");
    title.className = "dr-title";
    const badge = document.createElement("span");
    badge.className = "dr-badge-ok";
    title.appendChild(badge);

    const srcPill = document.createElement("span");
    srcPill.className = "dr-source-pill";
    srcPill.style.display = "none";
    title.appendChild(srcPill);
    header.appendChild(title);

    // Controls
    const controls = document.createElement("div");
    controls.className = "dr-controls";

    const ctxSelect = document.createElement("select");
    ctxSelect.className = "dr-select";
    const ctxOpts = ["auto", ...Object.keys(engine.DEFAULT_CTX)];
    for (const o of ctxOpts) {
      const opt = document.createElement("option");
      opt.value = o;
      opt.textContent =
        o === "auto" ? "Авто" : (engine.DEFAULT_CTX[o] && engine.DEFAULT_CTX[o].name) || o;
      ctxSelect.appendChild(opt);
    }
    ctxSelect.addEventListener("change", () => {
      ctxOverride = ctxSelect.value;
      render();
    });

    const faceSelect = document.createElement("select");
    faceSelect.className = "dr-select";
    const faceOpts = [
      ["auto", "Авто"],
      ["portrait", "Портрет"],
      ["none", "Без портрета"],
    ];
    for (const [v, l] of faceOpts) {
      const opt = document.createElement("option");
      opt.value = v;
      opt.textContent = l;
      faceSelect.appendChild(opt);
    }
    faceSelect.addEventListener("change", () => {
      faceOverride = faceSelect.value;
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
    controls.appendChild(collapseBtn);
    header.appendChild(controls);
    root.appendChild(header);

    // Canvas container
    const canvasWrap = document.createElement("div");
    canvasWrap.className = "dr-canvas-wrap";
    const canvas = document.createElement("canvas");
    canvas.className = "dr-preview-canvas";
    canvasWrap.appendChild(canvas);
    root.appendChild(canvasWrap);

    // Footer (EN ref)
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
      srcPill,
      ctxSelect,
      faceSelect,
      collapseBtn,
      canvasWrap,
      canvas,
      footer,
      enRef,
    };
  }

  function updateWidgetInPlace(key, text, enText, sourceLabel, insertParent, insertBeforeNode) {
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
    const ctx = ctxOverride !== "auto" ? ctxOverride : ctxGuess;
    const ctxDef = engine.DEFAULT_CTX[ctx] || engine.DEFAULT_CTX.dw;

    const faceGuess = ctxDef.faceX > 0 ? engine.guessFace(text, enText, ctxDef) : false;
    const face =
      faceOverride !== "auto" ? faceOverride === "portrait" && ctxDef.faceX > 0 : faceGuess;

    const expanded = engine.expandSubs(key, text, subsData);

    let bitmapFont = null;
    if (settings.fontMode === "bitmap" && bitmapFonts) {
      bitmapFont = bitmapFonts[ctxDef.font] || bitmapFonts.fnt_main;
    }

    const measureCtx = buildMeasureCtx(ctxDef);

    const runs = engine.formatText(expanded, ctxDef, face, settings, bitmapFont, measureCtx);
    const lay = engine.layoutText(runs, ctxDef, face, settings, bitmapFont, measureCtx);

    const badgeOk = !lay.overflowX && !lay.overflowY;
    const badgeCls = badgeOk ? "dr-badge-ok" : "dr-badge-warn";
    if (refs.badge.className !== badgeCls) refs.badge.className = badgeCls;
    setTextIfChanged(refs.badge, badgeOk ? "✓ Влезает" : "⚠ Вылезает");

    if (sourceLabel) {
      if (refs.srcPill.style.display !== "") refs.srcPill.style.display = "";
      setTextIfChanged(refs.srcPill, sourceLabel);
    } else if (refs.srcPill.style.display !== "none") {
      refs.srcPill.style.display = "none";
    }

    // Update ctxSelect options if needed & preserve selection
    const autoCtxLabel = `Авто (${ctxGuess})`;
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
      vectorFontFamily: vectorFontFamily,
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
    previewMode = "translation";
    selectedVariantIndex = -1;
    selectedVariantText = "";
    selectedVariantAuthor = "";
  }

  function checkNavigation() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      filterOverflowOnly = false;
      resetRowState();
      removeExisting();
    }
  }

  async function render() {
    if (!fontsData || !enData) return;
    const seq = ++renderSeq;
    checkNavigation();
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

    const insertBefore = findInsertionPoint(addBtn, col) || addBtn.parentElement;
    const insertParent = insertBefore && insertBefore.parentNode ? insertBefore.parentNode : col;
    const beforeNode = insertBefore && insertBefore.parentNode ? insertBefore : addBtn;

    updateWidgetInPlace(key, text, enText, sourceLabel, insertParent, beforeNode);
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
      if (mutations.every(isSelfMutation)) return;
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
        if (isInsidePreviewRoot(e.target)) return;
        if (
          e.target &&
          e.target.nodeType === 1 &&
          e.target.closest("[data-dr-preview-btn], [data-dr-filter-btn]")
        ) {
          return;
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
    // Hot-reload custom font when URL changes
    if (changes.customFontDataUrl) {
      customFontLoaded = false;
      vectorFontFamily = null;
      if (activeCustomFace) {
        document.fonts.delete(activeCustomFace);
        activeCustomFace = null;
      }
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
    try {
      await loadData();
      await loadSettings();
      if (fontsData) {
        bitmapFonts = engine.loadBitmapFonts(fontsData);
        await bitmapFonts.ready;
      }
      await ensureVectorFont();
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

/*
 * DRPreviewEngine — DELTARUNE in-game text preview engine
 * Works as a browser content script (globalThis.DRPreviewEngine) and in Node.js.
 * Pure, dependency-free port of the obj_writer text model from Deltarune_LineChecker.html.
 */
(function () {
  "use strict";

  /* ── Constants ─────────────────────────────────────────────── */

  const DEFAULT_CTX = {
    dw: {
      name: "Тёмный мир · диалог",
      font: "fnt_mainbig",
      chars: 33,
      faceChars: 26,
      faceX: 116,
      hspace: 16,
      vspace: 36,
      lines: 3,
      wrap: true,
      scale: 1,
    },
    lw: {
      name: "Светлый мир · диалог",
      font: "fnt_main",
      chars: 33,
      faceChars: 26,
      faceX: 58,
      hspace: 8,
      vspace: 18,
      lines: 3,
      wrap: true,
      scale: 2,
    },
    battle: {
      name: "Бой · текст",
      font: "fnt_mainbig",
      chars: 37,
      faceChars: 29,
      faceX: 116,
      hspace: 16,
      vspace: 36,
      lines: 3,
      wrap: true,
      scale: 1,
    },
    shop: {
      name: "Магазин · диалог",
      font: "fnt_mainbig",
      chars: 37,
      faceChars: 0,
      faceX: 0,
      hspace: 16,
      vspace: 36,
      lines: 4,
      wrap: true,
      scale: 1,
    },
    shop_music: {
      name: "Магазин (музыка) · диалог",
      font: "fnt_mainbig",
      chars: 37,
      faceChars: 0,
      faceX: 0,
      hspace: 16,
      vspace: 36,
      lines: 5,
      wrap: true,
      scale: 1,
    },
    balloon: {
      name: "Облачко · ручные переносы",
      font: "fnt_dotumche",
      chars: 0,
      faceChars: 0,
      faceX: 0,
      hspace: 9,
      vspace: 20,
      lines: 0,
      wrap: false,
      scale: 2,
      ink: "#000000",
      paper: "#ffffff",
    },
    ui: {
      name: "Интерфейс / меню",
      font: "fnt_main",
      chars: 0,
      faceChars: 0,
      faceX: 0,
      hspace: 8,
      vspace: 18,
      lines: 0,
      wrap: false,
      scale: 2,
      hashNewline: true,
    },
  };

  const BUNDLED_TTF_FONTS = {
    fnt_mainbig:      { file: "fnt_mainbig.ttf",      px: 32, label: "fnt_mainbig (Тёмный мир)" },
    fnt_main:         { file: "fnt_main.ttf",         px: 16, label: "fnt_main (Светлый мир / UI)" },
    fnt_dotumche:     { file: "fnt_dotumche.ttf",     px: 16, label: "fnt_dotumche (Облачко)" },
    fnt_mainbig_mono: { file: "fnt_mainbig_mono.ttf", px: 32, label: "fnt_mainbig_mono" },
    fnt_main_mono:    { file: "fnt_main_mono.ttf",    px: 16, label: "fnt_main_mono" },
    fnt_8bit:         { file: "fnt_8bit.ttf",         px: 16, label: "fnt_8bit" },
    fnt_comicsans:    { file: "fnt_comicsans.ttf",    px: 13, label: "fnt_comicsans" },
    fnt_legend:       { file: "fnt_legend.ttf",       px: 16, label: "fnt_legend" },
    fnt_small:        { file: "fnt_small.ttf",        px: 8,  label: "fnt_small" },
    fnt_tinynoelle:   { file: "fnt_tinynoelle.ttf",   px: 9,  label: "fnt_tinynoelle" },
    "8bit_operator":  { file: "8bitOperatorPlus-Regular.ttf", px: null, label: "8-bit Operator Plus" },
  };

  const DEFAULT_SETTINGS = {
    fontMode: "ttf",
    defaultFont: "auto",
    customFonts: [],
    wrapMode: "px",
    pipeMode: "hspace",
    letterSpacing: 0,
    collapsed: false,
  };

  const CUSTOM_FONT_REF_RX = /^custom:[A-Za-z0-9_-]+$/;

  const VALID_FONT_MODES = new Set(["ttf", "bitmap", "operator", "custom"]);
  const VALID_WRAP_MODES = new Set(["px", "chars"]);

  const COLORS = {
    R: "#ff0000",
    B: "#0000ff",
    Y: "#ffff00",
    G: "#00ff00",
    W: "#ffffff",
    X: "#000000",
    P: "#800080",
    M: "#800000",
    S: "#ff80ff",
    V: "#80ff80",
    a: "#84f9ff",
    y: "#fff8a1",
    g: "#aeffbc",
    o: "#ffac87",
    s: "#e2a8fc",
    p: "#ff8a90",
    b: "#86a7ff",
  };

  const RAINBOW_COLORS = ["#ff6b6b", "#ffa94d", "#ffe066", "#69db7c", "#4dabf7", "#b197fc"];

  const COMICSANS_MONO_ADJ = {
    w: 2,
    m: 3,
    i: -2,
    l: -2,
    s: -1,
    j: -1,
  };

  // Fallback advance widths for Russian punctuation missing from fonts.json
  // (calibrated to DeltaruneRus/lang/fonts/*.ttf).
  const MISSING_PUNCT_ADV = {
    0x00ab: { fnt_mainbig: 16, fnt_main: 8, fnt_dotumche: 8 }, // «
    0x00bb: { fnt_mainbig: 16, fnt_main: 8, fnt_dotumche: 8 }, // »
    0x2014: { fnt_mainbig: 18, fnt_main: 9, fnt_dotumche: 10 }, // —
    0x2026: { fnt_mainbig: 18, fnt_main: 9, fnt_dotumche: 10 }, // …
    0x2116: { fnt_mainbig: 26, fnt_main: 13, fnt_dotumche: 16 }, // №
    0x201c: { fnt_mainbig: 12, fnt_main: 6, fnt_dotumche: 7 }, // “
    0x201d: { fnt_mainbig: 12, fnt_main: 6, fnt_dotumche: 7 }, // ”
    0x201e: { fnt_mainbig: 12, fnt_main: 6, fnt_dotumche: 7 }, // „
    0x2019: { fnt_mainbig: 6, fnt_main: 3, fnt_dotumche: 3 }, // ’
  };

  /* ── Helpers ───────────────────────────────────────────────── */

  function stripCodes(s) {
    return s
      .replace(/\\../g, "")
      .replace(/\^\d/g, "")
      .replace(/[\/%]+$/g, "");
  }

  function guessCtx(key, text, enText) {
    const ref = enText != null && enText !== "" ? enText : text || "";
    const cleanKey = (key || "").replace(/^spm?_/, "");
    const obj = cleanKey.split("_slash_")[0];
    const t = stripCodes(ref).replace(/~\d/g, "").replace(/^[\s|]+/, "");

    const battle =
      /_enemy|scr_monster|battle|scr_spell|scr_mercy|_boss|recruit|scr_act|scr_encountersetup|obj_baseenemy|miniboss/i.test(
        obj
      );
    const light =
      /LW|town|festival|noellehouse|church_entrance|krisroom|hospital|school|diner|library|beach|_light/i.test(obj);

    // 1. UI check (must come before "*" check)
    if (
      /^DEVICE_|_menu|Draw_|scr_iteminfo|scr_armorinfo|scr_weaponinfo|scr_spellinfo|scr_recruit_info|scr_monstersetup|scr_itemuse|name/i.test(
        cleanKey
      ) &&
      !t.startsWith("*")
    ) {
      return "ui";
    }
    // 2. Dialogue lines starting with "*" → shop_music/shop/battle/lw/dw
    if (t.startsWith("*")) {
      if (/^obj_shop_ch2_music/i.test(obj)) return "shop_music";
      const shop = /^obj_shop/i.test(obj);
      if (shop) return "shop";
      return battle ? "battle" : light ? "lw" : "dw";
    }
    // 3. Balloon: ref ends with "/" or "/%" or "%"
    if (/\/%?$|%$/.test(ref.replace(/`./g, ""))) {
      return "balloon";
    }
    // 4. Fallback
    return "ui";
  }

  function guessFace(text, enText, ctxDef) {
    if (ctxDef && ctxDef.faceX === 0) return false;
    const rx = /\\E[0-9A-Za-z]|\\F[^0]/;
    return rx.test(text || "") || (enText ? rx.test(enText) : false);
  }

  function expandSubs(key, text, subsMap) {
    if (!text || !subsMap || !subsMap[key]) return text;
    const arr = subsMap[key];
    return text.replace(/~(\d)/g, (_, d) => {
      const idx = Number(d) - 1;
      return arr[idx] != null ? arr[idx] : "";
    });
  }

  /* ── Bitmap font loading (Promise + .ready) ────────────────── */

  function loadBitmapFonts(fontsJson) {
    const out = {};
    const entries = Object.entries(fontsJson || {});

    const ImageCtor =
      typeof globalThis !== "undefined" && typeof globalThis.Image !== "undefined" ? globalThis.Image : null;

    let pending = 0;
    let resolveFn = null;
    const readyP = new Promise((res) => {
      resolveFn = res;
    });

    if (entries.length === 0) {
      out.ready = readyP;
      Promise.resolve().then(() => resolveFn());
      return out;
    }

    const settled = new Set();

    for (const [name, f] of entries) {
      const glyphs = new Map();
      for (const [code, g] of Object.entries(f.glyphs || {})) {
        glyphs.set(Number(code), {
          x: g[0],
          y: g[1],
          w: g[2],
          h: g[3],
          shift: g[4],
          offset: g[5],
        });
      }

      const entry = {
        name: f.family || name,
        size: f.size || 12,
        img: null,
        glyphs: glyphs,
        tint: new Map(),
      };

      if (ImageCtor && f.png) {
        const img = new ImageCtor();
        entry.img = img;
        pending++;
        img.addEventListener("load", () => {
          settled.add(name);
          if (settled.size >= pending) resolveFn();
        });
        img.addEventListener("error", () => {
          settled.add(name);
          if (settled.size >= pending) resolveFn();
        });
        img.src = f.png;
      } else {
        entry.img = { complete: true, width: 0, height: 0 };
      }

      out[name] = entry;
    }

    out.ready = readyP;

    // Node.js: no images to load
    if (pending === 0) {
      Promise.resolve().then(() => resolveFn());
    }

    return out;
  }

  function getVectorFontPx(ctxDef, fontKey) {
    if (fontKey && BUNDLED_TTF_FONTS[fontKey] && BUNDLED_TTF_FONTS[fontKey].px) {
      return BUNDLED_TTF_FONTS[fontKey].px;
    }
    return Math.round(ctxDef.vspace * 0.72);
  }

  function parseImportedConfig(jsonText) {
    let data = jsonText;
    if (typeof jsonText === "string") {
      try {
        data = JSON.parse(jsonText);
      } catch (err) {
        return { ok: false, error: "Invalid JSON: " + (err && err.message ? err.message : String(err)) };
      }
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { ok: false, error: "Config must be a JSON object" };
    }

    const keyOverrides = {};
    if (data.keyOverrides !== undefined) {
      if (!data.keyOverrides || typeof data.keyOverrides !== "object" || Array.isArray(data.keyOverrides)) {
        return { ok: false, error: "keyOverrides must be an object" };
      }
      for (const [k, v] of Object.entries(data.keyOverrides)) {
        if (!v || typeof v !== "object" || Array.isArray(v)) {
          return { ok: false, error: `Invalid override for key "${k}"` };
        }
        const clean = {};
        if (v.ctx !== undefined) {
          if (typeof v.ctx !== "string" || !Object.prototype.hasOwnProperty.call(DEFAULT_CTX, v.ctx)) {
            return { ok: false, error: `Invalid ctx "${v.ctx}" for key "${k}"` };
          }
          clean.ctx = v.ctx;
        }
        if (v.face !== undefined) {
          if (typeof v.face !== "boolean" && v.face !== "portrait" && v.face !== "none") {
            return { ok: false, error: `Invalid face for key "${k}"` };
          }
          clean.face = v.face;
        }
        if (v.font !== undefined) {
          const validFont =
            typeof v.font === "string" &&
            (v.font === "" ||
              v.font === "operator" ||
              v.font === "custom" ||
              Object.prototype.hasOwnProperty.call(BUNDLED_TTF_FONTS, v.font) ||
              CUSTOM_FONT_REF_RX.test(v.font));
          if (!validFont) {
            return { ok: false, error: `Invalid font "${v.font}" for key "${k}"` };
          }
          clean.font = v.font;
        }
        keyOverrides[k] = clean;
      }
    }

    const settings = {};
    if (data.settings !== undefined) {
      if (!data.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) {
        return { ok: false, error: "settings must be an object" };
      }
      const s = data.settings;
      if (s.fontMode !== undefined) {
        if (typeof s.fontMode !== "string" || !VALID_FONT_MODES.has(s.fontMode)) {
          return { ok: false, error: `Invalid fontMode "${s.fontMode}"` };
        }
        settings.fontMode = s.fontMode;
      }
      if (s.defaultFont !== undefined) {
        const validDefaultFont =
          typeof s.defaultFont === "string" &&
          (s.defaultFont === "auto" ||
            s.defaultFont === "ttf" ||
            s.defaultFont === "bitmap" ||
            s.defaultFont === "operator" ||
            Object.prototype.hasOwnProperty.call(BUNDLED_TTF_FONTS, s.defaultFont) ||
            CUSTOM_FONT_REF_RX.test(s.defaultFont));
        if (!validDefaultFont) {
          return { ok: false, error: `Invalid defaultFont "${s.defaultFont}"` };
        }
        settings.defaultFont = s.defaultFont;
      }
      if (s.wrapMode !== undefined) {
        if (typeof s.wrapMode !== "string" || !VALID_WRAP_MODES.has(s.wrapMode)) {
          return { ok: false, error: `Invalid wrapMode "${s.wrapMode}"` };
        }
        settings.wrapMode = s.wrapMode;
      }
      if (s.letterSpacing !== undefined) {
        if (typeof s.letterSpacing !== "number" || !Number.isFinite(s.letterSpacing)) {
          return { ok: false, error: "Invalid letterSpacing" };
        }
        settings.letterSpacing = s.letterSpacing;
      }
    }

    return { ok: true, keyOverrides, settings };
  }

  /* ── Measurement ───────────────────────────────────────────── */

  function isComicSansFont(ctx, font, measureCtx) {
    if (ctx && ctx.font === "fnt_comicsans") return true;
    if (font && (font.name === "fnt_comicsans" || /comicsans/i.test(font.name))) return true;
    if (measureCtx && measureCtx.fontFamily === "fnt_comicsans") return true;
    return false;
  }

  function measureAdv(ch, ctx, font, settings, measureCtx) {
    if (ch === "\t" || ch === " " || ch === "*") return ctx.hspace;
    const monoAdj =
      settings.wrapMode === "chars" && isComicSansFont(ctx, font, measureCtx)
        ? COMICSANS_MONO_ADJ[ch] || 0
        : 0;
    if (settings.fontMode === "bitmap" && font) {
      const code = ch.charCodeAt(0);
      const g = font.glyphs.get(code);
      if (g) return g.shift + (settings.letterSpacing || 0) + monoAdj;
      const punct = MISSING_PUNCT_ADV[code];
      if (punct && punct[ctx.font] != null) {
        return punct[ctx.font] + (settings.letterSpacing || 0) + monoAdj;
      }
      return ctx.hspace + monoAdj;
    }
    if (
      measureCtx &&
      measureCtx.fontFamily &&
      (!font || settings.fontMode === "operator" || settings.fontMode === "custom")
    ) {
      return measureCtx.measureText(ch).width + (settings.letterSpacing || 0) + monoAdj;
    }
    return ctx.hspace + monoAdj;
  }

  /* ── Formatting (3-char control codes) ─────────────────────── */

  function formatText(text, ctx, face, settings, font, measureCtx) {
    const runs = [];
    if (!text) return runs;

    let i = 0;
    let col = null;
    let rainbow = false;
    let drawAster = true;
    let buf = "";

    const flush = () => {
      if (buf) {
        runs.push({ text: buf, col, rainbow, kind: "text" });
        buf = "";
      }
    };

    while (i < text.length) {
      const ch = text[i];

      // Control code \XX (backslash + 2 chars in GML, 3 chars total)
      if (ch === "\\" && i + 1 < text.length) {
        const codeType = text[i + 1];

        // \# — escaped literal # (2 chars)
        if (codeType === "#") {
          buf += "#";
          i += 2;
          continue;
        }

        flush();
        const codeLen = i + 2 < text.length ? 3 : 2;
        const code = text.slice(i, i + codeLen);

        // \*X — button icon placeholder (3 chars total in GML)
        if (codeType === "*") {
          runs.push({ text: "", col, kind: "buttonicon", code });
          i += codeLen;
          continue;
        }

        // 3-char codes: \cX, \EX, \FX, \mX, \VX, \TX, \MX, \sX, \fX, \CX, \SX, \IX, \OX
        if (codeLen === 3) {
          const param = text[i + 2];

          if (codeType === "c") {
            if (param === "Z") {
              rainbow = true;
              col = null;
            } else if (param === "0") {
              rainbow = false;
              col = null;
            } else {
              rainbow = false;
              if (COLORS[param]) col = COLORS[param];
            }
            runs.push({ text: "", col, rainbow, kind: "ctrl", code });
            i += 3;
            continue;
          }

          if (codeType === "F") {
            runs.push({ text: "", col, rainbow, kind: "face", hasFace: param !== "0", code });
            i += 3;
            continue;
          }

          if (codeType === "a" && (param === "c" || param === "l" || param === "r")) {
            runs.push({ text: "", col, rainbow, kind: "align", align: param, code });
            i += 3;
            continue;
          }

          if (codeType === "m") {
            drawAster = false;
            let tabs = 0;
            while (i + 3 + tabs < text.length && text[i + 3 + tabs] === "\t") {
              tabs += 1;
            }
            runs.push({ text: "", col, rainbow, kind: "ctrl", code, drawAster: false, widePrefTabs: tabs });
            i += 3;
            continue;
          }

          if (
            codeType === "E" ||
            codeType === "V" ||
            codeType === "T" ||
            codeType === "M" ||
            codeType === "s" ||
            codeType === "f" ||
            codeType === "C" ||
            codeType === "S" ||
            codeType === "I" ||
            codeType === "O"
          ) {
            runs.push({ text: "", col, rainbow, kind: "ctrl", code });
            i += 3;
            continue;
          }
        }

        // Unknown \XY code — consume 3 chars if available (never leak 3rd char)
        runs.push({ text: "", col, kind: "ctrl", code });
        i += codeLen;
        continue;
      }

      // Ch3 Tenna inline brace tags {I:...} / {S:...} (zero-width ctrl)
      if (ch === "{" && i + 2 < text.length && (text[i + 1] === "I" || text[i + 1] === "S") && text[i + 2] === ":") {
        const closeIdx = text.indexOf("}", i + 3);
        if (closeIdx !== -1) {
          flush();
          runs.push({ text: "", col, kind: "ctrl", code: text.slice(i, closeIdx + 1) });
          i = closeIdx + 1;
          continue;
        }
      }

      // Pause ^N (2 chars)
      if (ch === "^" && i + 1 < text.length && /\d/.test(text[i + 1])) {
        flush();
        runs.push({ text: "", col, kind: "pause" });
        i += 2;
        continue;
      }

      // Line break & or \n
      if (ch === "&" || ch === "\n") {
        flush();
        runs.push({ text: "", col, kind: "break" });
        i += 1;
        continue;
      }

      // End markers / and % (stop layout when !ctx.hashNewline, or pure trailing obj_writer markers in ui)
      if (ch === "/" || ch === "%") {
        const tail = ctx.hashNewline ? text.slice(i) : "";
        const isTrailingEnd =
          ctx.hashNewline &&
          /^(?:\/%?|%%|%)\s*$/.test(tail) &&
          !(ch === "%" && !tail.startsWith("%%") && i > 0 && /\d/.test(text[i - 1]));
        if (!ctx.hashNewline || isTrailingEnd) {
          flush();
          runs.push({ text: "", col, kind: "end" });
          i += 1;
          continue;
        }
      }

      // | indent marker
      if (ch === "|") {
        flush();
        runs.push({ text: "", col, kind: "indent" });
        i += 1;
        continue;
      }

      // ` escape — renders next char literally
      if (ch === "`") {
        flush();
        if (i + 1 < text.length) {
          buf += text[i + 1];
          i += 2;
        } else {
          i += 1;
        }
        continue;
      }

      // # marker (hash newline for ui context)
      if (ch === "#" && ctx.hashNewline) {
        flush();
        runs.push({ text: "", col, kind: "break" });
        i += 1;
        continue;
      }

      buf += ch;
      i += 1;
    }
    flush();
    return runs;
  }

  /* ── Layout (word-level wrapping, || indent, x0) ──────────── */

  function layoutText(runs, ctx, face, settings, font, measureCtx) {
    let hasFace = !!(face && ctx.faceX > 0);
    let x0 = hasFace && ctx.wrap ? ctx.faceX : 0;
    let limitPx = ctx.wrap
      ? hasFace
        ? ctx.faceX + ctx.faceChars * ctx.hspace
        : ctx.chars * ctx.hspace
      : Infinity;
    let innerLimitPx = ctx.wrap
      ? hasFace
        ? ctx.faceChars * ctx.hspace
        : ctx.chars * ctx.hspace
      : 0;

    const lines = [];
    let align = "l";
    let curLine = { glyphs: [], right: x0, indent: 0, align, x0, limitPx };
    let wx = x0;
    let aster = false;
    let drawAster = true;
    let prevCh = "";
    let rem = -1; // last space glyph index in current line
    let starIndent = 0;
    let widePrefTabs = 0;
    let lastBreakManual = false;
    let rainbowIdx = 0;

    const pipeWidth = () => {
      if (settings.fontMode === "bitmap" || settings.pipeMode === "hspace") {
        return ctx.hspace;
      }
      return (measureAdv("*", ctx, font, settings, measureCtx) + measureAdv(" ", ctx, font, settings, measureCtx)) / 2;
    };

    const applyLineIndent = (includeWidePref) => {
      if (curLine.glyphs.length === 0 && curLine.indent === 0) {
        const totalIndent =
          (starIndent > 0 ? starIndent : 0) +
          (includeWidePref && widePrefTabs > 0 ? widePrefTabs * ctx.hspace : 0);
        if (totalIndent > 0) {
          curLine.indent = totalIndent;
          wx = x0 + totalIndent;
          curLine.right = wx;
        }
      }
    };

    const finishLine = () => {
      if (curLine.glyphs.length > 0 || curLine.indent > 0) {
        lines.push(curLine);
      }
      curLine = { glyphs: [], right: x0, indent: 0, align, x0, limitPx };
      wx = x0;
      prevCh = "";
      rem = -1;
    };

    const wrapCurrentLine = () => {
      lastBreakManual = false;
      if (rem > 1) {
        const afterSpace = curLine.glyphs.splice(rem);
        if (afterSpace.length && afterSpace[0].ch === " ") afterSpace.shift();
        curLine.right =
          curLine.glyphs.length > 0
            ? curLine.glyphs[curLine.glyphs.length - 1].x + curLine.glyphs[curLine.glyphs.length - 1].w
            : curLine.x0;
        finishLine();
        applyLineIndent(true);
        const newLineIdx = lines.length;
        for (const g of afterSpace) {
          g.x = wx;
          g.line = newLineIdx;
          wx += g.w;
          curLine.glyphs.push(g);
          curLine.right = Math.max(curLine.right, g.x + g.w);
          prevCh = g.ch;
        }
        rem = -1;
      } else {
        finishLine();
        applyLineIndent(true);
      }
    };

    for (const run of runs) {
      if (run.kind === "break" || run.kind === "end") {
        finishLine();
        lastBreakManual = run.kind === "break";
        if (run.kind === "end") break;
        continue;
      }

      if (run.kind === "face") {
        if (ctx.faceX > 0) {
          hasFace = run.hasFace;
          x0 = hasFace && ctx.wrap ? ctx.faceX : 0;
          limitPx = ctx.wrap
            ? hasFace
              ? ctx.faceX + ctx.faceChars * ctx.hspace
              : ctx.chars * ctx.hspace
            : Infinity;
          innerLimitPx = ctx.wrap
            ? hasFace
              ? ctx.faceChars * ctx.hspace
              : ctx.chars * ctx.hspace
            : 0;
          if (curLine.glyphs.length === 0) {
            wx = x0;
            curLine.right = x0;
            curLine.x0 = x0;
            curLine.limitPx = limitPx;
          }
        }
        continue;
      }

      if (run.kind === "align") {
        align = run.align;
        curLine.align = align;
        continue;
      }

      if (run.kind === "indent") {
        const pw = pipeWidth();
        wx += pw;
        curLine.right = Math.max(curLine.right, wx);
        prevCh = "";
        continue;
      }

      if (run.kind === "ctrl" && run.drawAster === false) {
        drawAster = false;
        if (run.widePrefTabs > 0) widePrefTabs = run.widePrefTabs;
        continue;
      }

      if (run.kind === "pause" || run.kind === "tick" || run.kind === "ctrl" || run.kind === "buttonicon") continue;

      for (let ci = 0; ci < run.text.length; ci++) {
        const ch = run.text[ci];
        if (
          lines.length > 0 &&
          curLine.glyphs.length === 0 &&
          curLine.indent === 0 &&
          (aster || widePrefTabs > 0) &&
          ch !== "*"
        ) {
          const includeWidePref = !lastBreakManual;
          applyLineIndent(includeWidePref);
          lastBreakManual = false;
        }
        const adv = measureAdv(ch, ctx, font, settings, measureCtx);

        let displayCh = ch;
        if (ch === "*" && !aster) {
          aster = true;
          starIndent = 2 * pipeWidth();
          if (!drawAster) displayCh = " ";
        }

        // Special "?." kerning in proportional mode (obj_writer_Draw_0.gml:1093-1102)
        let kern = 0;
        if (settings.wrapMode !== "chars" && prevCh === "?" && ch === ".") {
          if (ctx.font === "fnt_mainbig") kern = -4;
          else if (ctx.font === "fnt_main") kern = -2;
        }

        // Auto-wrap
        const over =
          settings.wrapMode === "chars"
            ? curLine.glyphs.length >= (hasFace ? ctx.faceChars : ctx.chars)
            : wx + kern + adv > limitPx + 0.01;
        if (ctx.wrap && over) {
          if (ch === " ") {
            // Space itself crossed the line limit: wrap and consume the space
            finishLine();
            lastBreakManual = false;
            applyLineIndent(true);
            continue;
          }
          wrapCurrentLine();
          // After wrap, previous char on the new line may have changed
          kern = 0;
          if (settings.wrapMode !== "chars" && prevCh === "?" && ch === ".") {
            if (ctx.font === "fnt_mainbig") kern = -4;
            else if (ctx.font === "fnt_main") kern = -2;
          }
        }

        if (ch === " ") rem = curLine.glyphs.length;

        const gx = wx + kern;
        const gw = adv;
        const isRainbow = !!run.rainbow;
        let glyphCol = run.col;
        if (isRainbow) {
          glyphCol =
            displayCh !== " " && displayCh !== "\t"
              ? RAINBOW_COLORS[rainbowIdx++ % RAINBOW_COLORS.length]
              : null;
        }
        curLine.glyphs.push({
          ch: displayCh,
          x: gx,
          w: gw,
          col: glyphCol,
          rainbow: isRainbow,
          line: lines.length,
        });
        wx = gx + adv;
        curLine.right = Math.max(curLine.right, gx + gw);
        prevCh = displayCh;
      }
    }

    // Push final line
    if (curLine.glyphs.length > 0 || curLine.indent > 0) {
      lines.push(curLine);
    }

    const lineWidths = lines.map((l) => Math.max(0, Math.round(l.right - (l.x0 != null ? l.x0 : x0))));

    const overflowY = ctx.wrap && lines.length > ctx.lines;
    const overflowX = ctx.wrap && lines.some((l) => l.right > (l.limitPx != null ? l.limitPx : limitPx) + 0.5);

    return {
      lines: lines,
      limitPx: limitPx,
      innerLimitPx: innerLimitPx,
      overflowY: overflowY,
      overflowX: overflowX,
      lineCount: lines.length,
      lineWidths: lineWidths,
      x0: x0,
    };
  }

  /* ── Drawing (exact framing from Deltarune_LineChecker.html) ─ */

  function drawPreview(canvas, opts) {
    const { ctx, face, lay, bitmapFont, vectorFontFamily, settings } = opts;
    const g = canvas.getContext("2d");
    if (!g) return;

    const pad = Math.round(ctx.hspace * 1.5);
    const innerW = ctx.wrap
      ? ctx.chars * ctx.hspace
      : Math.max(120, ...lay.lines.map((l) => l.right)) + 4;
    const rows = Math.max(ctx.lines || 1, lay.lines.length);
    const W = innerW + pad * 2;
    const H = rows * ctx.vspace + pad * 2;
    const sc = ctx.scale || 1;

    canvas.width = W * sc;
    canvas.height = H * sc;
    g.imageSmoothingEnabled = false;
    g.setTransform(sc, 0, 0, sc, 0, 0);

    // Background
    g.fillStyle = ctx.paper || "#000000";
    g.fillRect(0, 0, W, H);

    // Frame
    if (ctx.wrap) {
      const boxH = ctx.lines * ctx.vspace + pad * 2;
      g.strokeStyle = "#ffffff";
      g.lineWidth = Math.max(2, ctx.hspace / 4);
      g.strokeRect(
        g.lineWidth / 2,
        g.lineWidth / 2,
        W - g.lineWidth,
        boxH - g.lineWidth
      );

      // Red overflow band below boxH
      if (rows > ctx.lines) {
        g.fillStyle = "rgba(211,58,44,0.28)";
        g.fillRect(0, boxH, W, H - boxH);
      }

      // Dashed red limit line
      g.strokeStyle = "rgba(255,90,80,0.75)";
      g.setLineDash([4, 4]);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(pad + lay.limitPx + 0.5, 0);
      g.lineTo(pad + lay.limitPx + 0.5, H);
      g.stroke();
      g.setLineDash([]);

      // Portrait placeholder box
      if (face && ctx.faceX > 0) {
        g.fillStyle = "#2b2b33";
        g.fillRect(pad - 4, pad - 2, ctx.faceX - 14, Math.min(ctx.faceX - 14, ctx.lines * ctx.vspace - 4));
        g.fillStyle = "#77778a";
        g.font = `${Math.round(ctx.hspace * 0.75)}px system-ui`;
        g.textBaseline = "top";
        g.fillText("портрет", pad, pad + 4);
      }
    } else if (ctx.paper) {
      g.strokeStyle = "#000000";
      g.lineWidth = 1;
      g.strokeRect(0.5, 0.5, W - 1, H - 1);
    }

    // Render glyphs
    const vectorFontPx = opts.vectorFontPx || Math.round(ctx.vspace * 0.72);
    const defaultInk = ctx.ink || "#ffffff";
    let rainbowDrawIdx = 0;

    for (const line of lay.lines) {
      let alignOffset = 0;
      if (line.align === "c" || line.align === "r") {
        const lineX0 = line.x0 != null ? line.x0 : lay.x0;
        const areaRight = ctx.wrap
          ? line.limitPx != null
            ? line.limitPx
            : lay.limitPx
          : innerW;
        const areaW = Math.max(0, areaRight - lineX0);
        const lineW = Math.max(0, line.right - lineX0);
        const slack = Math.max(0, areaW - lineW);
        alignOffset = line.align === "c" ? Math.floor(slack / 2) : slack;
      }

      for (const q of line.glyphs) {
        const lineLimit = line.limitPx != null ? line.limitPx : lay.limitPx;
        const isOverflow =
          ctx.wrap && (q.line >= ctx.lines || q.x + q.w > lineLimit + 0.5);
        const col = isOverflow
          ? "#ff5a4e"
          : q.rainbow
            ? q.col ||
              (q.ch !== " " && q.ch !== "\t"
                ? RAINBOW_COLORS[rainbowDrawIdx++ % RAINBOW_COLORS.length]
                : defaultInk)
            : q.col || defaultInk;
        const drawX = pad + q.x + alignOffset;

        if (bitmapFont) {
          const code = q.ch.charCodeAt(0);
          const glyph = bitmapFont.glyphs.get(code);
          if (glyph && bitmapFont.img && bitmapFont.img.complete) {
            let tintCanvas = bitmapFont.tint.get(col);
            if (!tintCanvas) {
              tintCanvas = document.createElement("canvas");
              tintCanvas.width = bitmapFont.img.width || 1;
              tintCanvas.height = bitmapFont.img.height || 1;
              const tc = tintCanvas.getContext("2d");
              tc.drawImage(bitmapFont.img, 0, 0);
              tc.globalCompositeOperation = "source-in";
              tc.fillStyle = col;
              tc.fillRect(0, 0, tintCanvas.width, tintCanvas.height);
              bitmapFont.tint.set(col, tintCanvas);
            }
            // glyph.offset is X offset
            g.drawImage(
              tintCanvas,
              glyph.x,
              glyph.y,
              glyph.w,
              glyph.h,
              drawX + (glyph.offset || 0),
              pad + q.line * ctx.vspace,
              glyph.w,
              glyph.h
            );
          } else if (q.ch !== " ") {
            g.font = `${vectorFontPx}px monospace`;
            g.textBaseline = "top";
            g.fillStyle = col;
            g.fillText(q.ch, drawX, pad + q.line * ctx.vspace);
          }
        } else if (vectorFontFamily) {
          g.font = `${vectorFontPx}px "${vectorFontFamily}", monospace`;
          g.textBaseline = "top";
          g.fillStyle = col;
          g.fillText(q.ch, drawX, pad + q.line * ctx.vspace);
        } else {
          g.font = `${vectorFontPx}px monospace`;
          g.textBaseline = "top";
          g.fillStyle = col;
          g.fillText(q.ch, drawX, pad + q.line * ctx.vspace);
        }
      }
    }
  }

  /* ── Public API ────────────────────────────────────────────── */

  const api = {
    DEFAULT_CTX: DEFAULT_CTX,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    BUNDLED_TTF_FONTS: BUNDLED_TTF_FONTS,
    COLORS: COLORS,
    stripCodes: stripCodes,
    guessCtx: guessCtx,
    guessFace: guessFace,
    expandSubs: expandSubs,
    loadBitmapFonts: loadBitmapFonts,
    getVectorFontPx: getVectorFontPx,
    parseImportedConfig: parseImportedConfig,
    measureAdv: measureAdv,
    formatText: formatText,
    layoutText: layoutText,
    drawPreview: drawPreview,
  };

  if (typeof globalThis !== "undefined") {
    globalThis.DRPreviewEngine = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})();

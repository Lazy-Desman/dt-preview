/* tests/engine.test.mjs — Node built-in test, no npm packages */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const ENGINE_PATH = path.join(ROOT, "extension", "src", "engine.js");
const MANIFEST_PATH = path.join(ROOT, "extension", "manifest.json");
const FONTS_PATH = path.join(ROOT, "extension", "data", "fonts.json");
const FONTS_DIR = path.join(ROOT, "extension", "assets", "fonts");
const EN_PATH = path.join(ROOT, "extension", "data", "en.json");
const SUBS_PATH = path.join(ROOT, "extension", "data", "subs.json");

/* ── Load engine in Node context ─────────────────────────────── */

let engine;
const mod = await import("file://" + ENGINE_PATH + "?t=" + Date.now());
engine = globalThis.DRPreviewEngine || mod;

const BITMAP_SETTINGS = { ...engine.DEFAULT_SETTINGS, fontMode: "bitmap" };

const fontsData = JSON.parse(fs.readFileSync(FONTS_PATH, "utf8"));
const enData = JSON.parse(fs.readFileSync(EN_PATH, "utf8"));
const subsData = JSON.parse(fs.readFileSync(SUBS_PATH, "utf8"));

/* ── Helpers ─────────────────────────────────────────────────── */

function makeMeasureCtx(fontFamily) {
  return {
    fontFamily: fontFamily || null,
    measureText: (ch) => ({ width: 8 }),
  };
}

function makeBitmapFont(fontsJson, name) {
  const fonts = engine.loadBitmapFonts(fontsJson);
  return fonts[name] || fonts.fnt_main;
}

/* ── Tests ───────────────────────────────────────────────────── */

describe("DRPreviewEngine", () => {
  it("exports expected API", () => {
    assert.ok(engine, "engine loaded");
    assert.equal(typeof engine.guessCtx, "function");
    assert.equal(typeof engine.guessFace, "function");
    assert.equal(typeof engine.expandSubs, "function");
    assert.equal(typeof engine.formatText, "function");
    assert.equal(typeof engine.layoutText, "function");
    assert.equal(typeof engine.stripCodes, "function");
    assert.equal(typeof engine.loadBitmapFonts, "function");
    assert.equal(typeof engine.measureAdv, "function");
    assert.equal(typeof engine.getVectorFontPx, "function");
    assert.equal(typeof engine.parseImportedConfig, "function");
    assert.ok(engine.BUNDLED_TTF_FONTS && typeof engine.BUNDLED_TTF_FONTS === "object", "BUNDLED_TTF_FONTS exported");
    // loadBitmapFonts returns an object with .ready promise
    const fonts = engine.loadBitmapFonts(fontsData);
    assert.ok(fonts && typeof fonts.ready === "object", "loadBitmapFonts returns .ready promise");
  });

  describe("BUNDLED_TTF_FONTS and TTF defaults", () => {
    it("DEFAULT_SETTINGS has ttf/auto/customFonts defaults and no showEnRef", () => {
      assert.equal(engine.DEFAULT_SETTINGS.fontMode, "ttf");
      assert.equal(engine.DEFAULT_SETTINGS.defaultFont, "auto");
      assert.deepEqual(engine.DEFAULT_SETTINGS.customFonts, []);
      assert.equal(engine.DEFAULT_SETTINGS.wrapMode, "px");
      assert.equal(engine.DEFAULT_SETTINGS.pipeMode, "hspace");
      assert.equal(engine.DEFAULT_SETTINGS.letterSpacing, 0);
      assert.equal(engine.DEFAULT_SETTINGS.collapsed, false);
      assert.equal(Object.prototype.hasOwnProperty.call(engine.DEFAULT_SETTINGS, "showEnRef"), false);
    });

    it("every font file in BUNDLED_TTF_FONTS exists in extension/assets/fonts/", () => {
      for (const [key, entry] of Object.entries(engine.BUNDLED_TTF_FONTS)) {
        const fp = path.join(FONTS_DIR, entry.file);
        assert.ok(fs.existsSync(fp), `font file exists for ${key}: ${entry.file}`);
      }
    });

    it("getVectorFontPx returns bundled px or fallback", () => {
      assert.equal(engine.getVectorFontPx(engine.DEFAULT_CTX.dw, "fnt_mainbig"), 32);
      assert.equal(engine.getVectorFontPx(engine.DEFAULT_CTX.lw, "fnt_main"), 16);
      assert.equal(engine.getVectorFontPx(engine.DEFAULT_CTX.dw, "fnt_comicsans"), 13);
      assert.equal(engine.getVectorFontPx(engine.DEFAULT_CTX.dw, "fnt_small"), 8);
      assert.equal(engine.getVectorFontPx(engine.DEFAULT_CTX.dw, "fnt_tinynoelle"), 9);
      assert.equal(
        engine.getVectorFontPx(engine.DEFAULT_CTX.dw, "8bit_operator"),
        Math.round(engine.DEFAULT_CTX.dw.vspace * 0.72)
      );
      assert.equal(
        engine.getVectorFontPx(engine.DEFAULT_CTX.lw, "unknown_font"),
        Math.round(engine.DEFAULT_CTX.lw.vspace * 0.72)
      );
    });

    it("measureAdv uses measureCtx in 'ttf' mode when bitmapFont is null", () => {
      const ctx = engine.DEFAULT_CTX.dw;
      const mc = {
        fontFamily: "fnt_mainbig",
        measureText: (ch) => ({ width: ch === "W" ? 20 : 12 }),
      };
      const ttfSettings = { ...engine.DEFAULT_SETTINGS, fontMode: "ttf", letterSpacing: 2 };
      assert.equal(engine.measureAdv("W", ctx, null, ttfSettings, mc), 22);
      assert.equal(engine.measureAdv("A", ctx, null, ttfSettings, mc), 14);
      assert.equal(engine.measureAdv(" ", ctx, null, ttfSettings, mc), ctx.hspace);
      assert.equal(engine.measureAdv("*", ctx, null, ttfSettings, mc), ctx.hspace);
      assert.equal(engine.measureAdv("\t", ctx, null, ttfSettings, mc), ctx.hspace);

      // Per-string TTF override when global fontMode is "bitmap" and bitmapFont is null
      const bmOverrideSettings = { ...engine.DEFAULT_SETTINGS, fontMode: "bitmap", letterSpacing: 1 };
      assert.equal(engine.measureAdv("W", ctx, null, bmOverrideSettings, mc), 21);
      assert.equal(engine.measureAdv("A", ctx, null, bmOverrideSettings, mc), 13);
    });
  });

  describe("parseImportedConfig", () => {
    it("accepts valid JSON string and object", () => {
      const payload = {
        version: 1,
        settings: { fontMode: "ttf", defaultFont: "custom:font_123", wrapMode: "px", letterSpacing: 1 },
        keyOverrides: {
          obj_test_1: { ctx: "dw", face: true, font: "fnt_mainbig" },
          obj_test_2: { ctx: "ui", face: false, font: "" },
          obj_test_3: { ctx: "lw", face: "portrait", font: "operator" },
          obj_test_4: { ctx: "balloon", face: "none", font: "custom" },
          obj_test_5: { ctx: "dw", face: false, font: "custom:font_123" },
        },
      };
      const fromStr = engine.parseImportedConfig(JSON.stringify(payload));
      assert.equal(fromStr.ok, true);
      assert.deepEqual(fromStr.settings, payload.settings);
      assert.deepEqual(fromStr.keyOverrides, payload.keyOverrides);

      const fromObj = engine.parseImportedConfig(payload);
      assert.equal(fromObj.ok, true);
      assert.deepEqual(fromObj.settings, payload.settings);
      assert.deepEqual(fromObj.keyOverrides, payload.keyOverrides);

      // Accepts "auto", "ttf", "bitmap", bundled TTF keys, "operator", and custom:<id> as defaultFont
      for (const df of ["auto", "ttf", "bitmap", "fnt_mainbig", "operator", "custom:my-font_42"]) {
        const res = engine.parseImportedConfig({ settings: { defaultFont: df } });
        assert.equal(res.ok, true, `defaultFont "${df}" should be accepted`);
        assert.equal(res.settings.defaultFont, df);
      }

      // Ignores removed showEnRef key
      const withShowEnRef = engine.parseImportedConfig({ settings: { showEnRef: true, fontMode: "ttf" } });
      assert.equal(withShowEnRef.ok, true);
      assert.equal(Object.prototype.hasOwnProperty.call(withShowEnRef.settings, "showEnRef"), false);
      assert.equal(withShowEnRef.settings.fontMode, "ttf");
    });

    it("rejects malformed JSON and invalid fields cleanly", () => {
      assert.equal(engine.parseImportedConfig("{bad json").ok, false);
      assert.equal(engine.parseImportedConfig("[]").ok, false);
      assert.equal(engine.parseImportedConfig(null).ok, false);
      assert.equal(engine.parseImportedConfig({ keyOverrides: [] }).ok, false);
      assert.equal(engine.parseImportedConfig({ keyOverrides: { a: { ctx: "bogus" } } }).ok, false);
      assert.equal(engine.parseImportedConfig({ keyOverrides: { a: { face: "yes" } } }).ok, false);
      assert.equal(engine.parseImportedConfig({ keyOverrides: { a: { font: "no_such_font" } } }).ok, false);
      assert.equal(engine.parseImportedConfig({ keyOverrides: { a: { font: "custom:" } } }).ok, false);
      assert.equal(engine.parseImportedConfig({ keyOverrides: { a: { font: "custom:bad id!" } } }).ok, false);
      assert.equal(engine.parseImportedConfig({ settings: { fontMode: "comic" } }).ok, false);
      assert.equal(engine.parseImportedConfig({ settings: { defaultFont: "" } }).ok, false);
      assert.equal(engine.parseImportedConfig({ settings: { defaultFont: "custom" } }).ok, false);
      assert.equal(engine.parseImportedConfig({ settings: { defaultFont: "custom:" } }).ok, false);
      assert.equal(engine.parseImportedConfig({ settings: { defaultFont: "no_such_font" } }).ok, false);
      assert.equal(engine.parseImportedConfig({ settings: { wrapMode: "em" } }).ok, false);
      assert.equal(engine.parseImportedConfig({ settings: { letterSpacing: "2" } }).ok, false);
      assert.equal(engine.parseImportedConfig({ settings: { letterSpacing: Infinity } }).ok, false);
    });
  });

  describe("stripCodes", () => {
    it("removes DELTARUNE control codes", () => {
      assert.equal(engine.stripCodes("\\Ef* Kris.../%"), "* Kris...");
      assert.equal(engine.stripCodes("\\E0\\Vp* Hello^1. world/"), "* Hello. world");
      assert.equal(engine.stripCodes("plain text"), "plain text");
    });
  });

  describe("guessCtx", () => {
    it("obj_ch5_DW19_slash_Step_0_gml_244_0 → dw, face=true", () => {
      const key = "obj_ch5_DW19_slash_Step_0_gml_244_0";
      const text = "* Крис...";
      const en = enData[key];
      assert.equal(engine.guessCtx(key, text, en), "dw");
      assert.equal(engine.guessFace(text, en), true);
    });

    it("obj_ch5_DW22_slash_Step_0_gml_194_0 → dw, face=true", () => {
      const key = "obj_ch5_DW22_slash_Step_0_gml_194_0";
      const text = "* Всей нашей надеждой..^1. всем человеческим духом...";
      const en = enData[key];
      assert.equal(engine.guessCtx(key, text, en), "dw");
      assert.equal(engine.guessFace(text, en), true);
    });

    it("LW key → lw", () => {
      const key = "obj_town_mid_teacup_slash_Step_0_gml_69_0";
      const en = enData[key] || "";
      const ctx = engine.guessCtx(key, "* Test", en);
      assert.equal(ctx, "lw");
    });

    it("battle key → battle", () => {
      const key = "obj_orange_enemy_slash_Step_0_gml_24_0";
      const en = enData[key] || "";
      const ctx = engine.guessCtx(key, "* Enemy text", en);
      assert.equal(ctx, "battle");
    });

    it("balloon key (no * prefix) → balloon", () => {
      // Real balloon text from en.json: does NOT start with "*" after stripping, ends with "/%"
      const key = "obj_orange_enemy_slash_Step_0_gml_69_0";
      const en = enData[key] || "";
      const text = enData[key] || "";
      const ctx = engine.guessCtx(key, text, en);
      assert.equal(ctx, "balloon");
    });

    it("portraitless dialogue line starting with * and ending with / → dw, NOT balloon", () => {
      const key = "obj_ch5_DW22_slash_Step_0_gml_194_0";
      const text = "* You opened the door./";
      const en = enData[key] || "";
      const ctx = engine.guessCtx(key, text, en);
      assert.equal(ctx, "dw");
    });

    it("ui key → ui", () => {
      const key = "scr_spellinfo_slash_scr_spellinfo_gml_3_0";
      const en = enData[key] || "";
      const ctx = engine.guessCtx(key, "Some menu text", en);
      assert.equal(ctx, "ui");
    });

    it("obj_shop1_slash_Draw_0_gml_483_0 → shop, face=false, no overflow (EN & RU)", () => {
      const key = "obj_shop1_slash_Draw_0_gml_483_0";
      const en = enData[key];
      const ruPath = "/tmp/swarm-refs/DeltaruneRus/lang/chapter5/strings.json";
      const ru = fs.existsSync(ruPath)
        ? JSON.parse(fs.readFileSync(ruPath, "utf8"))[key]
        : "\\E2* Идеально^1. Нам нужен лишь ещё один..^1. да^1, следующий противник станет для тебя последним^1. Уверен, ты с лёгкостью одолеешь его!/";
      const bmFont = makeBitmapFont(fontsData, "fnt_mainbig");
      const mc = makeMeasureCtx();

      for (const [label, text] of [["EN", en], ["RU", ru]]) {
        const ctxKey = engine.guessCtx(key, text, en);
        assert.equal(ctxKey, "shop", `${label}: guessCtx should be shop`);
        const ctxDef = engine.DEFAULT_CTX[ctxKey];
        const face = engine.guessFace(text, en, ctxDef);
        assert.equal(face, false, `${label}: shop face should be false even with \\E2`);
        const runs = engine.formatText(text, ctxDef, face, BITMAP_SETTINGS, bmFont, mc);
        const lay = engine.layoutText(runs, ctxDef, face, BITMAP_SETTINGS, bmFont, mc);
        assert.equal(lay.overflowY, false, `${label}: overflowY should be false (lines=${lay.lineCount})`);
        assert.equal(lay.overflowX, false, `${label}: overflowX should be false`);
      }
    });

    it("strips sp_/spm_ prefix, matches battle/encountersetup, and uses shop_music for obj_shop_ch2_music", () => {
      assert.equal(engine.guessCtx("sp_obj_shop1_slash_Draw_0_gml_483_0", "* Hi", "* Hi"), "shop");
      assert.equal(engine.guessCtx("spm_obj_shop1_slash_Draw_0_gml_483_0", "* Hi", "* Hi"), "shop");
      assert.equal(engine.guessCtx("sp_scr_encountersetup_slash_scr_encountersetup_gml_1_0", "* Go", "* Go"), "battle");
      assert.equal(engine.guessCtx("obj_baseenemy_slash_Step_0_gml_10_0", "* Attack", "* Attack"), "battle");
      assert.equal(engine.guessCtx("obj_plat_enm_orange_miniboss_slash_Step_0_gml_1_0", "* Roar", "* Roar"), "battle");

      const musicKey = "obj_shop_ch2_music_slash_Draw_0_gml_168_0";
      const musicEn = enData[musicKey] || "* Line1&* Line2&* Line3&* Line4&* Line5/";
      const ctxKey = engine.guessCtx(musicKey, musicEn, musicEn);
      assert.equal(ctxKey, "shop_music");
      const ctxDef = engine.DEFAULT_CTX[ctxKey];
      const bmFont = makeBitmapFont(fontsData, ctxDef.font);
      const runs = engine.formatText(musicEn, ctxDef, false, BITMAP_SETTINGS, bmFont, makeMeasureCtx());
      const lay = engine.layoutText(runs, ctxDef, false, BITMAP_SETTINGS, bmFont, makeMeasureCtx());
      assert.equal(lay.overflowY, false, `shop_music 5-line EN should not overflow (lines=${lay.lineCount})`);
      assert.equal(lay.overflowX, false);
    });
  });

  describe("expandSubs", () => {
    it("expands ~1/~2 placeholders from subs.json", () => {
      const key = "obj_dw_fcastle_sandtrap_slash_Other_12_gml_68_0";
      const text = "~1* Oh^1, howdy^1, y'all!/";
      const result = engine.expandSubs(key, text, subsData);
      assert.ok(result.includes("\\m4\t\t"), "should contain ~1 substitution");
    });

    it("returns original text when no subs for key", () => {
      const result = engine.expandSubs("nonexistent_key", "hello ~1 world", {});
      assert.equal(result, "hello ~1 world");
    });
  });

  describe("formatText + layoutText", () => {
    const ctxDef = engine.DEFAULT_CTX.dw;
    const mc = makeMeasureCtx();
    const bmFont = makeBitmapFont(fontsData, "fnt_mainbig");

    it("short text fits (no overflow)", () => {
      const runs = engine.formatText("* Kris...", ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(lay.overflowY, false);
      assert.equal(lay.overflowX, false);
    });

    it("very long text triggers overflowY", () => {
      const longText = "* " + "Крис ".repeat(80);
      const runs = engine.formatText(longText, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(lay.overflowY, true);
    });

    it("long single unbreakable word wraps mid-word and triggers overflowY", () => {
      const longWord = "* " + "А".repeat(200);
      const runs = engine.formatText(longWord, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(lay.overflowY, true);
    });

    it("wide glyphs exceeding pixel limit in chars mode trigger overflowX", () => {
      const wideLine = "* " + "Щ".repeat(24);
      const charsSettings = { ...BITMAP_SETTINGS, wrapMode: "chars", letterSpacing: 6 };
      const runs = engine.formatText(wideLine, ctxDef, true, charsSettings, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, true, charsSettings, bmFont, mc);
      assert.equal(lay.overflowX, true);
    });

    it("& forces line break", () => {
      const text = "Line1&Line2";
      const runs = engine.formatText(text, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      assert.ok(lay.lines.length >= 2, "should have at least 2 lines");
    });

    it("3-char control codes: \\cY, \\E0, \\F1, \\m4 parsed without stray chars", () => {
      const text = "\\cY* Hello\\c0 world\\E0\\F1\\m4 end";
      const runs = engine.formatText(text, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      // Collect all text from text runs
      const renderedText = runs.filter((r) => r.kind === "text").map((r) => r.text).join("");
      // No stray Y, 0, 1, 4 from control codes
      assert.ok(!renderedText.includes("Y"), "no stray Y from \\cY");
      assert.ok(!renderedText.includes("0"), "no stray 0 from \\c0");
      // The "0" and "1" and "4" appearing in "Hello" or "world" are fine — but the control code params should not leak
      // Check that the runs don't contain text that came from control code params
      const ctrlRuns = runs.filter((r) => r.kind === "ctrl");
      for (const cr of ctrlRuns) {
        assert.ok(cr.code.length >= 2, "ctrl code captured");
      }
    });

    it("word-level wrapping breaks at spaces, not mid-word, with consistent g.line indices", () => {
      const text = "* What ho^1! That prioress is a real tall glass of water herself...";
      const runs = engine.formatText(text, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(lay.overflowX, false, "should not overflow when wrapping at spaces");
      assert.equal(lay.lines.length, 2, "should wrap onto 2 lines");
      for (let li = 0; li < lay.lines.length; li++) {
        for (const g of lay.lines[li].glyphs) {
          assert.equal(g.line, li, `glyph '${g.ch}' on line ${li} must have g.line === ${li}`);
        }
      }
      const line1Text = lay.lines[1].glyphs.map((g) => g.ch).join("");
      // Spaces and "*" advance by ctx.hspace (16px on fnt_mainbig) per DeltranslatePatch obj_writer,
      // so line 0 wraps cleanly before "tall" instead of "glass".
      assert.ok(line1Text.startsWith("tall"), `line 1 should start with 'tall', got '${line1Text}'`);
    });

    it("3-char control codes: \\*Z, \\T1, \\M0, \\s0, \\O1 parsed without leaked chars", () => {
      const text = "* \\*Z\\T1\\M0\\s0\\O1\\X9OK";
      const runs = engine.formatText(text, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const renderedText = runs.filter((r) => r.kind === "text").map((r) => r.text).join("");
      assert.equal(renderedText, "* OK", "no 3rd char should leak from any 3-char \\XY code");
      const btnRun = runs.find((r) => r.kind === "buttonicon");
      assert.ok(btnRun, "buttonicon run emitted for \\*Z");
      assert.equal(btnRun.code, "\\*Z", "\\*Z consumes 3 chars");
      const ctrlCodes = runs.filter((r) => r.kind === "ctrl").map((r) => r.code);
      assert.deepEqual(ctrlCodes, ["\\T1", "\\M0", "\\s0", "\\O1", "\\X9"]);
    });

    it("?. kerning applies -4px on fnt_mainbig and -2px on fnt_main in proportional mode only", () => {
      const bigFont = makeBitmapFont(fontsData, "fnt_mainbig");
      const bigRuns = engine.formatText("?.", engine.DEFAULT_CTX.dw, false, BITMAP_SETTINGS, bigFont, mc);
      const bigLay = engine.layoutText(bigRuns, engine.DEFAULT_CTX.dw, false, BITMAP_SETTINGS, bigFont, mc);
      const [bq, bd] = bigLay.lines[0].glyphs;
      assert.equal(bd.x, bq.x + bq.w - 4, "fnt_mainbig ?. should kern by -4px");

      const bigCharsLay = engine.layoutText(
        bigRuns,
        engine.DEFAULT_CTX.dw,
        false,
        { ...BITMAP_SETTINGS, wrapMode: "chars" },
        bigFont,
        mc
      );
      const [cbq, cbd] = bigCharsLay.lines[0].glyphs;
      assert.equal(cbd.x, cbq.x + cbq.w, "fnt_mainbig ?. should NOT kern in chars mode");

      const mainFont = makeBitmapFont(fontsData, "fnt_main");
      const mainRuns = engine.formatText("?.", engine.DEFAULT_CTX.lw, false, BITMAP_SETTINGS, mainFont, mc);
      const mainLay = engine.layoutText(mainRuns, engine.DEFAULT_CTX.lw, false, BITMAP_SETTINGS, mainFont, mc);
      const [mq, md] = mainLay.lines[0].glyphs;
      assert.equal(md.x, mq.x + mq.w - 2, "fnt_main ?. should kern by -2px");
    });

    it("\\m4 hides leading * by replacing it with a space in layout", () => {
      const text = "\\m4* Hidden";
      const runs = engine.formatText(text, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(lay.lines[0].glyphs[0].ch, " ", "leading * replaced with space");
      assert.equal(lay.lines[0].glyphs[0].w, ctxDef.hspace, "replaced space keeps hspace advance");
    });

    it("wide_pref miniface auto-indent matches Ch5 obj_writer_Other_15.gml (with & without ~2)", () => {
      const key = "obj_ch5_DWCL01_slash_Step_0_gml_528_0";
      const enRaw = enData[key];
      assert.ok(enRaw.includes("~1") && enRaw.includes("~2"), "fixture has ~1 and ~2");
      const firstVisible = (line) => line.glyphs.find((g) => g.ch !== "\t" && g.ch !== " ");

      // 1. With ~2 present (&\t\t): must NOT double-indent; line 2 aligns with line 1's 'O'
      const enExpanded = engine.expandSubs(key, enRaw, subsData);
      const enRuns = engine.formatText(enExpanded, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const enLay = engine.layoutText(enRuns, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(enLay.lines.length, 2, "EN with ~2 splits into 2 lines");
      const enL0 = firstVisible(enLay.lines[0]);
      const enL1 = firstVisible(enLay.lines[1]);
      assert.equal(enL0.ch, "O");
      assert.equal(enL1.ch, "p");
      assert.equal(enL0.x, 4 * ctxDef.hspace, "line 1 starts at 2 tabs + * + space = 4*hspace");
      assert.equal(enL1.x, enL0.x, "line 2 with &\\t\\t must NOT double-indent");

      // 2. With ~2 removed (Russian translation): auto-wrapped lines 2 and 3 align with 'О'
      const ruRaw = "~1* Ох^1, ВСЁ НАМНОГО ХУЖЕ^1! Терь я должен быть наказан вечнонаказуемым стилем.../%";
      const ruExpanded = engine.expandSubs(key, ruRaw, subsData);
      const ruRuns = engine.formatText(ruExpanded, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const ruLay = engine.layoutText(ruRuns, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      assert.ok(ruLay.lines.length >= 3, `RU should wrap onto >= 3 lines, got ${ruLay.lines.length}`);
      const ruL0 = firstVisible(ruLay.lines[0]);
      assert.equal(ruL0.ch, "О");
      assert.equal(ruL0.x, 4 * ctxDef.hspace);
      for (let li = 1; li < ruLay.lines.length; li++) {
        const first = firstVisible(ruLay.lines[li]);
        assert.equal(first.x, ruL0.x, `RU line ${li} ('${first.ch}') aligns with line 0 '${ruL0.ch}'`);
      }

      // 3. Explicit & without leading \t after \m4\t\t* does NOT add widePrefTabs (auto-wrap only)
      const manualRuns = engine.formatText("\\m4\t\t* One&Two", ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const manualLay = engine.layoutText(manualRuns, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(manualLay.lines.length, 2);
      assert.equal(firstVisible(manualLay.lines[1]).x, 2 * ctxDef.hspace);

      // 4. 1-tab wide_pref (\m2\t* ...) auto-wrap indents continuation lines by 1*hspace + 2*hspace = 3*hspace
      const oneTab = "\\m2\t* " + "word ".repeat(10);
      const oneRuns = engine.formatText(oneTab, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const oneLay = engine.layoutText(oneRuns, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      assert.ok(oneLay.lines.length >= 2);
      assert.equal(firstVisible(oneLay.lines[1]).x, firstVisible(oneLay.lines[0]).x);
      assert.equal(firstVisible(oneLay.lines[1]).x, 3 * ctxDef.hspace);
    });

    it("mid-string \\F0 / \\F1 / \\F◘ dynamically toggle x0 and limitPx", () => {
      // Starting with face=true, \F0 switches to full width (x0=0, limitPx=chars*hspace)
      const offRuns = engine.formatText("* Hi&\\F0Full width", ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      const offLay = engine.layoutText(offRuns, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(offLay.lines.length, 2);
      assert.equal(offLay.lines[0].x0, ctxDef.faceX);
      assert.equal(offLay.lines[0].limitPx, ctxDef.faceX + ctxDef.faceChars * ctxDef.hspace);
      assert.equal(offLay.lines[1].x0, 0);
      assert.equal(offLay.lines[1].limitPx, ctxDef.chars * ctxDef.hspace);
      assert.equal(offLay.lines[1].glyphs[0].x, 2 * ctxDef.hspace);

      // Starting with face=false, \F1 and Ch5 \F◘ enable face indent and limitPx
      for (const code of ["\\F1", "\\F◘"]) {
        const onRuns = engine.formatText(`${code}* Face on`, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
        const onLay = engine.layoutText(onRuns, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
        assert.equal(onLay.x0, ctxDef.faceX, `${code} should set x0 to faceX`);
        assert.equal(onLay.limitPx, ctxDef.faceX + ctxDef.faceChars * ctxDef.hspace, `${code} should set face limitPx`);
        assert.equal(onLay.lines[0].glyphs[0].x, ctxDef.faceX, `${code} first glyph starts at faceX`);
      }
    });

    it("\\cZ enables rainbow colors cycling across visible glyphs and \\c0 resets it", () => {
      const runs = engine.formatText("\\cZABCDEF\\c0G", ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const glyphs = lay.lines[0].glyphs;
      assert.equal(glyphs.length, 7);
      const expected = ["#ff6b6b", "#ffa94d", "#ffe066", "#69db7c", "#4dabf7", "#b197fc"];
      for (let i = 0; i < 6; i++) {
        assert.equal(glyphs[i].rainbow, true, `glyph ${glyphs[i].ch} should have rainbow=true`);
        assert.equal(glyphs[i].col, expected[i], `glyph ${glyphs[i].ch} should get palette color ${expected[i]}`);
      }
      assert.equal(glyphs[6].rainbow, false, "\\c0 should reset rainbow to false");
      assert.equal(glyphs[6].col, null, "\\c0 should reset col to null");
    });

    it("\\ac / \\ar / \\al set line.align in layoutText", () => {
      const runs = engine.formatText("\\acCentered&\\arRight&\\alLeft", ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(lay.lines.length, 3);
      assert.equal(lay.lines[0].align, "c");
      assert.equal(lay.lines[1].align, "r");
      assert.equal(lay.lines[2].align, "l");
    });

    it("comicsans monospace adjustments apply in chars mode only", () => {
      const comicCtx = { ...engine.DEFAULT_CTX.lw, font: "fnt_comicsans" };
      const base = comicCtx.hspace;
      const charsSettings = { ...engine.DEFAULT_SETTINGS, wrapMode: "chars" };
      const pxSettings = { ...engine.DEFAULT_SETTINGS, wrapMode: "px" };
      const expected = { w: 2, m: 3, i: -2, l: -2, s: -1, j: -1, a: 0 };

      for (const [ch, delta] of Object.entries(expected)) {
        assert.equal(
          engine.measureAdv(ch, comicCtx, null, charsSettings, mc),
          base + delta,
          `comicsans chars mode '${ch}' should adjust by ${delta}`
        );
        assert.equal(
          engine.measureAdv(ch, comicCtx, null, pxSettings, mc),
          base,
          `comicsans px mode '${ch}' should not apply mono adjustment`
        );
      }

      // Also verify non-comicsans font is unaffected in chars mode
      assert.equal(engine.measureAdv("w", engine.DEFAULT_CTX.lw, null, charsSettings, mc), base);
    });

    it("/ and % end markers stop layout when !ctx.hashNewline, kept in ui", () => {
      const text = "Hello/%ignored";
      const dwRuns = engine.formatText(text, engine.DEFAULT_CTX.dw, false, BITMAP_SETTINGS, bmFont, mc);
      const dwLay = engine.layoutText(dwRuns, engine.DEFAULT_CTX.dw, false, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(dwLay.lines[0].glyphs.map((g) => g.ch).join(""), "Hello");

      const uiRuns = engine.formatText("50% ok/yes", engine.DEFAULT_CTX.ui, false, BITMAP_SETTINGS, bmFont, mc);
      const uiLay = engine.layoutText(uiRuns, engine.DEFAULT_CTX.ui, false, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(uiLay.lines[0].glyphs.map((g) => g.ch).join(""), "50% ok/yes");
    });

    it("DEVICE_CONTACT trailing %% and % do not leak in ui, while 100% and HP/MP stay literal", () => {
      const uiCtx = engine.DEFAULT_CTX.ui;
      const collect = (str) => {
        const runs = engine.formatText(str, uiCtx, false, BITMAP_SETTINGS, bmFont, mc);
        const lay = engine.layoutText(runs, uiCtx, false, BITMAP_SETTINGS, bmFont, mc);
        return lay.lines.flatMap((l) => l.glyphs.map((g) => g.ch)).join("");
      };

      // DEVICE_CONTACT_slash_Step_0_gml_36_0
      assert.ok(
        !collect("\\M0 МЫ МОЖЕМ^5& НАЧАТЬ^4.\\M1 ^6 %%").includes("%"),
        "trailing %% must not render in ui"
      );
      // DEVICE_CONTACT_slash_Step_0_gml_6_0
      assert.ok(
        !collect(" ВЫ^6& ЗДЕСЬ^6?\\M1 ^6 %").includes("%"),
        "trailing % must not render in ui"
      );
      assert.equal(collect("100%"), "100%");
      assert.equal(collect("HP/MP"), "HP/MP");
    });

    it("|| indent applied under *  with real newline and no leading spaces on wrapped lines", () => {
      const text = "* Потрясающе, Крис! Тебе вновь удалось достать теневой кристалл!..\nА теперь, давай его сюда, давай его сюда!";
      const runs = engine.formatText(text, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      assert.ok(lay.lines.length >= 3, "should have at least 3 lines");
      for (let i = 1; i < lay.lines.length; i++) {
        const first = lay.lines[i].glyphs[0];
        assert.ok(first, `line ${i} should have glyphs`);
        assert.notEqual(first.ch, " ", `line ${i} must not start with a stray leading space`);
        assert.equal(first.x, lay.lines[1].glyphs[0].x, `line ${i} should have identical left indent`);
      }
    });

    it("multi-bullet * Line 1&* Line 2 does NOT double-indent the second *", () => {
      const text = "* Line 1&* Line 2";
      const runs = engine.formatText(text, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, false, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(lay.lines.length, 2);
      assert.equal(lay.lines[0].indent, 0);
      assert.equal(lay.lines[1].indent, 0, "second bullet must not be indented");
      assert.equal(lay.lines[0].glyphs[0].ch, "*");
      assert.equal(lay.lines[1].glyphs[0].ch, "*");
      assert.equal(lay.lines[1].glyphs[0].x, lay.lines[0].glyphs[0].x);
    });

    it("Ch3 Tenna {I:...} / {S:...} produce zero visible text and \\# emits literal #", () => {
      const text = "* Hi{I:spr_funnytext_star2}{S:snd_audience_aww} \\#1";
      const runs = engine.formatText(text, engine.DEFAULT_CTX.ui, false, BITMAP_SETTINGS, bmFont, mc);
      const renderedText = runs.filter((r) => r.kind === "text").map((r) => r.text).join("");
      assert.equal(renderedText, "* Hi #1");
      assert.deepEqual(
        runs.filter((r) => r.kind === "ctrl").map((r) => r.code),
        ["{I:spr_funnytext_star2}", "{S:snd_audience_aww}"]
      );
    });

    it("face === true starts glyphs at x === ctx.faceX", () => {
      const text = "* Kris...";
      const runs = engine.formatText(text, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      const lay = engine.layoutText(runs, ctxDef, true, BITMAP_SETTINGS, bmFont, mc);
      assert.equal(lay.x0, ctxDef.faceX, "x0 should equal faceX when face=true");
      if (lay.lines.length > 0 && lay.lines[0].glyphs.length > 0) {
        assert.equal(lay.lines[0].glyphs[0].x, ctxDef.faceX, "first glyph x should equal faceX");
      }
    });
  });

  describe("loadBitmapFonts", () => {
    it("converts fonts.json to Map-based structure", () => {
      const fonts = engine.loadBitmapFonts(fontsData);
      assert.ok(fonts.fnt_mainbig, "fnt_mainbig loaded");
      assert.ok(fonts.fnt_main, "fnt_main loaded");
      assert.ok(fonts.fnt_dotumche, "fnt_dotumche loaded");
      assert.ok(fonts.fnt_mainbig.glyphs instanceof Map, "glyphs is a Map");
      const glyph = fonts.fnt_mainbig.glyphs.get(65);
      assert.ok(glyph, "has glyph for 'A'");
      assert.equal(typeof glyph.shift, "number");
    });

    it("returns .ready promise that resolves", async () => {
      const fonts = engine.loadBitmapFonts(fontsData);
      assert.ok(fonts.ready instanceof Promise, ".ready is a Promise");
      await fonts.ready;
    });

    it("measureAdv returns hspace for tab, space, asterisk, and missing bitmap glyph", () => {
      const bmFont = makeBitmapFont(fontsData, "fnt_mainbig");
      const ctx = engine.DEFAULT_CTX.dw;
      assert.equal(engine.measureAdv("\t", ctx, bmFont, BITMAP_SETTINGS, null), ctx.hspace);
      assert.equal(engine.measureAdv(" ", ctx, bmFont, BITMAP_SETTINGS, null), ctx.hspace);
      assert.equal(engine.measureAdv("*", ctx, bmFont, BITMAP_SETTINGS, null), ctx.hspace);
      assert.equal(engine.measureAdv("\u2603", ctx, bmFont, BITMAP_SETTINGS, null), ctx.hspace);
    });

    it("measureAdv returns calibrated widths for missing Russian punctuation", () => {
      const big = makeBitmapFont(fontsData, "fnt_mainbig");
      const main = makeBitmapFont(fontsData, "fnt_main");
      const dot = makeBitmapFont(fontsData, "fnt_dotumche");

      assert.equal(engine.measureAdv("«", engine.DEFAULT_CTX.dw, big, BITMAP_SETTINGS, null), 16);
      assert.equal(engine.measureAdv("»", engine.DEFAULT_CTX.dw, big, BITMAP_SETTINGS, null), 16);
      assert.equal(engine.measureAdv("—", engine.DEFAULT_CTX.dw, big, BITMAP_SETTINGS, null), 18);
      assert.equal(engine.measureAdv("…", engine.DEFAULT_CTX.dw, big, BITMAP_SETTINGS, null), 18);
      assert.equal(engine.measureAdv("№", engine.DEFAULT_CTX.dw, big, BITMAP_SETTINGS, null), 26);

      assert.equal(engine.measureAdv("«", engine.DEFAULT_CTX.lw, main, BITMAP_SETTINGS, null), 8);
      assert.equal(engine.measureAdv("—", engine.DEFAULT_CTX.lw, main, BITMAP_SETTINGS, null), 9);
      assert.equal(engine.measureAdv("№", engine.DEFAULT_CTX.lw, main, BITMAP_SETTINGS, null), 13);

      assert.equal(engine.measureAdv("—", engine.DEFAULT_CTX.balloon, dot, BITMAP_SETTINGS, null), 10);
      assert.equal(engine.measureAdv("№", engine.DEFAULT_CTX.balloon, dot, BITMAP_SETTINGS, null), 16);
    });
  });

  describe("manifest.json", () => {
    it("is valid JSON with manifest_version 3", () => {
      const raw = fs.readFileSync(MANIFEST_PATH, "utf8");
      const manifest = JSON.parse(raw);
      assert.equal(manifest.manifest_version, 3);
      assert.ok(manifest.browser_specific_settings.gecko.id);
      assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, "109.0");
    });

    it("all referenced files exist on disk", () => {
      const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
      const required = [];

      for (const cs of manifest.content_scripts || []) {
        for (const js of cs.js || []) required.push(js);
        for (const css of cs.css || []) required.push(css);
      }
      if (manifest.action?.default_popup) required.push(manifest.action.default_popup);
      if (manifest.options_ui?.page) required.push(manifest.options_ui.page);

      for (const f of required) {
        const fp = path.join(ROOT, "extension", f);
        assert.ok(fs.existsSync(fp), `file exists: ${f}`);
      }
    });

    it("web_accessible_resources covers data/*.json and assets/fonts/*", () => {
      const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
      const war = manifest.web_accessible_resources || [];
      let foundData = false;
      let foundFonts = false;
      for (const r of war) {
        if (r.resources && r.resources.includes("data/*.json")) foundData = true;
        if (r.resources && r.resources.includes("assets/fonts/*")) foundFonts = true;
      }
      assert.ok(foundData, "data/*.json in web_accessible_resources");
      assert.ok(foundFonts, "assets/fonts/* in web_accessible_resources");
    });
  });
});

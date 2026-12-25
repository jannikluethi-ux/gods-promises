/**
 * Display settings: dusk (evening) mode, text size, and seasonal accents.
 *
 * Three small reader comforts, all stored on this device only:
 * - Colour mode: "dawn" (the warm light theme) or "dusk" (a warm evening
 *   theme). With no saved choice the reader's system preference decides
 *   (prefers-color-scheme). The header offers Auto / Dawn / Dusk.
 * - Text size: three steps (A / A+ / A++, roughly 100% / 112.5% / 125%)
 *   that scale verse and explanation text through the --text-scale
 *   variable in styles.css.
 * - Season: a data-season attribute on <html> (advent, christmas, lent,
 *   easter, ordinary) that quietly shifts the accent and the daily card's
 *   glow. It follows the calendar in Europe/Zurich and never changes
 *   layout. The windows are:
 *     Advent    1-24 December
 *     Christmas 25 December - 6 January
 *     Lent      Ash Wednesday (Easter - 46 days) until Easter Sunday
 *     Easter    Easter Sunday + 49 days (through Pentecost)
 *     Ordinary  everything else (the default dawn accent)
 *   Easter uses the standard Gregorian computus below.
 *
 * The <head> of every page carries a tiny inline boot snippet that applies
 * the saved mode and text size before the stylesheet paints (no flash of
 * the wrong theme); this file then applies the season, keeps the header
 * controls in sync, and reacts to system theme changes while in Auto.
 * Storage keys are shared with that snippet - keep them in sync.
 */
(function (global) {
  "use strict";

  var MODE_KEY = "gods-promises-theme";
  var SIZE_KEY = "gods-promises-text-size";
  var MODES = ["dawn", "dusk"];
  var SIZES = ["1", "2", "3"];
  var SIZE_SCALE = { "1": 1, "2": 1.125, "3": 1.25 };

  /* —— Easter computus (Anonymous Gregorian algorithm) —— */
  function easterSunday(year) {
    var a = year % 19;
    var b = Math.floor(year / 100);
    var c = year % 100;
    var d = Math.floor(b / 4);
    var e = b % 4;
    var f = Math.floor((b + 8) / 25);
    var g = Math.floor((b - f + 1) / 3);
    var h = (19 * a + b - d - g + 15) % 30;
    var i = Math.floor(c / 4);
    var k = c % 4;
    var l = (32 + 2 * e + 2 * i - h - k) % 7;
    var m = Math.floor((a + 11 * h + 22 * l) / 451);
    var month = Math.floor((h + l - 7 * m + 114) / 31); /* 3 = March, 4 = April */
    var day = ((h + l - 7 * m + 114) % 31) + 1;
    return { year: year, month: month, day: day };
  }

  function serialDay(year, month, day) {
    return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
  }

  /* Season for one calendar date, given as {year, month, day}. */
  function seasonFor(parts) {
    var year = parts.year;
    var month = parts.month;
    var day = parts.day;
    if (month === 12 && day <= 24) return "advent";
    if ((month === 12 && day >= 25) || (month === 1 && day <= 6)) return "christmas";
    var easter = easterSunday(year);
    var today = serialDay(year, month, day);
    var easterDay = serialDay(easter.year, easter.month, easter.day);
    if (today >= easterDay - 46 && today < easterDay) return "lent";
    if (today >= easterDay && today <= easterDay + 49) return "easter";
    return "ordinary";
  }

  /* Today's date in Europe/Zurich (the site's home timezone), so the
     season turns on the same midnight as the daily verse. */
  function zurichToday(now) {
    var date = now || new Date();
    try {
      var parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Zurich",
        year: "numeric",
        month: "numeric",
        day: "numeric",
      }).formatToParts(date);
      var out = {};
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === "year") out.year = Number(parts[i].value);
        if (parts[i].type === "month") out.month = Number(parts[i].value);
        if (parts[i].type === "day") out.day = Number(parts[i].value);
      }
      if (out.year && out.month && out.day) return out;
    } catch (err) {
      /* Intl or the timezone may be unavailable: fall back to local time. */
    }
    return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
  }

  function storedMode(storage) {
    try {
      var value = storage && storage.getItem(MODE_KEY);
      return MODES.indexOf(value) !== -1 ? value : null;
    } catch (err) {
      return null;
    }
  }

  function storedSize(storage) {
    try {
      var value = storage && storage.getItem(SIZE_KEY);
      return SIZES.indexOf(value) !== -1 ? value : "1";
    } catch (err) {
      return "1";
    }
  }

  /* The mode that actually paints: a saved choice wins, else the system. */
  function resolveMode(stored, prefersDark) {
    if (MODES.indexOf(stored) !== -1) return stored;
    return prefersDark ? "dusk" : "dawn";
  }

  function applySettings(doc, settings) {
    var root = doc && doc.documentElement;
    if (!root || typeof root.setAttribute !== "function") return;
    root.setAttribute("data-theme", settings.mode);
    if (settings.size && settings.size !== "1") {
      root.setAttribute("data-text-size", settings.size);
    } else if (typeof root.removeAttribute === "function") {
      root.removeAttribute("data-text-size");
    }
    if (settings.season) root.setAttribute("data-season", settings.season);
    if (typeof doc.querySelector === "function") {
      var meta = doc.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", settings.mode === "dusk" ? "#171009" : "#f2ead8");
    }
  }

  function currentSettings(global) {
    var storage = null;
    try {
      storage = global.localStorage || null;
    } catch (err) {
      storage = null;
    }
    var prefersDark = false;
    try {
      prefersDark = !!(global.matchMedia && global.matchMedia("(prefers-color-scheme: dark)").matches);
    } catch (err) {
      prefersDark = false;
    }
    var saved = storedMode(storage);
    return {
      savedMode: saved,
      mode: resolveMode(saved, prefersDark),
      size: storedSize(storage),
      season: seasonFor(zurichToday(new Date())),
    };
  }

  function persist(storage, key, value) {
    try {
      if (!storage) return;
      if (value == null) storage.removeItem(key);
      else storage.setItem(key, value);
    } catch (err) {
      /* storage may be unavailable (private mode): the setting just
         lasts for this page view. */
    }
  }

  function syncControls(doc, settings) {
    var modeButtons = doc.querySelectorAll("[data-theme-mode]");
    for (var i = 0; i < modeButtons.length; i++) {
      var choice = modeButtons[i].getAttribute("data-theme-mode");
      var active = choice === "auto" ? !settings.savedMode : settings.savedMode === choice;
      modeButtons[i].setAttribute("aria-pressed", active ? "true" : "false");
    }
    var sizeButtons = doc.querySelectorAll("[data-text-size-choice]");
    for (var j = 0; j < sizeButtons.length; j++) {
      var size = sizeButtons[j].getAttribute("data-text-size-choice");
      sizeButtons[j].setAttribute("aria-pressed", size === settings.size ? "true" : "false");
    }
  }

  function start(global) {
    var doc = global.document;
    if (!doc || !doc.documentElement) return;
    var storage = null;
    try {
      storage = global.localStorage || null;
    } catch (err) {
      storage = null;
    }
    var settings = currentSettings(global);
    applySettings(doc, settings);

    function wire() {
      syncControls(doc, settings);
      var modeButtons = doc.querySelectorAll("[data-theme-mode]");
      for (var i = 0; i < modeButtons.length; i++) {
        modeButtons[i].addEventListener("click", function (event) {
          var choice = event.currentTarget.getAttribute("data-theme-mode");
          persist(storage, MODE_KEY, choice === "auto" ? null : choice);
          settings = currentSettings(global);
          applySettings(doc, settings);
          syncControls(doc, settings);
        });
      }
      var sizeButtons = doc.querySelectorAll("[data-text-size-choice]");
      for (var j = 0; j < sizeButtons.length; j++) {
        sizeButtons[j].addEventListener("click", function (event) {
          var size = event.currentTarget.getAttribute("data-text-size-choice");
          persist(storage, SIZE_KEY, size === "1" ? null : size);
          settings = currentSettings(global);
          applySettings(doc, settings);
          syncControls(doc, settings);
        });
      }
      if (global.matchMedia) {
        var media = global.matchMedia("(prefers-color-scheme: dark)");
        var onChange = function () {
          if (storedMode(storage)) return; /* a saved choice wins */
          settings = currentSettings(global);
          applySettings(doc, settings);
          syncControls(doc, settings);
        };
        if (typeof media.addEventListener === "function") media.addEventListener("change", onChange);
        else if (typeof media.addListener === "function") media.addListener(onChange);
      }
    }

    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", wire);
    else wire();
  }

  var api = {
    MODE_KEY: MODE_KEY,
    SIZE_KEY: SIZE_KEY,
    MODES: MODES,
    SIZES: SIZES,
    SIZE_SCALE: SIZE_SCALE,
    easterSunday: easterSunday,
    seasonFor: seasonFor,
    zurichToday: zurichToday,
    storedMode: storedMode,
    storedSize: storedSize,
    resolveMode: resolveMode,
    applySettings: applySettings,
  };

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }

  global.GodsPromisesTheme = api;

  if (global.document && typeof global.document.querySelectorAll === "function") {
    start(global);
  }
})(typeof window !== "undefined" ? window : globalThis);

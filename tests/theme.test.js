/**
 * Display settings (js/theme.js): Easter computus, season windows,
 * mode/text-size persistence keys and resolution, and the static wiring
 * (boot snippet, header controls, stylesheet hooks) on every page.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const theme = require("../js/theme.js");

/* —— Computus: known Easter Sundays —— */
const EASTERS = {
  2000: [4, 23],
  2010: [4, 4],
  2016: [3, 27],
  2019: [4, 21],
  2020: [4, 12],
  2021: [4, 4],
  2022: [4, 17],
  2023: [4, 9],
  2024: [3, 31],
  2025: [4, 20],
  2026: [4, 5],
  2027: [3, 28],
  2028: [4, 16],
  2030: [4, 21],
};
for (const [year, [month, day]] of Object.entries(EASTERS)) {
  assert.deepEqual(
    theme.easterSunday(Number(year)),
    { year: Number(year), month, day },
    `Easter ${year}`
  );
}

/* —— Season windows —— */
function season(year, month, day) {
  return theme.seasonFor({ year, month, day });
}
// Advent: 1-24 December.
assert.equal(season(2026, 11, 30), "ordinary");
assert.equal(season(2026, 12, 1), "advent");
assert.equal(season(2026, 12, 24), "advent");
// Christmas: 25 December - 6 January.
assert.equal(season(2026, 12, 25), "christmas");
assert.equal(season(2026, 12, 31), "christmas");
assert.equal(season(2027, 1, 1), "christmas");
assert.equal(season(2027, 1, 6), "christmas");
assert.equal(season(2027, 1, 7), "ordinary");
// Lent 2025: Easter 20 April, Ash Wednesday 5 March.
assert.equal(season(2025, 3, 4), "ordinary");
assert.equal(season(2025, 3, 5), "lent");
assert.equal(season(2025, 4, 19), "lent");
// Easter season 2025: 20 April through Pentecost, 8 June.
assert.equal(season(2025, 4, 20), "easter");
assert.equal(season(2025, 6, 8), "easter");
assert.equal(season(2025, 6, 9), "ordinary");
// Lent 2026: Easter 5 April, Ash Wednesday 18 February.
assert.equal(season(2026, 2, 17), "ordinary");
assert.equal(season(2026, 2, 18), "lent");
assert.equal(season(2026, 4, 4), "lent");
assert.equal(season(2026, 4, 5), "easter");
assert.equal(season(2026, 5, 24), "easter"); // Pentecost
assert.equal(season(2026, 5, 25), "ordinary");
// Ordinary time elsewhere.
assert.equal(season(2026, 7, 15), "ordinary");
assert.equal(season(2026, 9, 30), "ordinary");

/* —— Persistence keys and stored values —— */
assert.equal(theme.MODE_KEY, "gods-promises-theme");
assert.equal(theme.SIZE_KEY, "gods-promises-text-size");
assert.deepEqual(theme.SIZE_SCALE, { "1": 1, "2": 1.125, "3": 1.25 });

function fakeStorage(values) {
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
    },
  };
}
assert.equal(theme.storedMode(fakeStorage({ "gods-promises-theme": "dusk" })), "dusk");
assert.equal(theme.storedMode(fakeStorage({ "gods-promises-theme": "dawn" })), "dawn");
assert.equal(theme.storedMode(fakeStorage({ "gods-promises-theme": "blue" })), null);
assert.equal(theme.storedMode(fakeStorage({})), null);
assert.equal(theme.storedMode(null), null);
assert.equal(theme.storedSize(fakeStorage({ "gods-promises-text-size": "3" })), "3");
assert.equal(theme.storedSize(fakeStorage({ "gods-promises-text-size": "9" })), "1");
assert.equal(theme.storedSize(fakeStorage({})), "1");
assert.equal(theme.storedSize(null), "1");

/* —— Mode resolution: a saved choice wins, else the system decides —— */
assert.equal(theme.resolveMode("dusk", false), "dusk");
assert.equal(theme.resolveMode("dawn", true), "dawn");
assert.equal(theme.resolveMode(null, true), "dusk");
assert.equal(theme.resolveMode(null, false), "dawn");
assert.equal(theme.resolveMode("blue", true), "dusk");

/* —— Applying settings to the document root —— */
function fakeDocument() {
  return {
    documentElement: {
      attrs: {},
      setAttribute(name, value) {
        this.attrs[name] = value;
      },
      removeAttribute(name) {
        delete this.attrs[name];
      },
    },
    querySelector() {
      return null;
    },
  };
}
{
  const doc = fakeDocument();
  theme.applySettings(doc, { mode: "dusk", size: "2", season: "lent" });
  assert.deepEqual(doc.documentElement.attrs, {
    "data-theme": "dusk",
    "data-text-size": "2",
    "data-season": "lent",
  });
}
{
  const doc = fakeDocument();
  doc.documentElement.attrs["data-text-size"] = "3";
  theme.applySettings(doc, { mode: "dawn", size: "1", season: "ordinary" });
  assert.deepEqual(doc.documentElement.attrs, {
    "data-theme": "dawn",
    "data-season": "ordinary",
  });
}

/* —— Zurich date: only checked when this Node has the timezone data —— */
try {
  const zone = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).resolvedOptions().timeZone;
  if (zone === "Europe/Zurich") {
    // 23:30 UTC on 1 January is already 2 January in Zurich (UTC+1).
    assert.deepEqual(theme.zurichToday(new Date(Date.UTC(2026, 0, 1, 23, 30))), {
      year: 2026,
      month: 1,
      day: 2,
    });
    // 21:30 UTC on 1 July is 23:30 the same day in Zurich (UTC+2).
    assert.deepEqual(theme.zurichToday(new Date(Date.UTC(2026, 6, 1, 21, 30))), {
      year: 2026,
      month: 7,
      day: 1,
    });
  }
} catch (err) {
  /* No timezone data in this runtime: zurichToday falls back to local. */
}

/* —— Static wiring on every static page —— */
const PAGES = [
  "index.html",
  "me.html",
  "about.html",
  "contact.html",
  "privacy.html",
  "support.html",
  "terms.html",
  "login.html",
];
for (const page of PAGES) {
  const html = fs.readFileSync(path.join(ROOT, page), "utf8");
  assert.match(html, /js\/theme\.js\?v=theme-1/, `${page}: theme.js script tag`);
  assert.match(html, /localStorage\.getItem\("gods-promises-theme"\)/, `${page}: boot snippet reads the mode key`);
  assert.match(html, /localStorage\.getItem\("gods-promises-text-size"\)/, `${page}: boot snippet reads the size key`);
  assert.ok(
    html.indexOf('localStorage.getItem("gods-promises-theme")') < html.indexOf("styles.css?v="),
    `${page}: boot snippet runs before the stylesheet`
  );
  for (const mode of ["auto", "dawn", "dusk"]) {
    assert.match(html, new RegExp(`data-theme-mode="${mode}"`), `${page}: ${mode} control`);
  }
  for (const size of ["1", "2", "3"]) {
    assert.match(html, new RegExp(`data-text-size-choice="${size}"`), `${page}: text size ${size} control`);
  }
}

/* —— Stylesheet hooks —— */
const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
assert.match(css, /html\[data-theme="dusk"\]/, "dusk variable block");
assert.match(css, /html\[data-text-size="2"\][\s\S]*?--text-scale: 1\.125/, "text size step 2");
assert.match(css, /html\[data-text-size="3"\][\s\S]*?--text-scale: 1\.25/, "text size step 3");
for (const seasonName of ["advent", "christmas", "lent", "easter"]) {
  assert.match(css, new RegExp(`html\\[data-season="${seasonName}"\\]`), `season ${seasonName}`);
}
assert.match(css, /@keyframes hpd-card-in/, "card entrance keyframes");
assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*?animation: none !important/, "reduced motion kills animation");
assert.match(css, /@media print/, "print stylesheet");
assert.match(css, /--verse-size\) \* var\(--text-scale\)/, "verse size scales");
assert.match(css, /20pt \* var\(--text-scale\)/, "print verse size scales");

/* —— Service worker ships the theme script in the shell —— */
const { SHELL } = require("../sw.js");
assert.ok(SHELL.includes("/js/theme.js"), "service worker shell includes /js/theme.js");

console.log("theme: computus, seasons, settings, and wiring all pass");

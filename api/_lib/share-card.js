/**
 * Share cards for one verse: dawn mark, Yellowtail script wordmark and
 * italic verse, gold reference, warm cream field. Two formats share the
 * identity: the square card (1080x1080) and the phone wallpaper
 * (1080x1920, with a hispromisedaily.com footer). Used by /api/og and
 * local previews. Fonts are read from disk. No network and no secrets.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const React = require("react");
const satori = require("satori").default;
const { Resvg } = require("@resvg/resvg-js");

const WIDTH = 1080;
const HEIGHT = 1080;
const WALLPAPER_WIDTH = 1080;
const WALLPAPER_HEIGHT = 1920;
const FONT_DIR = path.join(__dirname, "..", "..", "assets", "fonts");

const GOLD = "#9c7218";
const INK = "#2b2115";

/**
 * The dawn mark (sunrise arc over an open book), drawn once here and mirrored
 * in icons/dawn-mark.svg. Keep the two in step.
 */
const MARK_PATHS = [
  "M24 7v4.5",
  "M10.6 13.6l3.2 3.2",
  "M37.4 13.6l-3.2 3.2",
  "M14.5 29a9.5 9.5 0 0 1 19 0",
  "M24 33.5c-4-3.2-9.5-4-15-2.6v9.2c5.5-1.4 11-.6 15 2.6 4-3.2 9.5-4 15-2.6v-9.2c-5.5-1.4-11-.6-15 2.6z",
  "M24 33.5v9.2",
];

function markSvg(size, background) {
  const paths = MARK_PATHS.map((d) => `<path d="${d}"/>`).join("");
  const bg = background
    ? `<rect width="48" height="48" fill="${background}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}">${bg}<g fill="none" stroke="${GOLD}" stroke-width="3.9" stroke-linecap="round" stroke-linejoin="round">${paths}</g></svg>`;
}

function markDataUri(size) {
  return (
    "data:image/svg+xml;base64," +
    Buffer.from(markSvg(size, null), "utf8").toString("base64")
  );
}

let fontCache = null;

function loadFonts() {
  if (fontCache) return fontCache;
  fontCache = [
    { name: "Newsreader", data: fs.readFileSync(path.join(FONT_DIR, "Newsreader-Regular.ttf")), weight: 400, style: "normal" },
    { name: "Newsreader", data: fs.readFileSync(path.join(FONT_DIR, "Newsreader-Italic.ttf")), weight: 400, style: "italic" },
    { name: "Yellowtail", data: fs.readFileSync(path.join(FONT_DIR, "Yellowtail-Regular.ttf")), weight: 400, style: "normal" },
  ];
  return fontCache;
}

function verseFontSize(length) {
  if (length < 160) return 46;
  if (length < 280) return 40;
  if (length < 420) return 34;
  if (length < 620) return 29;
  if (length < 820) return 25;
  return 22;
}

function cardElement(verse) {
  const text = String(verse.text || "").replace(/\s+/g, " ").trim();
  const reference = String(verse.reference || "").replace(/\s+/g, " ").trim();
  const size = verseFontSize(text.length);
  const h = React.createElement;
  return h(
    "div",
    {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        backgroundImage: "linear-gradient(180deg, #f7efdb 0%, #f2ead8 46%, #ecdfc2 100%)",
        padding: "52px",
      },
    },
    h(
      "div",
      {
        style: {
          display: "flex",
          flexDirection: "column",
          flexGrow: 1,
          backgroundColor: "#fffdf7",
          borderRadius: "36px",
          border: "1px solid #e0d2ac",
          padding: "56px 68px 48px",
        },
      },
      h(
        "div",
        { style: { display: "flex", alignItems: "center" } },
        h("img", { src: markDataUri(92), width: 92, height: 92 }),
        h(
          "div",
          {
            style: {
              display: "flex",
              marginLeft: "26px",
              fontFamily: "Yellowtail",
              fontSize: "96px",
              lineHeight: 1.1,
              color: INK,
            },
          },
          "His Promise Daily"
        )
      ),
      h("div", {
        style: {
          display: "flex",
          width: "56px",
          height: "2px",
          backgroundColor: GOLD,
          opacity: 0.55,
          marginTop: "22px",
          marginBottom: "28px",
        },
      }),
      h(
        "div",
        {
          style: {
            display: "flex",
            flexGrow: 1,
            alignItems: text.length > 520 ? "flex-start" : "center",
            fontFamily: "Newsreader",
            fontStyle: "italic",
            fontSize: size + "px",
            lineHeight: 1.38,
            color: INK,
          },
        },
        text
      ),
      h(
        "div",
        {
          style: {
            display: "flex",
            marginTop: "28px",
            fontFamily: "Newsreader",
            fontSize: "22px",
            letterSpacing: "0.14em",
            color: GOLD,
            textTransform: "uppercase",
          },
        },
        reference + "  ·  WEB"
      )
    )
  );
}

async function renderShareCardPng(verse) {
  const svg = await satori(cardElement(verse), {
    width: WIDTH,
    height: HEIGHT,
    fonts: loadFonts(),
  });
  const png = new Resvg(svg, {
    fitTo: { mode: "width", value: WIDTH },
  }).render().asPng();
  return Buffer.from(png);
}

/**
 * The wallpaper has the square card's width but nearly twice its height,
 * so the verse can sit larger: the square size scaled by 1.4. Even the
 * longest catalog text (988 chars, 22px square) lands at 31px and fits
 * with room to spare; the render tests pin that.
 */
function wallpaperVerseFontSize(length) {
  return Math.round(verseFontSize(length) * 1.4);
}

function wallpaperElement(verse) {
  const text = String(verse.text || "").replace(/\s+/g, " ").trim();
  const reference = String(verse.reference || "").replace(/\s+/g, " ").trim();
  const size = wallpaperVerseFontSize(text.length);
  const h = React.createElement;
  return h(
    "div",
    {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        backgroundImage: "linear-gradient(180deg, #f7efdb 0%, #f2ead8 46%, #ecdfc2 100%)",
        padding: "52px",
      },
    },
    h(
      "div",
      {
        style: {
          display: "flex",
          flexDirection: "column",
          flexGrow: 1,
          backgroundColor: "#fffdf7",
          borderRadius: "36px",
          border: "1px solid #e0d2ac",
          padding: "72px 68px 56px",
        },
      },
      h(
        "div",
        { style: { display: "flex", alignItems: "center" } },
        h("img", { src: markDataUri(92), width: 92, height: 92 }),
        h(
          "div",
          {
            style: {
              display: "flex",
              marginLeft: "26px",
              fontFamily: "Yellowtail",
              fontSize: "96px",
              lineHeight: 1.1,
              color: INK,
            },
          },
          "His Promise Daily"
        )
      ),
      h("div", {
        style: {
          display: "flex",
          width: "56px",
          height: "2px",
          backgroundColor: GOLD,
          opacity: 0.55,
          marginTop: "22px",
          marginBottom: "28px",
        },
      }),
      h(
        "div",
        {
          style: {
            display: "flex",
            flexGrow: 1,
            alignItems: text.length > 520 ? "flex-start" : "center",
            fontFamily: "Newsreader",
            fontStyle: "italic",
            fontSize: size + "px",
            lineHeight: 1.38,
            color: INK,
          },
        },
        text
      ),
      h(
        "div",
        {
          style: {
            display: "flex",
            marginTop: "28px",
            fontFamily: "Newsreader",
            fontSize: "22px",
            letterSpacing: "0.14em",
            color: GOLD,
            textTransform: "uppercase",
          },
        },
        reference + "  ·  WEB"
      ),
      h(
        "div",
        {
          style: {
            display: "flex",
            justifyContent: "center",
            marginTop: "44px",
            fontFamily: "Newsreader",
            fontSize: "21px",
            letterSpacing: "0.12em",
            color: INK,
            opacity: 0.55,
          },
        },
        "hispromisedaily.com"
      )
    )
  );
}

async function renderWallpaperPng(verse) {
  const svg = await satori(wallpaperElement(verse), {
    width: WALLPAPER_WIDTH,
    height: WALLPAPER_HEIGHT,
    fonts: loadFonts(),
  });
  const png = new Resvg(svg, {
    fitTo: { mode: "width", value: WALLPAPER_WIDTH },
  }).render().asPng();
  return Buffer.from(png);
}

function renderIconPng(size, maskable) {
  const pad = maskable ? Math.round(size * 0.18) : Math.round(size * 0.08);
  const inner = size - pad * 2;
  const markSize = Math.round(inner * 0.72);
  const markOffset = pad + Math.round((inner - markSize) / 2);
  const scale = markSize / 48;
  const paths = MARK_PATHS.map(
    (d) => `<path d="${d}" transform="translate(${markOffset} ${markOffset}) scale(${scale})"/>`
  ).join("");
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${maskable ? 0 : Math.round(size * 0.18)}" fill="#f2ead8"/>
  <rect x="${pad}" y="${pad}" width="${inner}" height="${inner}" rx="${Math.round(size * 0.12)}" fill="#fffdf7"/>
  <g fill="none" stroke="${GOLD}" stroke-width="3.9" stroke-linecap="round" stroke-linejoin="round">${paths}</g>
</svg>`;
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng());
}

module.exports = {
  WIDTH,
  HEIGHT,
  WALLPAPER_WIDTH,
  WALLPAPER_HEIGHT,
  renderShareCardPng,
  renderWallpaperPng,
  renderIconPng,
  verseFontSize,
  wallpaperVerseFontSize,
};

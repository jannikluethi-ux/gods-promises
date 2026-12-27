/* Share-card PNGs (square + phone wallpaper), the /api/og format routing,
   and the service-worker network boundary. */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  renderShareCardPng,
  renderWallpaperPng,
  wallpaperVerseFontSize,
  verseFontSize,
  WIDTH,
  HEIGHT,
  WALLPAPER_WIDTH,
  WALLPAPER_HEIGHT,
} = require("../api/_lib/share-card");
const ogHandler = require("../api/og");
const { bypassRequest, SHELL, CACHE } = require("../sw");

function callOg(url, method) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 0,
      headers: {},
      setHeader(name, value) { this.headers[String(name).toLowerCase()] = value; },
      end(body) { resolve({ status: this.statusCode, headers: this.headers, body }); },
    };
    Promise.resolve(ogHandler({ method: method || "GET", url }, res)).catch(reject);
  });
}

function pngSize(buffer) {
  assert.equal(buffer[0], 0x89);
  assert.equal(buffer.toString("ascii", 1, 4), "PNG");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

(async () => {
  const png = await renderShareCardPng({
    id: "gen-1-28",
    reference: "Genesis 1:28",
    text: "God blessed them. He said to them, “Be fruitful, multiply, fill the earth, and subdue it.”",
  });
  const size = pngSize(png);
  assert.equal(size.width, WIDTH);
  assert.equal(size.height, HEIGHT);
  fs.mkdirSync("/tmp/hpd-preview", { recursive: true });
  fs.writeFileSync("/tmp/hpd-preview/share-card.png", png);

  // Wallpaper: same identity at 1080x1920, and the longest catalog text
  // still renders (the size table is scaled from the square one).
  assert.equal(WALLPAPER_WIDTH, 1080);
  assert.equal(WALLPAPER_HEIGHT, 1920);
  assert.equal(wallpaperVerseFontSize(988), 31, "longest verse: 22px square scaled by 1.4");
  assert.ok(wallpaperVerseFontSize(100) > verseFontSize(100));
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "promises.json"), "utf8")).promises;
  const longest = catalog.reduce((a, b) => (b.text.length > a.text.length ? b : a));
  assert.equal(longest.id, "exo-6-2-8");
  const wallpaper = await renderWallpaperPng(longest);
  const wsize = pngSize(wallpaper);
  assert.equal(wsize.width, WALLPAPER_WIDTH);
  assert.equal(wsize.height, WALLPAPER_HEIGHT);
  fs.writeFileSync("/tmp/hpd-preview/wallpaper-long.png", wallpaper);
  const wallpaperShort = await renderWallpaperPng({
    id: "gen-1-28",
    reference: "Genesis 1:28",
    text: "God blessed them. He said to them, “Be fruitful, multiply, fill the earth, and subdue it.”",
  });
  assert.equal(pngSize(wallpaperShort).height, WALLPAPER_HEIGHT);
  assert.ok(!wallpaperShort.equals(png), "wallpaper is not the square card");

  // /api/og routing: no format and format=square are the same square card;
  // format=wallpaper is the 1080x1920 PNG; anything else is a 400, and the
  // id checks (400 malformed, 404 unknown) hold for both formats.
  const ogDefault = await callOg("/api/og?id=act-18-9-10");
  assert.equal(ogDefault.status, 200);
  assert.deepEqual(pngSize(ogDefault.body), { width: 1080, height: 1080 });
  assert.equal(ogDefault.headers["x-hpd-image-width"], "1080");
  assert.equal(ogDefault.headers["x-hpd-image-height"], "1080");
  assert.match(ogDefault.headers["cache-control"], /public/);
  const ogSquare = await callOg("/api/og?id=act-18-9-10&format=square");
  assert.equal(ogSquare.status, 200);
  assert.ok(ogSquare.body.equals(ogDefault.body), "format=square is byte-identical to the default");
  const ogWall = await callOg("/api/og?id=act-18-9-10&format=wallpaper");
  assert.equal(ogWall.status, 200);
  assert.deepEqual(pngSize(ogWall.body), { width: 1080, height: 1920 });
  assert.equal(ogWall.headers["x-hpd-image-width"], "1080");
  assert.equal(ogWall.headers["x-hpd-image-height"], "1920");
  assert.equal(ogWall.headers["content-type"], "image/png");
  assert.equal((await callOg("/api/og?id=not-an-id&format=wallpaper")).status, 400);
  assert.equal((await callOg("/api/og?id=zzz-1-1&format=wallpaper")).status, 404);
  assert.equal((await callOg("/api/og?id=act-18-9-10&format=poster")).status, 400);
  assert.equal((await callOg("/api/og?id=act-18-9-10&format=wallpaper", "POST")).status, 405);

  const origin = "https://hispromisedaily.com";
  for (const pathName of ["/api/feedback", "/api/account", "/api/daily-email", "/api/unsubscribe", "/api/og"]) {
    assert.equal(bypassRequest(new URL(origin + pathName), "GET", origin), true, pathName);
    assert.equal(bypassRequest(new URL(origin + pathName), "POST", origin), true, pathName);
  }
  assert.equal(bypassRequest(new URL(origin + "/"), "POST", origin), true);
  assert.equal(bypassRequest(new URL("https://ixxeidpdgktzvcbucosq.supabase.co/auth/v1/token"), "GET", origin), true);
  assert.equal(bypassRequest(new URL(origin + "/_vercel/insights/script.js"), "GET", origin), true);
  assert.equal(bypassRequest(new URL(origin + "/"), "GET", origin), false);
  assert.equal(bypassRequest(new URL(origin + "/promises-data.js"), "GET", origin), false);
  assert.equal(CACHE, "hpd-shell-v21");
  assert.ok(SHELL.includes("/js/scripture-books.js"));
  assert.ok(SHELL.includes("/js/translation-registry.js"));
  assert.ok(SHELL.includes("/js/scripture-text.js"));
  assert.ok(SHELL.includes("/js/bible-versions.js"));
  assert.ok(SHELL.includes("/js/discovery.js"));
  assert.ok(SHELL.includes("/js/discovery-data.js"));
  assert.ok(SHELL.includes("/js/filter-studies.js"));
  assert.ok(SHELL.includes("/js/smart-search.js"));
  assert.ok(SHELL.includes("/js/relevance.js"));
  assert.ok(SHELL.includes("/promises-data.js"));
  assert.ok(SHELL.includes("/data/explanations.json"));
  assert.ok(SHELL.includes("/"));
  assert.equal(SHELL.includes("/index.html"), false);
  assert.equal(SHELL.some((item) => item.startsWith("/api/")), false);

  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "manifest.webmanifest"), "utf8"));
  assert.equal(manifest.name, "His Promise Daily");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.background_color, "#f2ead8");
  assert.equal(manifest.theme_color, "#f2ead8");
  assert.ok(manifest.icons.length >= 2);

  console.log("share-and-sw: PNG card is 1080 square, wallpaper 1080x1920, /api/og format routing pinned; /api, auth hosts, and non-GET bypass the cache");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

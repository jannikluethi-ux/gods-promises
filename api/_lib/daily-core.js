/**
 * Daily-verse payload for the landing page.
 *
 * The homepage renders today's promise from this small response instead of
 * waiting for the full 1.6 MB catalog (promises-data.js). Picks come from
 * the same js/daily-verse.js picker, over the same promises.json the
 * catalog is built from, that the landing page and the morning email use —
 * so the payload and the catalog always agree, for every date.
 *
 * Entries omit searchTerms: that field is search-only weight the promise
 * card never renders. The full catalog replaces these entries when it
 * arrives in the browser.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const daily = require("../../js/daily-verse");

/** The landing deck reaches back 60 days; today makes 61. */
const MAX_DAYS = 61;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function loadCatalog(root) {
  const base = root || path.join(__dirname, "..", "..");
  const parsed = JSON.parse(fs.readFileSync(path.join(base, "promises.json"), "utf8"));
  if (!parsed || !Array.isArray(parsed.promises)) throw new Error("catalog");
  return parsed.promises;
}

function publicEntry(entry) {
  const copy = {};
  for (const key of Object.keys(entry)) {
    if (key === "searchTerms") continue;
    copy[key] = entry[key];
  }
  return copy;
}

/** Map of Zurich date key -> payload entry for `days` days ending at anchorKey. */
function dailyEntries(catalog, anchorKey, days) {
  const pool = daily.dailyPool(catalog);
  const entries = {};
  for (let offset = days - 1; offset >= 0; offset--) {
    const key = daily.shiftDateKey(anchorKey, offset);
    const entry = daily.promiseForPool(pool, key);
    if (entry) entries[key] = publicEntry(entry);
  }
  return entries;
}

function isDateKey(value) {
  if (typeof value !== "string" || !DATE_KEY_RE.test(value)) return false;
  const parts = value.split("-").map(Number);
  const t = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return new Date(t).toISOString().slice(0, 10) === value;
}

function createHandler(deps) {
  const d = deps || {};

  function send(res, status, payload, cacheControl) {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", cacheControl || "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.end(JSON.stringify(payload));
  }

  return function handler(req, res) {
    if ((req.method || "GET") !== "GET") {
      return send(res, 405, { ok: false, error: "method_not_allowed" });
    }
    let url;
    try {
      url = new URL(req.url || "/", "https://hispromisedaily.com");
    } catch (err) {
      return send(res, 400, { ok: false, error: "bad_request" });
    }
    const now = d.now ? new Date(d.now) : new Date();
    const today = daily.zurichDateKey(now);
    const anchor = url.searchParams.get("date") || today;
    if (!isDateKey(anchor)) {
      return send(res, 400, { ok: false, error: "bad_date" });
    }
    let days = 1;
    const rawDays = url.searchParams.get("days");
    if (rawDays != null) {
      days = Number(rawDays);
      if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
        return send(res, 400, { ok: false, error: "bad_days" });
      }
    }
    let catalog;
    try {
      catalog = d.catalog || loadCatalog(d.root);
    } catch (err) {
      return send(res, 500, { ok: false, error: "catalog_unavailable" });
    }
    // Entries are keyed by date, so a cached response can never show the
    // wrong day: the client looks up its own Zurich date in the map.
    return send(res, 200, {
      today: today,
      date: anchor,
      entries: dailyEntries(catalog, anchor, days),
    }, "public, max-age=300");
  };
}

module.exports = { createHandler, dailyEntries, publicEntry, loadCatalog, MAX_DAYS };

/**
 * GET /api/daily — the small daily-verse payload the homepage boots from,
 * so first paint does not wait for the full catalog download.
 * Query: ?date=YYYY-MM-DD (default: today in Europe/Zurich), ?days=1..61
 * (default 1). Response entries are keyed by Zurich date.
 */
"use strict";

const { createHandler } = require("./_lib/daily-core");

module.exports = createHandler();

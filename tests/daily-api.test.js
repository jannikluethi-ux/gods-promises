/* /api/daily: the small payload the homepage boots from.
   Its picks must agree with the client-side picker (js/daily-verse.js over
   the shipped catalog) for every date, because the page swaps between the
   payload and the full catalog without a visible seam. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const daily = require('../js/daily-verse');
const { createHandler, dailyEntries, publicEntry, MAX_DAYS } = require('../api/_lib/daily-core');

const ROOT = path.resolve(__dirname, '..');
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'promises.json'), 'utf8')).promises;
assert.ok(Array.isArray(catalog) && catalog.length === 1192);

function call(handler, url, method) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 0,
      headers: {},
      setHeader(name, value) { this.headers[String(name).toLowerCase()] = value; },
      end(body) {
        let json = null;
        try { json = JSON.parse(body); } catch (err) { /* keep null */ }
        resolve({ status: this.statusCode, headers: this.headers, body, json });
      },
    };
    try {
      handler({ method: method || 'GET', url }, res);
    } catch (err) {
      reject(err);
    }
  });
}

(async () => {
  // Fixed instant: 2026-12-24 12:00 UTC is 13:00 in Zurich (CET).
  const handler = createHandler({ catalog, now: '2026-12-24T12:00:00Z' });

  // Default: just today, keyed by its Zurich date.
  const one = await call(handler, '/api/daily');
  assert.equal(one.status, 200);
  assert.equal(one.json.today, '2026-12-24');
  assert.equal(one.json.date, '2026-12-24');
  assert.deepEqual(Object.keys(one.json.entries), ['2026-12-24']);
  const expectedToday = daily.promiseFor(catalog, '2026-12-24');
  assert.deepEqual(one.json.entries['2026-12-24'], publicEntry(expectedToday));
  assert.ok(!('searchTerms' in one.json.entries['2026-12-24']), 'payload strips searchTerms');
  assert.match(one.headers['cache-control'], /public/);

  // The full deck window: 61 consecutive days ending at the anchor, and
  // every entry is the pick the catalog-side picker makes for that date.
  const full = await call(handler, '/api/daily?days=61');
  assert.equal(full.status, 200);
  const keys = Object.keys(full.json.entries);
  assert.equal(keys.length, 61);
  assert.equal(keys[0], daily.shiftDateKey('2026-12-24', 60));
  assert.equal(keys[60], '2026-12-24');
  for (const key of keys) {
    assert.equal(full.json.entries[key].id, daily.promiseFor(catalog, key).id, key);
    assert.equal(full.json.entries[key].text, daily.promiseFor(catalog, key).text, key);
  }

  // An explicit anchor date is honoured (Zurich rollover / stale-cache path).
  const anchored = await call(handler, '/api/daily?date=2026-01-01&days=2');
  assert.deepEqual(Object.keys(anchored.json.entries), ['2025-12-31', '2026-01-01']);
  assert.equal(anchored.json.date, '2026-01-01');
  assert.equal(anchored.json.today, '2026-12-24', 'today stays the real Zurich date');

  // Agreement sweep: for every date across four years, the payload pick is
  // exactly the pick js/daily-verse.js makes over the shipped catalog —
  // the same algorithm inputs (pool = text length <= 320, in catalog order).
  let cursor = '2024-01-01';
  let swept = 0;
  while (cursor <= '2027-12-31') {
    const entries = dailyEntries(catalog, cursor, 1);
    assert.equal(entries[cursor].id, daily.promiseFor(catalog, cursor).id, cursor);
    cursor = daily.shiftDateKey(cursor, -1);
    swept++;
  }
  assert.ok(swept >= 1461, 'swept ' + swept + ' dates');

  // Validation fails closed with 400s; wrong method is a 405.
  for (const bad of ['/api/daily?date=2026-02-30', '/api/daily?date=garbage', '/api/daily?date=24-12-2026',
                     '/api/daily?days=0', '/api/daily?days=' + (MAX_DAYS + 1), '/api/daily?days=abc', '/api/daily?days=1.5']) {
    const res = await call(handler, bad);
    assert.equal(res.status, 400, bad);
    assert.equal(res.json.ok, false, bad);
  }
  const posted = await call(handler, '/api/daily', 'POST');
  assert.equal(posted.status, 405);

  // The payload stays small: today's entry alone is ~1 KB, the whole
  // 61-day deck window is a small fraction of the 1.6 MB catalog file.
  const oneBytes = Buffer.byteLength(one.body, 'utf8');
  const fullBytes = Buffer.byteLength(full.body, 'utf8');
  const catalogBytes = fs.statSync(path.join(ROOT, 'promises-data.js')).size;
  assert.ok(oneBytes < 4096, 'single-day payload bytes: ' + oneBytes);
  assert.ok(fullBytes < catalogBytes / 10, '61-day payload ' + fullBytes + ' vs catalog ' + catalogBytes);

  // Wiring: the route exists and Vercel bundles the catalog + picker for it.
  assert.ok(fs.existsSync(path.join(ROOT, 'api', 'daily.js')), 'api/daily.js exists');
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const fn = vercel.functions['api/daily.js'];
  assert.ok(fn, 'vercel.json configures api/daily.js');
  assert.match(fn.includeFiles, /promises\.json/);
  assert.match(fn.includeFiles, /daily-verse\.js/);

  console.log('daily-api: payload picks agree with the catalog picker for ' + swept + ' dates; 1-day ' +
    oneBytes + ' B, 61-day ' + fullBytes + ' B vs catalog ' + catalogBytes + ' B');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

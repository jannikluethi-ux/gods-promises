/* Gate with built-in defaults: no env means ON for the default country
   list; a set env var overrides the default; restricted territories and
   unknown/non-listed countries are always denied. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('os');
const path = require('path');
const { kjvDecision, authorizeKjv, RESTRICTED, DEFAULT_ALLOWED_COUNTRIES, UNAVAILABLE } = require('../api/_lib/kjv-access');

const SNIPPET = 'Be careful for nothing; gate test.';
const spansPath = path.join(os.tmpdir(), 'hpd-kjv-gate-spans.json');
fs.writeFileSync(spansPath, JSON.stringify({ passages: { 'php-4-6-7': SNIPPET } }));
process.env.KJV_SPANS_PATH = spansPath;
delete process.env.KJV_GLOBAL_ENABLED;
delete process.env.KJV_ALLOWED_COUNTRIES;
delete process.env.KJV_ENABLE_RESTRICTED;
delete process.env.KJV_RESTRICTED_COUNTRIES;
delete require.cache[require.resolve('../api/kjv')];
const kjv = require('../api/kjv');

const ON = { KJV_GLOBAL_ENABLED: 'true', KJV_ALLOWED_COUNTRIES: 'US' };

function call(headers, ids, rawUrl) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 0,
      headers: {},
      body: '',
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      end(payload) { this.body = payload; resolve(this); },
    };
    const url = rawUrl || ('/api/kjv' + (ids ? '?ids=' + encodeURIComponent(ids) : ''));
    kjv({ headers: headers || {}, url: url }, res);
  });
}

function assertDenied(body, label) {
  const parsed = JSON.parse(body);
  assert.equal(parsed.allowed, false, label);
  assert.equal(parsed.offline, false, label);
  assert.equal(parsed.message, UNAVAILABLE, label);
  assert.equal(parsed.passages, undefined, label);
  assert.equal(body.includes(SNIPPET), false, label);
  assert.equal(body.includes('KJV_GLOBAL'), false, label);
  assert.equal(body.includes('allowlist'), false, label);
  assert.deepEqual(Object.keys(parsed).sort(), ['allowed', 'message', 'offline'], label);
}

function assertPrivate(res) {
  assert.equal(res.headers['cache-control'], 'private, no-store');
  assert.equal(res.headers['cdn-cache-control'], 'no-store');
  assert.equal(res.headers['vercel-cdn-cache-control'], 'no-store');
  assert.equal(res.headers.vary, 'x-vercel-ip-country');
  assert.equal(res.headers.pragma, 'no-cache');
}

(async function main() {
  assert.deepEqual(RESTRICTED, ['GB', 'GG', 'JE', 'IM']);
  assert.deepEqual(DEFAULT_ALLOWED_COUNTRIES, ['CA', 'CH', 'DE', 'AT', 'US', 'AU', 'NZ', 'ZA', 'IE', 'NL', 'FR']);

  // No env at all: built-in defaults apply - gate ON for the default list.
  for (const code of ['CA', 'CH', 'DE', 'AT', 'US', 'AU', 'NZ', 'ZA', 'IE', 'NL', 'FR']) {
    const decision = kjvDecision(code, {});
    assert.equal(decision.allowed, true, 'default allowed ' + code);
    assert.equal(decision.reason, 'allowlisted', code);
  }
  // No env: restricted territories stay blocked.
  for (const code of ['GB', 'GG', 'JE', 'IM', 'UK', 'ENG', 'SCT', 'WLS', 'NIR']) {
    const decision = kjvDecision(code, {});
    assert.equal(decision.allowed, false, 'default restricted ' + code);
    assert.equal(decision.reason, 'restricted', code);
  }
  // No env: a country outside the default list is denied.
  for (const code of ['CN', 'JP', 'BR']) {
    const decision = kjvDecision(code, {});
    assert.equal(decision.allowed, false, 'default not listed ' + code);
    assert.equal(decision.reason, 'not_allowlisted', code);
  }
  // No env: unknown country is denied.
  assert.equal(kjvDecision('XX', {}).allowed, false);
  assert.equal(kjvDecision('XX', {}).reason, 'unknown_country');
  assert.equal(kjvDecision('', {}).allowed, false);
  // Empty-string variables count as unset and fall back to the defaults.
  const emptyEnv = kjvDecision('CA', { KJV_GLOBAL_ENABLED: '', KJV_ALLOWED_COUNTRIES: '' });
  assert.equal(emptyEnv.allowed, true, 'empty env values use the defaults');

  // Env overrides the defaults: explicit false disables even for CA.
  const envOff = kjvDecision('CA', { KJV_GLOBAL_ENABLED: 'false' });
  assert.equal(envOff.allowed, false);
  assert.equal(envOff.reason, 'global_off');
  // A set allowlist replaces the default list entirely (CH drops out).
  const envList = kjvDecision('CH', { KJV_GLOBAL_ENABLED: 'true', KJV_ALLOWED_COUNTRIES: 'US' });
  assert.equal(envList.allowed, false);
  assert.equal(envList.reason, 'not_allowlisted');
  // GB stays blocked even when an env allowlist names it.
  const envGb = kjvDecision('GB', { KJV_GLOBAL_ENABLED: 'true', KJV_ALLOWED_COUNTRIES: 'GB,CA' });
  assert.equal(envGb.allowed, false);
  assert.equal(envGb.reason, 'restricted');

  const openUs = kjvDecision('us', ON);
  assert.equal(openUs.allowed, true);
  assert.equal(openUs.offline, false);

  for (const code of ['GB', 'gb', 'UK', 'uk', 'ENG', 'SCT', 'WLS', 'NIR', 'GG', 'JE', 'IM']) {
    const decision = kjvDecision(code, Object.assign({}, ON, { KJV_ALLOWED_COUNTRIES: 'US,GB,GG,JE,IM,UK' }));
    assert.equal(decision.allowed, false, code);
    assert.equal(decision.reason, 'restricted', code);
  }

  const cambridgeOff = kjvDecision('GB', {
    KJV_GLOBAL_ENABLED: 'false',
    KJV_ENABLE_RESTRICTED: 'true',
    KJV_ALLOWED_COUNTRIES: 'GB',
  });
  assert.equal(cambridgeOff.allowed, false);
  assert.equal(cambridgeOff.reason, 'global_off');

  const cambridgeOn = kjvDecision('GB', {
    KJV_GLOBAL_ENABLED: 'true',
    KJV_ENABLE_RESTRICTED: 'true',
    KJV_ALLOWED_COUNTRIES: 'GB',
  });
  assert.equal(cambridgeOn.allowed, true, 'written-permission path still needs global on and the allowlist');

  const restrictedNotListed = kjvDecision('GB', {
    KJV_GLOBAL_ENABLED: 'true',
    KJV_ENABLE_RESTRICTED: 'true',
    KJV_ALLOWED_COUNTRIES: 'US',
  });
  assert.equal(restrictedNotListed.allowed, false);

  for (const bad of ['', '   ', null, undefined, 'XX', 'xx', 'T1', 'UNKNOWN', 'GBR', 'G B', '??']) {
    const decision = kjvDecision(bad, ON);
    assert.equal(decision.allowed, false, String(bad));
    assert.notEqual(decision.reason, 'allowlisted');
  }
  assert.equal(kjvDecision({ toString() { throw new Error('lookup'); } }, ON).reason, 'lookup_error');

  const forged = authorizeKjv({
    headers: { 'x-country': 'US', 'cf-ipcountry': 'US' },
    url: '/api/kjv?country=US&ids=php-4-6-7',
  }, ON);
  assert.equal(forged.allowed, false, 'client headers are not a country');
  const vercelWins = authorizeKjv({
    headers: { 'x-vercel-ip-country': 'GB', 'x-country': 'US', 'cf-ipcountry': 'US' },
    url: '/api/kjv?country=US',
  }, Object.assign({}, ON, { KJV_ALLOWED_COUNTRIES: 'US,GB' }));
  assert.equal(vercelWins.allowed, false);
  assert.equal(vercelWins.reason, 'restricted');

  delete process.env.KJV_GLOBAL_ENABLED;
  delete process.env.KJV_ALLOWED_COUNTRIES;
  // No env over HTTP either: default-list countries get the text...
  for (const code of ['CA', 'CH', 'US']) {
    const res = await call({ 'x-vercel-ip-country': code }, 'php-4-6-7');
    assertPrivate(res);
    const body = JSON.parse(res.body);
    assert.equal(body.allowed, true, 'default http ' + code);
    assert.equal(body.passages['php-4-6-7'], SNIPPET, 'default http ' + code);
  }
  // ...while restricted, non-listed, and unknown countries are denied.
  for (const code of ['GB', 'GG', 'JE', 'IM', 'CN', 'XX']) {
    const res = await call({ 'x-vercel-ip-country': code }, 'php-4-6-7');
    assertPrivate(res);
    assertDenied(res.body, 'default ' + code);
  }
  const forgedHttp = await call({ 'x-country': 'US', 'cf-ipcountry': 'US' }, 'php-4-6-7');
  assertDenied(forgedHttp.body, 'forged');

  process.env.KJV_GLOBAL_ENABLED = 'true';
  process.env.KJV_ALLOWED_COUNTRIES = 'US';
  const allowed = await call({ 'x-vercel-ip-country': 'US' }, 'php-4-6-7');
  assertPrivate(allowed);
  const allowedBody = JSON.parse(allowed.body);
  assert.equal(allowedBody.allowed, true);
  assert.equal(allowedBody.offline, false);
  assert.equal(allowedBody.passages['php-4-6-7'], SNIPPET);
  const status = await call({ 'x-vercel-ip-country': 'US' });
  assert.equal(JSON.parse(status.body).passages, undefined);
  assert.equal(JSON.parse(status.body).allowed, true);

  for (const code of ['GB', 'JE', 'GG', 'IM', 'UK', 'ENG']) {
    const res = await call({ 'x-vercel-ip-country': code }, 'php-4-6-7');
    assertPrivate(res);
    assertDenied(res.body, 'on but restricted ' + code);
  }
  const missing = await call({}, 'php-4-6-7');
  assertDenied(missing.body, 'missing header');
  const malformed = await call({ 'x-vercel-ip-country': 'GBR' }, 'php-4-6-7');
  assertDenied(malformed.body, 'malformed');

  process.env.KJV_GLOBAL_ENABLED = 'false';
  const switchedOff = await call({ 'x-vercel-ip-country': 'US' }, 'php-4-6-7');
  assertDenied(switchedOff.body, 'global off after an allow');

  process.env.KJV_GLOBAL_ENABLED = 'true';
  process.env.KJV_SPANS_PATH = path.join(os.tmpdir(), 'missing-kjv-spans.json');
  const broken = await call({ 'x-vercel-ip-country': 'US' }, 'php-4-6-7');
  assert.equal(broken.statusCode, 503);
  assertDenied(broken.body, 'missing file');

  process.env.KJV_SPANS_PATH = spansPath;
  for (const bad of ['TRUE', ' true ', 'True', '1', 'yes', 'true\u200b']) {
    const decision = kjvDecision('US', { KJV_GLOBAL_ENABLED: bad, KJV_ALLOWED_COUNTRIES: 'US' });
    assert.equal(decision.allowed, false, bad);
    assert.equal(decision.reason, 'config_invalid', bad);
  }
  const restrictedFlag = kjvDecision('GB', {
    KJV_GLOBAL_ENABLED: 'true',
    KJV_ENABLE_RESTRICTED: 'TRUE',
    KJV_ALLOWED_COUNTRIES: 'GB',
  });
  assert.equal(restrictedFlag.reason, 'config_invalid');
  const spaced = kjvDecision('ca', { KJV_GLOBAL_ENABLED: 'true', KJV_ALLOWED_COUNTRIES: ' us , ca ' });
  assert.equal(spaced.allowed, true, 'spaces and lowercase codes are accepted');
  const badList = kjvDecision('US', { KJV_GLOBAL_ENABLED: 'true', KJV_ALLOWED_COUNTRIES: 'US,CAN' });
  assert.equal(badList.reason, 'config_invalid');
  const emptyToken = kjvDecision('US', { KJV_GLOBAL_ENABLED: 'true', KJV_ALLOWED_COUNTRIES: 'US,,CA' });
  assert.equal(emptyToken.reason, 'config_invalid');
  const stillUnknown = kjvDecision('XX', { KJV_GLOBAL_ENABLED: 'TRUE', KJV_ALLOWED_COUNTRIES: 'US' });
  assert.equal(stillUnknown.reason, 'unknown_country');

  process.env.KJV_GLOBAL_ENABLED = 'TRUE';
  process.env.KJV_ALLOWED_COUNTRIES = 'US';
  const publicInvalid = await call({ 'x-vercel-ip-country': 'US' }, 'php-4-6-7');
  assertPrivate(publicInvalid);
  assertDenied(publicInvalid.body, 'malformed flag stays private');
  assert.equal(publicInvalid.body.includes('config_invalid'), false);

  process.env.KJV_GLOBAL_ENABLED = 'true';
  const tooMany = Array.from({ length: 25 }, function (_, i) { return 'php-4-6-' + (i + 1); }).join(',');
  const oversized = await call({ 'x-vercel-ip-country': 'US' }, null, '/api/kjv?ids=' + tooMany);
  assert.equal(oversized.statusCode, 400);
  assertPrivate(oversized);
  assertDenied(oversized.body, '25 ids');
  const tooLong = await call({ 'x-vercel-ip-country': 'US' }, null, '/api/kjv?ids=' + 'a'.repeat(1100));
  assert.equal(tooLong.statusCode, 400);
  assertDenied(tooLong.body, 'long ids');
  const badId = await call({ 'x-vercel-ip-country': 'US' }, null, '/api/kjv?ids=php-4-6-7,NOT');
  assert.equal(badId.statusCode, 400);
  assertDenied(badId.body, 'bad id');
  const twentyFour = Array.from({ length: 24 }, function () { return 'php-4-6-7'; }).join(',');
  const capped = await call({ 'x-vercel-ip-country': 'US' }, null, '/api/kjv?ids=' + twentyFour);
  assert.equal(capped.statusCode, 200);
  assert.equal(JSON.parse(capped.body).passages['php-4-6-7'], SNIPPET);
  const brokenUrl = await call({}, null, 'http://[');
  assert.equal(brokenUrl.statusCode, 400);
  assertPrivate(brokenUrl);
  assertDenied(brokenUrl.body, 'malformed url');

  delete process.env.KJV_GLOBAL_ENABLED;
  delete process.env.KJV_ALLOWED_COUNTRIES;
  delete process.env.KJV_ENABLE_RESTRICTED;
  console.log('kjv-access: built-in defaults serve the default list with no env; env overrides win; restricted territories stay blocked; forged headers are ignored');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

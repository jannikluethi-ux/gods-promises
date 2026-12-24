/* Homepage subscription: double opt-in endpoint, confirm link, subscriber
 * unsubscribe, and the morning send reaching confirmed subscribers. */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHandler: subscribeHandler } = require("../api/_lib/subscribe-core");
const { createHandler: confirmHandler } = require("../api/_lib/subscribe-confirm-core");
const { createHandler: unsubscribeHandler } = require("../api/_lib/unsubscribe-core");
const { createHandler: dailyHandler } = require("../api/_lib/daily-email-core");
const { signConfirmToken, verifyConfirmToken } = require("../api/_lib/subscribe-token");
const { signUnsubscribeToken, verifyUnsubscribeToken } = require("../api/_lib/unsubscribe-token");
const daily = require("../js/daily-verse");

const ROOT = path.resolve(__dirname, "..");
const SECRET = "unsubscribe-secret-test";
const SERVICE = "service-role-test-key-value";
const SUB_ID = "55555555-5555-4555-8555-555555555555";
const ENV = {
  SUPABASE_URL: "https://ixxeidpdgktzvcbucosq.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: SERVICE,
  UNSUBSCRIBE_SECRET: SECRET,
  RESEND_API_KEY: "re_test_key",
};

function responseStub() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(payload) { this.body = payload; },
  };
}

function verses() {
  return [
    { id: "gen-1-28", reference: "Genesis 1:28", text: "Be fruitful and multiply.", explanation: "God blesses them." },
    { id: "psa-23-1", reference: "Psalm 23:1", text: "The LORD is my shepherd.", explanation: "David trusts God." },
  ];
}

/* ---------- subscribe endpoint ---------- */

function subscribeWorld(existing, options) {
  const opts = options || {};
  const calls = [];
  const fetch = async (url, fetchOptions) => {
    const target = String(url);
    const method = (fetchOptions && fetchOptions.method) || "GET";
    calls.push({ url: target, method, body: fetchOptions && fetchOptions.body });
    if (target.includes("/email_subscribers?select=id,status&email=eq.")) {
      if (opts.tableMissing) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => existing || [] };
    }
    if (target.includes("/email_subscribers") && method === "POST") {
      return { ok: true, status: 201, json: async () => [{ id: SUB_ID, status: "pending" }] };
    }
    if (target.includes("/email_subscribers") && method === "PATCH") {
      return { ok: true, status: 204, json: async () => [] };
    }
    throw new Error("unexpected " + method + " " + target);
  };
  return { fetch, calls };
}

function subscribeReq(body) {
  return {
    method: "POST",
    headers: {
      origin: "https://hispromisedaily.com",
      host: "hispromisedaily.com",
      "content-type": "application/json",
    },
    body,
    url: "/api/subscribe",
  };
}

async function runSubscribe(world, resend, body, env) {
  const handler = subscribeHandler({ env: env || ENV, fetch: world.fetch, resend, log() {} });
  const res = responseStub();
  await handler(subscribeReq(body), res);
  return res;
}

(async () => {
  // Tokens: roundtrip, and the two token kinds are not interchangeable.
  const token = signConfirmToken(SUB_ID, SECRET);
  assert.equal(verifyConfirmToken(token, SECRET), SUB_ID);
  assert.equal(verifyUnsubscribeToken(token, SECRET), null);
  assert.equal(verifyConfirmToken(signUnsubscribeToken(SUB_ID, SECRET), SECRET), null);
  assert.equal(verifyConfirmToken("not-a-token", SECRET), null);

  // Method, config, origin, and validation gates.
  {
    const handler = subscribeHandler({ env: ENV, fetch: async () => { throw new Error("no"); }, log() {} });
    const res = responseStub();
    await handler({ method: "GET", headers: {}, url: "/api/subscribe" }, res);
    assert.equal(res.statusCode, 405);
  }
  {
    const res = await runSubscribe(subscribeWorld([]), null, { email: "a@example.invalid" }, { SUPABASE_URL: ENV.SUPABASE_URL });
    assert.equal(res.statusCode, 503);
    assert.equal(JSON.parse(res.body).error, "subscribe_unavailable");
  }
  {
    const handler = subscribeHandler({ env: ENV, fetch: async () => { throw new Error("no"); }, log() {} });
    const req = subscribeReq({ email: "a@example.invalid" });
    req.headers.origin = "https://evil.example";
    const res = responseStub();
    await handler(req, res);
    assert.equal(res.statusCode, 403);
  }
  {
    const res = await runSubscribe(subscribeWorld([]), null, { email: "not-an-email" });
    assert.equal(res.statusCode, 400);
    assert.equal(JSON.parse(res.body).error, "invalid_email");
  }
  {
    const res = await runSubscribe(subscribeWorld([]), null, { email: "a@example.invalid", admin: true });
    assert.equal(res.statusCode, 400);
  }

  // Honeypot: success on the surface, nothing stored, nothing sent.
  {
    const world = subscribeWorld([]);
    let mailed = 0;
    const resend = { emails: { send: async () => { mailed += 1; return { data: {} }; } } };
    const res = await runSubscribe(world, resend, { email: "bot@example.invalid", website: "http://spam.example" });
    assert.equal(res.statusCode, 200);
    assert.equal(world.calls.length, 0);
    assert.equal(mailed, 0);
  }

  // New address: pending row created, confirmation email carries a valid token.
  {
    const world = subscribeWorld([]);
    const sent = [];
    const resend = { emails: { send: async (msg) => { sent.push(msg); return { data: { id: "e1" } }; } } };
    const res = await runSubscribe(world, resend, { email: "  New@Example.INVALID " });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body), { ok: true });
    const insert = world.calls.find((c) => c.method === "POST");
    assert.ok(insert, "subscriber row inserted");
    assert.equal(JSON.parse(insert.body).email, "new@example.invalid");
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].to, ["new@example.invalid"]);
    const match = /api\/subscribe-confirm\?token=([^\s"]+)/.exec(sent[0].text);
    assert.ok(match, "confirmation link in the email");
    assert.equal(verifyConfirmToken(decodeURIComponent(match[1]), SECRET), SUB_ID);
    assert.equal(JSON.stringify(sent).includes(SERVICE), false);
    assert.equal(JSON.stringify(sent).includes(SECRET), false);
  }

  // Already confirmed: same surface response, no insert, no email.
  {
    const world = subscribeWorld([{ id: SUB_ID, status: "confirmed" }]);
    let mailed = 0;
    const resend = { emails: { send: async () => { mailed += 1; return { data: {} }; } } };
    const res = await runSubscribe(world, resend, { email: "new@example.invalid" });
    assert.equal(res.statusCode, 200);
    assert.equal(world.calls.some((c) => c.method === "POST"), false);
    assert.equal(mailed, 0);
  }

  // Pending again: no second row, the link is re-sent.
  {
    const world = subscribeWorld([{ id: SUB_ID, status: "pending" }]);
    let mailed = 0;
    const resend = { emails: { send: async () => { mailed += 1; return { data: {} }; } } };
    const res = await runSubscribe(world, resend, { email: "new@example.invalid" });
    assert.equal(res.statusCode, 200);
    assert.equal(world.calls.some((c) => c.method === "POST"), false);
    assert.equal(mailed, 1);
  }

  // Unsubscribed address subscribing again: back to pending, link re-sent.
  {
    const world = subscribeWorld([{ id: SUB_ID, status: "unsubscribed" }]);
    let mailed = 0;
    const resend = { emails: { send: async () => { mailed += 1; return { data: {} }; } } };
    const res = await runSubscribe(world, resend, { email: "new@example.invalid" });
    assert.equal(res.statusCode, 200);
    const patch = world.calls.find((c) => c.method === "PATCH");
    assert.ok(patch, "row reset to pending");
    assert.match(patch.body, /"status":"pending"/);
    assert.equal(mailed, 1);
  }

  // Migration not applied yet: fail closed.
  {
    const world = subscribeWorld([], { tableMissing: true });
    const res = await runSubscribe(world, { emails: { send: async () => ({ data: {} }) } }, { email: "a@example.invalid" });
    assert.equal(res.statusCode, 503);
  }

  /* ---------- confirm endpoint ---------- */

  function confirmWorld(status) {
    const calls = [];
    const fetch = async (url, fetchOptions) => {
      const target = String(url);
      const method = (fetchOptions && fetchOptions.method) || "GET";
      calls.push({ url: target, method, body: fetchOptions && fetchOptions.body });
      if (target.includes("/email_subscribers?select=id,status&id=eq.")) {
        return { ok: true, status: 200, json: async () => status === null ? [] : [{ id: SUB_ID, status }] };
      }
      if (target.includes("/email_subscribers") && method === "PATCH") {
        return { ok: true, status: 204, json: async () => [] };
      }
      throw new Error("unexpected " + method + " " + target);
    };
    return { fetch, calls };
  }

  async function runConfirm(world, tok) {
    const handler = confirmHandler({ env: ENV, fetch: world.fetch, log() {} });
    const res = responseStub();
    await handler({ method: "GET", headers: {}, url: "/api/subscribe-confirm?token=" + encodeURIComponent(tok), query: { token: tok } }, res);
    return res;
  }

  {
    const res = await runConfirm(confirmWorld("pending"), "nope");
    assert.equal(res.statusCode, 400);
  }
  {
    const world = confirmWorld(null);
    const res = await runConfirm(world, token);
    assert.equal(res.statusCode, 400);
  }
  {
    const world = confirmWorld("pending");
    const res = await runConfirm(world, token);
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /You’re subscribed/);
    const patch = world.calls.find((c) => c.method === "PATCH");
    assert.ok(patch, "row confirmed");
    assert.match(patch.body, /"status":"confirmed"/);
    assert.match(patch.body, /"confirmed_at"/);
  }
  {
    const world = confirmWorld("confirmed");
    const res = await runConfirm(world, token);
    assert.equal(res.statusCode, 200);
    assert.equal(world.calls.some((c) => c.method === "PATCH"), false);
  }
  {
    const world = confirmWorld("unsubscribed");
    const res = await runConfirm(world, token);
    assert.equal(res.statusCode, 200);
    assert.match(res.body, /unsubscribed/i);
    assert.equal(world.calls.some((c) => c.method === "PATCH"), false);
  }

  /* ---------- unsubscribe for a subscriber ---------- */
  {
    const unsubToken = signUnsubscribeToken(SUB_ID, SECRET);
    let profilePatched = false;
    const fetch = async (url, fetchOptions) => {
      const target = String(url);
      if (target.includes("/email_subscribers") && fetchOptions.method === "PATCH") {
        return { ok: true, status: 200, json: async () => [{ id: SUB_ID, status: "unsubscribed" }] };
      }
      if (target.includes("/profiles") && fetchOptions.method === "PATCH") {
        profilePatched = true;
        return { ok: true, status: 204 };
      }
      throw new Error("unexpected " + target);
    };
    const route = unsubscribeHandler({ env: ENV, fetch, log() {} });
    const page = responseStub();
    await route({ method: "GET", headers: {}, url: "/api/unsubscribe?token=" + encodeURIComponent(unsubToken), query: { token: unsubToken } }, page);
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /unsubscribed/i);
    assert.equal(profilePatched, false);
    const post = responseStub();
    await route({ method: "POST", headers: {}, url: "/api/unsubscribe?token=" + unsubToken, query: { token: unsubToken } }, post);
    assert.equal(post.statusCode, 200);
    assert.equal(post.body, "unsubscribed");
  }

  /* ---------- morning send reaches confirmed subscribers ---------- */
  {
    const profile = { id: "11111111-1111-4111-8111-111111111111", email: "one@example.invalid", display_name: "Ada" };
    const sub = { id: SUB_ID, email: "sub@example.invalid" };
    const calls = [];
    const fetch = async (url, fetchOptions) => {
      const target = String(url);
      const method = (fetchOptions && fetchOptions.method) || "GET";
      calls.push({ url: target, method });
      const count = { ok: true, status: 200, json: async () => [], headers: { get: (n) => n === "content-range" ? "0-0/0" : null } };
      if (target.includes("/profiles?")) return { ok: true, json: async () => [profile], headers: { get: () => null } };
      if (target.includes("/email_subscribers?")) return { ok: true, json: async () => [sub], headers: { get: () => null } };
      if (target.includes("subscriber_email_sends") && target.includes("zurich_date=eq.")) return { ok: true, json: async () => [], headers: { get: () => null } };
      if (target.includes("subscriber_email_sends") && target.includes("zurich_date=gte.")) return count;
      if (target.includes("daily_email_sends") && target.includes("zurich_date=eq.")) return { ok: true, json: async () => [], headers: { get: () => null } };
      if (target.includes("daily_email_sends") && target.includes("zurich_date=gte.")) return count;
      if (method === "POST" && (target.includes("daily_email_sends") || target.includes("subscriber_email_sends"))) {
        return { ok: true, status: 201, headers: { get: () => null } };
      }
      throw new Error("unexpected " + method + " " + target);
    };
    let payload = null;
    const resend = { batch: { send: async (messages) => { payload = messages; return { data: [] }; } } };
    const handler = dailyHandler({
      env: Object.assign({ CRON_SECRET: "cron-secret-test-value" }, ENV),
      fetch,
      resend,
      verses: verses(),
      now: new Date("2026-11-10T05:00:00Z"),
      log() {},
      info() {},
    });
    const res = responseStub();
    await handler({ method: "GET", headers: { authorization: "Bearer cron-secret-test-value" }, url: "/api/daily-email" }, res);
    const body = JSON.parse(res.body);
    assert.equal(body.ok, true);
    assert.equal(body.sent, 2);
    assert.equal(body.subscriberSent, 1);
    assert.equal(payload.length, 2);
    const subMessage = payload.find((m) => m.to[0] === "sub@example.invalid");
    assert.ok(subMessage, "subscriber received the morning email");
    const subToken = /api\/unsubscribe\?token=([^\s"]+)/.exec(subMessage.text)[1];
    assert.equal(verifyUnsubscribeToken(decodeURIComponent(subToken), SECRET), SUB_ID);
    assert.ok(calls.some((c) => c.method === "POST" && c.url.includes("subscriber_email_sends")), "subscriber send logged");
    const expected = daily.promiseFor(verses(), "2026-11-10");
    assert.match(subMessage.subject, new RegExp(expected.reference.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }

  /* ---------- static wiring ---------- */
  const index = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.match(index, /id="subscribe-form"/);
  assert.match(index, /id="subscribe-email"/);
  // Layout refresh: the daily promise owns the top of the homepage alone;
  // the signup section sits immediately after the results (daily verse)
  // section and before the smart guide.
  const resultsAt = index.indexOf('id="results"');
  const signupAt = index.indexOf('class="email-signup"');
  const guideAt = index.indexOf('id="smart-guide"');
  assert.ok(resultsAt !== -1 && signupAt > resultsAt, "signup section follows the results section");
  assert.ok(guideAt !== -1 && signupAt < guideAt, "signup section precedes the smart guide");
  assert.match(index, /id="version-filter"/);
  assert.equal(index.includes("version-filter-visible"), false, "the version selector lives only in the filters panel");
  assert.match(index, /js\/subscribe\.js/);
  const subscribeJs = fs.readFileSync(path.join(ROOT, "js/subscribe.js"), "utf8");
  assert.match(subscribeJs, /\/api\/subscribe/);
  assert.equal(subscribeJs.includes("SUPABASE_SERVICE_ROLE"), false);
  const privacy = fs.readFileSync(path.join(ROOT, "privacy.html"), "utf8");
  assert.match(privacy, /double opt-in/i);
  assert.match(privacy, /subscriber list/i);

  console.log("subscribe: double opt-in endpoint, confirm, subscriber unsubscribe, and subscriber morning send pass");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

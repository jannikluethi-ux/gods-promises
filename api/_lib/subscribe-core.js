/**
 * Homepage morning-promise subscription (no account). POST /api/subscribe
 * with { email }. Double opt-in: the row starts 'pending' and the address
 * owner confirms through a signed link before the cron sends anything.
 *
 * The response is the same { ok: true } for a new address, a pending one,
 * and one that is already subscribed, so the endpoint cannot be used to
 * check whether an address is on the list. Everything fails closed:
 * without Supabase service config, the token secret, or a Resend key the
 * endpoint answers 503 and stores nothing.
 */
"use strict";

const { originAllowed, memoryLimiter } = require("./feedback-core");
const { readServiceConfig } = require("./account-core");
const { EMAIL_RE, FROM } = require("./daily-email-core");
const { signConfirmToken } = require("./subscribe-token");
const { renderSubscribeConfirmEmail } = require("./subscribe-template");
const { ORIGIN } = require("./daily-email-template");

const BODY_KEYS = ["email", "website"];

function header(req, name) {
  const value = req.headers ? req.headers[name] : undefined;
  return Array.isArray(value) ? value[0] : value;
}

function normalizeEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  return email.length <= 320 && EMAIL_RE.test(email) ? email : "";
}

function serviceHeaders(key, extra) {
  const headers = { apikey: key, authorization: "Bearer " + key, accept: "application/json" };
  if (extra) Object.assign(headers, extra);
  return headers;
}

function createHandler(deps) {
  const d = deps || {};
  const env = d.env || process.env;
  const fetchImpl = d.fetch || globalThis.fetch;
  const log = d.log || ((msg) => console.error(msg));
  const limit = memoryLimiter(10, 60 * 60 * 1000);

  function send(res, status, payload, extra) {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    if (extra) for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
    res.end(JSON.stringify(payload));
  }

  return async function handler(req, res) {
    if ((req.method || "GET") !== "POST") {
      return send(res, 405, { error: "method_not_allowed" }, { allow: "POST" });
    }
    const cfg = readServiceConfig(env);
    const secret = String(env.UNSUBSCRIBE_SECRET || "");
    const resendKey = String(env.RESEND_API_KEY || "").trim();
    if (!cfg || secret.length < 16 || !resendKey) {
      log("subscribe: not configured");
      return send(res, 503, { error: "subscribe_unavailable" });
    }
    if (!originAllowed(req)) return send(res, 403, { error: "forbidden_origin" });
    const ctype = String(header(req, "content-type") || "").toLowerCase();
    if (!ctype.startsWith("application/json")) return send(res, 415, { error: "unsupported_media_type" });

    const ip = String(header(req, "x-forwarded-for") || header(req, "x-real-ip") || "unknown").split(",")[0].trim();
    if (!limit(ip)) return send(res, 429, { error: "rate_limited" }, { "retry-after": "3600" });

    let body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch (_) { return send(res, 400, { error: "invalid_request" }); }
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { error: "invalid_request" });
    for (const key of Object.keys(body)) {
      if (!BODY_KEYS.includes(key)) return send(res, 400, { error: "invalid_request", field: key });
    }
    // Honeypot, same convention as the feedback form: a filled hidden field
    // means a bot. Answer like a success and store nothing.
    if (typeof body.website === "string" && body.website.trim() !== "") {
      return send(res, 200, { ok: true });
    }
    const email = normalizeEmail(body.email);
    if (!email) return send(res, 400, { error: "invalid_email" });

    const tableUrl = cfg.url + "/rest/v1/email_subscribers";
    let existing = null;
    try {
      const lookup = await fetchImpl(
        tableUrl + "?select=id,status&email=eq." + encodeURIComponent(email),
        { method: "GET", headers: serviceHeaders(cfg.key) }
      );
      if (lookup.status === 404) {
        log("subscribe: subscriber table missing (migration not applied)");
        return send(res, 503, { error: "subscribe_unavailable" });
      }
      if (!lookup.ok) throw new Error("lookup");
      const rows = await lookup.json();
      if (Array.isArray(rows) && rows.length) existing = rows[0];
    } catch (err) {
      log("subscribe: lookup failed");
      return send(res, 502, { error: "storage_error" });
    }

    if (existing && existing.status === "confirmed") {
      return send(res, 200, { ok: true });
    }

    let subscriberId = existing && existing.id;
    try {
      if (existing && existing.status === "unsubscribed") {
        // A fresh form submission after unsubscribing is a new opt-in:
        // back to pending, and the confirmation link decides again.
        const reset = await fetchImpl(tableUrl + "?id=eq." + existing.id, {
          method: "PATCH",
          headers: serviceHeaders(cfg.key, { "content-type": "application/json", prefer: "return=minimal" }),
          body: JSON.stringify({ status: "pending", confirmed_at: null, unsubscribed_at: null }),
        });
        if (!reset.ok) throw new Error("reset");
      } else if (!existing) {
        const created = await fetchImpl(tableUrl, {
          method: "POST",
          headers: serviceHeaders(cfg.key, { "content-type": "application/json", prefer: "return=representation" }),
          body: JSON.stringify({ email: email }),
        });
        if (!created.ok) throw new Error("insert");
        const rows = await created.json();
        if (!Array.isArray(rows) || !rows.length || !rows[0].id) throw new Error("insert");
        subscriberId = rows[0].id;
      }
    } catch (err) {
      log("subscribe: write failed");
      return send(res, 502, { error: "storage_error" });
    }

    const token = signConfirmToken(subscriberId, secret);
    if (!token) {
      log("subscribe: could not sign confirmation token");
      return send(res, 502, { error: "storage_error" });
    }
    const confirmUrl = ORIGIN + "/api/subscribe-confirm?token=" + encodeURIComponent(token);
    const rendered = renderSubscribeConfirmEmail({ confirmUrl: confirmUrl });

    let resend = d.resend;
    if (!resend) {
      try {
        const { Resend } = require("resend");
        resend = new Resend(resendKey);
      } catch (err) {
        log("subscribe: Resend client unavailable");
        return send(res, 503, { error: "subscribe_unavailable" });
      }
    }
    try {
      const result = await resend.emails.send({
        from: FROM,
        to: [email],
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      if (result && result.error) log("subscribe: confirmation send rejected");
    } catch (err) {
      // The pending row stays; submitting the form again re-sends the link.
      log("subscribe: confirmation send threw");
    }
    return send(res, 200, { ok: true });
  };
}

module.exports = { createHandler, normalizeEmail };

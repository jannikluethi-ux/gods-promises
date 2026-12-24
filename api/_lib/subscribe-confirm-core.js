/**
 * Confirmation for the homepage morning-promise subscription.
 * GET /api/subscribe-confirm?token=... flips a 'pending' subscriber row to
 * 'confirmed'. No login. An old link for an address that has since
 * unsubscribed does not subscribe it again.
 */
"use strict";

const { verifyConfirmToken } = require("./subscribe-token");
const { tokenFrom, page } = require("./unsubscribe-core");

function readService(env) {
  const url = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || "");
  if (!/^https:\/\/[^/\s]+$/.test(url) || key.length < 20) return null;
  return { url: url, key: key };
}

function createHandler(deps) {
  const d = deps || {};
  const env = d.env || process.env;
  const fetchImpl = d.fetch || globalThis.fetch;
  const log = d.log || function (msg) { console.error(msg); };

  function send(res, status, html) {
    res.statusCode = status;
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.end(html);
  }

  return async function handler(req, res) {
    if ((req.method || "GET") !== "GET") {
      return send(res, 405, "method not allowed");
    }
    const secret = String(env.UNSUBSCRIBE_SECRET || "");
    const service = readService(env);
    if (secret.length < 16 || !service) {
      log("subscribe-confirm: not configured");
      return send(res, 503, page(
        "Subscription unavailable",
        "<p>This link cannot be confirmed right now. Please try again later.</p>"
      ));
    }
    const subscriberId = verifyConfirmToken(tokenFrom(req), secret);
    if (!subscriberId) {
      return send(res, 400, page(
        "Link not valid",
        "<p>This confirmation link is not valid. You can subscribe again from the homepage; a fresh link will be sent.</p>"
      ));
    }

    const headers = {
      apikey: service.key,
      authorization: "Bearer " + service.key,
      accept: "application/json",
    };
    let row = null;
    try {
      const found = await fetchImpl(
        service.url + "/rest/v1/email_subscribers?select=id,status&id=eq." + subscriberId,
        { method: "GET", headers: headers }
      );
      if (!found.ok) throw new Error("lookup");
      const rows = await found.json();
      if (Array.isArray(rows) && rows.length) row = rows[0];
    } catch (err) {
      log("subscribe-confirm: lookup failed");
      return send(res, 502, page(
        "Please try again",
        "<p>We could not confirm that just now. Open the link once more.</p>"
      ));
    }
    if (!row) {
      return send(res, 400, page(
        "Link not valid",
        "<p>This confirmation link is not valid. You can subscribe again from the homepage; a fresh link will be sent.</p>"
      ));
    }
    if (row.status === "confirmed") {
      return send(res, 200, page(
        "You’re subscribed",
        "<p>This address is already confirmed. The next morning promise is on its way tomorrow morning.</p>"
      ));
    }
    if (row.status === "unsubscribed") {
      return send(res, 200, page(
        "You’re unsubscribed",
        "<p>This address was unsubscribed from the morning promise, so this older confirmation link does not subscribe it again. If you would like the email after all, subscribe once more from the homepage.</p>"
      ));
    }

    try {
      const updated = await fetchImpl(
        service.url + "/rest/v1/email_subscribers?id=eq." + subscriberId + "&status=eq.pending",
        {
          method: "PATCH",
          headers: Object.assign({}, headers, {
            "content-type": "application/json",
            prefer: "return=minimal",
          }),
          body: JSON.stringify({
            status: "confirmed",
            confirmed_at: new Date().toISOString(),
          }),
        }
      );
      if (!updated.ok) throw new Error("update");
    } catch (err) {
      log("subscribe-confirm: update failed");
      return send(res, 502, page(
        "Please try again",
        "<p>We could not confirm that just now. Open the link once more.</p>"
      ));
    }
    return send(res, 200, page(
      "You’re subscribed",
      "<p>Thank you — your subscription is confirmed. One promise from Scripture will arrive each morning, and every message carries an unsubscribe link that works without signing in.</p>"
    ));
  };
}

module.exports = { createHandler };

/**
 * Signed confirmation tokens for the homepage email subscription.
 * Same shape as the unsubscribe tokens (uuid + HMAC, no login, the secret
 * never goes to the browser), with a different purpose string so a
 * confirmation token can never be used as an unsubscribe token or the
 * other way round.
 */
"use strict";

const crypto = require("crypto");
const { UUID_RE } = require("./unsubscribe-token");

const PURPOSE = "hpd-subscribe-confirm:";

function signConfirmToken(subscriberId, secret) {
  if (!UUID_RE.test(String(subscriberId || "")) || !secret) return "";
  const id = String(subscriberId).toLowerCase();
  const sig = crypto.createHmac("sha256", String(secret)).update(PURPOSE + id).digest("base64url");
  return id + "." + sig;
}

function verifyConfirmToken(token, secret) {
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !UUID_RE.test(parts[0])) return null;
  const id = parts[0].toLowerCase();
  const expected = crypto.createHmac("sha256", String(secret)).update(PURPOSE + id).digest("base64url");
  const given = Buffer.from(parts[1]);
  const want = Buffer.from(expected);
  if (given.length !== want.length) return null;
  if (!crypto.timingSafeEqual(given, want)) return null;
  return id;
}

module.exports = { signConfirmToken, verifyConfirmToken };

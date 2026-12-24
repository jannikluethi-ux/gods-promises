/**
 * Homepage email subscription: POST /api/subscribe
 * Double opt-in for the morning promise, no account. See
 * api/_lib/subscribe-core.js and docs/morning-email.md.
 */
"use strict";

const { createHandler } = require("./_lib/subscribe-core");

module.exports = createHandler();

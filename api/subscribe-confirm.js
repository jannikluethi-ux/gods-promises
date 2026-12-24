/**
 * Subscription confirmation: GET /api/subscribe-confirm?token=...
 * The link in the confirmation email lands here. See
 * api/_lib/subscribe-confirm-core.js.
 */
"use strict";

const { createHandler } = require("./_lib/subscribe-confirm-core");

module.exports = createHandler();

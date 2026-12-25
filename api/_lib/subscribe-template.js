/**
 * Confirmation email for the homepage morning-promise subscription.
 * Same branding as the daily email (dawn cream, wordmark, gold pill).
 * The recipient must click the button before any morning email is sent:
 * this message is the double opt-in.
 */
"use strict";

const { ORIGIN, WORDMARK } = require("./daily-email-template");

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderSubscribeConfirmEmail(input) {
  const confirmUrl = String(input.confirmUrl || ORIGIN + "/");
  const subject = "Confirm your morning promise — His Promise Daily";

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(subject)}</title>
  <style type="text/css">
    html, body { margin:0 !important; padding:0 !important; height:100% !important; width:100% !important; }
    * { -ms-text-size-adjust:100%; -webkit-text-size-adjust:100%; }
    table, td { mso-table-lspace:0pt !important; mso-table-rspace:0pt !important; }
    table { border-spacing:0 !important; border-collapse:collapse !important; }
    img { -ms-interpolation-mode:bicubic; border:0; outline:none; text-decoration:none; }
    a { text-decoration:underline; }
    @media screen and (max-width:620px) {
      .email-shell { width:100% !important; max-width:100% !important; }
      .email-pad { padding-left:24px !important; padding-right:24px !important; }
      .wordmark { width:280px !important; height:auto !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f2ead8;width:100%;" bgcolor="#f2ead8">
  <div role="article" aria-roledescription="email" aria-label="${escapeHtml(subject)}" lang="en" style="background-color:#f2ead8;">
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="width:100%;background-color:#f2ead8;" bgcolor="#f2ead8">
      <tr>
        <td align="center" valign="top" style="padding:24px 12px 32px;">
          <table role="presentation" cellspacing="0" cellpadding="0" border="0" width="600" class="email-shell" style="width:100%;max-width:600px;margin:0 auto;background-color:#fffdf7;border:1px solid #e0d2ac;border-radius:16px;">
            <tr>
              <td align="center" valign="middle" bgcolor="#f7efdb" class="email-pad" style="background-color:#f7efdb;padding:32px 32px 28px;border-bottom:1px solid #e0d2ac;">
                <a href="${escapeHtml(ORIGIN)}" target="_blank" style="text-decoration:none;border:0;">
                  <img src="${WORDMARK}" alt="His Promise Daily" width="360" height="96" class="wordmark" style="display:block;margin:0 auto;border:0;width:360px;height:96px;max-width:100%;font-family:Georgia,'Times New Roman',Times,serif;font-size:28px;line-height:1.2;color:#2b2115;" />
                </a>
              </td>
            </tr>
            <tr>
              <td align="left" valign="top" bgcolor="#fffdf7" class="email-pad" style="background-color:#fffdf7;padding:36px 40px 8px;">
                <h1 style="margin:0 0 16px;padding:0;font-family:Georgia,'Times New Roman',Times,serif;font-size:26px;font-weight:400;line-height:1.3;color:#2b2115;">
                  One more step
                </h1>
                <p style="margin:0 0 8px;padding:0;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#4a3f30;">
                  Someone asked us to send one promise from Scripture to this address each morning. If that was you, confirm below and the first promise arrives tomorrow morning. If it wasn’t you, ignore this message — nothing will be sent.
                </p>
                <div style="height:20px;line-height:20px;font-size:0;">&nbsp;</div>
                <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin:0 auto;">
                  <tr>
                    <td align="center">
                      <a href="${escapeHtml(confirmUrl)}" target="_blank" style="display:inline-block;background-color:#9c7218;border:1px solid #9c7218;border-radius:999px;color:#fffdf7;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:16px;letter-spacing:0.02em;padding:16px 28px;text-align:center;text-decoration:none;">
                        Confirm subscription
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td align="left" valign="top" bgcolor="#fffdf7" class="email-pad" style="background-color:#fffdf7;padding:8px 40px 28px;">
                <p style="margin:16px 0 0;padding:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;color:#6f6152;">
                  If the button doesn’t work, copy this link into your browser:<br>
                  <a href="${escapeHtml(confirmUrl)}" target="_blank" style="color:#9c7218;text-decoration:underline;">${escapeHtml(confirmUrl)}</a>
                </p>
                <p style="margin:12px 0 0;padding:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;color:#6f6152;">
                  Every morning email carries an unsubscribe link that works without signing in.
                </p>
              </td>
            </tr>
            <tr>
              <td align="center" valign="top" bgcolor="#f4ecd7" class="email-pad" style="background-color:#f4ecd7;padding:24px 32px 28px;border-top:1px solid #e0d2ac;">
                <p style="margin:0 0 8px;padding:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;color:#6f6152;">
                  <a href="${escapeHtml(ORIGIN)}" target="_blank" style="color:#9c7218;text-decoration:underline;">hispromisedaily.com</a>
                </p>
                <p style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.55;color:#6f6152;">
                  His Promise Daily · Jannik Luethi
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </div>
</body>
</html>`;

  const plain = [
    "One more step.",
    "",
    "Someone asked us to send one promise from Scripture to this address each morning.",
    "If that was you, confirm your subscription here:",
    confirmUrl,
    "",
    "If it wasn’t you, ignore this message — nothing will be sent.",
    "Every morning email carries an unsubscribe link that works without signing in.",
    "",
    "His Promise Daily · Jannik Luethi",
    "hispromisedaily.com",
  ].join("\n");

  return { subject, html, text: plain };
}

module.exports = { renderSubscribeConfirmEmail };

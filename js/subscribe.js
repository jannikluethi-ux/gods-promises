/**
 * Homepage morning-promise subscription form. Email only, no account.
 * Posts to /api/subscribe; the server stores the address as 'pending' and
 * emails a confirmation link (double opt-in). Nothing is sent to the
 * address until that link is clicked. The form shows the same message for
 * new, pending, and already-subscribed addresses.
 */
(function (global) {
  "use strict";

  function init() {
    var form = document.getElementById("subscribe-form");
    if (!form) return;
    var email = document.getElementById("subscribe-email");
    var status = document.getElementById("subscribe-status");
    var button = document.getElementById("subscribe-submit");
    if (!email || !status || !button) return;

    function say(text, isError) {
      status.textContent = text;
      status.classList.toggle("subscribe-status-error", Boolean(isError));
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var value = String(email.value || "").trim();
      if (!value) {
        say("Please enter your email address.", true);
        email.focus();
        return;
      }
      button.disabled = true;
      say("Subscribing…", false);
      var honeypot = document.getElementById("subscribe-website");
      fetch("/api/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: value,
          website: honeypot ? String(honeypot.value || "") : "",
        }),
      })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (body) {
            return { ok: res.ok, body: body };
          });
        })
        .then(function (result) {
          button.disabled = false;
          if (result.ok && result.body && result.body.ok) {
            form.reset();
            say(
              "Thank you — please check your inbox and click the confirmation link. " +
              "The first promise arrives the morning after you confirm.",
              false
            );
            return;
          }
          if (result.body && result.body.error === "invalid_email") {
            say("That email address does not look complete. Please check it and try again.", true);
            return;
          }
          if (result.body && result.body.error === "rate_limited") {
            say("Too many attempts just now. Please wait a while and try again.", true);
            return;
          }
          say("Subscriptions are unavailable right now. Please try again later.", true);
        })
        .catch(function () {
          button.disabled = false;
          say("Something went wrong. Please check your connection and try again.", true);
        });
    });
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }

  global.GodsPromisesSubscribe = { init: init };
})(typeof window !== "undefined" ? window : globalThis);

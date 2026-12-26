# Independent shipped-data and behavior regression

## Baseline refresh — 2026-12-26 (app.js re-pin: journey opens at its starting point)

Deliberate re-pin of one script hash for an owner-reported navigation fix
(2026-12-26: tapping a journey at the bottom of the homepage appeared to do
nothing, because the trail renders below the card grid, off-screen). The only
pinned file that changes is `app.js`, and only inside the journeys section:
a new `scrollToJourneyStart` (the open trail's head is scrolled into view,
smooth unless prefers-reduced-motion, mirroring `revealScripture`), the card
click handler scrolling only when a journey opens or switches (never on
close), a new `applyJourneyDeepLink` honouring the feeling pages'
`/?journey=<id>#journeys` links once the catalog lands, and `renderJourneys`
now calling `renderJourneyTrail` unconditionally so closing a journey
actually clears the trail (previously the stale trail stayed on screen —
verified against the pre-change bytes in a VM harness). Every other
behaviour hook is unchanged — `data-journey-open`, `data-theme`,
`aria-expanded`, `aria-controls="journey-trail"`, the close/reset/step
handlers, and the localStorage progress model in `js/journeys.js`
(untouched) — and `tests/journeys.test.js` now boots the real `app.js` to
assert the open/deep-link/scroll behaviour. The change's other files
(`js/journeys.css` scroll-margin, `index.html` cache tokens, `sw.js` cache
version, `scripts/build_site.py` feeling-page deep links) are not pinned
here. Catalog data, metadata and the baseline commit are unchanged: still
`f15552465ecf4ab20f7d514a7c9a0dc4ee33886a:promises-data.js`, SHA-256
`45f2a0f7a4ac6d476bc5fd70896be1c718fe2b91bc80d3940bcebc14c2b8158e`, 1,197
entries. New `app.js` SHA-256:
`bcb3a806181dd03331b7f100110dc2c7076d69dc04b8517d3943508c874a94a4`.

## Baseline refresh — 2026-12-26 (app.js re-pin: "Dawn, made visible" homepage)

Deliberate re-pin of one script hash for an owner-approved homepage redesign
(design direction A, "Dawn, made visible", chosen 2026-12-26; the pre-redesign
main is kept on branch `fallback/pre-dawn-visible-2026-12-26`). The only pinned
file that changes is `app.js`, and only inside `renderJourneys` /
`refreshJourneyProgressUi`: the journey chips become grouped journey cards
(feelings under "When you feel…", themed sets under "Themed journeys", each card
adding a step-count/first-reference meta line). Every behaviour hook is
unchanged — `data-journey-open`, `data-theme`, `aria-expanded`,
`aria-controls="journey-trail"`, the open/close/reset/step handlers, and the
localStorage progress model in `js/journeys.js` (untouched) — and
`tests/journeys.test.js` plus the behavior regression pass against the new
bytes. The redesign's other files (`styles.css`, `js/journeys.css`,
`index.html`, the static pages' stylesheet cache tokens, `sw.js`) are not
pinned here. Catalog data, metadata and the baseline commit are unchanged:
still `f15552465ecf4ab20f7d514a7c9a0dc4ee33886a:promises-data.js`, SHA-256
`45f2a0f7a4ac6d476bc5fd70896be1c718fe2b91bc80d3940bcebc14c2b8158e`, 1,197
entries. New `app.js` SHA-256:
`a145e10eaabe9f43443b7a5464fcf4f77cfc4a22a28342423ca14eca04430a74`.

## Baseline refresh — 2026-12-25 (catalog 1,192 → 1,197)

Deliberate baseline refresh for an owner-approved catalog change (the workflow this
file prescribes below). Owner decision 2026-12-25 promoted five discovery supplements
into the catalog (1 Timothy 6:9–10, Luke 12:15, Proverbs 23:4–5, Ecclesiastes 5:10,
Matthew 6:19–21) so the jealous feeling study ranks enough catalog promises, and
added discovery links for already-catalogued passages so the sad, confused, happy,
grateful and guilty studies do the same. Before refreshing, the new payload was
verified against the old baseline `b051250a6e27e944bb00792a0e997ddfbae1e81c`: all
1,192 pre-existing entries are byte-identical after JSON decoding and in their
original relative order; the only differences are the 5 added entries and the
coverageNotes totals (Proverbs 49, Ecclesiastes 5, Matthew 52, Luke 51,
1 Timothy 7, total 1,197; books covered unchanged at 64). New baseline:
`f15552465ecf4ab20f7d514a7c9a0dc4ee33886a:promises-data.js`,
SHA-256 `45f2a0f7a4ac6d476bc5fd70896be1c718fe2b91bc80d3940bcebc14c2b8158e`,
1,197 entries. The historical text below describes the original a0e3974 baseline
and the SEO-branch result at that time.

## Baseline refresh — 2026-12-25 (catalog 1,188 → 1,192)

Deliberate baseline refresh for an owner-approved catalog change (the workflow this
file prescribes below). Owner decision 2026-12-25 added Judges 6:16, Judges 7:9,
Judges 13:5 and Ruth 2:12. Before refreshing, the new payload was verified against
the old baseline `a0e3974474c07d121e7785d157dd331065d29d88`: all 1,188 pre-existing
entries are byte-identical after JSON decoding and in their original relative order;
the only differences are the 4 added entries and the coverageNotes totals
(Judges 3, Ruth 1, total 1,192; books covered 62 → 64). New baseline:
`b051250a6e27e944bb00792a0e997ddfbae1e81c:promises-data.js`,
SHA-256 `d283205aeb2d6200be42b7d2e8b8e766c7a47f9a9756bd69b108252b18ea2a9f`,
1,192 entries. The historical text below describes the original a0e3974 baseline
and the SEO-branch result at that time.

Historical baseline: `a0e3974474c07d121e7785d157dd331065d29d88:promises-data.js`.
The actual shipped file is at repository root, not `js/promises-data.js`.
Its SHA-256 is `bbfe7bb925ad3404e6ae06d4642e575d1a5a9598686eaedd82b24299aaf1781b`.

`test_shipped_regression.py` independently decodes the historical JS assignment as JSON,
without executing it and without obtaining expected data from `build_site.load_records`,
the WEB index, or any other builder transform. Actual output generation may call the builder;
expected data does not. Historical bytes are read with `git show` and verified against the
pinned hash in `fixtures/shipped-baseline.json`. In a shallow CI checkout, the unchanged
root shipped file is accepted only when its bytes match that same pinned historical hash;
otherwise the test fails and asks for the pinned commit rather than trusting regenerated data.
A separate test exercises acceptance/rejection of this shallow-checkout fallback.

## Result on the SEO branch

- Old shipped interactive entries: 1,188. New emitted interactive entries: 1,188.
- Added, removed or reordered IDs: 0.
- Changed references: 0. Changed WEB text strings: 0, byte-equivalent after JSON decoding.
- Changed themes, feelings or search-term arrays (including array order): 0.
- All 12 entry fields equal for every record: `id`, `reference`, `book`, `chapter`,
  `verseStart`, `verseEnd`, `promise`, `text`, `context`, `themes`, `searchTerms`, `feelings`.
- All 8 top-level metadata fields equal, including translation identity/note, vocabulary,
  schema version and coverage counts. Emitted JSON download also equals the old JS payload.
- All 1,188 static verse pages independently match the old shipped WEB text and reference.
  Their explanation text matches the current raw `data/explanations.json` directly, so the
  coordinated explanation-review branch can supply its latest approved wording.
- Auth, search, translation, and privacy scripts that this branch does not edit stay byte-identical to the historical baseline. `app.js`, `js/auth.js`, and `js/me-page.js` were re-pinned after the morning-email toggle, the shared Zurich verse picker, and removal of `js/host-notice.js`. `js/bible-versions.js` and `js/me-page.js` were re-pinned again when the version selector stopped offering the legacy id and the account page stopped selecting a value that is not in the list. `js/bible-versions.js` was re-pinned once more when Young's Literal Translation stopped being offered, and again when scripture loading moved behind `js/scripture-text.js`. `js/bible-versions.js` and `js/auth.js` were re-pinned when version preference started reading the translation registry. `app.js` and `js/bible-versions.js` were re-pinned again when KJV became the default version for readers with no saved preference and the always-visible homepage version selector was folded back into the filters panel. `app.js` was re-pinned once more when the homepage stopped loading the catalog synchronously: it now boots from the /api/daily payload and swaps the full catalog in when promises-data.js arrives (tests/lazy-boot.test.js and tests/daily-api.test.js cover the new boot). `app.js` was re-pinned again when the homepage gained the promise journeys section: it now renders the journey trails derived in js/journeys.js and wires their local progress (tests/journeys.test.js covers the derivation and progress model). The fixture hashes are the current bytes of those files.
  Every emitted app/JS script and existing stylesheet is also byte-identical to the current
  release source. `ui-shared.js` deliberately is not pinned to the old commit, since the
  explanation-review branch may intentionally update its explanation cache-version constant;
  it must still copy byte-for-byte from that reviewed current release source to `dist`.

No interactive Scripture/data semantic differences are intended or observed. The emitted
JS's autogenerated comment/serialization is not a Scripture change. New static HTML,
metadata, directories, canonical/sitemap/robots output and migration stubs are intentional
additions; static explanations intentionally come from current reviewed data at every build.
Other translations remain the existing on-demand client feature, not prerendered replacements.

## Non-browser functional coverage

`behavior-regression.test.js` executes both source and emitted scripts in isolated Node VM
contexts using memory-only fake profiles/storage, real Web Crypto and stubbed fetch.
No actual account, browser, external API or real credential is involved.

- Auth: validation, email verification, sign-in, session restore, no browser password storage, duplicate/wrong/missing-user, favorites per account
  errors, normalized email, session persistence/reload, signout, auth observers/unsubscribe,
  favorites toggle/persistence and per-profile isolation.
- Search: 15 queries covering empty, themes, feelings, statements, reference, book and no-match,
  plus clarification. The full ordered matching IDs, ranking scores, relevance tiers/labels,
  and plans are identical before/after, using all 1,188 records as candidates.
- Translations: WEB plus ASV, Darby, and Douay-Rheims. Exact offline WEB, on-demand
  requests for those three, coalesced requests, memory/session cache, selection, persistence,
  listeners, and API-failure WEB fallback. API text is synthetic. A saved or requested
  `ylt` id shows the catalog WEB text, is not requested, and carries the notice
  `YLT unavailable, showing WEB.` A selected ASV, Darby, or Douay-Rheims passage is
  not replaced with WEB text when the request fails or the returned translation does
  not match. Douay-Rheims Psalms are withheld because their numbers differ.
  `tests/kjv-removal.test.js` checks the removed version is not offered or requested.
  `tests/ylt-unavailable.test.js` checks the YLT fallback.
  `tests/translation-integrity.test.js` checks the failure and numbering guards.
- Analytics: executes the actual queued `beforeSend` callback on allowed production hosts;
  every tested verse/browse path is dropped even with sensitive-looking synthetic query/hash
  values; allowed root strips those values. Preview/old-demo/localhost load no analytics script.

## Reproduce

```sh
python3 -m unittest discover -s tests -p 'test_*.py' -v
node tests/analytics.test.js
node tests/safe-next.test.js
node tests/behavior-regression.test.js
git diff --check
```

The Python discovery run includes the behavioral Node test, so existing CI workflows already
run it without workflow edits. Run the builder first if invoking the standalone Node test
without first running Python discovery: `python3 scripts/build_site.py --target production`.

Independent historical identity check:

```sh
git show a0e3974474c07d121e7785d157dd331065d29d88:promises-data.js | sha256sum
```

This pinned migration regression intentionally fails for future catalog changes. Such changes
need explicit review and a deliberate baseline refresh; do not weaken it to compare the builder
against itself. Explanation-only reviews do not require a baseline refresh.

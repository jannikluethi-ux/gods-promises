/* Promise journeys: derivation from the discovery studies (deterministic,
   5-7 ranked steps per journey), localStorage progress persistence, and
   the homepage behaviour in app.js — a journey opens at its starting
   point: card clicks and ?journey= deep links (the feeling pages' "Walk
   it as a journey" links) open the trail and scroll it into view, while
   closing never scrolls. The scroll itself is asserted through the fake
   element's recorded scrollIntoView calls; real viewport geometry is
   beyond this harness. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const plain = (value) => JSON.parse(JSON.stringify(value));

function memoryStorage(map = new Map()) {
  return {
    getItem: (key) => (map.has(String(key)) ? map.get(String(key)) : null),
    setItem: (key, value) => map.set(String(key), String(value)),
    removeItem: (key) => map.delete(String(key)),
    clear: () => map.clear(),
    key: (index) => Array.from(map.keys())[index] ?? null,
    get length() { return map.size; },
    map,
  };
}

function runtime(overrides = {}) {
  return vm.createContext({
    console,
    URL,
    setTimeout,
    clearTimeout,
    localStorage: memoryStorage(),
    ...overrides,
  });
}

function load(context, relative) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, relative), 'utf8'), context, { filename: relative });
}

function catalog() {
  const text = fs.readFileSync(path.join(ROOT, 'promises-data.js'), 'utf8');
  const match = text.match(/window\.GODS_PROMISES_DATA\s*=\s*([\s\S]*);\s*$/);
  assert.ok(match, 'Expected literal shipped catalog assignment');
  return JSON.parse(match[1]).promises;
}

const context = runtime();
load(context, 'js/discovery-data.js');
load(context, 'js/discovery.js');
load(context, 'js/filter-studies.js');
load(context, 'js/journeys.js');

const Journeys = context.GodsPromisesJourneys;
const Discovery = context.GodsPromisesDiscovery;
const Studies = context.GodsPromisesFilterStudies;
assert.ok(Journeys, 'journeys module loads');

const promises = catalog();
const journeys = Journeys.buildJourneys(promises);
assert.ok(journeys.length > 0, 'journeys are derived');

/* Every journey has 5-7 unique steps, each a real catalog or supplement row. */
const catalogIds = new Set(promises.map((p) => p.id));
for (const journey of journeys) {
  assert.ok(
    journey.steps.length >= Journeys.MIN_STEPS && journey.steps.length <= Journeys.MAX_STEPS,
    journey.id + ' has 5-7 steps, got ' + journey.steps.length
  );
  const ids = journey.steps.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, journey.id + ' steps are unique');
  for (const step of journey.steps) {
    assert.ok(step.reference && step.text, journey.id + ' step ' + step.id + ' carries reference and text');
    if (step.promise) assert.ok(catalogIds.has(step.promise.id), 'step promise is a catalog entry');
  }
}

/* One journey per feeling study that ranks enough passages, plus flagships.
   A feeling whose study ranks fewer than MIN_STEPS rows is left out rather
   than padded. (Before the 2026-12-25 catalog refinement this pinned sad,
   guilty, happy, grateful and confused as journey-less; their studies now
   rank enough real passages, so the rule is asserted from the engine
   itself instead of a frozen list.) */
const feelingJourneys = journeys.filter((j) => j.kind === 'feeling');
assert.ok(feelingJourneys.length >= 11, 'most feelings become journeys, got ' + feelingJourneys.length);
for (const feeling of Object.keys(Studies.FEELINGS)) {
  const study = Studies.forFilters(feeling, '');
  const result = Discovery.studyResult(study, promises);
  const ranked = result.direct.length + result.related.length;
  const journey = Journeys.journeyById(journeys, 'feeling-' + feeling);
  if (ranked < Journeys.MIN_STEPS) {
    assert.equal(journey, null, 'thin feeling is not padded into a journey: ' + feeling);
  } else {
    assert.ok(journey, 'feeling with enough ranked passages has a journey: ' + feeling);
  }
}
for (const theme of Journeys.FLAGSHIP_THEMES) {
  const journey = Journeys.journeyById(journeys, 'theme-' + theme);
  assert.ok(journey, 'flagship theme journey exists: ' + theme);
  assert.equal(journey.topic, theme, 'theme journey walks in its own topic colour');
}

/* Step order is exactly the discovery engine's ranking for the study. */
const anxious = Journeys.journeyById(journeys, 'feeling-anxious');
assert.ok(anxious, 'anxious journey exists');
assert.equal(anxious.title, 'When you feel anxious');
const anxiousStudy = Studies.forFilters('anxious', '');
const ranked = Discovery.studyResult(anxiousStudy, promises);
const expectedIds = [];
for (const row of [...ranked.direct, ...ranked.related]) {
  if (!expectedIds.includes(row.id)) expectedIds.push(row.id);
}
assert.deepEqual(
  plain(anxious.steps.map((s) => s.id)),
  expectedIds.slice(0, Journeys.MAX_STEPS),
  'journey steps follow the study ranking'
);

/* Theme journey titles name their step count. */
const hope = Journeys.journeyById(journeys, 'theme-hope');
const words = { 5: 'Five', 6: 'Six', 7: 'Seven' };
assert.equal(hope.title, words[hope.steps.length] + ' promises of hope');

/* Deterministic: rebuilding from the same catalog yields the same trails. */
const rebuilt = Journeys.buildJourneys(promises);
assert.deepEqual(
  plain(rebuilt.map((j) => [j.id, j.title, j.topic, j.steps.map((s) => s.id)])),
  plain(journeys.map((j) => [j.id, j.title, j.topic, j.steps.map((s) => s.id)])),
  'derivation is deterministic'
);

/* Every journey topic is a data-theme token that carries a colour in styles.css. */
const styles = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const coloured = new Set([...styles.matchAll(/\[data-theme="([a-z-]+)"\][^{]*\{ --topic:/g)].map((m) => m[1]));
assert.ok(coloured.size >= 40, 'styles.css defines the topic colours');
for (const journey of journeys) {
  assert.ok(coloured.has(journey.topic), journey.id + ' topic ' + journey.topic + ' has a styles.css colour');
}

/* Progress: toggle, summary, persistence round-trip, reset, corrupt data. */
const storage = memoryStorage();
let progress = Journeys.loadProgress(storage);
assert.deepEqual(plain(progress), {}, 'no stored progress yet');
assert.deepEqual(plain(Journeys.progressSummary(hope, progress)), {
  walked: 0,
  total: hope.steps.length,
  label: '0 of ' + hope.steps.length + ' walked',
  complete: false,
});

const firstStep = hope.steps[0].id;
progress = Journeys.toggleWalked(progress, hope.id, firstStep);
assert.equal(Journeys.isWalked(progress, hope.id, firstStep), true);
assert.equal(Journeys.progressSummary(hope, progress).label, '1 of ' + hope.steps.length + ' walked');
assert.equal(Journeys.saveProgress(progress, storage), true);
assert.deepEqual([...storage.map.keys()], [Journeys.STORAGE_KEY], 'progress lives under the one journeys key');

const restored = Journeys.loadProgress(storage);
assert.deepEqual(plain(restored), plain(progress), 'progress survives a save/load round-trip');

progress = Journeys.toggleWalked(restored, hope.id, firstStep);
assert.equal(Journeys.isWalked(progress, hope.id, firstStep), false, 'toggling again unmarks the step');

for (const step of hope.steps) progress = Journeys.toggleWalked(progress, hope.id, step.id);
assert.equal(Journeys.progressSummary(hope, progress).complete, true, 'all steps walked completes the trail');
progress = Journeys.resetJourney(progress, hope.id);
assert.equal(Journeys.progressSummary(hope, progress).walked, 0, 'start again clears the journey');
assert.equal(progress[hope.id], undefined, 'reset removes the journey entry');

storage.setItem(Journeys.STORAGE_KEY, '{not json');
assert.deepEqual(plain(Journeys.loadProgress(storage)), {}, 'corrupt stored progress reads as empty');
storage.setItem(Journeys.STORAGE_KEY, JSON.stringify({ 'theme-hope': { walked: 'nope' }, 'x': { walked: [1, 'ok'] } }));
assert.deepEqual(plain(Journeys.loadProgress(storage)), { x: { walked: ['ok'] } }, 'malformed entries are dropped, ids kept as strings');

console.log('journeys.test.js: all assertions passed (' + journeys.length + ' journeys derived)');

/* —— Homepage behaviour: opening a journey lands on its starting point.
   Boots the real app.js in a VM with a fake DOM (the lazy-boot harness
   pattern), with js/journeys.js loaded and the journeys elements present.
   The catalog arrives through the same lazy script swap as production. —— */

function appEl(id) {
  const listeners = {};
  return {
    id: id,
    tagName: id === 'search' ? 'INPUT' : 'DIV',
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    hidden: false,
    value: '',
    options: [],
    dataset: {},
    innerHTML: '',
    textContent: '',
    attributes: {},
    style: {},
    offsetWidth: 1,
    isConnected: true,
    scrollCalls: [],
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    fire(type, event) { (listeners[type] || []).forEach((fn) => fn(event)); },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; },
    removeAttribute(name) { delete this.attributes[name]; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    focus() {},
    blur() {},
    click() {},
    appendChild() {},
    scrollIntoView(options) { this.scrollCalls.push(options); },
  };
}

function bootApp({ search = '', reducedMotion = false } = {}) {
  const ids = [
    'results', 'search', 'search-form', 'search-submit', 'testament-options', 'book-filter',
    'theme-filter', 'feeling-filter', 'version-filter', 'version-meta-label', 'result-count',
    'results-meta', 'filters-toggle', 'filters-panel', 'filters-badge', 'smart-guide',
    'browse-modes', 'journeys', 'journeys-list', 'journey-trail',
  ];
  const elements = {};
  ids.forEach((id) => { elements[id] = appEl(id); });
  const createdScripts = [];
  const storage = memoryStorage();
  const document = {
    hidden: false,
    activeElement: null,
    body: appEl('body'),
    documentElement: appEl('html'),
    addEventListener() {},
    getElementById(id) { return elements[id] || null; },
    createElement(tag) {
      const script = { tagName: String(tag).toUpperCase(), src: '', onload: null, onerror: null, setAttribute() {} };
      createdScripts.push(script);
      return script;
    },
  };
  const sandbox = {
    console,
    URL,
    URLSearchParams,
    TextEncoder,
    setTimeout,
    clearTimeout,
    setInterval() { return 0; },
    clearInterval() {},
    requestAnimationFrame(fn) { fn(); return 0; },
    matchMedia(query) { return { matches: reducedMotion && query.includes('prefers-reduced-motion') }; },
    fetch: () => Promise.resolve({ ok: false }),
    document,
    navigator: { userAgent: 'test' },
    location: { search, hash: '', pathname: '/', href: 'https://example.test/' + search },
    localStorage: storage,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  for (const file of ['js/daily-verse.js', 'js/smart-search.js', 'js/relevance.js',
                      'js/discovery-data.js', 'js/discovery.js', 'js/filter-studies.js',
                      'js/journeys.js']) {
    load(context, file);
  }
  load(context, 'app.js');
  return { elements, context, createdScripts, storage };
}

async function settleApp() {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
}

async function bootAppWithCatalog(options) {
  const booted = bootApp(options);
  await settleApp();
  load(booted.context, 'promises-data.js');
  assert.equal(booted.createdScripts.length, 1, 'catalog requested once');
  booted.createdScripts[0].onload();
  await settleApp();
  return booted;
}

function cardClick(journeyId) {
  return {
    type: 'click',
    target: {
      closest(selector) {
        return selector === '[data-journey-open]' ? { dataset: { journeyOpen: journeyId } } : null;
      },
    },
  };
}

(async () => {
  /* Deep link: the feeling-anxious journey opens at its first step and
     the trail head is scrolled into view, smoothly by default. */
  {
    const { elements, storage } = await bootAppWithCatalog({ search: '?journey=feeling-anxious' });
    const trail = elements['journey-trail'];
    assert.equal(elements.journeys.hidden, false, 'deep link: journeys section shown');
    assert.ok(trail.innerHTML.includes('When you feel anxious'), 'deep link: anxious trail rendered');
    assert.ok(trail.innerHTML.includes(anxious.steps[0].reference), 'deep link: trail starts at step 1');
    assert.deepEqual(plain(trail.scrollCalls), [{ behavior: 'smooth', block: 'start' }],
      'deep link: trail scrolled into view once, at its start');
    assert.equal(storage.map.size, 0, 'deep link: opening a journey writes no progress');
    console.log('journeys.test.js: ?journey= deep link opens the journey at its start and scrolls to it');
  }

  /* Deep link with reduced motion: same open, instant scroll. */
  {
    const { elements } = await bootAppWithCatalog({ search: '?journey=theme-hope', reducedMotion: true });
    const trail = elements['journey-trail'];
    assert.ok(trail.innerHTML.includes('promises of hope'), 'reduced motion: theme journey opens');
    assert.deepEqual(plain(trail.scrollCalls), [{ behavior: 'auto', block: 'start' }],
      'reduced motion: scroll is instant, not smooth');
    console.log('journeys.test.js: deep link respects prefers-reduced-motion');
  }

  /* Unknown or absent journey param: nothing opens, nothing scrolls. */
  for (const search of ['?journey=feeling-nope', '?journey=', '']) {
    const { elements } = await bootAppWithCatalog({ search });
    assert.equal(elements['journey-trail'].innerHTML, '', 'no trail for search ' + JSON.stringify(search));
    assert.deepEqual(plain(elements['journey-trail'].scrollCalls), [], 'no scroll for search ' + JSON.stringify(search));
  }
  console.log('journeys.test.js: unknown/absent ?journey= leaves the list untouched');

  /* Card clicks: opening scrolls to the trail head; switching journeys
     scrolls again; closing — by the card toggle or "All journeys" —
     clears the trail and never scrolls. */
  {
    const { elements } = await bootAppWithCatalog({ search: '' });
    const trail = elements['journey-trail'];
    assert.deepEqual(plain(trail.scrollCalls), [], 'plain visit: no scroll');

    elements.journeys.fire('click', cardClick('feeling-anxious'));
    await settleApp();
    assert.ok(trail.innerHTML.includes('When you feel anxious'), 'click: anxious trail rendered');
    assert.deepEqual(plain(trail.scrollCalls), [{ behavior: 'smooth', block: 'start' }], 'click: opening scrolls to the start');

    elements.journeys.fire('click', cardClick('theme-hope'));
    await settleApp();
    assert.ok(trail.innerHTML.includes('promises of hope'), 'click: switching renders the new trail');
    assert.equal(trail.scrollCalls.length, 2, 'click: switching scrolls to the new start');

    elements.journeys.fire('click', cardClick('theme-hope'));
    await settleApp();
    assert.equal(trail.innerHTML, '', 'click: toggling the open card closed clears the trail');
    assert.equal(trail.scrollCalls.length, 2, 'click: closing does not scroll');

    elements.journeys.fire('click', cardClick('feeling-anxious'));
    await settleApp();
    assert.equal(trail.scrollCalls.length, 3, 'click: reopening scrolls again');
    elements.journeys.fire('click', {
      type: 'click',
      target: { closest: (selector) => (selector === '[data-journey-close]' ? {} : null) },
    });
    await settleApp();
    assert.equal(trail.innerHTML, '', 'back: "All journeys" clears the trail');
    assert.equal(trail.scrollCalls.length, 3, 'back: closing does not scroll');
    console.log('journeys.test.js: card clicks scroll on open/switch only; closing clears without scrolling');
  }

  console.log('journeys.test.js: homepage open/deep-link behaviour passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

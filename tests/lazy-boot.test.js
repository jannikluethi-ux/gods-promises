/* Lazy catalog boot: the homepage renders today's verse from the /api/daily
   payload before promises-data.js (1.6 MB) arrives, then swaps the full
   catalog in with no visible seam. Boots app.js in a VM with a fake DOM,
   following the filter-presentation.test.js harness pattern. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const daily = require('../js/daily-verse');
const { dailyEntries } = require('../api/_lib/daily-core');

const ROOT = path.resolve(__dirname, '..');
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'promises.json'), 'utf8')).promises;
const todayKey = daily.zurichDateKey(new Date());
const todayPick = daily.promiseFor(catalog, todayKey);

function makeEl(id) {
  const listeners = {};
  return {
    id: id,
    tagName: id === 'search' ? 'INPUT' : 'DIV',
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; },
    },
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
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener() {},
    dispatchEvent(ev) {
      (listeners[ev.type] || []).forEach((fn) => fn(Object.assign({
        target: this,
        currentTarget: this,
        preventDefault() {},
      }, ev)));
    },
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
  };
}

function boot(fetchImpl) {
  const ids = [
    'results', 'search', 'search-form', 'search-submit', 'testament-options', 'book-filter',
    'theme-filter', 'feeling-filter', 'version-filter', 'version-meta-label', 'result-count',
    'results-meta', 'filters-toggle', 'filters-panel', 'filters-badge', 'smart-guide', 'browse-modes',
  ];
  const elements = {};
  ids.forEach((id) => { elements[id] = makeEl(id); });
  const createdScripts = [];
  const document = {
    hidden: false,
    activeElement: null,
    body: makeEl('body'),
    documentElement: makeEl('html'),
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
    TextEncoder,
    setTimeout,
    clearTimeout,
    setInterval() { return 0; },
    clearInterval() {},
    requestAnimationFrame(fn) { fn(); return 0; },
    matchMedia() { return { matches: false }; },
    fetch: fetchImpl,
    document,
    navigator: { userAgent: 'test' },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  // Everything index.html loads before app.js — except promises-data.js.
  for (const file of ['js/daily-verse.js', 'js/smart-search.js', 'js/relevance.js',
                      'js/discovery-data.js', 'js/discovery.js', 'js/filter-studies.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), context, { filename: 'app.js' });
  return { elements, context, createdScripts };
}

function settle() {
  return new Promise((resolve) => setImmediate(resolve));
}
async function settleAll() {
  await settle();
  await settle();
  await settle();
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function payloadResponse() {
  const entries = dailyEntries(catalog, todayKey, 61);
  return Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ today: todayKey, date: todayKey, entries }),
  });
}

(async () => {
  // — Scenario A: payload first, catalog second — the normal cold visit.
  {
    const { elements, context, createdScripts } = boot((url) => {
      assert.match(String(url), /^\/api\/daily\?days=61$/);
      return payloadResponse();
    });
    await settleAll();
    const results = elements.results;
    // Today's card rendered from the payload alone — no catalog in the VM.
    assert.equal(context.GODS_PROMISES_DATA, undefined, 'catalog not loaded yet');
    assert.match(results.innerHTML, new RegExp('data-daily-date="' + todayKey + '"'), 'daily card carries today’s date');
    assert.ok(results.innerHTML.includes('data-id="' + todayPick.id + '"'), 'payload pick is the catalog pick: ' + todayPick.id);
    assert.ok(results.innerHTML.includes(todayPick.reference), 'payload card shows the reference');
    // The catalog was requested as a background script, with the same URL
    // (and service-worker cache entry) as the old synchronous tag.
    assert.equal(createdScripts.length, 1);
    assert.equal(createdScripts[0].src, 'promises-data.js?v=brand-13');
    // Searching before the catalog lands shows the loading state, not a
    // false "no promises found".
    elements.search.value = 'anxious';
    elements.search.dispatchEvent({ type: 'input' });
    await sleep(150);
    assert.match(results.innerHTML, /Loading the promises/, 'pre-catalog search waits gracefully');
    assert.doesNotMatch(results.innerHTML, /No promises found/);
    // The catalog arrives: filters populate and the pending view re-renders.
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'promises-data.js'), 'utf8'), context, { filename: 'promises-data.js' });
    createdScripts[0].onload();
    await settleAll();
    assert.ok(elements['feeling-filter'].innerHTML.includes('anxious'), 'feeling filter populated from the catalog');
    assert.ok(elements['book-filter'].innerHTML.includes('Genesis'), 'book filter populated from the catalog');
    assert.match(results.innerHTML, /data-discovery="1"|card/, 'pending search renders after catalog arrival');
    // Back on the landing, today's card is the same entry the payload
    // showed — the swap is invisible.
    elements.search.value = '';
    elements.search.dispatchEvent({ type: 'input' });
    await sleep(150);
    assert.match(results.innerHTML, new RegExp('data-daily-date="' + todayKey + '"'));
    assert.ok(results.innerHTML.includes('data-id="' + todayPick.id + '"'), 'same daily entry after the swap');
    console.log('lazy-boot A: payload-first boot renders today, catalog swap is seamless');
  }

  // — Scenario B: payload fails AND the catalog fails — the old error state.
  {
    const { elements, createdScripts } = boot(() => Promise.resolve({ ok: false }));
    await settleAll();
    assert.match(elements.results.innerHTML, /Loading today’s verse/, 'still waiting, not erroring early');
    createdScripts[0].onerror();
    await settleAll();
    assert.match(elements.results.innerHTML, /Data missing/, 'both loads failed -> data-missing state');
    console.log('lazy-boot B: total load failure keeps the data-missing state');
  }

  // — Scenario C: payload fails, catalog arrives — offline-style fallback.
  {
    const { elements, context, createdScripts } = boot(() => Promise.reject(new Error('offline')));
    await settleAll();
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'promises-data.js'), 'utf8'), context, { filename: 'promises-data.js' });
    createdScripts[0].onload();
    await settleAll();
    assert.match(elements.results.innerHTML, new RegExp('data-daily-date="' + todayKey + '"'));
    assert.ok(elements.results.innerHTML.includes('data-id="' + todayPick.id + '"'), 'catalog alone picks the same verse');
    console.log('lazy-boot C: catalog-only boot (payload unreachable) renders today');
  }

  console.log('lazy-boot: all scenarios pass');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

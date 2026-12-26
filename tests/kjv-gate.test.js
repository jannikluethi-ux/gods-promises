/* KJV is offered again, but only through the server gate.
 * Selector lists it; text comes solely from /api/kjv (never bible-api.com,
 * never bundled, never session-cached). A denied gate shows the WEB text
 * with the region note and keeps the saved kjv preference. No live network.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const STORAGE_KEY = 'gods-promises-version';
const UNAVAILABLE = 'KJV is not available in your region.';
const GATE_TEXT = 'Synthetic gate text for this passage.';
const plain = value => JSON.parse(JSON.stringify(value));

function memoryStorage(map = new Map()) {
  return {
    getItem: key => map.has(String(key)) ? map.get(String(key)) : null,
    setItem: (key, value) => map.set(String(key), String(value)),
    removeItem: key => map.delete(String(key)),
    key: index => Array.from(map.keys())[index] ?? null,
    get length() { return map.size; },
  };
}
function decodeHtml(value) {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
}
function classNamesOf(node) {
  return String(node.className || '').split(/\s+/).filter(Boolean);
}
function matches(node, selector) {
  if (!node || node.nodeType === 'text') return false;
  if (selector === '.card[data-id]') return classNamesOf(node).includes('card') && node.getAttribute('data-id');
  if (selector.startsWith('.') && selector.indexOf('[') === -1) return classNamesOf(node).includes(selector.slice(1));
  if (selector.startsWith('[') && selector.endsWith(']')) return node.getAttribute(selector.slice(1, -1)) != null;
  return false;
}
function rich(tag) {
  const node = {
    tagName: String(tag || 'div').toUpperCase(),
    children: [],
    parentNode: null,
    attrs: {},
    hidden: false,
    isConnected: true,
    value: '',
    _text: '',
    style: {},
  };
  let classNames = [];
  node.classList = {
    add(...xs) { xs.forEach(name => { if (name && !classNames.includes(name)) classNames.push(name); }); },
    remove(...xs) { classNames = classNames.filter(name => !xs.includes(name)); },
    contains: name => classNames.includes(name),
    toggle() {},
  };
  Object.defineProperty(node, 'className', {
    get() { return classNames.join(' '); },
    set(value) { classNames = String(value || '').split(/\s+/).filter(Boolean); },
  });
  Object.defineProperty(node, 'textContent', {
    get() {
      if (node.children.length) return node.children.map(child => child.textContent || '').join('');
      return node._text;
    },
    set(value) {
      node._text = String(value == null ? '' : value);
      node.children = [];
    },
  });
  node.setAttribute = (key, value) => { node.attrs[key] = String(value); };
  node.getAttribute = key => Object.prototype.hasOwnProperty.call(node.attrs, key) ? node.attrs[key] : null;
  node.removeAttribute = key => { delete node.attrs[key]; };
  node.appendChild = child => {
    child.parentNode = node;
    child.isConnected = node.isConnected !== false;
    node.children.push(child);
    return child;
  };
  node.insertAdjacentElement = (where, child) => {
    const parent = node.parentNode;
    if (!parent) return child;
    child.parentNode = parent;
    child.isConnected = parent.isConnected !== false;
    const index = parent.children.indexOf(node);
    parent.children.splice(where === 'afterend' ? index + 1 : index, 0, child);
    return child;
  };
  node.querySelectorAll = selector => {
    const found = [];
    const walk = current => {
      for (const child of current.children) {
        if (matches(child, selector)) found.push(child);
        walk(child);
      }
    };
    walk(node);
    return found;
  };
  node.querySelector = selector => node.querySelectorAll(selector)[0] || null;
  node.closest = selector => {
    let current = node;
    while (current) {
      if (matches(current, selector)) return current;
      current = current.parentNode;
    }
    return null;
  };
  node._on = {};
  node.addEventListener = (type, fn) => { (node._on[type] = node._on[type] || []).push(fn); };
  node.dispatchEvent = event => {
    const listeners = node._on[event.type] || [];
    for (const fn of listeners) {
      fn(Object.assign({ target: node, currentTarget: node, preventDefault() {} }, event));
    }
  };
  return node;
}
function disconnect(node) {
  node.isConnected = false;
  for (const child of node.children || []) disconnect(child);
}
function resultsHost() {
  const host = rich('section');
  host.id = 'results';
  let html = '';
  Object.defineProperty(host, 'innerHTML', {
    get() { return html; },
    set(value) {
      for (const child of host.children) disconnect(child);
      host.children = [];
      html = String(value);
      const re = /data-id="([^"]+)"[\s\S]*?<blockquote class="card-text">([\s\S]*?)<\/blockquote>/g;
      let match;
      while ((match = re.exec(html))) {
        const card = rich('div');
        card.className = 'card';
        card.setAttribute('data-id', decodeHtml(match[1]));
        const block = rich('blockquote');
        block.className = 'card-text';
        block.textContent = decodeHtml(match[2]);
        const why = rich('p');
        why.className = 'discovery-why';
        why.textContent = 'why ' + match[1];
        card.appendChild(block);
        card.appendChild(why);
        host.appendChild(card);
      }
    },
  });
  return host;
}
function catalog() {
  const text = fs.readFileSync(path.join(ROOT, 'promises-data.js'), 'utf8');
  return JSON.parse(text.match(/window\.GODS_PROMISES_DATA\s*=\s*([\s\S]*);\s*$/)[1]);
}
function okBody(url) {
  const parsed = new URL(String(url));
  const parts = parsed.pathname.split('/').filter(Boolean).map(part => decodeURIComponent(part));
  if (parts[0] === 'data') {
    const translation = parts[1];
    const chapter = Number(parts[3]);
    const verses = [];
    for (let n = 1; n <= 176; n++) verses.push({ chapter, verse: n, text: translation.toUpperCase() + ' v' + n });
    return { translation_id: translation, translation: { identifier: translation }, verses };
  }
  const translation = parsed.searchParams.get('translation') || '';
  const reference = decodeURIComponent(parsed.pathname.replace(/^\//, '')).replace(/\+/g, ' ');
  return {
    text: translation.toUpperCase() + ' [[' + reference + ']]',
    translation_id: translation,
    reference,
  };
}
function response(status, body, headers) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => (headers && headers[String(name).toLowerCase()]) || null },
    json: async () => body,
  };
}

function load(context, relative) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, relative), 'utf8'), context, { filename: relative });
}
function catalog() {
  const text = fs.readFileSync(path.join(ROOT, 'promises-data.js'), 'utf8');
  return JSON.parse(text.match(/window\.GODS_PROMISES_DATA\s*=\s*([\s\S]*);\s*$/)[1]);
}
function boot({ storage = memoryStorage(), session = memoryStorage(), gate }) {
  const calls = [];
  const fetch = async url => {
    const raw = String(url);
    calls.push(raw);
    if (raw.startsWith('/api/kjv')) {
      const ids = new URL(raw, 'https://hispromisedaily.com').searchParams.get('ids');
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => gate(ids) };
    }
    const parsed = new URL(raw);
    const translation = parsed.searchParams.get('translation');
    const reference = decodeURIComponent(parsed.pathname.replace(/^\//, '')).replace(/\+/g, ' ');
    return {
      ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ text: 'Synthetic ' + translation + ' line.', translation_id: translation, reference }),
    };
  };
  const label = { textContent: '' };
  const select = { value: '', innerHTML: '', parentNode: null };
  const document = {
    createElement: rich,
    getElementById: id => (id === 'version-meta-label' ? label : null),
    querySelectorAll: selector => (selector === '#version-filter' ? [select] : []),
  };
  const context = vm.createContext({
    console, URL, TextEncoder, Map, Promise, setTimeout, clearTimeout,
    localStorage: storage, sessionStorage: session, fetch, document,
  });
  load(context, 'js/scripture-books.js');
  load(context, 'js/translation-registry.js');
  load(context, 'js/scripture-text.js');
  load(context, 'js/bible-versions.js');
  return { api: context.GodsPromisesVersions, registry: context.GodsPromisesTranslations, calls, storage, session, select, label };
}
const allowGate = () => ids => ({ allowed: true, offline: false, passages: Object.fromEntries(String(ids).split(',').map(id => [id, GATE_TEXT])) });
const denyGate = () => () => ({ allowed: false, offline: false, message: UNAVAILABLE });

(async () => {
  const data = catalog();
  const nt = data.promises.find(p => p.id === 'jhn-1-12-13') || data.promises.find(p => p.book === 'John');
  assert.ok(nt && nt.text);

  // Registry: kjv is enabled, gated, and not a bible-api translation.
  const probe = boot({ gate: denyGate() });
  const entry = probe.registry.get('kjv');
  assert.equal(entry.enabled, true);
  assert.equal(entry.provider, 'kjv-gate');
  assert.equal(entry.apiTranslation, null);
  assert.deepEqual(plain(entry.territoryPolicy), { status: 'gated', blocked: ['GB', 'GG', 'JE', 'IM'] });
  assert.deepEqual(plain(probe.api.VERSIONS.map(v => v.id)), ['web', 'kjv', 'asv', 'darby', 'dra']);
  const kjvMeta = probe.api.VERSIONS.find(v => v.id === 'kjv');
  assert.equal(kjvMeta.api, null, 'KJV must not become a bible-api.com parameter');
  assert.equal(kjvMeta.provider, 'kjv-gate');

  // Selector offers KJV; YLT stays absent.
  probe.api.fillSelect(probe.select);
  assert.match(probe.select.innerHTML, /value="kjv"/);
  assert.match(probe.select.innerHTML, /King James Version \(KJV\)/);
  assert.equal(/ylt|Young/i.test(probe.select.innerHTML), false);

  // Allowed: text comes from /api/kjv only, memory-cached, never session-cached.
  const ok = boot({ gate: allowGate() });
  ok.api.setCurrent('kjv');
  assert.equal(ok.api.getCurrentId(), 'kjv');
  assert.equal(ok.storage.getItem(STORAGE_KEY), 'kjv');
  const first = await ok.api.resolveText(nt, 'kjv');
  assert.equal(first.source, 'kjv');
  assert.equal(first.text, GATE_TEXT);
  assert.deepEqual(ok.calls, ['/api/kjv?ids=' + nt.id]);
  const second = await ok.api.resolveText(nt, 'kjv');
  assert.equal(second.text, GATE_TEXT);
  assert.equal(ok.calls.length, 1, 'memory cache avoids a second gate request');
  assert.equal(ok.session.length, 0, 'KJV text is never written to session storage');
  assert.equal(ok.calls.some(url => /bible-api\.com/.test(url)), false);

  // Denied: WEB text with the region note, preference kept, no silent swap.
  const deniedStorage = memoryStorage();
  deniedStorage.setItem(STORAGE_KEY, 'kjv');
  const denied = boot({ storage: deniedStorage, gate: denyGate() });
  assert.equal(denied.api.getCurrentId(), 'kjv', 'saved kjv preference stays selected');
  const fallback = await denied.api.resolveText(nt);
  assert.equal(fallback.text, nt.text);
  assert.equal(fallback.source, 'web');
  assert.equal(fallback.kjvDenied, true);
  assert.equal(fallback.note, UNAVAILABLE);
  assert.equal(deniedStorage.getItem(STORAGE_KEY), 'kjv', 'denial must not rewrite the saved preference');
  assert.deepEqual(denied.calls, ['/api/kjv?ids=' + nt.id]);

  // Denied rendering: the card shows WEB text and the note, not a spinner.
  const root = rich('div');
  const card = rich('li');
  card.className = 'card';
  card.setAttribute('data-id', nt.id);
  const block = rich('blockquote');
  block.className = 'card-text';
  block.textContent = 'STALE';
  card.appendChild(block);
  root.appendChild(card);
  await denied.api.hydrateCards(root, [nt]);
  assert.equal(block.textContent, nt.text);
  const note = card.querySelector('.card-version-note');
  assert.ok(note, 'denied card carries a version note');
  assert.equal(note.hidden, false);
  assert.equal(note.textContent, UNAVAILABLE);

  // Crafted ids are not themselves kjv: resolving text for one serves WEB
  // and never reaches the gate. Selecting one falls back through
  // resolvePreference to the default - which is kjv itself, reached only
  // via the registry default, never via the crafted string.
  const crafted = boot({ gate: allowGate() });
  for (const raw of ['KJV', ' kjv ', '%6Bjv', 'kjvv']) {
    const result = await crafted.api.resolveText(nt, raw);
    assert.equal(result.source, 'web', raw);
    assert.equal(result.text, nt.text, raw);
    crafted.api.setCurrent(raw);
    assert.equal(crafted.api.getCurrentId(), 'kjv', raw);
  }
  assert.equal(crafted.calls.length, 0, 'crafted ids produce no requests at all');

  // Gate outage is an error result, not WEB text under a KJV label.
  const down = boot({ gate: () => { throw new Error('down'); } });
  const outage = await down.api.resolveText(nt, 'kjv');
  assert.equal(outage.error, true);
  assert.equal(outage.source, 'kjv');
  assert.equal(outage.text, '');

  // Email and share-card server paths never reference KJV.
  for (const rel of ['api/daily-email.js', 'api/_lib/daily-email-core.js', 'api/_lib/daily-email-template.js', 'api/og.js', 'api/_lib/share-card.js', 'api/_lib/verse-catalog.js']) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/kjv|king james/i.test(text), false, rel + ' must stay on catalog text');
  }

  // The generated span file is gitignored and never lands in dist.
  const ignored = execFileSync('git', ['check-ignore', 'api/_lib/kjv-spans.generated.json'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(ignored, /kjv-spans\.generated\.json/);
  const dist = path.join(ROOT, 'dist');
  assert.equal(fs.existsSync(dist), true, 'Build production dist before this test');
  const distFiles = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full); else distFiles.push(full);
    }
  })(dist);
  assert.equal(distFiles.some(f => /kjv-spans/.test(f)), false, 'no kjv span file in dist');
  assert.equal(
    fs.readFileSync(path.join(dist, 'js', 'bible-versions.js')).equals(fs.readFileSync(path.join(ROOT, 'js', 'bible-versions.js'))),
    true, 'dist/js/bible-versions.js is stale; rebuild production'
  );
  assert.match(fs.readFileSync(path.join(dist, 'sw.js'), 'utf8'), /hpd-shell-v17/);
  assert.match(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), /js\/bible-versions\.js\?v=shell-13/);
  assert.match(fs.readFileSync(path.join(ROOT, 'me.html'), 'utf8'), /js\/bible-versions\.js\?v=shell-13/);

  console.log('kjv-gate: selector offers KJV; text only from /api/kjv; denial shows WEB + region note and keeps the preference; email/share paths clean; spans gitignored and absent from dist');
})().catch(error => { console.error(error); process.exitCode = 1; });

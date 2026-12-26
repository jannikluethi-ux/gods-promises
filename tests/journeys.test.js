/* Promise journeys: derivation from the discovery studies (deterministic,
   5-7 ranked steps per journey) and localStorage progress persistence. */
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

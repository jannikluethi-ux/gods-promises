/**
 * Promise journeys for His Promise Daily.
 *
 * A journey is a short trail of promises — five to seven steps — built from
 * the discovery data the site already curates. Feelings come from the filter
 * studies (js/filter-studies.js) and a few flagship themes likewise; the
 * steps are the passages the discovery engine ranks for that study, in its
 * own order (js/discovery.js studyResult). No new curation data lives here:
 * change the studies and the journeys change with them.
 *
 * Progress is local only. Walked steps are kept in localStorage under one
 * key; nothing is sent anywhere and signed-in sync is deliberately out of
 * scope.
 */
(function (global) {
  "use strict";

  var STORAGE_KEY = "hpd.journeys.v1";
  var MIN_STEPS = 5;
  var MAX_STEPS = 7;

  /**
   * Flagship themes that become journeys, in display order. Each one is a
   * theme the discovery engine ranks at least MIN_STEPS passages for and
   * carries a topic colour; themes whose studies rank fewer (love, comfort,
   * joy) are left out rather than padded with weaker matches.
   */
  var FLAGSHIP_THEMES = ["hope", "peace", "strength", "rest", "courage", "patience", "protection", "provision"];

  /**
   * Topic colour token per feeling journey. The tokens are the data-theme
   * values whose colours live in styles.css (and are mirrored for the trail
   * in js/journeys.css); feelings without a token of their own borrow the
   * colour of the theme they are really about.
   */
  var FEELING_TOPIC = {
    weary: "rest",
    anxious: "peace",
    afraid: "fear",
    angry: "patience",
    lonely: "presence",
    sad: "comfort",
    guilty: "forgiveness",
    hopeless: "hope",
    happy: "joy",
    grateful: "joy",
    peaceful: "peace",
    hopeful: "hope",
    loved: "love",
    confused: "guidance",
    bitter: "mercy",
    jealous: "peace",
  };

  /** Every data-theme token that carries a topic colour in styles.css. */
  var TOPIC_TOKENS = [
    "blessing", "calling", "comfort", "compassion", "courage", "covenant",
    "deliverance", "endurance", "eternal-life", "faithfulness", "fear",
    "forgiveness", "future", "guidance", "healing", "holiness", "hope",
    "humility", "identity", "joy", "justice", "kingdom", "land", "love",
    "mercy", "nations", "new-beginning", "offspring", "patience", "peace",
    "prayer", "presence", "promise", "protection", "providence", "provision",
    "reminder", "repentance", "rest", "restoration", "resurrection", "reward",
    "salvation", "spirit", "strength", "truth", "victory", "wisdom",
  ];

  var COUNT_WORDS = { 5: "Five", 6: "Six", 7: "Seven" };

  function deps(overrides) {
    var o = overrides || {};
    return {
      studies: o.studies || global.GodsPromisesFilterStudies,
      discovery: o.discovery || global.GodsPromisesDiscovery,
    };
  }

  function stepsFromResult(result) {
    if (!result) return [];
    var rows = (result.direct || []).concat(result.related || []);
    var seen = new Set();
    var steps = [];
    rows.forEach(function (row) {
      if (!row || !row.id || seen.has(row.id)) return;
      seen.add(row.id);
      steps.push({
        id: row.id,
        reference: row.reference,
        book: row.book,
        chapter: row.chapter,
        verseStart: row.verseStart,
        verseEnd: row.verseEnd,
        text: row.text,
        why: row.why || "",
        roleLabel: row.roleLabel || "",
        promise: row.promise || null,
      });
    });
    return steps;
  }

  /** The catalog-shaped object the version machinery hydrates a card from. */
  function stepPromise(step) {
    if (step.promise) return step.promise;
    return {
      id: step.id,
      reference: step.reference,
      book: step.book,
      chapter: step.chapter,
      verseStart: step.verseStart,
      verseEnd: step.verseEnd,
      text: step.text,
    };
  }

  function topicForSteps(steps, preferred) {
    if (preferred && TOPIC_TOKENS.indexOf(preferred) !== -1) return preferred;
    for (var i = 0; i < steps.length; i++) {
      var themes = (steps[i].promise && steps[i].promise.themes) || [];
      for (var j = 0; j < themes.length; j++) {
        if (TOPIC_TOKENS.indexOf(themes[j]) !== -1) return themes[j];
      }
    }
    return "promise";
  }

  function makeJourney(fields) {
    var steps = fields.steps.slice(0, MAX_STEPS);
    if (steps.length < MIN_STEPS) return null;
    return {
      id: fields.id,
      kind: fields.kind,
      key: fields.key,
      title: fields.title(steps.length),
      intro: fields.intro || "",
      topic: topicForSteps(steps, fields.topic),
      steps: steps,
    };
  }

  /**
   * Derive every journey from the discovery data. Deterministic: the study
   * order and the engine's ranking fix the step order, so the same catalog
   * always yields the same trails. Journeys whose study ranks fewer than
   * MIN_STEPS passages are left out rather than padded.
   */
  function buildJourneys(promises, overrides) {
    var d = deps(overrides);
    if (!d.studies || !d.discovery || typeof d.discovery.studyResult !== "function") return [];
    var list = Array.isArray(promises) ? promises : [];
    var journeys = [];

    Object.keys(d.studies.FEELINGS || {}).forEach(function (feeling) {
      var study = d.studies.forFilters(feeling, "");
      if (!study) return;
      var journey = makeJourney({
        id: "feeling-" + feeling,
        kind: "feeling",
        key: feeling,
        title: function () { return "When you feel " + feeling; },
        intro: study.intro,
        topic: FEELING_TOPIC[feeling] || "",
        steps: stepsFromResult(d.discovery.studyResult(study, list)),
      });
      if (journey) journeys.push(journey);
    });

    FLAGSHIP_THEMES.forEach(function (theme) {
      if (!d.studies.THEMES || !d.studies.THEMES[theme]) return;
      var study = d.studies.forFilters("", theme);
      if (!study) return;
      var journey = makeJourney({
        id: "theme-" + theme,
        kind: "theme",
        key: theme,
        title: function (n) { return (COUNT_WORDS[n] || String(n)) + " promises of " + theme; },
        intro: study.intro,
        topic: theme,
        steps: stepsFromResult(d.discovery.studyResult(study, list)),
      });
      if (journey) journeys.push(journey);
    });

    return journeys;
  }

  function journeyById(journeys, id) {
    var list = journeys || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /* —— Progress: { [journeyId]: { walked: [stepId, ...] } } in localStorage. —— */

  function defaultStorage() {
    try {
      return global.localStorage || null;
    } catch (err) {
      return null;
    }
  }

  function loadProgress(storage) {
    var store = storage || defaultStorage();
    if (!store) return {};
    try {
      var raw = store.getItem(STORAGE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      var clean = {};
      Object.keys(parsed).forEach(function (journeyId) {
        var entry = parsed[journeyId];
        if (entry && Array.isArray(entry.walked)) {
          clean[journeyId] = { walked: entry.walked.filter(function (id) { return typeof id === "string"; }) };
        }
      });
      return clean;
    } catch (err) {
      return {};
    }
  }

  function saveProgress(progress, storage) {
    var store = storage || defaultStorage();
    if (!store) return false;
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(progress || {}));
      return true;
    } catch (err) {
      return false;
    }
  }

  function walkedIds(progress, journeyId) {
    var entry = progress && progress[journeyId];
    return entry && Array.isArray(entry.walked) ? entry.walked : [];
  }

  function isWalked(progress, journeyId, stepId) {
    return walkedIds(progress, journeyId).indexOf(stepId) !== -1;
  }

  /** Returns a new progress object with the step toggled; input untouched. */
  function toggleWalked(progress, journeyId, stepId) {
    var next = {};
    Object.keys(progress || {}).forEach(function (key) {
      next[key] = { walked: walkedIds(progress, key).slice() };
    });
    var walked = walkedIds(next, journeyId).slice();
    var at = walked.indexOf(stepId);
    if (at === -1) walked.push(stepId);
    else walked.splice(at, 1);
    if (walked.length) next[journeyId] = { walked: walked };
    else delete next[journeyId];
    return next;
  }

  /** Returns a new progress object with the journey's progress cleared. */
  function resetJourney(progress, journeyId) {
    var next = {};
    Object.keys(progress || {}).forEach(function (key) {
      if (key !== journeyId) next[key] = { walked: walkedIds(progress, key).slice() };
    });
    return next;
  }

  function progressSummary(journey, progress) {
    if (!journey) return { walked: 0, total: 0, label: "", complete: false };
    var valid = {};
    journey.steps.forEach(function (step) { valid[step.id] = true; });
    var walked = walkedIds(progress, journey.id).filter(function (id) { return valid[id]; }).length;
    var total = journey.steps.length;
    return {
      walked: walked,
      total: total,
      label: walked + " of " + total + " walked",
      complete: total > 0 && walked === total,
    };
  }

  global.GodsPromisesJourneys = {
    STORAGE_KEY: STORAGE_KEY,
    MIN_STEPS: MIN_STEPS,
    MAX_STEPS: MAX_STEPS,
    FLAGSHIP_THEMES: FLAGSHIP_THEMES,
    buildJourneys: buildJourneys,
    journeyById: journeyById,
    stepPromise: stepPromise,
    loadProgress: loadProgress,
    saveProgress: saveProgress,
    isWalked: isWalked,
    toggleWalked: toggleWalked,
    resetJourney: resetJourney,
    progressSummary: progressSummary,
  };
})(typeof window !== "undefined" ? window : globalThis);

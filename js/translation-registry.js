/**
 * Translations the site can offer.
 * Adding one later means adding an entry here and a text provider for its source.
 * This registry holds no verse text and builds no request URL.
 * Selection uses enabled entries. An id that is not listed resolves to the
 * default id, which is KJV: a reader with no saved preference reads KJV,
 * and WEB stays the bundled fallback text the gate denial lands on.
 * A translation production does not offer is omitted, with no text and no request.
 * KJV is the one gated entry: its text is never bundled and never comes from
 * bible-api.com. It is served per request by /api/kjv, which allows only the
 * countries the server gate is configured for (GB, GG, JE, IM always blocked).
 */
(function (global) {
  "use strict";

  var DEFAULT_ID = "kjv";
  var TERRITORY_UNSPECIFIED = Object.freeze({ status: "unspecified" });

  var ENTRIES = Object.freeze([
    Object.freeze({
      id: "web",
      displayName: "World English Bible (WEB)",
      short: "WEB",
      source: "catalog",
      provider: "catalog",
      apiTranslation: null,
      licenceNotice: "World English Bible. Dedicated to the public domain.",
      territoryPolicy: TERRITORY_UNSPECIFIED,
      offlineAllowed: true,
      enabled: true,
      ntOnly: false,
    }),
    Object.freeze({
      id: "kjv",
      displayName: "King James Version (KJV)",
      short: "KJV",
      source: "api/kjv",
      provider: "kjv-gate",
      apiTranslation: null,
      licenceNotice: "King James Version (1769). Public domain outside the United Kingdom. Rights in the Authorized Version in the United Kingdom are vested in the Crown, so the server gate serves it only to allowlisted countries and always blocks GB, GG, JE, IM.",
      territoryPolicy: Object.freeze({ status: "gated", blocked: Object.freeze(["GB", "GG", "JE", "IM"]) }),
      offlineAllowed: false,
      enabled: true,
      ntOnly: false,
    }),
    Object.freeze({
      id: "asv",
      displayName: "American Standard Version (ASV)",
      short: "ASV",
      source: "bible-api.com",
      provider: "bible-api",
      apiTranslation: "asv",
      licenceNotice: "American Standard Version (1901). Public domain.",
      territoryPolicy: TERRITORY_UNSPECIFIED,
      offlineAllowed: false,
      enabled: true,
      ntOnly: false,
    }),
    Object.freeze({
      id: "darby",
      displayName: "Darby Translation (DBY)",
      short: "DBY",
      source: "bible-api.com",
      provider: "bible-api",
      apiTranslation: "darby",
      licenceNotice: "Darby Translation (1890). Public domain.",
      territoryPolicy: TERRITORY_UNSPECIFIED,
      offlineAllowed: false,
      enabled: true,
      ntOnly: false,
    }),
    Object.freeze({
      id: "dra",
      displayName: "Douay-Rheims (DRA)",
      short: "DRA",
      source: "bible-api.com",
      provider: "bible-api",
      apiTranslation: "dra",
      licenceNotice: "Douay-Rheims American Edition (1899). Public domain.",
      territoryPolicy: TERRITORY_UNSPECIFIED,
      offlineAllowed: false,
      enabled: true,
      ntOnly: false,
    }),
  ]);

  function selectEnabled(entries) {
    var list = [];
    var source = entries || [];
    for (var i = 0; i < source.length; i++) {
      if (source[i] && source[i].enabled === true) list.push(source[i]);
    }
    return list;
  }

  function get(id) {
    if (id == null) return null;
    var key = String(id);
    for (var i = 0; i < ENTRIES.length; i++) {
      if (ENTRIES[i].id === key) return ENTRIES[i];
    }
    return null;
  }

  function isEnabled(id) {
    var entry = get(id);
    return !!(entry && entry.enabled === true);
  }

  function enabled() {
    return selectEnabled(ENTRIES);
  }

  /**
   * The shape the version selector already publishes.
   * api is the bible-api.com translation parameter, or null when the provider
   * is not bible-api.com (bundled WEB, or the gated /api/kjv provider).
   * provider carries the registry provider id so callers can tell them apart.
   */
  function legacyVersionList() {
    return enabled().map(function (entry) {
      return {
        id: entry.id,
        label: entry.displayName,
        short: entry.short,
        api: entry.provider === "bible-api" ? entry.apiTranslation : null,
        provider: entry.provider,
        ntOnly: !!entry.ntOnly,
      };
    });
  }

  function resolvePreference(id) {
    return isEnabled(id) ? String(id) : DEFAULT_ID;
  }

  global.GodsPromisesTranslations = {
    DEFAULT_ID: DEFAULT_ID,
    list: function () {
      return ENTRIES.slice();
    },
    enabled: enabled,
    get: get,
    isEnabled: isEnabled,
    selectEnabled: selectEnabled,
    legacyVersionList: legacyVersionList,
    resolvePreference: resolvePreference,
  };
})(typeof window !== "undefined" ? window : globalThis);

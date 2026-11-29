// =====================================================================
// re2js-stub.js — stands in for the "re2js" library (146 KB).
// Firestore only uses re2js for "pipeline" queries with regex_contains /
// regex_match, which this app never runs. Swapping it for this stub
// (see vite.config.js) makes the first download much smaller. If a
// future change ever does use those queries, this throws a clear error
// instead of failing silently — then remove the alias in vite.config.js.
// =====================================================================
export const RE2JS = {
  compile() {
    throw new Error('Regex pipeline queries are not available in this app (re2js is stubbed in vite.config.js).');
  }
};

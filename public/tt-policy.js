// Trusted Types: the page only ever needs same-origin scripts and workers, so the default policy allows
// exactly those and refuses every other script URL and every HTML/script string sink. Loaded before any
// other script (the CSP in _headers has `require-trusted-types-for 'script'; trusted-types default`).
(function () {
  if (typeof trustedTypes === "undefined" || !trustedTypes.createPolicy) return;
  function blocked(what) {
    throw new TypeError("Blocked " + what + " by the Trusted Types policy");
  }
  trustedTypes.createPolicy("default", {
    createScriptURL: function (url) {
      var u;
      try {
        u = new URL(url, location.href);
      } catch (e) {
        return blocked("script URL");
      }
      // blob: URLs report the origin of the page that minted them.
      if ((u.protocol === "https:" || u.protocol === "http:" || u.protocol === "blob:") && u.origin === location.origin) return url;
      return blocked("script URL");
    },
    createHTML: function () {
      return blocked("HTML string");
    },
    createScript: function () {
      return blocked("script string");
    },
  });
})();

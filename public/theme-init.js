(function () {
  try {
    // keep in step with src/theme/themes.ts and palettes.css (tests run this file)
    var colours = { notebook: "#f3f2ee", workshop: "#2a2d31", starry: "#0b1733", terminal: "#04100a" };
    var legacy = { light: "notebook", dark: "starry", neutral: "workshop" };
    var has = function (o, k) {
      return typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
    };
    var t = null;
    try {
      t = localStorage.getItem("theme");
    } catch (e) {
      /* blocked storage reads as nothing stored */
    }
    if (has(legacy, t)) {
      t = legacy[t];
      try {
        localStorage.setItem("theme", t);
      } catch (e) {
        /* the old name is still opened as its scene, just not rewritten */
      }
    }
    if (!has(colours, t)) {
      t = matchMedia("(prefers-color-scheme: dark)").matches ? "starry" : "notebook";
    }
    document.documentElement.dataset.theme = t;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", colours[t]);
  } catch (e) {
    /* storage unavailable: keep default */
  }
})();

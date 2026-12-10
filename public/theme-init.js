(function () {
  try {
    // keep in step with src/theme/themes.ts and palettes.css (a test runs this file)
    var colours = { light: "#fbf5e6", dark: "#0b1733", neutral: "#0e1f2e" };
    var t = null;
    try {
      t = localStorage.getItem("theme");
    } catch (e) {
      /* blocked storage reads as nothing stored */
    }
    if (!Object.prototype.hasOwnProperty.call(colours, t)) {
      t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    document.documentElement.dataset.theme = t;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", colours[t]);
  } catch (e) {
    /* storage unavailable: keep default */
  }
})();

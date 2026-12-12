// Measures what the moving background costs the main thread, per scene: `pnpm build && node scripts/motion-bench.mjs`.
// Serves dist/ with `vite preview` on 4182, opens the page in Edge at 1440x900, and for each theme compares the main
// thread time (CDP Performance.getMetrics TaskDuration) of 5 s with the motion running against 5 s with it stopped
// (reduced motion), divided by the frames the scene drew. Prints a table; the numbers go to docs/benchmarks.md.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";

const PORT = 4182;
const THEMES = ["notebook", "workshop", "starry", "terminal"];
const server = spawn(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["exec", "vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore", shell: true });
const stopServer = () => {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  else server.kill();
};
try {
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    try { up = (await fetch(`http://localhost:${PORT}/`)).ok; } catch { /* not up yet */ }
    if (!up) await new Promise((r) => setTimeout(r, 500));
  }
  if (!up) throw new Error(`vite preview did not come up on ${PORT} (is dist/ built? is the port free?)`);
  const browser = await chromium.launch({ channel: "msedge" });
  console.log("scene     frames/s   motion ms/frame   idle ms/s   motion ms/s");
  for (const theme of THEMES) {
    const measure = async (reducedMotion) => {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: reducedMotion ? "reduce" : "no-preference", serviceWorkers: "block" });
      await ctx.addInitScript((t) => {
        localStorage.setItem("theme", t);
        window.__f = 0;
        const o = CanvasRenderingContext2D.prototype.clearRect;
        CanvasRenderingContext2D.prototype.clearRect = function (...a) { if (this.canvas.classList.contains("motion")) window.__f++; return o.apply(this, a); };
      }, theme);
      const page = await ctx.newPage();
      await page.goto(`http://localhost:${PORT}/`);
      await page.waitForSelector("canvas.motion");
      await page.waitForTimeout(2500); // the scene chunk loads and settles
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Performance.enable");
      const task = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value;
      const f0 = await page.evaluate(() => window.__f);
      const t0 = await task();
      await page.waitForTimeout(5000);
      const t1 = await task();
      const f1 = await page.evaluate(() => window.__f);
      await ctx.close();
      return { msPerSecond: ((t1 - t0) / 5) * 1000, framesPerSecond: (f1 - f0) / 5 };
    };
    const idle = await measure(true);
    const moving = await measure(false);
    const perFrame = (moving.msPerSecond - idle.msPerSecond) / Math.max(1, moving.framesPerSecond);
    console.log(`${theme.padEnd(9)} ${moving.framesPerSecond.toFixed(1).padStart(8)}   ${perFrame.toFixed(2).padStart(15)}   ${idle.msPerSecond.toFixed(1).padStart(9)}   ${moving.msPerSecond.toFixed(1).padStart(11)}`);
  }
  await browser.close();
} finally {
  stopServer();
}

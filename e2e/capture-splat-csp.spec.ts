import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { writeSplatPly, type Splats } from "../src/capture/splat/ply";
import { gotoApp } from "./fixtures";

// The splat viewer (Spark) starts workers and WebAssembly: it must work under the SAME headers the deployed site sends
// (public/_headers), which `vite preview` does not apply. So the page and its scripts are fetched with those headers added.
test.skip(process.env.VITE_CAPTURE !== "1", "3D Capture is hidden unless the build is made with VITE_CAPTURE=1");
// A 4000 px frame on software GL (a CI runner has no GPU) takes ~7 s: exports get generous limits.
test.setTimeout(240_000);

function siteHeaders(): Record<string, string> {
  const text = readFileSync("public/_headers", "utf8").replace(/\r/g, "");
  const block = text.split("\n").slice(1, text.split("\n").indexOf("*/") > 0 ? text.split("\n").indexOf("*/") : 12);
  const out: Record<string, string> = {};
  for (const line of block) {
    const m = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line);
    if (m && !/^(Strict-Transport-Security)$/.test(m[1]!)) out[m[1]!.toLowerCase()] = m[2]!;
  }
  return out;
}

function ball(): Uint8Array {
  const n = 2000;
  const s: Splats = { count: n, position: new Float32Array(n * 3), scale: new Float32Array(n * 3).fill(Math.log(0.08)), rotation: new Float32Array(n * 4), opacity: new Float32Array(n).fill(4), dc: new Float32Array(n * 3), restCount: 0, rest: new Float32Array(0) };
  let seed = 5;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < n; i++) {
    s.rotation.set([1, 0, 0, 0], i * 4);
    s.position.set([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], i * 3);
  }
  return writeSplatPly(s);
}

test("the splat viewer works under the site's real security headers", async ({ page }) => {
  const headers = siteHeaders();
  expect(headers["content-security-policy"]).toContain("trusted-types");
  await page.route("**/*", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), ...headers } });
  });
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror ${e.message}`));
  page.on("console", (m) => {
    if (/Content Security Policy|Trusted Type|violat/i.test(m.text())) problems.push(m.text());
  });
  await gotoApp(page);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true); // the headers really are in effect
  await page.getByRole("tab", { name: "3D Capture" }).click();
  await page.locator('input[type="file"][accept=".ply"]').setInputFiles({ name: "ball.ply", mimeType: "application/octet-stream", buffer: Buffer.from(ball()) });
  await expect(page.getByRole("button", { name: /Save this view/ })).toBeEnabled({ timeout: 30_000 });
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 180_000 }), page.getByRole("button", { name: /Save this view/ }).click()]);
  expect(dl.suggestedFilename()).toBe("ball.png");
  expect(problems).toEqual([]);
});

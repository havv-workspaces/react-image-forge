import { expect, test } from "@playwright/test";
import { gotoApp, makeImage, MIME, pngFile, uploadFiles, waitSettled } from "./fixtures";

// The shape of cards and controls moved to tokens; with the default token values the page must look exactly as before.
// Values captured from the page before the change (corner radius, border width, shadow, padding top/left).
const SHADOW = { notebook: "rgba(29, 28, 25, 0.22) 0px 10px 30px -12px", workshop: "rgba(0, 0, 0, 0.7) 0px 8px 24px -8px", starry: "rgba(0, 0, 0, 0.65) 0px 10px 40px -12px", terminal: "rgba(45, 255, 143, 0.35) 0px 0px 24px -6px" } as const;

for (const theme of ["notebook", "workshop", "starry", "terminal"] as const) {
  test(`structure tokens keep the old look (${theme})`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await gotoApp(page);
    const shape = (sel: string) =>
      page.evaluate((s) => {
        const e = document.querySelector(s);
        if (!e) return null;
        const c = getComputedStyle(e);
        return [c.borderTopLeftRadius, c.borderTopWidth, c.boxShadow, `${c.paddingTop} ${c.paddingLeft}`];
      }, sel);
    const wide = (page.viewportSize()?.width ?? 0) >= 640; // the options card is less padded on a phone (existing rule)
    expect(await shape(".options")).toEqual(["16px", "1px", SHADOW[theme], wide ? "18px 20px" : "16px 16px"]);
    expect(await shape(".drop__btn")).toEqual(["16px", "2px", "none", "28px 16px"]);
    expect(await shape(".privacy")).toEqual(["14px", "1px", "none", "10px 14px"]);
    expect(await shape(".modebar")).toEqual(["999px", "1px", "none", "4px 4px"]);
    expect(await shape(".modebar__tab")).toEqual(["999px", "0px", "none", "0px 16px"]);
    expect(await shape(".themeswitch")).toEqual(["999px", "1px", "none", "2px 2px"]);
    expect(await shape(".control")).toEqual(["10px", "1px", "none", "0px 12px"]);
    await uploadFiles(page, pngFile("a.png", await makeImage(page, MIME.png, 40, 30)));
    await waitSettled(page, 1);
    expect(await shape(".row")).toEqual(["16px", "1px", "none", "14px 14px"]);
    expect(await shape(".row .btn--dl")).toEqual(["12px", "1px", "none", wide ? "0px 16px" : "0px 12px"]);
    expect(await shape(".row .control")).toEqual(["10px", "1px", "none", "0px 12px"]);
  });
}

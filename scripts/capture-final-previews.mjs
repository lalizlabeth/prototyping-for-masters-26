import { chromium } from "@playwright/test";
import { mkdir, rm } from "node:fs/promises";
import { finals, finalPreview } from "../src/finals.js";

// Thumbnails show the first slide of each presentation. Figma's audience view (/deck/) opens on
// slide one and fills the 1920×1080 viewport. Students without a public deck fall back to their app's first screen;
// anyone with neither keeps the typeset title card in the gallery.
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
await mkdir(new URL("../public/previews/finals/", import.meta.url), { recursive: true });
const requested = process.argv.slice(2);
const skipApp = /testflight\.apple\.com|drive\.google\.com/;
const queue = finals.filter(({ student }) => !requested.length || requested.includes(student));
const results = [];
await Promise.all(Array.from({ length: 3 }, async () => {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  for (let entry; (entry = queue.shift());) {
    const page = await context.newPage();
    const path = new URL(`../public${finalPreview(entry.student)}`, import.meta.url).pathname;
    // Figma Make files are prototypes, not decks, so those students use their app instead.
    const sources = [/figma\.com\/deck\//.test(entry.slides ?? "") && ["slides", entry.slides], entry.app && !skipApp.test(entry.app) && ["app", entry.app]].filter(Boolean);
    const failures = [];
    let captured = false;
    for (const [kind, url] of sources) {
      try {
        const response = await page.goto(url, { waitUntil: "networkidle", timeout: 30000 }).catch((error) => {
          if (error.name !== "TimeoutError") throw error;
          return null;
        });
        if (response && !response.ok()) throw new Error(`HTTP ${response.status()}`);
        if (/login/.test(page.url())) throw new Error("requires login");
        // Figma paints slides onto a canvas well after network idle.
        await page.waitForTimeout(kind === "slides" ? 10000 : 2500);
        // Private decks render a sign-in dialog instead of the slide.
        if (kind === "slides" && await page.getByText(/Sign up or log in to view/).count()) throw new Error("deck is not shared publicly");
        await page.mouse.move(960, 540);
        await page.mouse.move(1919, 1079);
        await page.waitForTimeout(1500);
        await page.screenshot({ path, type: "jpeg", quality: 82 });
        results.push(`ok    ${entry.student} (${kind})${failures.length ? ` — ${failures.join("; ")}` : ""}`);
        captured = true;
        break;
      } catch (error) {
        failures.push(`${kind}: ${error.message.split("\n")[0]}`);
      }
    }
    if (!captured) {
      await rm(path, { force: true });
      results.push(`none  ${entry.student} — ${failures.join("; ") || "no deck or web app"}`);
    }
    await page.close();
  }
  await context.close();
}));
await browser.close();
console.log(results.sort().join("\n"));

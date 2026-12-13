import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";
import { checkHeadset } from "./headset.mjs";

// These are project thresholds in CSS pixels, independent of the site's CSS.
function inspectControls() {
  const issues = [];
  const root = document.querySelector("dialog:modal") ?? document.documentElement;
  if (root.scrollWidth > root.clientWidth + 1) {
    issues.push("Horizontal overflow of " + (root.scrollWidth - root.clientWidth) + "px");
  }
  if (document.getAnimations().some(animation => animation.playState === "running")) {
    issues.push("Animation still running with reduced motion enabled");
  }
  const selector = [
    "a[href]", "button", "input", "select", "textarea", "summary",
    "[role=button]", "[role=link]", "[role=checkbox]", "[role=switch]", "[role=slider]",
  ].join(",");
  const boxes = [];
  for (const control of root.querySelectorAll(selector)) {
    // A wrapping checkbox label is itself clickable across its full area.
    const target = control.matches("input[type=checkbox],input[type=radio]")
      ? control.closest("label") ?? control : control;
    if (!target.checkVisibility() || !target.getClientRects().length) continue;
    if (target.matches(".skip-link:not(:focus)")) continue;
    const label = control.getAttribute("aria-label") || control.labels?.[0]?.innerText ||
      control.innerText || control.id || control.outerHTML;
    const name = control.localName + " “" + label.trim().replace(/\s+/g, " ").slice(0, 45) + "”";
    const box = target.getBoundingClientRect();
    const style = getComputedStyle(target);
    if (box.width < 48 || box.height < 48) {
      issues.push(name + " measures " + Math.floor(box.width) + "×" + Math.floor(box.height) + "px (minimum 48×48)");
    }
    if (parseFloat(style.fontSize) < 16) issues.push(name + " uses " + style.fontSize + " text (minimum 16px)");
    if (!control.matches(":disabled") && control.tabIndex < 0) issues.push(name + " is outside the tab order");
    if (!target.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
      issues.push(name + " is hidden but occupies space");
    }

    // Off-screen content inside a scroller can't overlap the surrounding page.
    // Still compare all controls inside the same scroller, even before scrolling.
    let scroller = target.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflow)) {
      scroller = scroller.parentElement;
    }
    const clip = scroller?.getBoundingClientRect();
    const visible = clip ? {
      left: Math.max(box.left, clip.left), right: Math.min(box.right, clip.right),
      top: Math.max(box.top, clip.top), bottom: Math.min(box.bottom, clip.bottom),
    } : box;
    for (const other of boxes) {
      const [a, b] = scroller === other.scroller ? [box, other.box] : [visible, other.visible];
      if (a.left >= a.right || a.top >= a.bottom || b.left >= b.right || b.top >= b.bottom) continue;
      const dx = Math.max(0, a.left - b.right, b.left - a.right);
      const dy = Math.max(0, a.top - b.bottom, b.top - a.bottom);
      if (Math.hypot(dx, dy) < 11.99) {
        issues.push(name + " is too close to " + other.name + " (minimum 12px gap)");
      }
    }
    boxes.push({ name, box, scroller, visible, control });
  }

  // Scroll after comparing all boxes so nested scroll containers stay consistent.
  for (const { control, name } of boxes) {
    if (control.matches(":disabled")) continue;
    control.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    const box = control.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    if (!control.contains(hit)) {
      issues.push("Cannot point at the centre of " + name);
    }
  }
  return issues;
}

// Reload only this route with a test partner. Keep the real board, controls and
// scoring, without needing a GPU, a download or an AI worker in CI.
async function checkClover(page, scan) {
  const fixtures = {
    "local-chat/compatibility.ts": `
      export const inspectDevice = async () => ({});
      export const availableModels = () => [{ id: "demo", name: "Demo partner" }];
    `,
    "local-chat/model-cache.ts": 'export const getCacheStatus = async () => "downloaded";',
    "so-clover/usePartner.ts": `
      export function usePartner() {
        const ask = async prompt => prompt.split("Word list: ")[1] ?? "A";
        return { run: (_, task) => task(ask, () => {}), release() {} };
      }
    `,
  };
  for (const [path, body] of Object.entries(fixtures)) {
    await page.route("**/src/experiments/" + path + "*", route =>
      route.fulfill({ contentType: "text/javascript", body }));
  }
  await page.reload();
  await page.locator(".sc-model").waitFor();
  await scan("partner selection");
  await page.locator(".sc-controls .button").tap();
  await page.locator(".sc-clue-row button").first().tap();
  await page.locator(".sc-clue-row .sc-link").tap();
  for (const input of await page.locator(".sc-clue-row input").all()) await input.fill("sunbeams");
  await scan("clue entry");
  await page.locator(".sc-controls .button").tap();
  await page.locator(".sc-pass button").tap();
  await page.locator(".sc-tray-card").first().tap();
  await page.locator(".sc-adjust button").first().tap();
  assert.equal(await page.locator(".sc-card-words dd").count(), 4);
  await scan("card selection");
  await page.locator("button.sc-slot").first().tap();
  await page.locator(".sc-leave summary").tap();
  await scan("placed card and exit");
  for (const path of Object.keys(fixtures)) await page.unroute("**/src/experiments/" + path + "*");
  await page.reload();
}

async function exercise(page, hash, scan) {
  const tap = (selector) => page.locator(selector).first().tap();
  switch (hash) {
    case "#/cookie-monster":
      await tap(".feed-button");
      await page.locator("dialog:modal").waitFor();
      await scan("consent");
      await tap("dialog button[type=button]");
      await page.evaluate(() => {
        localStorage.setItem("pages-lab:cookie-monster:v1", JSON.stringify(
          ["language", "timezone", "screen", "theme", "touch"].map(id => ({ id, label: id, value: "Example" }))
        ));
      });
      await page.reload();
      await page.locator(".crumb-token").first().waitFor();
      await scan("saved crumbs");
      await tap(".feed-button");
      await page.locator("dialog input").waitFor();
      await scan("optional text entry");
      await tap("dialog button[type=button]");
      await tap(".crumb-panel .text-button");
      break;
    case "#/confusing-ux":
      await tap(".chaos-explanation summary");
      await tap(".chaos-card .button-row button");
      for (const direction of ["up", "left"]) {
        await page.locator(".chaos-card select").selectOption(direction);
        await scan("squish " + direction);
      }
      await tap(".chaos-toolbar button");
      break;
    case "#/cant-stop":
      await tap(".game-setup button");
      await tap(".game-action");
      await scan("dice pairings");
      await tap(".pairing");
      await tap(".game-bottom button");
      await scan("turn and reset confirmation");
      break;
    case "#/local-chat":
      await tap(".lc-model-manager > button");
      await tap(".lc-chat-actions button");
      await scan("model list and rename");
      await tap(".lc-rename button[type=button]");
      await tap(".lc-chat-actions button:last-child");
      await scan("delete confirmation");
      break;
    case "#/so-clover":
      await page.locator(".sc-controls a, .sc-controls [role=alert]").first().waitFor();
      await tap(".sc-rules summary");
      await scan("setup and rules");
      await checkClover(page, scan);
      break;
    case "#/shape-lab": {
      await page.locator(".sl-maker").waitFor({timeout:15000});
      const choose = name => page.getByRole("button", {name, exact:true}).tap();
      await tap(".sl-choices [aria-expanded]");
      await choose("Prism");
      await choose("Mint");
      await choose("+ Create prism");
      await choose("Larger");
      await choose("Save build");
      for (const summary of await page.locator(".sl summary").all()) await summary.tap();
      await scan("custom prism, selected block and settings");
      await choose("Recycle");
      await choose("Undo");
      assert.ok(await page.locator(".sl-edit option").filter({ hasText:"Mint Prism" }).count());
      break;
    }
  }
}

const warnings = new Set();
async function checkWindow(browser, url, width, height) {
  const page = await browser.newPage({
    viewport: { width, height }, hasTouch: true, reducedMotion: "reduce",
  });
  page.setDefaultTimeout(6000);
  // Use system fallback fonts and never fetch models or external pages.
  await page.route("**/*", route => route.request().url().startsWith(url) ? route.continue() : route.abort());
  async function scan(state) {
    for (const issue of await page.evaluate(inspectControls)) {
      warnings.add(width + "×" + height + " " + new URL(page.url()).hash + " " + state + " — " + issue);
    }
  }
  await page.goto(url + "#/");
  assert.ok(await page.evaluate(() => matchMedia("(pointer: coarse) and (hover: none)").matches),
    "The test browser must use a coarse pointer without hover");
  const cards = page.locator(".experiment-grid a[href]");
  await cards.first().waitFor();
  const hashes = await cards.evaluateAll(links => links.map(link => link.hash));
  await page.keyboard.press("Tab");
  assert.ok(await page.locator(".skip-link:focus-visible").count(), "Skip link must be first");
  await page.keyboard.press("Enter");
  assert.ok(await page.locator("main:focus").count(), "Skip link must focus main content");
  await scan("home");
  for (const hash of hashes) {
    const link = 'a[href="' + hash + '"]';
    await page.locator(".quick-links " + link).tap();
    await page.locator(".experiment-nav " + link + '[aria-current="page"]').waitFor({ state: "attached" });
    await page.locator("main h1").waitFor();
    const toggle = page.locator(".experiment-nav button");
    if (await toggle.isVisible()) {
      await scan("collapsed");
      await toggle.tap();
    }
    for (const dest of hashes) {
      assert.ok(await page.locator('.experiment-nav a[href="' + dest + '"]').isVisible(), "Missing link to " + dest);
    }
    await scan("open");
    await exercise(page, hash, scan);
    await page.locator(".experiment-nav > a").tap();
    await cards.first().waitFor();
  }
  await page.goto(url + "#/missing-experiment");
  await page.locator("main a").waitFor();
  await scan("unknown route");
  console.log(width + "×" + height + " checked home, " + hashes.length + " experiments and unknown route");
  await page.close();
}

const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: "chrome" });
  for (const [width, height] of [[1280, 720], [960, 600], [390, 844]]) {
    try {
      await checkWindow(browser, server.resolvedUrls.local[0], width, height);
    } catch (error) {
      warnings.add(width + "×" + height + " check incomplete — " + error.message);
    }
  }
  await checkHeadset(browser,server.resolvedUrls.local[0]);
} finally {
  await browser?.close();
  await server.close();
  for (const warning of warnings) {
    console.warn((process.env.GITHUB_ACTIONS ? "::warning::" : "Warning: ") + warning.replace(/[\r\n]+/g, " "));
  }
  if (warnings.size) process.exitCode = 1;
}
console.log("Headset usability warnings: " + warnings.size);

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Exercise the actual WebXR render loop and native input events in an isolated
// page. IWER is injected here only and is never part of the site bundle.
export async function checkHeadset(browser, url) {
  const page = await browser.newPage({ viewport: { width: 800, height: 620 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  const emulator = readFileSync(
    new URL("../node_modules/iwer/build/iwer.min.js", import.meta.url),
    "utf8",
  );
  await page.addInitScript({
    content:
      emulator +
      `
    window.headset = new IWER.XRDevice(IWER.metaQuest2, { stereoEnabled: false });
    headset.installRuntime({ forceInstall: true });
    headset.position.set(0, 1.6, 0);
  `,
  });
  await page.route("**/*", (route) =>
    route.request().url().startsWith(url) ? route.continue() : route.abort(),
  );
  await page.goto(url + "#/shape-lab");
  const aim = async (x, y, down, hand = false) => {
    await page.evaluate(
      async ([x, y, down, hand]) => {
        const frame = () =>
          new Promise((resolve) =>
            headset.activeSession.requestAnimationFrame(() => resolve()),
          );
        const source = hand ? headset.hands.right : headset.controllers.right;
        source.position.set(x, y, -0.25);
        source.quaternion.set(0, 0, 0, 1);
        await frame();
        if (hand) source.updatePinchValue(down ? 1 : 0);
        else source.updateButtonValue("trigger", down ? 1 : 0);
        await frame();
        await frame();
      },
      [x, y, down, hand],
    );
  };
  const count = (n) =>
    page
      .locator(".sl-counter")
      .filter({ hasText: n + " /" })
      .waitFor();
  try {
    await count(6);
    for (const [i, mode] of ["Enter VR", "Enter passthrough"].entries()) {
      await page.getByRole("button", { name: mode, exact: true }).click();
      await page.waitForFunction(
        () => !!headset.activeSession && !!headset.appCanvas,
      );
      // At this head height the Create button is 1.544 m above the floor.
      await aim(-0.4, 1.544, true);
      await aim(-0.4, 1.544, false);
      await count(7 + i);
      // Pull a copy, drag it to the bin and release.
      await aim(-0.51, 1.185, true);
      await count(8 + i);
      await aim(0.525, 1.185, false);
      await count(7 + i);
      await page.evaluate(() => {
        headset.primaryInputMode = "hand";
      });
      await page.waitForFunction(() =>
        Array.from(headset.activeSession.inputSources).some((s) => s.hand),
      );
      await aim(-0.4, 1.544, true, true);
      await aim(-0.4, 1.544, false, true);
      await count(8 + i);
      await page.evaluate(() => {
        headset.primaryInputMode = "controller";
      });
      await page.waitForFunction(() =>
        Array.from(headset.activeSession.inputSources).some((s) => !s.hand),
      );
      // Undo the hand-created object before switching sessions.
      await aim(0, 1.544, true);
      await aim(0, 1.544, false);
      await count(7 + i);
      if (i === 1) {
        await aim(0, 1.448, true);
        await aim(0, 1.448, false);
        for (const status of ["Studio on.", "Passthrough on."]) {
          await aim(-0.4, 1.736, true);
          await aim(-0.4, 1.736, false);
          await page
            .locator(".sl-status")
            .filter({ hasText: status })
            .waitFor();
        }
      }
      await page.evaluate(() => headset.activeSession.end());
      await page.getByRole("button", { name: mode, exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
    console.log(
      "Emulated Quest 2 passed VR, AR, controller grab, recycling, hand pinch, undo and re-entry",
    );
  } finally {
    await page.close();
  }
}

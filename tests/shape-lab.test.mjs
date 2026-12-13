import { test } from "node:test";
import assert from "node:assert/strict";
import R from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import {
  Workshop,
  starter,
  defaultRecipe,
  shapes,
  limit,
  bin,
  step,
  validateScene,
} from "../src/experiments/shape-lab/physics.ts";
import {
  pitchX,
  pitchY,
  gap,
  targetIndex,
} from "../src/experiments/shape-lab/panel.ts";

await R.init();

function create(t, data = []) {
  const lab = new Workshop(data);
  t.after(() => lab.dispose());
  return lab;
}
function simulate(lab, frames) {
  for (let i = 0; i < frames; i++) lab.advance(step);
}

test("all shapes and prism extremes have finite geometry and physical colliders", (t) => {
  const lab = create(t);
  for (const shape of shapes)
    for (const sides of [3, 12]) {
      lab.create({
        ...defaultRecipe,
        shape,
        sides,
        depth: sides === 3 ? 0.5 : 2,
      });
      const p = lab.active;
      assert.ok(p.geo.getAttribute("position").array.every(Number.isFinite));
      assert.ok(p.body.mass() > 0 && Number.isFinite(p.body.mass()));
      lab.remove();
    }
});
test("the example settles, sleeps and survives save/restore", (t) => {
  const lab = create(t, starter());
  simulate(lab, 450);
  const saved = validateScene(JSON.parse(JSON.stringify(lab.snapshot())));
  assert.ok(saved[3].pos[1] > 0.26);
  assert.ok([...lab.pieces.values()].every((p) => p.body.isSleeping()));
  lab.restore([]);
  lab.restore(saved);
  assert.equal(lab.pieces.size, 6);
  assert.throws(() => validateScene([{ ...saved[0], size: 999 }]));
  assert.throws(() => validateScene([{ ...saved[0], pos: [Infinity, 0, 0] }]));
  assert.throws(() => validateScene([saved[0], saved[0]]));
});
test("a block stacks with a slow release, a dropped input cancels and bin deletion can be undone", (t) => {
  const lab = create(t);
  lab.create(defaultRecipe, new Vector3(0, 0.062, 0));
  lab.create(defaultRecipe);
  const id = lab.selected;
  assert.ok(lab.grab(id));
  assert.equal(lab.grab(1), false);
  lab.release(new Vector3(0.005, 0.21, 0));
  simulate(lab, 150);
  assert.ok(Math.abs(lab.active.body.translation().y - 0.186) < 0.005);
  lab.grab(id);
  lab.release(bin, new Vector3(200, 0, 0), true);
  assert.equal(lab.pieces.size, 2);
  assert.equal(lab.active.body.linvel().x, 0);
  lab.grab(id);
  lab.release(bin);
  assert.equal(lab.pieces.size, 1);
  lab.undo();
  assert.equal(lab.pieces.size, 2);
});
test("gravity, bounded resizing, object budget and undo history", (t) => {
  const lab = create(t);
  lab.setGravity("Float");
  lab.create(defaultRecipe, new Vector3(0, 0.5, 0));
  simulate(lab, 90);
  assert.equal(lab.active.body.translation().y, 0.5);
  lab.resize(4);
  assert.equal(lab.active.data.size, 2);
  lab.setGravity("Moon");
  simulate(lab, 45);
  assert.ok(lab.active.body.translation().y < 0.4);
  for (let i = 1; i < limit; i++) assert.ok(lab.create(defaultRecipe));
  assert.equal(lab.create(defaultRecipe), false);
  assert.equal(lab.history.length, 24);
});
test("workbench controls have 3 degree targets at default distance and gaps that never activate", () => {
  const minWidth = 2 * 1.3 * Math.tan((Math.PI * 1.5) / 180);
  assert.ok(Math.min(pitchX, pitchY) - gap >= minWidth);
  assert.ok(gap >= 0.012);
  for (let i = 0; i < 25; i++) {
    const x = pitchX * ((i % 5) + 0.5),
      y = 0.11 + pitchY * (Math.floor(i / 5) + 0.5);
    assert.equal(targetIndex(x, y), i);
    assert.equal(targetIndex(x + pitchX / 2, y), -1);
    assert.equal(targetIndex(x, y + pitchY / 2), -1);
  }
});

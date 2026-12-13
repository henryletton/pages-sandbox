import { Quaternion, Vector3 } from "three";
import {
  Workshop,
  defaultRecipe,
  gravity,
  limit,
  starter,
  storageKey,
  validateScene,
  type Recipe,
} from "./physics.ts";

export type Command =
  | "create"
  | "undo"
  | "clear"
  | "example"
  | "recycle"
  | "paint"
  | "smaller"
  | "larger"
  | "rotate"
  | "tip"
  | "left"
  | "right"
  | "back"
  | "forward"
  | "lift"
  | "drop"
  | "next"
  | "recall"
  | "gravity"
  | "snap"
  | "audio"
  | "haptics"
  | "save"
  | "restore"
  | "forget";

export class Controller {
  lab: Workshop;
  recipe = { ...defaultRecipe };
  audio = true;
  haptics = true;
  message = "Drag a block to move it, or pull a copy from the green ring.";
  confirm?: Command;
  saved = false;
  fps = 0;
  draws = 0;
  triangles = 0;
  missed = 0;
  revision = 0;
  private sound?: AudioContext;
  private lastSound = 0;
  constructor(private notify: () => void) {
    let initial = starter();
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        this.saved = true;
        initial = validateScene(JSON.parse(saved));
        this.message = "Opened your saved workshop.";
      }
    } catch {
      this.message =
        "Could not open the saved workshop. Your previous data is unchanged.";
    }
    this.lab = new Workshop(initial);
  }
  change(message?: string) {
    if (message) this.message = message;
    this.revision++;
    this.notify();
  }
  configure(recipe: Partial<Recipe>) {
    Object.assign(this.recipe, recipe);
    this.confirm = undefined;
    this.change(
      this.recipe.paint +
        " " +
        this.recipe.shape.toLowerCase() +
        " ready on the dispenser.",
    );
  }
  unlockAudio() {
    if (!this.audio || !window.AudioContext) return;
    this.sound ??= new AudioContext();
    if (this.sound.state === "suspended") void this.sound.resume();
  }
  tone(frequency: number, position = new Vector3(), gain = 0.065) {
    const ctx = this.sound;
    if (
      !this.audio ||
      !ctx ||
      ctx.state !== "running" ||
      ctx.currentTime - this.lastSound < 0.055
    )
      return;
    const now = (this.lastSound = ctx.currentTime);
    const osc = ctx.createOscillator(),
      envelope = ctx.createGain(),
      pan = ctx.createPanner();
    pan.positionX.value = position.x;
    pan.positionY.value = position.y;
    pan.positionZ.value = position.z;
    osc.type = "sine";
    osc.frequency.setValueAtTime(frequency, now);
    osc.frequency.exponentialRampToValueAtTime(frequency * 0.55, now + 0.09);
    envelope.gain.setValueAtTime(gain, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(envelope).connect(pan).connect(ctx.destination);
    osc.start();
    osc.stop(now + 0.15);
  }
  listener(pos: Vector3, forward: Vector3, up: Vector3) {
    const l = this.sound?.listener;
    if (!l?.positionX || !this.audio) return;
    l.positionX.value = pos.x;
    l.positionY.value = pos.y;
    l.positionZ.value = pos.z;
    l.forwardX.value = forward.x;
    l.forwardY.value = forward.y;
    l.forwardZ.value = forward.z;
    l.upX.value = up.x;
    l.upY.value = up.y;
    l.upZ.value = up.z;
  }
  select(id: number) {
    if (this.lab.held) return;
    this.lab.selected = id;
    this.confirm = undefined;
    const p = this.lab.active;
    this.change(
      p
        ? "Selected " + p.data.paint + " " + p.data.shape.toLowerCase() + "."
        : "Choose a shape.",
    );
  }
  act(action: Command) {
    const l = this.lab,
      p = l.active;
    if (l.held) return this.change("Release the block first.");
    if (
      ["clear", "example", "restore", "forget"].includes(action) &&
      action !== this.confirm
    ) {
      this.confirm = action;
      return this.change("Select " + action + " again to confirm.");
    }
    this.confirm = undefined;
    this.unlockAudio();
    switch (action) {
      case "create":
        if (!l.create(this.recipe))
          return this.change(
            "Recycle a block first. The limit is " + limit + ".",
          );
        this.tone(585);
        return this.change(
          "Added " +
            this.recipe.paint +
            " " +
            this.recipe.shape.toLowerCase() +
            ".",
        );
      case "undo":
        if (!l.history.length) return this.change("Nothing to undo.");
        l.undo();
        return this.change("Last change undone.");
      case "clear":
      case "example":
        l.remember();
        l.restore(action === "clear" ? [] : starter());
        return this.change(
          action === "clear" ? "Bench cleared." : "Example restored.",
        );
      case "save":
      case "restore":
      case "forget":
        try {
          if (action === "save") {
            localStorage.setItem(storageKey, JSON.stringify(l.snapshot()));
            this.saved = true;
            return this.change("Saved on this device.");
          }
          if (action === "forget") {
            localStorage.removeItem(storageKey);
            this.saved = false;
            return this.change("Local save removed.");
          }
          const blocks = validateScene(
            JSON.parse(localStorage.getItem(storageKey) ?? "null"),
          );
          l.remember();
          l.restore(blocks);
          return this.change("Opened local save.");
        } catch {
          return this.change(
            "Local storage or save data unavailable. You can keep building.",
          );
        }
      case "snap":
        l.snap = !l.snap;
        return this.change(l.snap ? "Grid snapping on." : "Grid snapping off.");
      case "gravity": {
        const modes = Object.keys(gravity) as (keyof typeof gravity)[];
        l.setGravity(modes[(modes.indexOf(l.gravity) + 1) % modes.length]);
        return this.change(l.gravity + " gravity.");
      }
      case "audio":
        this.audio = !this.audio;
        this.unlockAudio();
        this.tone(380);
        return this.change();
      case "haptics":
        this.haptics = !this.haptics;
        return this.change();
      case "next": {
        const ids = Array.from(l.pieces.keys());
        return this.select(
          ids[(ids.indexOf(l.selected) + 1) % ids.length] ?? 0,
        );
      }
    }
    if (!p) return this.change("Select a block first.");
    if (action === "recycle") {
      l.remove();
      this.tone(220);
      return this.change("Recycled. Undo to bring it back.");
    }
    l.remember();
    const pos = new Vector3().copy(p.body.translation());
    const rot = new Quaternion().copy(p.body.rotation());
    switch (action) {
      case "paint":
        p.data.paint = this.recipe.paint;
        return this.change("Repainted " + this.recipe.paint + ".");
      case "larger":
      case "smaller":
        l.resize(p.data.size + (action === "larger" ? 0.25 : -0.25));
        break;
      case "rotate":
      case "tip":
        rot.premultiply(
          new Quaternion().setFromAxisAngle(
            new Vector3(
              action === "tip" ? 1 : 0,
              action === "rotate" ? 1 : 0,
              0,
            ),
            Math.PI / 4,
          ),
        );
        p.body.setRotation(rot, true);
        break;
      case "back":
        pos.z -= 0.062;
        break;
      case "forward":
        pos.z += 0.062;
        break;
      case "left":
        pos.x -= 0.062;
        break;
      case "right":
        pos.x += 0.062;
        break;
      case "recall":
        pos.set(0, 0, 0.18);
        break;
      case "lift":
        pos.y += 0.14;
        break;
      case "drop":
        break;
    }
    if (action !== "lift") pos.copy(l.landing(pos));
    p.body.setTranslation(pos, true);
    p.body.setLinvel(new Vector3(), true);
    p.body.setAngvel(new Vector3(), true);
    this.change(p.data.shape + " · " + Math.round(p.data.size * 100) + "%");
  }
  dispose() {
    void this.sound?.close();
    this.lab.dispose();
  }
}

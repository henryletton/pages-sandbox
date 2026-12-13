import {
  CanvasTexture,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import {
  paints,
  materials,
  shapes,
  type Paint,
  type Shape,
} from "./physics.ts";
import type { Command, Controller } from "./controller.ts";

export const pitchX = 0.2,
  pitchY = 0.096,
  gap = 0.016;
export const panelWidth = pitchX * 5,
  panelHeight = pitchY * 5 + 0.12;
export function targetIndex(x: number, y: number) {
  const row = Math.floor((y - 0.11) / pitchY);
  const col = Math.floor(x / pitchX);
  if (
    row < 0 ||
    row >= 5 ||
    col < 0 ||
    col >= 5 ||
    Math.abs(x - (col + 0.5) * pitchX) > (pitchX - gap) / 2 ||
    Math.abs(y - 0.11 - (row + 0.5) * pitchY) > (pitchY - gap) / 2
  )
    return -1;
  return row * 5 + col;
}

type Key = {
  label: string;
  action: () => void;
  active?: boolean;
  colour?: Paint;
};
type Page = "Build" | "Shapes" | "Tools" | "Edit" | "XR" | "Room";
export interface PanelHost {
  mixed: boolean;
  transparent: boolean;
  mapping: boolean;
  pinned: boolean;
  debug: boolean;
  stats: string[];
  roomAction(action: string): void;
}

export class Panel {
  page: Page = "Build";
  private canvas = document.createElement("canvas");
  private texture = new CanvasTexture(this.canvas);
  mesh = new Mesh(
    new PlaneGeometry(panelWidth, panelHeight),
    new MeshBasicMaterial({ map: this.texture }),
  );
  private keys: Key[] = [];
  private revision = -1;
  private lastHit = -1;
  private lastTime = 0;
  private tip = "Grab the sample on the left or select Create.";
  private c: Controller;
  private host: PanelHost;
  constructor(c: Controller, host: PanelHost) {
    this.c = c;
    this.host = host;
    this.canvas.width = 1600;
    this.canvas.height = 960;
    this.texture.colorSpace = SRGBColorSpace;
    this.mesh.position.set(0, 0.61, -0.51);
    this.mesh.name = "Workshop controls";
  }
  press(i: number) {
    if (!this.keys[i]) return;
    this.c.tone(550, this.mesh.position);
    this.keys[i].action();
    this.tip = "";
    this.revision = -1;
  }
  hint(text: string) {
    this.tip = text;
    this.revision = -1;
  }
  private controls(): Key[] {
    const c = this.c,
      l = c.lab,
      h = this.host,
      r = c.recipe;
    const page = (to: Page, label = to as string) => ({
      label,
      action: () => {
        this.page = to;
        c.confirm = undefined;
      },
    });
    const cmd = (label: string, action: Command, active = false) => ({
      label: c.confirm === action ? "Confirm?" : label,
      action: () => c.act(action),
      active,
    });
    const room = (label: string, code: string, active = false) => ({
      label,
      action: () => h.roomAction(code),
      active,
    });
    const shape = (s: Shape) => ({
      label: s,
      action: () => c.configure({ shape: s }),
      active: r.shape === s,
    });
    const palette = (Object.keys(paints) as Paint[]).map((p) => ({
      label: p,
      action: () => c.configure({ paint: p }),
      active: r.paint === p,
      colour: p,
    }));
    const gravity = cmd(l.gravity, "gravity");
    const snap = cmd(l.snap ? "Snap on" : "Snap off", "snap", l.snap);
    const end = room("Exit XR", "exit");
    const nav = [page("Build"), page("Edit"), page("Tools"), page("Room"), end];
    switch (this.page) {
      case "Build":
        return [
          ...shapes.slice(0, 5).map(shape),
          ...palette,
          page("Shapes", "More shapes"),
          page("Shapes", r.material),
          cmd("Create", "create", true),
          cmd("Next block", "next"),
          cmd("Undo", "undo"),
          snap,
          gravity,
          page("Edit"),
          page("Tools"),
          page("Room"),
          page("XR", "Diagnostics"),
          end,
        ];
      case "Shapes":
        return [
          ...shapes.map(shape),
          cmd("Create", "create", true),
          ...materials.map((material) => ({
            label: material,
            active: r.material === material,
            action: () => c.configure({ material }),
          })),
          page("Build", "Colours"),
          ...[-1, 1].map((d) => ({
            label: (d < 0 ? "−" : "+") + " Sides " + r.sides,
            action: () =>
              c.configure({
                shape: "Prism",
                sides: Math.min(12, Math.max(3, r.sides + d)),
              }),
          })),
          ...[-1, 1].map((d) => ({
            label: (d < 0 ? "−" : "+") + " Depth " + r.depth,
            action: () =>
              c.configure({
                shape: "Prism",
                depth: Math.min(2, Math.max(0.5, r.depth + d * 0.25)),
              }),
          })),
          cmd("Undo", "undo"),
          ...nav,
        ];
      case "Edit":
        return [
          cmd("Next block", "next"),
          cmd("Retrieve", "recall"),
          cmd("Smaller", "smaller"),
          cmd("Larger", "larger"),
          cmd("Rotate", "rotate"),
          cmd("Left", "left"),
          cmd("Right", "right"),
          cmd("Away", "back"),
          cmd("Closer", "forward"),
          cmd("Tip", "tip"),
          ...palette,
          cmd("Repaint", "paint"),
          cmd("Recycle", "recycle"),
          ...nav,
        ];
      case "Tools":
        return [
          cmd("Save", "save"),
          cmd("Restore", "restore"),
          cmd("Forget", "forget"),
          cmd("Undo", "undo"),
          cmd("Clear", "clear"),
          cmd("Example", "example"),
          cmd("Sound", "audio", c.audio),
          cmd("Haptics", "haptics", c.haptics),
          snap,
          gravity,
          page("XR", "Diagnostics"),
          ...nav,
        ];
      case "Room":
        return [
          room("Centre", "centre"),
          room("Higher", "up"),
          room("Lower", "down"),
          room("Closer", "near"),
          room("Further", "far"),
          ...(h.mixed
            ? [
                room(h.transparent ? "Studio" : "Passthrough", "toggle"),
                room("Find table", "surface"),
                room("Surfaces", "mapping", h.mapping),
                room("Pin here", "pin", h.pinned),
                room("Unpin", "unpin"),
                room("Load pin", "restore-pin"),
              ]
            : []),
          page("XR", "Diagnostics"),
          ...nav,
        ];
      case "XR":
        return [room("Tracking", "debug", h.debug), ...nav];
    }
  }
  draw(hit: number, now: number) {
    if (
      this.revision === this.c.revision &&
      this.lastHit === hit &&
      (this.page !== "XR" || now - this.lastTime < 500)
    )
      return;
    this.lastTime = now;
    this.revision = this.c.revision;
    this.lastHit = hit;
    this.keys = this.controls();
    const ctx = this.canvas.getContext("2d")!;
    ctx.setTransform(1600, 0, 0, 1600, 0, 0);
    ctx.fillStyle = "#153632";
    ctx.fillRect(0, 0, panelWidth, panelHeight);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = "bold 0.036px sans-serif";
    const p = this.c.lab.active,
      r = this.c.recipe;
    const title =
      this.page === "Edit" && p
        ? p.data.paint +
          " " +
          p.data.shape +
          "  " +
          Math.round(p.data.size * 100) +
          "%"
        : r.paint + " " + r.shape + " / " + r.material;
    ctx.fillStyle = "#d8f8ad";
    ctx.fillText(
      "Shape Lab   /   " + this.page + "     ·     " + title,
      0.018,
      0.034,
      0.96,
    );
    ctx.font = "0.028px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(this.tip || this.c.message, 0.018, 0.082, 0.96);
    this.keys.forEach((k, i) => {
      const x = ((i % 5) + 0.5) * pitchX,
        y = 0.11 + (Math.floor(i / 5) + 0.5) * pitchY;
      ctx.fillStyle = i === hit ? "#ffe493" : k.active ? "#c2ef8c" : "#f5f6ee";
      ctx.beginPath();
      ctx.roundRect(
        x - (pitchX - gap) / 2,
        y - (pitchY - gap) / 2,
        pitchX - gap,
        pitchY - gap,
        0.012,
      );
      ctx.fill();
      if (k.colour) {
        ctx.fillStyle = paints[k.colour];
        ctx.beginPath();
        ctx.arc(x - 0.06, y, 0.022, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#456058";
        ctx.lineWidth = 0.001;
        ctx.stroke();
      }
      ctx.font = "bold 0.028px sans-serif";
      ctx.fillStyle = "#16352f";
      ctx.textAlign = "center";
      ctx.fillText(
        k.label,
        x + (k.colour?.length ? 0.024 : 0),
        y,
        k.colour?.length ? 0.113 : 0.17,
      );
    });
    if (this.page === "XR") {
      ctx.textAlign = "left";
      ctx.fillStyle = "white";
      ctx.font = "0.023px sans-serif";
      this.host.stats
        .slice(0, 7)
        .forEach((line, i) =>
          ctx.fillText(line, 0.02, 0.325 + i * 0.039, 0.96),
        );
    }
    this.texture.needsUpdate = true;
  }
}

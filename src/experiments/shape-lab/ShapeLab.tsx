import { useEffect, useReducer, useRef, useState } from "react";
import R from "@dimforge/rapier3d-compat";
import {
  limit,
  materials,
  paints,
  shapes,
  type Paint,
  type Shape,
} from "./physics.ts";
import type { Command } from "./controller.ts";
import { start, type Runtime } from "./runtime.ts";
import "./shape-lab.css";

let init: Promise<void> | undefined;
const shortcuts: Record<string, Command> = {
  Enter: "create",
  ArrowUp: "back",
  ArrowDown: "forward",
  ArrowLeft: "left",
  ArrowRight: "right",
  Delete: "recycle",
  r: "rotate",
  t: "tip",
  "+": "larger",
  "=": "larger",
  "-": "smaller",
  z: "undo",
};
const paths: Record<Shape, string> = {
  Cube: "M3 7 12 2 21 7 21 17 12 22 3 17Z M3 7 12 12 21 7 M12 12V22",
  Ball: "M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12 M6 10Q7 6 11 6",
  Cylinder: "M3 6C3 1 21 1 21 6V18C21 23 3 23 3 18Z M3 6C3 11 21 11 21 6",
  Pyramid: "M2 17 12 2 22 17 10 22Z M12 2 10 22",
  Brick: "M1 10 14 4 23 8 23 15 10 21 1 17Z M1 10 10 14 23 8 M10 14V21",
  Cone: "M3 17 12 2 21 17C22 23 2 23 3 17Z M3 17Q12 12 21 17",
  Prism:
    "M3 6 7 2H17L21 6V18L17 22H7L3 18Z M3 6 7 10H17L21 6 M7 10V22 M17 10V22",
  Dodecahedron:
    "M12 1 21 6 22 16 12 23 2 16 3 6Z M12 6 18 10 16 17 8 17 6 10Z M12 1V6 M21 6 18 10 M3 6 6 10 M16 17 22 16 M8 17 2 16",
  Icosahedron:
    "M12 1 22 7 21 18 12 23 3 18 2 7Z M12 1 7 15H17Z M2 7 7 15 12 23 17 15 22 7 M3 18 7 15 M21 18 17 15",
};

export default function ShapeLab() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [runtime, setRuntime] = useState<Runtime>();
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [, refresh] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    let closed = false,
      instance: Runtime | undefined;
    init ??= R.init();
    void init
      .then(() => {
        if (!closed) {
          instance = start(canvas.current!, refresh);
          setRuntime(instance);
        }
      })
      .catch((error) => {
        console.error(error);
        if (!closed) setFailed(true);
      });
    return () => {
      closed = true;
      instance?.dispose();
    };
  }, []);
  const c = runtime?.c,
    state = runtime?.state,
    lab = c?.lab,
    p = lab?.active;
  const button = (
    cmd: Command,
    label: string,
    disabled = false,
    pressed?: boolean,
  ) => (
    <button
      key={cmd}
      disabled={disabled}
      aria-pressed={pressed}
      onClick={() => c?.act(cmd)}
    >
      {c?.confirm === cmd ? "Confirm " + label.toLowerCase() + "?" : label}
    </button>
  );
  function shape(s: Shape) {
    return (
      <button
        className="sl-shape"
        key={s}
        aria-pressed={c?.recipe.shape === s}
        onClick={() => c?.configure({ shape: s })}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d={paths[s]} />
        </svg>
        {s}
      </button>
    );
  }
  return (
    <div className="sl wrap">
      <div className="sl-intro">
        <div>
          <p className="eyebrow">EXPERIMENT 06 / WEBXR + PHYSICS</p>
          <h1>
            Shape <em>Lab</em>
          </h1>
          <p>
            Pull a shape from the green ring. Stack it, stretch it or drop it in
            the bin.
          </p>
        </div>
        {runtime && state && (
          <div className="sl-entry">
            {state.session ? (
              <button onClick={() => void state.session?.end()}>Exit XR</button>
            ) : (
              <>
                {state.vr && (
                  <button
                    className="sl-primary"
                    disabled={state.busy}
                    onClick={() => void runtime.enter(false)}
                  >
                    Enter VR
                  </button>
                )}
                {state.ar && (
                  <button
                    disabled={state.busy}
                    onClick={() => void runtime.enter(true)}
                  >
                    Enter passthrough
                  </button>
                )}
                {!state.vr && !state.ar && (
                  <span>On-screen mode · Open in a WebXR headset for VR.</span>
                )}
              </>
            )}
          </div>
        )}
      </div>
      <div className="sl-layout">
        <div className="sl-stage">
          <div className="sl-viewport">
            <canvas
              tabIndex={0}
              ref={canvas}
              aria-label="3D workbench"
              aria-describedby="sl-guide"
              onKeyDown={(e) => {
                if (e.altKey || e.ctrlKey || e.metaKey || e.key === "Tab")
                  return;
                const action = e.key === " " ? "next" : shortcuts[e.key];
                if (action && c) {
                  e.preventDefault();
                  c.act(action);
                }
              }}
            />
            {!runtime && (
              <p className="sl-loading" role="status">
                {failed
                  ? "The workshop needs WebGL 2 and WebAssembly. Check browser graphics support."
                  : "Preparing the workbench…"}
              </p>
            )}
            {lab && (
              <span className="sl-counter">
                {lab.pieces.size} / {limit} blocks
              </span>
            )}
          </div>
          {runtime && c && lab && (
            <>
              <div
                className="sl-row sl-camera"
                aria-label="View controls"
                role="group"
              >
                {(
                  [
                    ["left", "↶", "Orbit left"],
                    ["right", "↷", "Orbit right"],
                    ["out", "−", "Zoom out"],
                    ["in", "+", "Zoom in"],
                    ["above", "Top view", "Toggle top view"],
                    ["reset", "Reset view", "Reset view"],
                  ] as const
                ).map(([id, label, name]) => (
                  <button
                    key={id}
                    title={name}
                    aria-label={name}
                    onClick={() => runtime.view(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p role="status" className="sl-status">
                {c.message}
              </p>
              <div className="sl-row sl-strip">
                {button("undo", "Undo", !lab.history.length)}
                {button("snap", "Grid snap", false, lab.snap)}
                {button("gravity", "Gravity · " + lab.gravity)}
                {button("save", "Save build")}
              </div>
            </>
          )}
        </div>
        {c && lab && (
          <section className="sl-maker">
            <h2>Make a shape</h2>
            <div className="sl-choices">
              {shapes.slice(0, 5).map(shape)}
              <button aria-expanded={more} onClick={() => setMore(!more)}>
                {more ? "− Less" : "+ More"}
              </button>
            </div>
            {more && (
              <div className="sl-more">{shapes.slice(5).map(shape)}</div>
            )}
            {c.recipe.shape === "Prism" && (
              <div className="sl-row">
                <label>
                  Sides
                  <select
                    value={c.recipe.sides}
                    onChange={(e) => c.configure({ sides: +e.target.value })}
                  >
                    {Array.from({ length: 10 }, (_, i) => (
                      <option key={i}>{i + 3}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Depth
                  <select
                    value={c.recipe.depth}
                    onChange={(e) => c.configure({ depth: +e.target.value })}
                  >
                    {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((v) => (
                      <option key={v} value={v}>
                        {v}×
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <h3>
              Colour <span>{c.recipe.paint}</span>
            </h3>
            <div className="sl-swatches">
              {(Object.keys(paints) as Paint[]).map((paint) => (
                <button
                  key={paint}
                  aria-label={paint}
                  title={paint}
                  aria-pressed={paint === c.recipe.paint}
                  onClick={() => c.configure({ paint })}
                >
                  <span style={{ backgroundColor: paints[paint] }} />
                </button>
              ))}
            </div>
            <label className="sl-material">
              Material
              <select
                value={c.recipe.material}
                onChange={(e) =>
                  c.configure({ material: materials[e.target.selectedIndex] })
                }
              >
                {materials.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <button
              className="sl-primary"
              disabled={lab.pieces.size >= limit}
              onClick={() => c.act("create")}
            >
              + Create {c.recipe.shape.toLowerCase()}
            </button>
          </section>
        )}
      </div>
      {c && lab && (
        <>
          <section className="sl-edit">
            <div className="sl-row">
              <h2>Adjust a block</h2>
              <select
                aria-label="Selected block"
                value={lab.selected}
                onChange={(e) => c.select(+e.target.value)}
              >
                <option value="0">Select a block</option>
                {Array.from(lab.pieces.values(), ({ data: b }) => (
                  <option key={b.id} value={b.id}>
                    #{b.id} · {b.paint} {b.shape}
                  </option>
                ))}
              </select>
              {p && (
                <span>
                  {p.data.material} · {Math.round(100 * p.data.size)}% ·{" "}
                  {p.body.mass().toFixed(2)} kg
                </span>
              )}
            </div>
            <div className="sl-row">
              {button("left", "← Left", !p)}
              {button("right", "Right →", !p)}
              {button("back", "Away", !p)}
              {button("forward", "Closer", !p)}
              {button("rotate", "Rotate", !p)}
              {button("tip", "Tip", !p)}
              {button("smaller", "Smaller", !p)}
              {button("larger", "Larger", !p)}
              {button("paint", "Repaint", !p)}
              {button("recall", "Retrieve", !p)}
              {button("recycle", "Recycle", !p)}
            </div>
          </section>
          <details>
            <summary>Workshop settings &amp; saves</summary>
            <p>
              Save stores one build in this browser. A new save replaces it.
              Unsaved changes last until you leave.
            </p>
            <div className="sl-row">
              {button("restore", "Restore", !c.saved)}
              {button("forget", "Forget save", !c.saved)}
              {button("example", "Example")}
              {button("clear", "Clear", !lab.pieces.size)}
              {button("audio", "Sound", false, c.audio)}
              {button("haptics", "Haptics", false, c.haptics)}
            </div>
          </details>
          <details>
            <summary>How to build on screen and in a headset</summary>
            <p id="sl-guide">
              Drag a block to place it on the grid. Drag empty space to orbit.
              Select a block in the list to adjust it without dragging. With the
              canvas focused, use Space to select the next block, arrows to
              move, Enter to create, R to rotate, T to tip, + or − to resize,
              Delete to recycle and Z to undo.
            </p>
            <p>
              In a headset, use a trigger or pinch to choose controls. Grip or
              pinch nearby blocks, or point and hold to move one at a distance.
              Release gently to stack or quickly to throw. Hold with both hands
              to resize. Edit has one-handed controls. Room adjusts the bench
              for seated or standing use.
            </p>
            <p>
              Clear your physical space. The bench is virtual. Enter passthrough
              to switch between the studio and your room. Find table places the
              bench at the green ring when you look at a detected surface and
              select. Surfaces enables room collisions where available. Pin here
              saves the bench position separately from the build if your headset
              supports it. Use Unpin to remove it.
            </p>
          </details>
          <details>
            <summary>WebXR diagnostics</summary>
            <p>
              VR {state?.vr ? "available" : "unavailable"} · Passthrough{" "}
              {state?.ar ? "available" : "unavailable"} ·{" "}
              {window.isSecureContext
                ? "Secure context"
                : "HTTPS required for XR"}
            </p>
            <p>
              {lab.world.bodies.len()} bodies ·{" "}
              {
                Array.from(lab.pieces.values()).filter((o) =>
                  o.body.isSleeping(),
                ).length
              }{" "}
              sleeping · {c.draws} draws · {c.triangles.toLocaleString()}{" "}
              triangles
            </p>
            <p>
              Open Diagnostics inside the headset for live frame timing, input
              sources, room data and session features. Tracking reveals mapped
              collision surfaces.
            </p>
          </details>
        </>
      )}
    </div>
  );
}

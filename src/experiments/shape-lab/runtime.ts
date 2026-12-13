import * as T from "three";
import { Controller } from "./controller.ts";
import { bin, dispenser, inBin } from "./physics.ts";
import { buildScene } from "./scene.ts";
import { Immersive } from "./immersive.ts";

export function start(canvas: HTMLCanvasElement, notify: () => void) {
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
  });
  const c = new Controller(notify);
  const lab = c.lab;
  const studio = buildScene(lab);
  const { scene, ghost } = studio;
  renderer.xr.enabled = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.setClearColor(0x000000, 0);
  const camera = new T.PerspectiveCamera(39, 1, 0.015, 12);
  const outline = new T.Box3Helper(new T.Box3(), 0x174e47);
  studio.base.add(outline);
  const state = {
    vr: false,
    ar: false,
    busy: false,
    session: null as XRSession | null,
    mixed: false,
  };
  let xr: Immersive | undefined;
  let disposed = false;
  let yaw = 0.19,
    pitch = 0.41,
    zoom = 1;
  let deskDistance = 1.5;
  let dirty = true;
  const target = new T.Vector3(0, 0.08, 0);
  function updateView() {
    camera.position
      .setFromSphericalCoords(deskDistance / zoom, Math.PI / 2 - pitch, yaw)
      .add(target);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    c.listener(
      camera.position,
      camera.getWorldDirection(new T.Vector3()),
      camera.up,
    );
    dirty = true;
  }
  function size() {
    if (renderer.xr.isPresenting || !canvas.clientHeight || !canvas.clientWidth)
      return;
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    deskDistance = Math.max(1.32, 2.32 / camera.aspect);
    renderer.setPixelRatio(Math.min(1.6, window.devicePixelRatio));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    updateView();
  }
  const observer = new ResizeObserver(size);
  observer.observe(canvas);
  size();
  function view(cmd: string) {
    if (cmd === "reset") {
      yaw = 0.19;
      pitch = 0.41;
      zoom = 1;
    }
    if (cmd === "in" || cmd === "out")
      zoom = T.MathUtils.clamp(zoom + (cmd === "in" ? 0.16 : -0.16), 0.78, 2.1);
    if (cmd === "left" || cmd === "right") yaw += cmd === "left" ? -0.38 : 0.38;
    if (cmd === "above") pitch = pitch > 1.35 ? 0.41 : 1.52;
    updateView();
  }
  const raycaster = new T.Raycaster();
  const plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
  let drag:
    | {
        pointer: number;
        x: number;
        y: number;
        offset: T.Vector3;
        pos: T.Vector3;
        moved: boolean;
        id: number;
      }
    | undefined;
  function ray(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
      new T.Vector2(
        (2 * (e.clientX - r.left)) / r.width - 1,
        1 - (2 * (e.clientY - r.top)) / r.height,
      ),
      camera,
    );
    return raycaster.ray;
  }
  function down(e: PointerEvent) {
    if (drag || state.session || e.button !== 0) return;
    c.unlockAudio();
    const r = ray(e),
      hit = studio.pick(r);
    const pos = new T.Vector3(),
      offset = new T.Vector3();
    if (hit) {
      if (hit.id === -1) {
        if (!lab.create(c.recipe, dispenser)) {
          c.change("Recycle a block to make space.");
          return;
        }
        c.confirm = undefined;
      } else c.select(hit.id);
      pos.copy(lab.active!.body.translation());
      plane.constant = -pos.y;
      const point = r.intersectPlane(plane, new T.Vector3());
      if (point) offset.copy(pos).sub(point);
      if (hit.id === -1) lab.grab(lab.selected, false);
      c.tone(440, pos);
    }
    drag = {
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      offset,
      pos,
      moved: false,
      id: hit?.id ?? 0,
    };
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = "grabbing";
    dirty = true;
  }
  function move(e: PointerEvent) {
    if (state.session) return;
    const r = ray(e);
    if (!drag) {
      const hit = studio.pick(r);
      studio.hover.clear();
      if (hit) studio.hover.add(hit.id);
      canvas.style.cursor = hit ? "grab" : "move";
      dirty = true;
      return;
    }
    if (drag.pointer !== e.pointerId) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved && drag.id > 0) lab.grab(drag.id);
    drag.moved = true;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (!lab.held) {
      yaw -= dx * 0.008;
      pitch = T.MathUtils.clamp(pitch + dy * 0.006, 0.2, 1.54);
      updateView();
      return;
    }
    const pos = r.intersectPlane(plane, new T.Vector3());
    if (!pos) return;
    pos.add(drag.offset);
    pos.x = T.MathUtils.clamp(pos.x, -0.61, 0.61);
    pos.z = T.MathUtils.clamp(pos.z, -0.33, 0.33);
    const trash = inBin(new T.Vector3(pos.x, bin.y, pos.z));
    const landing = lab.landing(pos);
    ghost.visible = !trash;
    ghost.geometry = lab.active!.geo;
    ghost.scale.setScalar(lab.active!.data.size);
    ghost.position.copy(landing);
    ghost.quaternion.copy(lab.active!.body.rotation());
    studio.rim.material.color.setHex(trash ? 0xcfff6c : 0xffc397);
    drag.pos.copy(trash ? bin : landing).y += 0.075;
    lab.move(drag.pos);
  }
  function finish(cancel = false) {
    if (!drag) return;
    const d = drag;
    drag = undefined;
    if (lab.held) {
      if (cancel) {
        const id = lab.selected;
        lab.undo();
        if (d.id > 0) c.select(id);
      } else {
        if (!d.moved) d.pos.copy(lab.landing(new T.Vector3(0, 0, 0.2)));
        lab.release(d.pos);
        c.change(
          lab.active
            ? "Placed. Select another block or adjust this one."
            : "Recycled. Undo to recover.",
        );
      }
    }
    canvas.style.cursor = "grab";
    studio.hover.clear();
    studio.rim.material.color.setHex(0xffc397);
    ghost.visible = false;
    dirty = true;
  }
  const up = (e: PointerEvent) => {
    if (drag?.pointer === e.pointerId) finish(e.type !== "pointerup");
  };
  const leave = () => {
    studio.hover.clear();
    dirty = true;
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("lostpointercapture", up);
  canvas.addEventListener("pointercancel", up);

  lab.impact = (p, v) => {
    if (v > 0.08)
      c.tone(
        { Wood: 265, Rubber: 160, Metal: 760, Foam: 115 }[p.data.material],
        new T.Vector3().copy(p.body.translation()),
        Math.min(0.1, 0.022 * v),
      );
  };
  let previous = 0,
    frames = 0,
    late = 0,
    since = 0,
    revision = -1;
  renderer.setAnimationLoop((now, frame) => {
    const dt = (now - previous) / 1000;
    previous = now;
    if (disposed || (!frame && document.hidden) || (frame && !xr)) return;
    if (frame && xr && !xr.update(now, frame)) return;
    if (!frame && !dirty && revision === c.revision && !drag && lab.resting())
      return;
    if (dt > 0) lab.advance(dt);
    dirty = false;
    revision = c.revision;
    studio.sync(c.recipe);
    outline.visible = !!lab.active && !lab.held && !frame;
    if (outline.visible)
      outline.box.copy(lab.bounds(lab.active!)).expandByScalar(0.005);
    renderer.render(scene, camera);
    frames++;
    if (dt > 1.5 / (state.session?.frameRate ?? 60)) late++;
    if (now - since > 1000) {
      c.fps = Math.round((1000 * frames) / (now - since));
      c.missed = late;
      c.draws = renderer.info.render.calls;
      c.triangles = renderer.info.render.triangles;
      frames = late = 0;
      since = now;
      notify();
      if (frame && c.missed > 12 && c.fps > 0)
        renderer.shadowMap.enabled = false;
    }
  });
  async function detect() {
    const api = navigator.xr;
    if (!api) return;
    const supported = (mode: XRSessionMode) =>
      api.isSessionSupported(mode).catch(() => false);
    [state.vr, state.ar] = await Promise.all([
      supported("immersive-vr"),
      supported("immersive-ar"),
    ]);
    if (!disposed) notify();
  }
  void detect();
  navigator.xr?.addEventListener("devicechange", detect);
  const ended = () => {
    xr?.dispose();
    xr = undefined;
    state.session = null;
    renderer.shadowMap.enabled = true;
    previous = since = performance.now();
    frames = late = 0;
    if (!disposed) {
      size();
      c.change("Back at your bench. Save to keep this build.");
    }
  };
  async function enter(mixed: boolean) {
    if (!navigator.xr || state.busy || state.session) return;
    finish(true);
    c.unlockAudio();
    state.busy = true;
    notify();
    let session: XRSession | undefined;
    try {
      const options: XRSessionInit = {
        optionalFeatures: [
          "local-floor",
          "bounded-floor",
          "hand-tracking",
          "layers",
        ],
      };
      if (mixed) {
        options.optionalFeatures!.push(
          "plane-detection",
          "mesh-detection",
          "hit-test",
          "anchors",
          "light-estimation",
          "depth-sensing",
        );
        options.depthSensing = {
          usagePreference: ["gpu-optimized"],
          dataFormatPreference: ["float32"],
        };
      }
      session = await navigator.xr.requestSession(
        mixed ? "immersive-ar" : "immersive-vr",
        options,
      );
      if (disposed) {
        await session.end();
        return;
      }
      state.session = session;
      state.mixed = mixed;
      const floor = await session.requestReferenceSpace("local-floor").then(
        () => true,
        () => false,
      );
      if (disposed) return;
      renderer.xr.setReferenceSpaceType(floor ? "local-floor" : "local");
      renderer.xr.setFramebufferScaleFactor(0.92);
      await renderer.xr.setSession(session);
      if (disposed) return;
      xr = new Immersive(
        c,
        studio,
        session,
        renderer.xr.getReferenceSpace()!,
        mixed,
        floor,
        renderer,
      );
      session.addEventListener("end", ended, { once: true });
      previous = since = performance.now();
      frames = late = 0;
    } catch {
      if (session) await session.end().catch(() => {});
      state.session = null;
      if (!disposed)
        c.change(
          "Could not enter " +
            (mixed ? "passthrough" : "VR") +
            ". Check headset permissions or keep using the preview.",
        );
    } finally {
      state.busy = false;
      if (!disposed) notify();
    }
  }
  return {
    c,
    state,
    enter,
    view,
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      navigator.xr?.removeEventListener("devicechange", detect);
      state.session?.removeEventListener("end", ended);
      void state.session?.end().catch(() => {});
      xr?.dispose();
      observer.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("lostpointercapture", up);
      canvas.removeEventListener("pointercancel", up);
      studio.dispose();
      renderer.dispose();
      c.dispose();
    },
  };
}
export type Runtime = ReturnType<typeof start>;

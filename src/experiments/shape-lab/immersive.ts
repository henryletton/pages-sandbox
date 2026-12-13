import * as T from "three";
import type { Controller } from "./controller.ts";
import { dispenser, inBin } from "./physics.ts";
import { Panel, panelHeight, panelWidth, targetIndex } from "./panel.ts";
import { Room } from "./room.ts";
import { disposeTree, type Studio } from "./scene.ts";

const white = 0xfffbea,
  lime = 0xcfff6c;
const forward = new T.Vector3(0, 0, -1);
const buttonPlane = new T.Plane(new T.Vector3(0, 0, 1), 0.51);

function pointer() {
  const group = new T.Group();
  const beam = new T.Line(
    new T.BufferGeometry().setFromPoints([new T.Vector3(), forward]),
    new T.LineBasicMaterial({ color: white, transparent: true, opacity: 0.62 }),
  );
  const dot = new T.Mesh(
    new T.SphereGeometry(0.007, 10, 8),
    new T.MeshBasicMaterial({ color: lime }),
  );
  const shell = new T.MeshStandardMaterial({ color: 0xf7f3df });
  const grip = new T.Mesh(new T.CapsuleGeometry(0.021, 0.067, 4, 10), shell);
  const crown = new T.Mesh(
    new T.CylinderGeometry(0.034, 0.022, 0.036, 20),
    shell,
  );
  const pad = new T.Mesh(
    new T.CylinderGeometry(0.031, 0.031, 0.007, 20),
    new T.MeshStandardMaterial({ color: 0x264540 }),
  );
  const stick = new T.Mesh(
    new T.CylinderGeometry(0.009, 0.006, 0.012, 12),
    shell,
  );
  const ring = new T.Mesh(new T.TorusGeometry(0.048, 0.005, 8, 28), shell);
  crown.position.y = 0.04;
  pad.position.y = 0.06;
  stick.position.set(-0.009, 0.07, 0.005);
  ring.position.y = 0.067;
  ring.rotation.x = Math.PI / 2;
  grip.add(crown, pad, stick, ring);
  const joints = new T.InstancedMesh(
    new T.SphereGeometry(1, 8, 6),
    new T.MeshBasicMaterial({ color: 0xffe7ba }),
    25,
  );
  const bones = new T.InstancedMesh(
    new T.CylinderGeometry(1, 1, 1, 8),
    new T.MeshStandardMaterial({ color: 0xffe7ba }),
    24,
  );
  joints.frustumCulled = bones.frustumCulled = false;
  group.add(beam, dot, grip, joints, bones);
  return {
    group,
    beam,
    dot,
    grip,
    joints,
    bones,
    ray: new T.Ray(),
    point: new T.Vector3(),
    rotation: new T.Quaternion(),
    key: -1,
    id: 0,
    distance: 0,
    direct: false,
    visible: false,
    lost: 0,
    down: "",
  };
}
type Pointer = ReturnType<typeof pointer>;
type Hold = {
  pointer: Pointer;
  offset: T.Vector3;
  delta: T.Quaternion;
  distance: number;
  direct: boolean;
  prev: T.Vector3;
  speed: T.Vector3;
  second?: Pointer;
  initialGap: number;
  size: number;
};

export class Immersive extends Room {
  private pointers = new Map<XRInputSource, Pointer>();
  private panel: Panel;
  private hold?: Hold;
  private inverse = new T.Matrix4();
  private inverseRot = new T.Quaternion();
  private nearbyBox = new T.Box3();
  private previousTime = 0;
  private planes = 0;
  private meshes = 0;
  private renderer: T.WebGLRenderer;
  get stats() {
    const c = this.c;
    const inputs = Array.from(this.pointers.keys())
      .map((s) => s.handedness + " " + (s.hand ? "hand" : s.targetRayMode))
      .join(", ");
    return [
      c.fps +
        " fps · " +
        (this.session.frameRate ?? "Auto") +
        " Hz · " +
        c.missed +
        " late frames/s",
      c.draws +
        " draws · " +
        c.triangles +
        " triangles · " +
        c.lab.pieces.size +
        " blocks",
      "Input: " + (inputs || "waiting"),
      this.planes +
        " planes · " +
        this.meshes +
        " meshes · " +
        (this.pinned ? "Pinned" : "Free bench"),
      this.tracking,
      "Depth " +
        (this.renderer.xr.hasDepthSensing() ? "on" : "off") +
        " · " +
        (this.session.renderState.layers?.length ?? 0) +
        " XR layers",
      "Enabled: " +
        (this.session.enabledFeatures?.join(", ") || "browser did not report"),
    ];
  }
  constructor(
    c: Controller,
    studio: Studio,
    session: XRSession,
    ref: XRReferenceSpace,
    mixed: boolean,
    floor: boolean,
    renderer: T.WebGLRenderer,
  ) {
    super(c, studio, session, ref, mixed, floor);
    this.renderer = renderer;
    this.panel = new Panel(c, this);
    studio.base.add(this.panel.mesh);
    session.addEventListener("selectstart", this.start);
    session.addEventListener("selectend", this.end);
    session.addEventListener("squeezestart", this.start);
    session.addEventListener("squeezeend", this.end);
    session.addEventListener("visibilitychange", this.cancel);
    session.addEventListener("inputsourceschange", this.sourcesChanged);
    ref.addEventListener("reset", this.cancel);
  }
  private pulse(source: XRInputSource) {
    if (this.c.haptics)
      void source.gamepad?.hapticActuators?.[0]
        ?.pulse?.(0.28, 36)
        .catch(() => {});
  }
  private sourcesChanged = (e: XRInputSourcesChangeEvent) => {
    for (const source of e.removed) {
      const p = this.pointers.get(source);
      if (!p) continue;
      if (this.hold?.pointer === p || this.hold?.second === p) this.cancel();
      p.group.removeFromParent();
      p.joints.dispose();
      p.bones.dispose();
      disposeTree(p.group);
      this.pointers.delete(source);
    }
  };
  private updatePointer(frame: XRFrame, source: XRInputSource) {
    let p = this.pointers.get(source);
    if (!p) {
      p = pointer();
      this.pointers.set(source, p);
      this.studio.base.add(p.group);
    }
    const pose = frame.getPose(source.targetRaySpace, this.ref);
    p.visible = p.group.visible = !!pose;
    if (!pose) return p;
    p.ray.origin.copy(pose.transform.position).applyMatrix4(this.inverse);
    const rayRot = new T.Quaternion()
      .copy(pose.transform.orientation)
      .premultiply(this.inverseRot);
    p.ray.direction.copy(forward).applyQuaternion(rayRot);
    const grip = source.gripSpace && frame.getPose(source.gripSpace, this.ref);
    p.rotation
      .copy((grip || pose).transform.orientation)
      .premultiply(this.inverseRot);
    p.point.copy((grip || pose).transform.position).applyMatrix4(this.inverse);
    p.joints.visible = p.bones.visible = !!source.hand && !!frame.getJointPose;
    p.grip.visible = !source.hand && !!grip;
    p.grip.position.copy(p.point);
    p.grip.quaternion.copy(p.rotation);
    if (source.hand && frame.getJointPose) {
      let i = 0,
        b = 0;
      let wrist: T.Vector3 | undefined, last: T.Vector3 | undefined;
      const axis = new T.Vector3(0, 1, 0),
        midpoint = new T.Vector3(),
        direction = new T.Vector3();
      const scale = new T.Vector3(),
        orientation = new T.Quaternion();
      const matrix = new T.Matrix4();
      for (const [joint, space] of source.hand) {
        const j = frame.getJointPose(space, this.ref);
        if (!j) {
          last = undefined;
          continue;
        }
        const v = new T.Vector3()
          .copy(j.transform.position)
          .applyMatrix4(this.inverse);
        if (joint === "wrist") wrist = v;
        if (joint.endsWith("metacarpal")) last = wrist;
        if (joint === "index-finger-tip") p.point.copy(v);
        const r = this.debug
          ? 0.006
          : Math.max(0.007, Math.min(0.016, j.radius ?? 0.01));
        if (last && joint !== "wrist") {
          direction.subVectors(v, last);
          midpoint.lerpVectors(last, v, 0.5);
          const radius = this.debug ? 0.0015 : r * 0.93;
          scale.set(radius, direction.length(), radius);
          orientation.setFromUnitVectors(axis, direction.normalize());
          p.bones.setMatrixAt(
            b++,
            matrix.compose(midpoint, orientation, scale),
          );
        }
        last = v;
        matrix.makeScale(r, r, r).setPosition(v);
        p.joints.setMatrixAt(i++, matrix);
      }
      p.joints.count = i;
      p.bones.count = b;
      p.bones.instanceMatrix.needsUpdate = true;
      p.joints.instanceMatrix.needsUpdate = true;
      p.joints.material.color.setHex(this.debug ? lime : 0xffe7ba);
    }
    const l = this.c.lab;
    let nearest = 0.043;
    p.id = 0;
    p.key = -1;
    p.direct = false;
    if (source.hand || grip) {
      if (p.point.distanceTo(dispenser) < 0.087) p.id = -1;
      for (const [id, obj] of l.pieces) {
        const distance = l.bounds(obj, this.nearbyBox).distanceToPoint(p.point);
        if (distance < nearest) {
          p.id = id;
          nearest = distance;
        }
      }
      p.direct = p.id !== 0;
    }
    const panelHit = p.ray.intersectPlane(buttonPlane, new T.Vector3());
    const nearPanel = Math.abs(p.point.z - this.panel.mesh.position.z) < 0.045;
    const onPanel = nearPanel ? p.point : panelHit;
    const object = this.studio.pick(p.ray);
    const hitDistance = panelHit?.distanceTo(p.ray.origin) ?? Infinity;
    if (
      !p.direct &&
      onPanel &&
      (nearPanel || !object || hitDistance < object.distance)
    ) {
      p.key = targetIndex(
        onPanel.x + panelWidth / 2,
        this.panel.mesh.position.y + panelHeight / 2 - onPanel.y,
      );
    }
    if (!p.direct && p.key < 0 && object) p.id = object.id;
    p.distance = p.key >= 0 ? hitDistance : (object?.distance ?? 0.65);
    p.beam.visible = p.dot.visible =
      !p.direct &&
      !nearPanel &&
      this.hold?.pointer !== p &&
      this.hold?.second !== p;
    p.beam.position.copy(p.ray.origin);
    p.beam.scale.z = Math.min(2, p.distance);
    p.beam.quaternion.copy(rayRot);
    p.ray.at(p.beam.scale.z, p.dot.position);
    p.dot.material.color.setHex(p.key >= 0 || p.id ? lime : white);
    return p;
  }
  private start = (e: XRInputSourceEvent) => {
    if (!this.placed || this.session.visibilityState !== "visible") return;
    const p = this.updatePointer(e.frame, e.inputSource);
    if (p.down || !p.visible) return;
    p.down = e.type;
    this.c.unlockAudio();
    if (this.placeOnSurface()) return;
    if (p.key >= 0) {
      this.panel.press(p.key);
      this.pulse(e.inputSource);
      return;
    }
    const l = this.c.lab;
    if (this.hold) {
      if (
        this.hold.pointer !== p &&
        !this.hold.second &&
        (p.id === l.held || p.point.distanceTo(this.hold.prev) < 0.14)
      ) {
        this.hold.second = p;
        this.hold.initialGap = Math.max(
          0.055,
          p.point.distanceTo(this.hold.pointer.point),
        );
        this.hold.size = l.active!.data.size;
        this.panel.hint("Move hands apart to resize.");
      }
      return;
    }
    if (!p.id) return;
    const copy = p.id === -1;
    if (copy && !l.create(this.c.recipe, dispenser)) {
      this.panel.hint("Recycle a block first.");
      return;
    }
    if (!l.grab(copy ? l.selected : p.id, !copy)) return;
    const body = l.active!.body;
    const prev = new T.Vector3().copy(body.translation());
    const point = p.direct ? p.point : p.ray.at(p.distance, new T.Vector3());
    const inverse = p.rotation.clone().invert();
    this.hold = {
      pointer: p,
      distance: p.distance,
      direct: p.direct,
      prev,
      speed: new T.Vector3(),
      offset: prev.clone().sub(point).applyQuaternion(inverse),
      delta: new T.Quaternion().copy(body.rotation()).premultiply(inverse),
      initialGap: 0,
      size: 1,
    };
    this.c.confirm = undefined;
    this.c.tone(400, prev);
    this.pulse(e.inputSource);
    this.c.change();
    this.panel.hint("Release to drop. Grab with both hands to resize.");
  };
  private end = (e: XRInputSourceEvent) => {
    const p = this.pointers.get(e.inputSource);
    if (!p || p.down !== e.type.replace("end", "start")) return;
    p.down = "";
    if (this.hold?.second === p) this.hold.second = undefined;
    if (this.hold?.pointer !== p) return;
    const { prev, speed } = this.hold;
    const lost =
      !p.visible ||
      this.session.visibilityState !== "visible" ||
      !e.frame.getPose(e.inputSource.targetRaySpace, this.ref);
    this.c.lab.release(prev, speed, lost);
    this.hold = undefined;
    this.pulse(e.inputSource);
    this.panel.hint(
      !this.c.lab.active
        ? "Recycled. Select Undo to recover."
        : "Choose Edit to adjust the selected block.",
    );
    this.c.change();
  };
  private cancel = () => {
    if (this.hold) {
      this.c.lab.release(this.hold.prev, new T.Vector3(), true);
      this.panel.hint("Tracking paused. Grab the block again to continue.");
    }
    this.hold = undefined;
    this.studio.ghost.visible = false;
    for (const p of this.pointers.values()) p.down = "";
  };
  update(now: number, frame: XRFrame) {
    const viewer = frame.getViewerPose(this.ref);
    if (!viewer || this.session.visibilityState !== "visible") {
      this.cancel();
      return false;
    }
    this.updateRoom(now, frame, viewer);
    this.planes = frame.detectedPlanes?.size ?? 0;
    this.meshes = frame.detectedMeshes?.size ?? 0;
    this.inverse.copy(this.studio.base.matrixWorld).invert();
    this.inverseRot.copy(this.studio.base.quaternion).invert();
    const facing = this.facing.clone().premultiply(this.inverseRot);
    this.c.listener(
      this.head.clone().applyMatrix4(this.inverse),
      forward.clone().applyQuaternion(facing),
      new T.Vector3(0, 1, 0).applyQuaternion(facing),
    );
    const dt = (now - this.previousTime) / 1000;
    this.previousTime = now;
    let key = -1;
    this.studio.hover.clear();
    for (const source of this.session.inputSources) {
      const p = this.updatePointer(frame, source);
      if (!p.visible) {
        if (!p.lost) p.lost = now;
        if (
          now - p.lost > 180 &&
          (this.hold?.pointer === p || this.hold?.second === p)
        )
          this.cancel();
        continue;
      }
      if (p.lost && this.hold) this.hold.speed.setScalar(0);
      p.lost = 0;
      if (p.key >= 0) key = p.key;
      if (p.id) this.studio.hover.add(p.id);
    }
    const h = this.hold,
      l = this.c.lab,
      ghost = this.studio.ghost;
    ghost.visible = false;
    this.studio.rim.material.color.setHex(0xffc397);
    if (h && h.pointer.visible) {
      const p = h.pointer;
      const pos = p.direct
        ? p.point.clone()
        : p.ray.at(h.distance, new T.Vector3());
      pos.add(h.offset.clone().applyQuaternion(p.rotation));
      if (h.second?.visible)
        l.resize((h.size * p.point.distanceTo(h.second.point)) / h.initialGap);
      const rot = p.rotation.clone().multiply(h.delta);
      if (dt > 0.001 && dt < 0.08 && pos.distanceTo(h.prev) < 0.18)
        h.speed.lerp(pos.clone().sub(h.prev).divideScalar(dt), 0.42);
      else h.speed.setScalar(0);
      h.prev.copy(pos);
      l.move(pos, rot);
      if (inBin(pos)) this.studio.rim.material.color.setHex(lime);
      else if (Math.abs(pos.x) < 0.68 && Math.abs(pos.z) < 0.39 && pos.y > 0) {
        ghost.geometry = l.active!.geo;
        ghost.scale.setScalar(l.active!.data.size);
        ghost.position.copy(l.landing(pos));
        ghost.quaternion.copy(rot);
        ghost.visible = true;
      }
    }
    this.panel.draw(key, now);
    return true;
  }
  override dispose() {
    this.cancel();
    const s = this.session;
    s.removeEventListener("selectstart", this.start);
    s.removeEventListener("selectend", this.end);
    s.removeEventListener("squeezestart", this.start);
    s.removeEventListener("squeezeend", this.end);
    s.removeEventListener("visibilitychange", this.cancel);
    s.removeEventListener("inputsourceschange", this.sourcesChanged);
    this.ref.removeEventListener("reset", this.cancel);
    this.panel.mesh.removeFromParent();
    disposeTree(this.panel.mesh);
    for (const p of this.pointers.values()) {
      p.group.removeFromParent();
      p.joints.dispose();
      p.bones.dispose();
      disposeTree(p.group);
    }
    super.dispose();
  }
}

import R from "@dimforge/rapier3d-compat";
import * as T from "three";
import type { Controller } from "./controller.ts";
import type { Studio } from "./scene.ts";
import { disposeTree } from "./scene.ts";

const anchorKey = "pages-lab:shape-lab:anchor:v1";
const up = new T.Vector3(0, 1, 0);
const back = new T.Vector3(0, 0, 1);
type Surface = XRPlane | XRMesh;
type Mapping = {
  collider: R.Collider;
  mesh: T.Mesh;
  version: number;
  transform: T.Matrix4;
};
type LightSession = XRSession & { requestLightProbe?: () => Promise<object> };
type LightFrame = XRFrame & {
  getLightEstimate?: (probe: object) => {
    primaryLightDirection: DOMPointReadOnly;
    primaryLightIntensity: DOMPointReadOnly;
  } | null;
};

export class Room {
  transparent = false;
  mapping = false;
  debug = false;
  protected placed = false;
  protected head = new T.Vector3();
  protected facing = new T.Quaternion();
  private anchor?: XRAnchor;
  private pinRequested = false;
  private surfaces = new Map<Surface, Mapping>();
  private hit?: XRHitTestSource;
  private locating = false;
  private marker = new T.Mesh(
    new T.RingGeometry(0.075, 0.09, 40),
    new T.MeshBasicMaterial({ color: 0x98ff8e, side: T.DoubleSide }),
  );
  private probe?: object;
  private lightActive = false;
  private alive = true;
  private lastMap = -Infinity;
  private floorY = 0;
  constructor(
    protected c: Controller,
    protected studio: Studio,
    protected session: XRSession,
    protected ref: XRReferenceSpace,
    public mixed: boolean,
    private floorSpace: boolean,
  ) {
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    this.studio.scene.add(this.marker);
    this.transparent = mixed;
    this.studio.room.visible = !mixed;
    ref.addEventListener("reset", this.reset);
    if (mixed) {
      void (session as LightSession)
        .requestLightProbe?.()
        .then((p) => {
          this.probe = p;
        })
        .catch(() => {});
      void session
        .requestReferenceSpace("viewer")
        .then((space) => session.requestHitTestSource?.({ space }))
        .then((source) => {
          if (this.alive) this.hit = source;
          else source?.cancel();
        })
        .catch(() => {});
    }
  }
  get pinned() {
    return !!this.anchor;
  }
  get tracking() {
    return (
      (this.hit ? "Hit test" : "Manual placement") +
      " · " +
      this.surfaces.size +
      " colliders · " +
      (this.lightActive ? "Estimated light" : "Studio light")
    );
  }
  private reset = () => {
    this.placed = false;
    this.dropMaps();
  };
  private centre() {
    const { base } = this.studio;
    const forward = new T.Vector3(0, 0, -1).applyQuaternion(this.facing);
    forward.y = 0;
    forward.normalize();
    base.position.copy(this.head).addScaledVector(forward, 0.68);
    base.position.y = Math.max(this.floorY + 0.28, this.head.y - 0.52);
    base.rotation.set(0, Math.atan2(-forward.x, -forward.z), 0);
    this.placed = true;
  }
  private dropMaps() {
    for (const s of this.surfaces.values()) this.removeMap(s);
    this.surfaces.clear();
  }
  private removeMap(s: Mapping) {
    this.c.lab.world.removeCollider(s.collider, true);
    s.mesh.removeFromParent();
    disposeTree(s.mesh);
  }
  private map(frame: XRFrame) {
    const meshes = frame.detectedMeshes;
    const tracked: ReadonlySet<Surface> = meshes?.size
      ? meshes
      : (frame.detectedPlanes ?? new Set());
    for (const [key, s] of this.surfaces) {
      if (!tracked.has(key)) {
        this.removeMap(s);
        this.surfaces.delete(key);
      }
    }
    const inverse = this.studio.base.matrixWorld.clone().invert();
    for (const surface of tracked) {
      const pose = frame.getPose(
        "planeSpace" in surface ? surface.planeSpace : surface.meshSpace,
        this.ref,
      );
      if (!pose) continue;
      const matrix = inverse
        .clone()
        .multiply(new T.Matrix4().fromArray(pose.transform.matrix));
      const prev = this.surfaces.get(surface);
      if (
        prev &&
        prev.version === surface.lastChangedTime &&
        prev.transform.elements.every(
          (v, i) => Math.abs(v - matrix.elements[i]) < 0.006,
        )
      )
        continue;
      if (prev) {
        this.removeMap(prev);
        this.surfaces.delete(surface);
      }
      let verts: Float32Array, indices: Uint32Array;
      if ("polygon" in surface) {
        if (surface.polygon.length < 3) continue;
        const points = surface.polygon.map((p) => new T.Vector2(p.x, p.z));
        indices = new Uint32Array(
          T.ShapeUtils.triangulateShape(points, []).flat(),
        );
        verts = new Float32Array(
          surface.polygon.flatMap((p) => [p.x, p.y, p.z]),
        );
      } else {
        verts = surface.vertices.slice();
        indices = surface.indices.slice();
      }
      if (!indices.length || !verts.length) continue;
      const geometry = new T.BufferGeometry();
      geometry.setAttribute("position", new T.BufferAttribute(verts, 3));
      geometry.setIndex(new T.BufferAttribute(indices, 1));
      geometry.applyMatrix4(matrix);
      const collider = this.c.lab.world.createCollider(
        R.ColliderDesc.trimesh(verts, indices),
      );
      const mesh = new T.Mesh(
        geometry,
        new T.MeshBasicMaterial({ wireframe: true, color: 0x92fada }),
      );
      this.studio.base.add(mesh);
      this.surfaces.set(surface, {
        collider,
        mesh,
        version: surface.lastChangedTime,
        transform: matrix,
      });
    }
  }
  private async pin(frame: XRFrame) {
    if (!frame.createAnchor)
      return this.c.change("Anchors unavailable. Manual placement works.");
    const { position, quaternion } = this.studio.base;
    try {
      const a = await frame.createAnchor(
        new XRRigidTransform(
          { x: position.x, y: position.y, z: position.z },
          quaternion,
        ),
        this.ref,
      );
      if (!this.alive) {
        a.delete();
        return;
      }
      this.anchor = a;
      this.c.change("Bench pinned for this session.");
      if (a.requestPersistentHandle) {
        const handle = await a.requestPersistentHandle();
        const old = localStorage.getItem(anchorKey);
        localStorage.setItem(anchorKey, handle);
        if (old && old !== handle)
          void this.session.deletePersistentAnchor?.(old).catch(() => {});
        this.c.change("Position saved. Use Save for the blocks.");
      }
    } catch {
      this.c.change(this.anchor ? "Session pin only." : "Could not pin here.");
    }
  }
  private async loadPin() {
    try {
      const handle = localStorage.getItem(anchorKey);
      if (!handle || !this.session.restorePersistentAnchor)
        return this.c.change("No restorable position here.");
      const a = await this.session.restorePersistentAnchor(handle);
      if (!this.alive) {
        a.delete();
        return;
      }
      this.anchor = a;
      this.c.change("Restored bench position.");
    } catch {
      this.c.change("Position unavailable. Centre the bench instead.");
    }
  }
  private async forgetPin() {
    this.anchor?.delete();
    this.anchor = undefined;
    try {
      const id = localStorage.getItem(anchorKey);
      if (id) await this.session.deletePersistentAnchor?.(id);
      localStorage.removeItem(anchorKey);
      this.c.change("Position removed.");
    } catch {
      this.c.change("Released bench. Could not delete stored position.");
    }
  }
  roomAction(action: string) {
    const { base, room } = this.studio;
    if (action === "exit") {
      void this.session.end();
      return;
    }
    if (this.c.lab.held) return this.c.change("Release your block first.");
    switch (action) {
      case "debug":
        this.debug = !this.debug;
        return this.c.change(
          "Tracking overlay " + (this.debug ? "on." : "off."),
        );
      case "mapping":
        this.mapping = !this.mapping;
        if (!this.mapping) this.dropMaps();
        return this.c.change(
          this.mapping
            ? "Using room data where available. See Diagnostics."
            : "Room collisions off.",
        );
      case "toggle":
        this.transparent = !this.transparent;
        room.visible = !this.transparent;
        if (!this.transparent) this.dropMaps();
        return this.c.change(
          this.transparent ? "Passthrough on." : "Studio on.",
        );
      case "unpin":
        void this.forgetPin();
        return;
    }
    if (this.anchor) return this.c.change("Unpin to move the bench.");
    if (action === "pin") {
      this.pinRequested = true;
      return;
    }
    if (action === "restore-pin") {
      void this.loadPin();
      return;
    }
    if (action === "surface") {
      if (!this.transparent) return this.c.change("Enable passthrough first.");
      this.locating = !this.locating;
      return this.c.change(
        this.locating
          ? "Look at a flat surface. Select to place, or cancel."
          : "Placement cancelled.",
      );
    }
    if (action === "centre") this.centre();
    if (action === "up" || action === "down")
      base.position.y = T.MathUtils.clamp(
        base.position.y + (action === "up" ? 0.05 : -0.05),
        this.floorY + 0.28,
        this.head.y - 0.25,
      );
    if (action === "near" || action === "far") {
      const axis = back.clone().applyQuaternion(base.quaternion);
      const distance = this.head.clone().sub(base.position).dot(axis);
      const next = T.MathUtils.clamp(
        distance + (action === "near" ? -0.08 : 0.08),
        0.5,
        0.92,
      );
      base.position.addScaledVector(axis, distance - next);
    }
    this.dropMaps();
    this.c.change("Bench moved.");
  }
  protected placeOnSurface() {
    if (!this.locating) return false;
    this.locating = false;
    if (this.marker.visible) {
      this.studio.base.position.copy(this.marker.position);
      this.c.change("Bench placed. Adjust height under Room.");
      this.dropMaps();
    } else this.c.change("No surface selected. Use manual height controls.");
    this.marker.visible = false;
    return true;
  }
  protected updateRoom(now: number, frame: XRFrame, viewer: XRViewerPose) {
    const { base, sun, floor } = this.studio;
    this.head.copy(viewer.transform.position);
    this.facing.copy(viewer.transform.orientation);
    if (!this.placed) {
      this.floorY = this.floorSpace ? 0 : this.head.y - 1.32;
      this.centre();
    }
    if (this.pinRequested) {
      this.pinRequested = false;
      void this.pin(frame);
    }
    if (this.anchor) {
      const pose = frame.getPose(this.anchor.anchorSpace, this.ref);
      if (pose) {
        base.position.copy(pose.transform.position);
        base.quaternion.copy(pose.transform.orientation);
      }
    }
    const y = this.floorY - base.position.y;
    if (Math.abs(floor.position.y + 0.05 - y) > 0.002) {
      this.c.lab.setFloor(y);
      floor.position.y = y - 0.05;
    }
    base.updateMatrixWorld();
    this.marker.visible = false;
    if (this.locating && this.transparent) {
      let point: T.Vector3 | undefined;
      if (this.hit) {
        for (const result of frame.getHitTestResults(this.hit)) {
          const pose = result.getPose(this.ref);
          if (
            pose &&
            up
              .clone()
              .applyQuaternion(
                new T.Quaternion().copy(pose.transform.orientation),
              ).y > 0.9
          ) {
            point = new T.Vector3().copy(pose.transform.position);
            break;
          }
        }
      }
      if (!point) {
        const ray = new T.Ray(
          this.head,
          new T.Vector3(0, 0, -1).applyQuaternion(this.facing),
        );
        for (const plane of frame.detectedPlanes ?? []) {
          if (plane.orientation !== "horizontal") continue;
          const pose = frame.getPose(plane.planeSpace, this.ref);
          if (!pose) continue;
          const m = new T.Matrix4().fromArray(pose.transform.matrix);
          const p = ray
            .clone()
            .applyMatrix4(m.clone().invert())
            .intersectPlane(new T.Plane(up), new T.Vector3());
          if (
            p &&
            new T.Box3()
              .setFromPoints(plane.polygon.map((v) => new T.Vector3().copy(v)))
              .expandByScalar(0.01)
              .containsPoint(p)
          ) {
            p.applyMatrix4(m);
            if (!point || p.distanceTo(this.head) < point.distanceTo(this.head))
              point = p;
          }
        }
      }
      if (
        point &&
        point.distanceTo(this.head) < 2 &&
        point.y < this.head.y - 0.2
      ) {
        this.marker.position.copy(point).y += 0.01;
        this.marker.visible = true;
      }
    }
    if (this.mapping && this.transparent && now - this.lastMap > 750) {
      this.lastMap = now;
      try {
        this.map(frame);
      } catch {
        this.mapping = false;
        this.dropMaps();
        this.c.change("Room geometry unavailable. Using the virtual bench.");
      }
    }
    for (const s of this.surfaces.values()) s.mesh.visible = this.debug;
    const estimate =
      this.transparent &&
      this.probe &&
      (frame as LightFrame).getLightEstimate?.(this.probe);
    this.lightActive = !!estimate;
    if (estimate) {
      sun.position
        .copy(estimate.primaryLightDirection)
        .applyQuaternion(base.quaternion.clone().invert())
        .multiplyScalar(3);
      const { x, y, z } = estimate.primaryLightIntensity;
      sun.intensity = T.MathUtils.clamp((x + y + z) / 3, 1, 3);
    } else {
      sun.position.set(-1.4, 2.7, 0.9);
      sun.intensity = 2.45;
    }
  }
  dispose() {
    this.alive = false;
    this.ref.removeEventListener("reset", this.reset);
    this.hit?.cancel();
    this.dropMaps();
    this.marker.removeFromParent();
    disposeTree(this.marker);
    const { base, room, sun, floor } = this.studio;
    base.position.set(0, 0, 0);
    base.quaternion.identity();
    room.visible = true;
    floor.position.y = -0.85;
    this.c.lab.setFloor(-0.8);
    sun.position.set(-1.4, 2.7, 0.9);
    sun.intensity = 2.45;
  }
}

import R from "@dimforge/rapier3d-compat";
import {
  Box3,
  BufferGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  IcosahedronGeometry,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export const shapes = [
  "Cube",
  "Ball",
  "Cylinder",
  "Pyramid",
  "Brick",
  "Cone",
  "Dodecahedron",
  "Icosahedron",
  "Prism",
] as const;
export type Shape = (typeof shapes)[number];
export const paints = {
  Coral: "#f46048",
  Honey: "#ffb42d",
  Mint: "#31bd91",
  Blue: "#4284ee",
  Rose: "#f68fb1",
  Violet: "#9872de",
  Cream: "#fff5d6",
  Ink: "#304559",
};
export type Paint = keyof typeof paints;
export const materials = ["Wood", "Rubber", "Metal", "Foam"] as const;
export type Material = (typeof materials)[number];
export const gravity = { Earth: -9.81, Moon: -1.62, Float: 0 };
export type Gravity = keyof typeof gravity;
export type Recipe = {
  shape: Shape;
  paint: Paint;
  material: Material;
  sides: number;
  depth: number;
};
export type Block = Recipe & {
  id: number;
  size: number;
  pos: number[];
  rot: number[];
};
export const defaultRecipe: Recipe = {
  shape: "Cube",
  paint: "Coral",
  material: "Wood",
  sides: 6,
  depth: 1,
};
export const storageKey = "pages-lab:shape-lab:v1";
export const limit = 48;
export const dispenser = new Vector3(-0.51, 0.105, 0.02);
export const bin = new Vector3(0.525, 0.08, 0.02);
export const step = 1 / 90;
const unit = 0.124;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(n, b));
const vec = (v: number[]) => new Vector3().fromArray(v);
const quat = (q: number[]) => new Quaternion().fromArray(q).normalize();

export function starter(): Block[] {
  const make = (
    id: number,
    shape: Shape,
    paint: Paint,
    x: number,
    y: number,
    z: number,
  ) => ({
    ...defaultRecipe,
    id,
    shape,
    paint,
    size: 1,
    pos: [x, y, z],
    rot: [0, 0, 0, 1],
  });
  return [
    make(1, "Cube", "Blue", -0.095, 0.063, -0.06),
    make(2, "Cube", "Mint", 0.095, 0.063, -0.06),
    make(3, "Brick", "Honey", 0, 0.17, -0.06),
    make(4, "Pyramid", "Coral", 0, 0.278, -0.06),
    make(5, "Ball", "Violet", -0.255, 0.064, 0.125),
    make(6, "Cylinder", "Rose", 0.258, 0.063, 0.1),
  ];
}

export function validateScene(data: unknown): Block[] {
  const nums = (a: unknown, n: number) =>
    Array.isArray(a) &&
    a.length === n &&
    a.every((v) => Number.isFinite(v) && Math.abs(v) < 10);
  if (
    !Array.isArray(data) ||
    data.length > limit ||
    new Set(data.map((b) => b?.id)).size !== data.length ||
    !data.every(
      (b) =>
        b &&
        Number.isSafeInteger(b.id) &&
        b.id > 0 &&
        b.id < 1e8 &&
        shapes.includes(b.shape) &&
        Object.hasOwn(paints, b.paint) &&
        materials.includes(b.material) &&
        Number.isInteger(b.sides) &&
        b.sides >= 3 &&
        b.sides <= 12 &&
        Number.isFinite(b.depth) &&
        b.depth >= 0.5 &&
        b.depth <= 2 &&
        Number.isFinite(b.size) &&
        b.size >= 0.5 &&
        b.size <= 2 &&
        nums(b.pos, 3) &&
        nums(b.rot, 4),
    )
  )
    throw new Error("Invalid workshop save");
  return data;
}

function geometry(b: Recipe) {
  switch (b.shape) {
    case "Cube":
      return new RoundedBoxGeometry(unit, unit, unit, 2, 0.007);
    case "Brick":
      return new RoundedBoxGeometry(0.33, 0.086, unit, 2, 0.007);
    case "Ball":
      return new SphereGeometry(unit / 2, 32, 20);
    case "Cylinder":
      return new CylinderGeometry(0.062, 0.062, unit, 36);
    case "Pyramid":
      return new CylinderGeometry(0, 0.094, unit, 4, 1, false, Math.PI / 4);
    case "Cone":
      return new CylinderGeometry(0, 0.072, 0.16, 32);
    case "Prism":
      return new CylinderGeometry(0.077, 0.077, unit * b.depth, b.sides);
    case "Dodecahedron":
      return new DodecahedronGeometry(0.084);
    case "Icosahedron":
      return new IcosahedronGeometry(0.084);
  }
}

export type Piece = { data: Block; body: R.RigidBody; geo: BufferGeometry };
const density = { Wood: 600, Metal: 2900, Foam: 100, Rubber: 900 };

function collider(b: Block, geo: BufferGeometry) {
  const s = b.size;
  const desc =
    b.shape === "Cube"
      ? R.ColliderDesc.cuboid(0.062 * s, 0.062 * s, 0.062 * s)
      : b.shape === "Brick"
        ? R.ColliderDesc.cuboid(0.165 * s, 0.043 * s, 0.062 * s)
        : b.shape === "Ball"
          ? R.ColliderDesc.ball(0.062 * s)
          : b.shape === "Cylinder"
            ? R.ColliderDesc.cylinder(0.062 * s, 0.062 * s)
            : R.ColliderDesc.convexHull(
                Float32Array.from(
                  geo.getAttribute("position").array,
                  (v) => v * s,
                ),
              )!;
  return desc
    .setDensity(density[b.material])
    .setFriction(0.75)
    .setRestitution(b.material === "Rubber" ? 0.84 : 0.055)
    .setRestitutionCombineRule(R.CoefficientCombineRule.Max)
    .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
}

export class Workshop {
  world = new R.World({ x: 0, y: gravity.Earth, z: 0 });
  events = new R.EventQueue(true);
  pieces = new Map<number, Piece>();
  history: Block[][] = [];
  selected = 0;
  held = 0;
  gravity: Gravity = "Earth";
  snap = true;
  private next = 1;
  private geometries = new Map<string, BufferGeometry>();
  private floor: R.Collider;
  private accumulator = 0;
  private transform = new Matrix4();
  private translation = new Vector3();
  private rotation = new Quaternion();
  private scale = new Vector3();
  private otherBox = new Box3();
  impact?: (piece: Piece, speed: number) => void;

  constructor(initial: Block[]) {
    this.world.timestep = step;
    this.world.numSolverIterations = 8;
    this.world.createCollider(
      R.ColliderDesc.cuboid(0.68, 0.024, 0.39)
        .setTranslation(0, -0.024, 0)
        .setFriction(0.85),
    );
    this.floor = this.world.createCollider(R.ColliderDesc.cuboid(4, 0.05, 4));
    this.setFloor(-0.8);
    this.restore(initial);
  }

  setFloor(y: number) {
    this.floor.setTranslation({ x: 0, y: y - 0.05, z: 0 });
  }

  geometry(b: Recipe) {
    const key =
      b.shape === "Prism" ? [b.shape, b.sides, b.depth].join("/") : b.shape;
    if (!this.geometries.has(key)) {
      const geo = geometry(b);
      geo.computeBoundingBox();
      this.geometries.set(key, geo);
    }
    return this.geometries.get(key)!;
  }

  get active() {
    return this.pieces.get(this.selected);
  }
  snapshot() {
    return Array.from(this.pieces.values(), ({ data, body }) => {
      const { x, y, z } = body.translation();
      const q = body.rotation();
      return { ...data, pos: [x, y, z], rot: [q.x, q.y, q.z, q.w] };
    });
  }
  remember() {
    if (this.history.length >= 24) this.history.shift();
    this.history.push(this.snapshot());
  }
  restore(blocks: Block[]) {
    this.held = this.selected = 0;
    for (const p of this.pieces.values()) this.world.removeRigidBody(p.body);
    this.pieces.clear();
    for (const block of blocks) this.insert(block);
  }
  undo() {
    const previous = this.history.pop();
    if (previous) this.restore(previous);
  }
  private insert(block: Block) {
    const data = { ...block };
    const geo = this.geometry(data);
    const pos = vec(data.pos);
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation(quat(data.rot))
        .setCcdEnabled(true)
        .setLinearDamping(0.16)
        .setAngularDamping(0.36),
    );
    this.world.createCollider(collider(data, geo), body);
    this.pieces.set(data.id, { data, body, geo });
    this.next = Math.max(this.next, data.id + 1);
  }
  create(recipe: Recipe, at?: Vector3) {
    if (this.pieces.size >= limit) return false;
    this.remember();
    const id = this.next++;
    const pos = at ?? new Vector3(-0.12 + 0.06 * (id % 5), 0.2, 0.184);
    this.insert({
      ...recipe,
      id,
      size: 1,
      pos: pos.toArray(),
      rot: [0, 0, 0, 1],
    });
    this.selected = id;
    if (!at) {
      pos.y = this.landing(pos).y + 0.055;
      this.active!.body.setTranslation(pos, true);
    }
    return true;
  }
  remove(record = true) {
    if (!this.active) return;
    if (record) this.remember();
    this.world.removeRigidBody(this.active.body);
    this.pieces.delete(this.selected);
    this.selected = this.held = 0;
  }
  resize(size: number) {
    const p = this.active;
    if (!p) return;
    const value = clamp(Math.round(size * 20) / 20, 0.5, 2);
    if (p.data.size === value) return;
    p.data.size = value;
    this.world.removeCollider(p.body.collider(0), true);
    this.world.createCollider(collider(p.data, p.geo), p.body);
  }
  resting() {
    for (const p of this.pieces.values())
      if (!p.body.isSleeping()) return false;
    return true;
  }
  bounds(p: Piece, out = new Box3()) {
    this.transform.compose(
      this.translation.copy(p.body.translation()),
      this.rotation.copy(p.body.rotation()),
      this.scale.setScalar(p.data.size),
    );
    return out.copy(p.geo.boundingBox!).applyMatrix4(this.transform);
  }
  landing(point: Vector3) {
    const target = point.clone();
    const p = this.active;
    if (!p) return target;
    const half = this.bounds(p).getSize(new Vector3()).multiplyScalar(0.5);
    if (this.snap) {
      target.x = Math.round(target.x / 0.031) * 0.031;
      target.z = Math.round(target.z / 0.031) * 0.031;
    }
    target.y = half.y + 0.002;
    const footprint = new Box3().setFromCenterAndSize(
      target,
      new Vector3(half.x * 1.94, 8, half.z * 1.94),
    );
    for (const other of this.pieces.values()) {
      if (other === p) continue;
      const box = this.bounds(other, this.otherBox);
      if (box.intersectsBox(footprint))
        target.y = Math.max(target.y, box.max.y + half.y + 0.002);
    }
    return target;
  }
  grab(id: number, record = true) {
    if (this.held || !this.pieces.has(id)) return false;
    if (record) this.remember();
    this.selected = this.held = id;
    this.active!.body.setBodyType(R.RigidBodyType.KinematicPositionBased, true);
    return true;
  }
  move(pos: Vector3, q?: Quaternion) {
    if (!this.held) return;
    const body = this.active!.body;
    body.setNextKinematicTranslation(pos);
    if (q) body.setNextKinematicRotation(q);
  }
  release(pos: Vector3, velocity = new Vector3(), cancel = false) {
    if (!this.held) return;
    const p = this.active!;
    this.held = 0;
    if (!cancel && inBin(pos)) {
      this.remove(false);
      return;
    }
    const overTable =
      Math.abs(pos.x) < 0.68 && Math.abs(pos.z) < 0.39 && pos.y > -0.01;
    const drop = overTable && !cancel ? this.landing(pos) : null;
    const place = drop && velocity.length() < 0.65 && pos.y < drop.y + 0.115;
    p.body.setBodyType(R.RigidBodyType.Dynamic, true);
    p.body.setTranslation(place ? drop! : pos, true);
    p.body.setLinvel(
      place || cancel ? new Vector3() : velocity.clampLength(0, 3),
      true,
    );
    p.body.setAngvel(new Vector3(), true);
  }
  setGravity(name: Gravity) {
    this.gravity = name;
    this.world.gravity = { x: 0, y: gravity[name], z: 0 };
    for (const { body } of this.pieces.values()) body.wakeUp();
  }
  advance(dt: number) {
    this.accumulator += Math.min(dt, 0.06);
    while (this.accumulator >= step) {
      this.world.step(this.events);
      this.accumulator -= step;
      this.events.drainCollisionEvents((a, b, start) => {
        if (!start || !this.impact) return;
        const body =
          this.world.getCollider(a)?.parent() ??
          this.world.getCollider(b)?.parent();
        if (!body) return;
        const p = Array.from(this.pieces.values()).find(
          (v) => v.body.handle === body.handle,
        );
        if (p) this.impact(p, Math.hypot(...Object.values(body.linvel())));
      });
    }
    for (const { body, data } of this.pieces.values()) {
      if (data.id === this.held || body.isSleeping()) continue;
      const pos = body.translation();
      if (
        pos.y < -1.9 ||
        Math.max(Math.abs(pos.x), Math.abs(pos.z), pos.y) > 2.4
      ) {
        body.setTranslation({ x: 0, y: 0.35, z: 0.2 }, true);
        body.setLinvel(new Vector3(), true);
      }
    }
  }
  dispose() {
    for (const geo of this.geometries.values()) geo.dispose();
    this.events.free();
    this.world.free();
  }
}

export function inBin(pos: Vector3) {
  return (
    Math.hypot(pos.x - bin.x, pos.z - bin.z) < 0.123 &&
    pos.y > -0.01 &&
    pos.y < 0.33
  );
}

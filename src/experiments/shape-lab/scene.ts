import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  bin,
  dispenser,
  paints,
  type Recipe,
  type Workshop,
} from "./physics.ts";

export function texture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function benchSurface() {
  return texture(1360, 780, (c) => {
    c.fillStyle = "#f4e9ce";
    c.fillRect(0, 0, 1360, 780);
    c.fillStyle = "#aecbc3";
    c.beginPath();
    c.roundRect(20, 20, 1320, 740, 34);
    c.fill();
    c.save();
    c.clip();
    for (let i = -10; i <= 10; i++) {
      c.fillStyle = i % 5 ? "#effff955" : "#effff9aa";
      c.fillRect(679 + i * 62, 0, 2, 780);
      c.fillRect(0, 389 + i * 62, 1360, 2);
    }
    c.restore();
    c.fillStyle = "#45756e";
    c.font = "bold 18px sans-serif";
    c.fillText("SHAPE  /  LAB     +     06", 60, 716);
    for (let i = 0; i < 41; i++)
      c.fillRect(430 + i * 12.5, 738, 2, i % 5 ? 8 : 16);
    c.textAlign = "center";
    c.fillText("PULL TO COPY", 170, 566);
    c.fillText("RECYCLE", 1205, 566);
  });
}

function scenery() {
  return texture(1536, 640, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 640);
    sky.addColorStop(0, "#8ecce3");
    sky.addColorStop(0.68, "#ffefd3");
    c.fillStyle = sky;
    c.fillRect(0, 0, 1536, 640);
    c.fillStyle = "#fff9dc";
    c.beginPath();
    c.arc(430, 225, 90, 0, Math.PI * 2);
    c.fill();
    ["#97bec1", "#689f9b", "#387973"].forEach((colour, j) => {
      c.fillStyle = colour;
      c.beginPath();
      c.moveTo(0, 640);
      for (let x = 0; x <= 1536; x += 4)
        c.lineTo(
          x,
          340 +
            80 * j +
            43 * Math.sin(0.011 * x + j * 4) +
            48 * Math.sin(0.005 * x + j * 2),
        );
      c.lineTo(1536, 640);
      c.fill();
    });
  });
}

export function disposeTree(node: T.Object3D) {
  node.traverse((obj) => {
    if (
      obj instanceof T.Mesh ||
      obj instanceof T.Line ||
      obj instanceof T.Points
    ) {
      obj.geometry.dispose();
      for (const m of Array.isArray(obj.material)
        ? obj.material
        : [obj.material]) {
        m.map?.dispose();
        m.dispose();
      }
    }
  });
}

export function buildScene(lab: Workshop) {
  const scene = new T.Scene();
  const base = new T.Group();
  const room = new T.Group();
  scene.add(base);
  base.add(room);
  const ambient = new T.HemisphereLight(0xfffcf3, 0xf3e5d5, 1.85);
  const sun = new T.DirectionalLight(0xfff2d9, 2.45);
  sun.position.set(-1.4, 2.7, 0.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 6,
  });
  sun.shadow.normalBias = 0.001;
  sun.shadow.bias = -0.00035;
  sun.shadow.radius = 4;
  base.add(ambient, sun, sun.target);
  const box = (
    group: T.Group,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    color: string,
    r = 0,
  ) => {
    const obj = new T.Mesh(
      r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d),
      new T.MeshStandardMaterial({ color }),
    );
    obj.position.set(x, y, z);
    group.add(obj);
    return obj;
  };
  // The studio follows the bench in VR. All positions are in metres.
  const floor = box(room, 7, 0.1, 7, 0, -0.85, 0, "#bea589");
  box(room, 7, 4, 0.1, 0, 1, -2.4, "#e9e6d9");
  box(room, 7, 4, 0.1, 0, 1, 2.4, "#d9e6d9");
  box(room, 0.1, 4, 5, -3, 1, 0, "#cfdfdb");
  box(room, 0.1, 4, 5, 3, 1, 0, "#cfdfdb");
  box(room, 7, 0.1, 6, 0, 3, 0, "#fff8ed");
  box(room, 7, 0.505, 0.08, 0, -0.55, -2.3, "#79a69c");
  box(room, 7, 0.06, 0.14, 0, -0.29, -2.29, "#c39769");
  const windowFrame = box(
    room,
    3.7,
    1.64,
    0.12,
    -0.65,
    0.6,
    -2.28,
    "#fcf5d7",
    0.05,
  );
  const windowPane = new T.Mesh(
    new T.PlaneGeometry(3.52, 1.49),
    new T.MeshBasicMaterial({ map: scenery() }),
  );
  windowPane.position.z = 0.066;
  windowFrame.add(windowPane);
  for (const x of [-1.65, 0.38])
    box(room, 0.04, 1.55, 0.08, x, 0.6, -2.19, "#fff6e6");
  box(room, 3.96, 0.074, 0.3, -0.65, -0.22, -2.16, "#d1a275", 0.016);
  for (const x of [-0.56, 0.56])
    for (const z of [-0.28, 0.28]) {
      box(room, 0.074, 1.45, 0.074, x, -0.76, z, "#bf8659", 0.009);
    }
  box(base, 1.36, 0.058, 0.78, 0, -0.032, 0, "#cb9463", 0.024);
  const top = new T.Mesh(
    new T.PlaneGeometry(1.35, 0.77),
    new T.MeshStandardMaterial({ map: benchSurface() }),
  );
  top.rotation.x = -Math.PI / 2;
  top.receiveShadow = true;
  base.add(top);
  const stand = new T.Mesh(
    new T.CylinderGeometry(0.123, 0.13, 0.027, 48),
    new T.MeshStandardMaterial({ color: "#2a554e" }),
  );
  stand.position.copy(dispenser).y = 0.014;
  stand.castShadow = true;
  base.add(stand);
  const hoop = new T.Mesh(
    new T.TorusGeometry(0.105, 0.005, 8, 48),
    new T.MeshBasicMaterial({ color: "#daff90" }),
  );
  hoop.rotation.x = Math.PI / 2;
  hoop.position.copy(dispenser).y = 0.03;
  base.add(hoop);
  const basket = new T.Mesh(
    new T.CylinderGeometry(0.111, 0.083, 0.145, 32, 1, true),
    new T.MeshStandardMaterial({ color: "#d46a4d", side: T.DoubleSide }),
  );
  basket.position.copy(bin).y = 0.074;
  basket.castShadow = true;
  base.add(basket);
  const rim = new T.Mesh(
    new T.TorusGeometry(0.111, 0.009, 8, 48),
    new T.MeshStandardMaterial({ color: "#ffc397" }),
  );
  rim.position.copy(bin).y = 0.148;
  rim.rotation.x = Math.PI / 2;
  base.add(rim);
  const hole = new T.Mesh(
    new T.CircleGeometry(0.097, 32),
    new T.MeshBasicMaterial({ color: "#7e4032" }),
  );
  hole.position.copy(bin);
  hole.rotation.x = -Math.PI / 2;
  base.add(hole);
  const badge = new T.Mesh(
    new T.PlaneGeometry(0.074, 0.074),
    new T.MeshBasicMaterial({
      map: texture(128, 128, (c) => {
        c.fillStyle = "#fff3d7";
        c.font = "90px sans-serif";
        c.textAlign = "center";
        c.fillText("♻", 64, 96);
      }),
      transparent: true,
    }),
  );
  badge.position.copy(bin).z += 0.104;
  badge.rotation.x = -0.18;
  base.add(badge);

  const preview = new T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>(
    new T.BufferGeometry(),
    new T.MeshStandardMaterial(),
  );
  preview.position.copy(dispenser);
  preview.castShadow = true;
  preview.rotation.y = -0.38;
  base.add(preview);
  const ghost = new T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>(
    new T.BufferGeometry(),
    new T.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  ghost.visible = false;
  base.add(ghost);
  const meshes = new Map<
    number,
    T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>
  >();
  const shadowMap = texture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, "#21372a88");
    g.addColorStop(1, "#21372a00");
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
  const shadows = new Map<
    number,
    T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>
  >();
  const quad = new T.PlaneGeometry(1, 1);
  const hover = new Set<number>();
  function finish(mat: T.MeshStandardMaterial, recipe: Recipe) {
    mat.color.set(paints[recipe.paint]);
    mat.roughness = recipe.material === "Foam" ? 0.96 : 0.43;
    mat.metalness = recipe.material === "Metal" ? 0.54 : 0.03;
  }
  function sync(recipe: Recipe) {
    preview.geometry = lab.geometry(recipe);
    preview.scale.setScalar(
      recipe.shape === "Brick" ? 0.56 : recipe.shape === "Prism" ? 0.58 : 0.86,
    );
    finish(preview.material, recipe);
    preview.material.emissive.setHex(hover.has(-1) ? 0x404040 : 0);
    for (const [id, mesh] of meshes) {
      const p = lab.pieces.get(id);
      if (!p || p.geo !== mesh.geometry) {
        const shadow = shadows.get(id)!;
        base.remove(mesh, shadow);
        mesh.material.dispose();
        shadow.material.dispose();
        meshes.delete(id);
        shadows.delete(id);
      }
    }
    for (const [id, { data, body, geo }] of lab.pieces) {
      if (!meshes.has(id)) {
        const mesh = new T.Mesh(geo, new T.MeshStandardMaterial());
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.id = id;
        const shadow = new T.Mesh(
          quad,
          new T.MeshBasicMaterial({
            map: shadowMap,
            transparent: true,
            depthWrite: false,
          }),
        );
        shadow.rotation.x = -Math.PI / 2;
        base.add(mesh, shadow);
        meshes.set(id, mesh);
        shadows.set(id, shadow);
      }
      const mesh = meshes.get(id)!;
      mesh.position.copy(body.translation());
      mesh.quaternion.copy(body.rotation());
      mesh.scale.setScalar(data.size);
      finish(mesh.material, data);
      mesh.material.emissive.setHex(
        hover.has(id) ? 0x333833 : lab.selected === id ? 0x1b1b10 : 0,
      );
      const shadow = shadows.get(id)!;
      const { x, y, z } = mesh.position;
      shadow.visible = Math.abs(x) < 0.66 && Math.abs(z) < 0.37 && y > 0;
      shadow.position.set(x, 0.0007, z);
      shadow.scale.setScalar(0.27 * data.size);
      shadow.material.opacity = Math.min(0.8, 0.047 / Math.max(0.03, y));
    }
  }
  function pick(ray: T.Ray) {
    // Input rays are in bench coordinates. Intersection tests use world space.
    base.updateWorldMatrix(true, true);
    const caster = new T.Raycaster();
    caster.ray.copy(ray).applyMatrix4(base.matrixWorld);
    const hit = caster.intersectObjects(
      [preview, ...meshes.values()],
      false,
    )[0];
    return (
      hit && {
        id: hit.object === preview ? -1 : Number(hit.object.userData.id),
        distance: hit.distance,
      }
    );
  }
  return {
    scene,
    base,
    room,
    floor,
    sun,
    ghost,
    hover,
    rim,
    pick,
    sync,
    dispose() {
      disposeTree(scene);
      shadowMap.dispose();
      quad.dispose();
      sun.shadow.dispose();
    },
  };
}

export type Studio = ReturnType<typeof buildScene>;

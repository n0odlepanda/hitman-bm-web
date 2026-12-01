import * as THREE from "three";
import { FlyControls } from "./FlyControls.ts";

/** Three.js renderer + fly camera + FPS counter around one level object. */
export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 5, 200000);
  readonly controls: FlyControls;
  private level?: THREE.Object3D;
  private raf = 0;
  private frames = 0;
  private fpsT0 = performance.now();
  onFps?: (fps: number) => void;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x1b1d22);
    this.scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x3a3028, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(0.4, 1, 0.3);
    this.scene.add(sun);
    this.controls = new FlyControls(this.camera, this.renderer.domElement);
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    let last = performance.now();
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      this.controls.update(Math.min(0.1, (t - last) / 1000));
      last = t;
      this.renderer.render(this.scene, this.camera);
      this.frames++;
      if (t - this.fpsT0 >= 500) {
        this.onFps?.((this.frames * 1000) / (t - this.fpsT0));
        this.frames = 0;
        this.fpsT0 = t;
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  private resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private focus = new THREE.Box3();

  /** Camera high above the dense part of the level, looking down at an angle. */
  overview() {
    const c = this.focus.getCenter(new THREE.Vector3());
    const size = this.focus.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.z, 1000);
    this.camera.position.set(c.x + r * 0.15, c.y + r * 1.1, c.z + r * 0.9);
    this.controls.lookAt(c);
  }

  /**
   * Camera at eye height (170 units ≈ cm) above the first surface below (x, z),
   * looking horizontally along `yawDeg` (0 = -Z). Defaults to the centre of the dense part.
   */
  eyeLevel(x?: number, z?: number, yawDeg = 0) {
    if (!this.level) return;
    const c = this.focus.getCenter(new THREE.Vector3());
    const px = x ?? c.x;
    const pz = z ?? c.z;
    const ray = new THREE.Raycaster(new THREE.Vector3(px, this.focus.max.y + 20000, pz), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObject(this.level, true).find((h) => {
      const m = (h.object as THREE.Mesh).material as THREE.Material;
      return !m.transparent; // skip fog/water planes and other blended layers
    });
    const floor = hit ? hit.point.y : c.y;
    this.camera.position.set(px, floor + 170, pz);
    const yaw = (yawDeg * Math.PI) / 180;
    this.controls.lookAt(new THREE.Vector3(px - Math.sin(yaw) * 1000, floor + 170, pz - Math.cos(yaw) * 1000));
    this.controls.speed = 400;
  }

  lookFrom([x, y, z, tx, ty, tz]: number[]) {
    this.camera.position.set(x!, y!, z!);
    this.controls.lookAt(new THREE.Vector3(tx, ty, tz));
    this.controls.speed = 400;
  }

  setLevel(obj: THREE.Object3D, focus: THREE.Box3) {
    this.focus = focus.clone();
    if (this.level) {
      this.scene.remove(this.level);
      this.level.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    }
    this.level = obj;
    this.scene.add(obj);
    // Start above a corner of the dense part of the level, looking at its centre.
    const c = focus.getCenter(new THREE.Vector3());
    const size = focus.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.z, 1000);
    this.camera.position.set(c.x + r * 0.6, c.y + r * 0.45, c.z + r * 0.6);
    this.controls.lookAt(c);
    this.controls.speed = Math.max(200, r / 6);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.controls.destroy();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

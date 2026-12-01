import * as THREE from "three";

/**
 * Free-fly camera: click to capture the mouse, WASD to move, Space/E up, Ctrl/Q down,
 * Shift = fast, mouse wheel changes base speed. Esc releases the mouse.
 */
export class FlyControls {
  speed = 800; // units per second
  private yaw = 0;
  private pitch = 0;
  private readonly keys = new Set<string>();
  private readonly dispose: () => void;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly dom: HTMLElement,
  ) {
    camera.rotation.order = "YXZ";
    const onClick = () => {
      if (document.pointerLockElement !== dom) void dom.requestPointerLock();
    };
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== dom) return;
      this.yaw -= e.movementX * 0.002;
      this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - e.movementY * 0.002));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.type === "keydown") this.keys.add(e.code);
      else this.keys.delete(e.code);
    };
    const onWheel = (e: WheelEvent) => {
      this.speed = Math.max(10, Math.min(50000, this.speed * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
    };
    const onBlur = () => this.keys.clear();
    dom.addEventListener("click", onClick);
    document.addEventListener("mousemove", onMove);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    dom.addEventListener("wheel", onWheel, { passive: true });
    this.dispose = () => {
      dom.removeEventListener("click", onClick);
      document.removeEventListener("mousemove", onMove);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
      dom.removeEventListener("wheel", onWheel);
    };
  }

  lookAt(target: THREE.Vector3) {
    const d = target.clone().sub(this.camera.position).normalize();
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
  }

  update(dt: number) {
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    const k = this.keys;
    const move = new THREE.Vector3(
      (k.has("KeyD") ? 1 : 0) - (k.has("KeyA") ? 1 : 0),
      (k.has("Space") || k.has("KeyE") ? 1 : 0) - (k.has("ControlLeft") || k.has("KeyQ") ? 1 : 0),
      (k.has("KeyS") ? 1 : 0) - (k.has("KeyW") ? 1 : 0),
    );
    if (move.lengthSq() === 0) return;
    const fast = k.has("ShiftLeft") || k.has("ShiftRight") ? 4 : 1;
    move.normalize().multiplyScalar(this.speed * fast * dt);
    const vertical = move.y;
    move.y = 0;
    move.applyEuler(this.camera.rotation);
    move.y += vertical;
    this.camera.position.add(move);
  }

  destroy() {
    this.dispose();
    if (document.pointerLockElement === this.dom) document.exitPointerLock();
  }
}

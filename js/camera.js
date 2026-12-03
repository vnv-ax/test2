// camera.js — орбитальная камера за кораблём + следящий режим
import * as THREE from '../libs/three.module.min.js';

export class CameraRig {
  constructor(camera, dom) {
    this.cam = camera;
    this.dom = dom;
    this.target = null;      // Ship
    this.mode = 'follow';    // follow | top
    this.dist = 85;
    this.azim = Math.PI / 4;
    this.elev = 0.30;
    this.autoAzim = true;
    this.drag = null;

    dom.addEventListener('pointerdown', e => {
      if (e.button === 0) this.drag = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerup', () => { this.drag = null; });
    window.addEventListener('pointermove', e => {
      if (!this.drag) return;
      this.azim -= (e.clientX - this.drag.x) * 0.005;
      this.elev = Math.max(0.08, Math.min(1.35, this.elev + (e.clientY - this.drag.y) * 0.004));
      this.drag = { x: e.clientX, y: e.clientY };
    });
    dom.addEventListener('wheel', e => {
      this.dist = Math.max(20, Math.min(400, this.dist * (1 + Math.sign(e.deltaY) * 0.09)));
      e.preventDefault();
    }, { passive: false });
  }

  setTarget(ship) { this.target = ship; }

  toggleMode() {
    this.mode = this.mode === 'follow' ? 'top' : 'follow';
  }

  update(dt) {
    const t = this.target;
    if (!t) return;
    const p = t.body.position;
    // автоповорот за корму если пользователь не трогал
    const h = t.state.heading;
    if (this.autoAzim) {
      // плавно за корму
      const want = h + Math.PI;
      let err = want - this.azim;
      while (err > Math.PI) err -= 2 * Math.PI;
      while (err < -Math.PI) err += 2 * Math.PI;
      this.azim += err * Math.min(1, dt * 0.6);
    }

    if (this.mode === 'top') {
      this.cam.position.lerp(new THREE.Vector3(p.x, 190, p.z + 0.01), Math.min(1, dt * 4));
      this.cam.lookAt(p.x, 0, p.z);
    } else {
      const x = p.x + Math.cos(this.azim) * Math.cos(this.elev) * this.dist;
      const z = p.z + Math.sin(this.azim) * Math.cos(this.elev) * this.dist;
      const y = p.y + 14 + Math.sin(this.elev) * this.dist;
      this.cam.position.lerp(new THREE.Vector3(x, y, z), Math.min(1, dt * 5));
      this.cam.lookAt(p.x, p.y + 6, p.z);
    }
  }
}

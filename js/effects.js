// effects.js — вспышки, дым, всплески, след на воде, тряска камеры
import * as THREE from '../libs/three.module.min.js';

const TEX = {
  flash: new THREE.TextureLoader().load('textures/flash.png'),
  smoke: new THREE.TextureLoader().load('textures/smoke.png'),
  splash: new THREE.TextureLoader().load('textures/splash.png'),
  foam: new THREE.TextureLoader().load('textures/foam.png'),
};
for (const t of Object.values(TEX)) { t.colorSpace = THREE.SRGBColorSpace; }

export class Effects {
  constructor(scene, ocean) {
    this.scene = scene;
    this.ocean = ocean;
    this.particles = [];   // {sprite, vel, life, maxLife, grow}
    this.wakes = [];      // следы {mesh, life}
    this.shake = 0;
  }

  // ---- залп: вспышки у портов орудий + дым ----
  broadsideFlash(ship, guns, side) {
    const zSign = side === 'port' ? -1 : 1;
    for (const g of guns) {
      // мировая позиция порта
      const p = ship.worldPoint(g.x, g.z * 1.02);
      this.spawnFlash(p);
      this.spawnSmokeCluster(p, 3);
    }
    this.shake = Math.min(1, this.shake + (ship.isPlayer ? 0.5 : 0));
  }

  spawnFlash(p) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.flash, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0.95,
    }));
    s.scale.set(3.5, 3.5, 1);
    s.position.set(p.x, 3.2, p.z);
    this.scene.add(s);
    this.particles.push({ sprite: s, life: 0, maxLife: 0.22, grow: 14, kind: 'flash' });
  }

  spawnSmokeCluster(p, n) {
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: TEX.smoke, transparent: true, opacity: 0.5,
        depthWrite: false,
      }));
      s.scale.set(2.5, 2.5, 1);
      const wind = this.windRef ? this.windRef.vector() : { x: 1, z: 0 };
      s.position.set(
        p.x + (Math.random() - 0.5) * 2,
        3.5 + Math.random() * 2.2,
        p.z + (Math.random() - 0.5) * 2);
      this.particles.push({
        sprite: s, life: 0, maxLife: 2.6 + Math.random() * 1.6, grow: 3.2, kind: 'smoke',
        vel: { x: wind.x * 1.4 + (Math.random() - .5), y: 0.9 + Math.random() * 0.8, z: wind.z * 1.4 + (Math.random() - .5) },
      });
      this.scene.add(s);
    }
  }

  // ---- всплески недолётов вокруг цели ----
  splashesAt(target, n, dist) {
    const tp = target.body.position;
    for (let i = 0; i < Math.min(n, 10); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: TEX.splash, transparent: true, opacity: 0.85, depthWrite: false,
      }));
      const off = 15 + Math.random() * 45;
      const ang = Math.random() * Math.PI * 2;
      const x = tp.x + Math.cos(ang) * off, z = tp.z + Math.sin(ang) * off;
      s.scale.set(4, 4, 1);
      s.position.set(x, this.ocean.sampleHeight(x, z, this.ocean.time) + 0.5, z);
      this.scene.add(s);
      this.particles.push({ sprite: s, life: 0, maxLife: 1.1, grow: 5, kind: 'splash' });
    }
    // попадания: клубы дыма на корпусе
    for (let i = 0; i < 3; i++) {
      this.spawnSmokeCluster(tp, 1);
    }
  }

  // ---- след за кораблём ----
  spawnWake(ship) {
    if (!this.wakeMat) {
      this.wakeMat = new THREE.MeshBasicMaterial({
        map: TEX.foam, transparent: true, opacity: 0.4, depthWrite: false,
      });
    }
    const g = new THREE.PlaneGeometry(14, 26);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, this.wakeMat.clone());
    const p = ship.body.position;
    const h = ship.state.heading;
    m.position.set(p.x - Math.cos(h) * ship.cfg.length * 0.55, 0.3, p.z - Math.sin(h) * ship.cfg.length * 0.55);
    m.rotation.y = -h;
    this.scene.add(m);
    this.wakes.push({ mesh: m, life: 0 });
    if (this.wakes.length > 60) {
      const old = this.wakes.shift();
      this.scene.remove(old.mesh);
    }
  }

  update(dt) {
    // частицы
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      const k = p.life / p.maxLife;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      if (p.kind === 'smoke') {
        p.sprite.position.x += p.vel.x * dt;
        p.sprite.position.y += p.vel.y * dt;
        p.sprite.position.z += p.vel.z * dt;
        p.vel.y *= 0.99;
        p.sprite.material.opacity = 0.5 * (1 - k);
      } else if (p.kind === 'flash') {
        p.sprite.material.opacity = 0.95 * (1 - k);
      } else if (p.kind === 'splash') {
        p.sprite.material.opacity = 0.85 * (1 - k * k);
      }
      if (p.grow) {
        const gr = 1 + p.grow * dt * 0.4;
        p.sprite.scale.x *= gr; p.sprite.scale.y *= gr;
      }
    }
    // следы
    for (let i = this.wakes.length - 1; i >= 0; i--) {
      const w = this.wakes[i];
      w.life += dt;
      w.mesh.material.opacity = 0.4 * Math.max(0, 1 - w.life / 9);
      if (w.life > 9) {
        this.scene.remove(w.mesh);
        this.wakes.splice(i, 1);
      }
    }
    this.shake = Math.max(0, this.shake - dt * 1.4);
  }
}

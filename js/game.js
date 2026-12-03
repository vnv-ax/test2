// game.js — главный цикл: сцена, физика, корабли, ввод, HUD
import * as THREE from '../libs/three.module.min.js';
import * as CANNON from '../libs/cannon-es.js';
import { GLTFLoader } from '../libs/GLTFLoader.js';
import { CONFIG, KNOT, D2R } from './config.js';
import { Ocean } from './ocean.js';
import { Environment } from './environment.js';
import { Wind } from './wind.js';
import { Ship } from './ship.js';
import { buildBrig } from './shipModel.js';
import { Gunnery } from './guns.js';
import { Effects } from './effects.js';
import { Audio as GameAudio } from './audio.js';
import { HUD } from './hud.js';
import { CameraRig } from './camera.js';
import { AI } from './ai.js';

export class Game {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, innerWidth / innerHeight, 0.5, 6000);
    this.camera.position.set(120, 40, 120);

    this.env = new Environment(this.scene, this.renderer);
    this.ocean = new Ocean(this.scene, CONFIG);
    this.wind = new Wind(CONFIG);
    this.fx = new Effects(this.scene, this.ocean);
    this.fx.windRef = this.wind;

    this.audio = new GameAudio();
    this.hud = new HUD();

    // физический мир
    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, CONFIG.world.gravity, 0) });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.solver.iterations = 10;
    this.world.allowSleep = false;

    this.ships = [];
    this.clock = new THREE.Clock();
    this.paused = false;
    this.mission = null;

    this.rig = new CameraRig(this.camera, this.renderer.domElement);
    this.bindKeys();

    window.addEventListener('resize', () => this.onResize());
  }

  async load() { /* переопределяется сценой/миссией */ }

  // отладка из консоли браузера
  expose() { window.__game = this; }

  bindKeys() {
    this.keys = {};
    window.addEventListener('keydown', e => {
      this.keys[e.code] = true;
      const player = this.player;
      if (!player) return;
      switch (e.code) {
        case 'Space':
          this.fireBestSide();
          e.preventDefault();
          break;
        case 'Digit1': this.gunnery.aimMode = 'hull'; break;
        case 'Digit2': this.gunnery.aimMode = 'rigging'; break;
        case 'KeyC': this.rig.toggleMode(); break;
        case 'KeyH': this.hud.toggleHelp(); break;
        case 'Escape':
          this.paused = !this.paused;
          this.hud.toast(this.paused ? 'Пауза' : 'Продолжаем');
          break;
      }
    });
    window.addEventListener('keyup', e => { this.keys[e.code] = false; });
  }

  fireBestSide() {
    const g = this.gunnery, p = this.player;
    if (!g || !p) return;
    // на полигоне (без противника) — сигнальный залп
    if (!this.enemy) {
      const sides = ['port', 'starboard'].filter(s => g.broadside[s].loaded);
      if (!sides.length) return;
      g.fire(sides[0], null, g.aimMode || 'hull');
      this.audio.broadside(9, 1);
      this.fx.shake = 0.5;
      this.hud.toast('Сигнальный залп! Порох сухой.');
      return;
    }
    // какой борт ближе к цели
    const toE = Math.atan2(this.enemy.body.position.z - p.body.position.z,
      this.enemy.body.position.x - p.body.position.x);
    const rel = toE - p.state.heading;
    const side = Math.sin(rel) > 0 ? 'starboard' : 'port';
    g.aimMode = g.aimMode || 'hull';
    const fired = g.fire(side, this.enemy, g.aimMode);
    if (fired) {
      this.audio.broadside(9, p === this.player ? 1 : 0.6);
      this.fx.shake = 0.6;
    }
  }

  handleInput(dt) {
    const p = this.player;
    if (!p) return;
    const st = p.state;
    // руль
    let r = 0;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) r -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) r += 1;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) r += 0; // (заготовка)
    st.rudder += ((r) - st.rudder) * Math.min(1, dt * 2.2);

    // паруса
    if (this.keys['KeyQ']) st.sailSet = Math.max(0, st.sailSet - dt * 0.35);
    if (this.keys['KeyE']) st.sailSet = Math.min(1, st.sailSet + dt * 0.35);
  }

  addShip(ship) {
    ship.addToWorld(this.world);
    this.ships.push(ship);
    this.scene.add(ship.mesh);
  }

  makePlayerBrig(x, z, heading) {
    // процедурный бриг (плейсхолдер «Меркурия»)
    const hull = buildPlaceholderHull();
    const model = buildBrig(hull);
    const ship = new Ship({
      model: model.group, cfg: CONFIG.mercury,
      ocean: this.ocean, wind: this.wind, isPlayer: true,
      x, z, heading,
    });
    ship.rig = model; // паруса/мачты для анимации
    this.player = ship;
    this.gunnery = new Gunnery(ship, [
      { type: 'carronade', count: 18 },
      { type: 'long', count: 2 },
    ], this.world, this.fx);
    this.gunnery.aimMode = 'hull';
    this.addShip(ship);
    return ship;
  }

  makeEnemyFrigate(x, z, heading, onLoaded) {
    // загружаем GLB «Идалие»
    const loader = new GLTFLoader();
    loader.load('models/frigate_idalie.glb', gltf => {
      const m = gltf.scene;
      // центрируем и масштабируем: bbox 55×18×42 → длина 46 м
      const box = new THREE.Box3().setFromObject(m);
      const size = box.getSize(new THREE.Vector3());
      const scale = 46 / size.y;  // длина модели вдоль Y (sketchfab z-up?)
      m.scale.setScalar(scale);
      // повторно центрируем
      const box2 = new THREE.Box3().setFromObject(m);
      const c = box2.getCenter(new THREE.Vector3());
      m.position.sub(c);
      const root = new THREE.Group();
      root.add(m);
      // повернуть так, чтобы нос вдоль +X: у модели длина по Y
      m.rotation.x = Math.PI / 2; // Y → X? проверим по bbox после
      const ship = new Ship({
        model: root, cfg: CONFIG.idalie,
        ocean: this.ocean, wind: this.wind,
        x, z, heading,
      });
      this.enemy = ship;
      this.enemyGuns = new Gunnery(ship, [
        { type: 'long', count: 54 },
      ], this.world, this.fx);
      this.enemyGuns.aimMode = 'hull';
      this.addShip(ship);
      this.ai = new AI(ship, this.enemyGuns);
      onLoaded && onLoaded(ship);
    });
  }

  loop() {
    requestAnimationFrame(() => this.loop());
    const dt = Math.min(0.05, this.clock.getDelta());
    if (!this.paused && dt > 0) {
      this.wind.update(dt);
      this.handleInput(dt);

      // интегрируем вручную с sub-шагами: cannon очищает силы после КАЖДОГО step,
      // поэтому applyForce из ship.update нужно повторять перед каждым под-шагом
      const SUB = CONFIG.physics.substeps;
      const h = dt / SUB;
      for (let i = 0; i < SUB; i++) {
        for (const s of this.ships) s.update(h);
        if (this.ai && this.enemy) this.ai.update(h, this.player);
        this.world.step(h);
      }
      if (this.gunnery) this.gunnery.update(dt);
      if (this.enemyGuns) this.enemyGuns.update(dt);

      for (const s of this.ships) s.syncVisual(dt);
      this.mission && this.mission.update && this.mission.update(dt, this);
      this.hud.update(this.player, this.wind, this.gunnery || { broadside: { port: {}, starboard: {} } });

      // следы
      this._wakeT = (this._wakeT || 0) + dt;
      if (this._wakeT > 0.5) {
        this._wakeT = 0;
        for (const s of this.ships) {
          if (s.state.speedKnots > 1.5) this.fx.spawnWake(s);
        }
      }
      this.audio.setWind(this.wind.speed);
    }
    this.ocean.update(dt, this.camera.position);
    this.env.update(this.camera.position);
    this.fx.update(dt);
    this.rig.update(dt);
    // тряска камеры
    if (this.fx.shake > 0.01) {
      const s = this.fx.shake;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s * 0.6;
      this.camera.position.z += (Math.random() - 0.5) * s;
    }
    this.renderer.render(this.scene, this.camera);
  }
}

// ---- плейсхолдер корпуса брига: закруглённый бокс с палубой ----
function buildPlaceholderHull() {
  const g = new THREE.Group();
  const L = 29.5, W = 9.4;

  // корпус: лофт из коробок — упрощённо: основной корпус + сужение к носу
  const main = new THREE.Mesh(
    new THREE.BoxGeometry(L * 0.62, 4.2, W),
    new THREE.MeshStandardMaterial({ color: 0x5a4128, roughness: 0.9 })
  );
  main.position.set(-L * 0.05, 1.4, 0);
  g.add(main);

  // нос — конус
  const bow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, W / 2, L * 0.4, 4),
    new THREE.MeshStandardMaterial({ color: 0x503a24, roughness: 0.9 })
  );
  bow.rotation.z = -Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.position.set(L * 0.36, 1.4, 0);
  g.add(bow);

  // корма — тупая
  const stern = new THREE.Mesh(
    new THREE.BoxGeometry(L * 0.12, 4.6, W * 0.8),
    new THREE.MeshStandardMaterial({ color: 0x543d26, roughness: 0.9 })
  );
  stern.position.set(-L * 0.42, 1.8, 0);
  g.add(stern);

  // палуба
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(L * 0.86, 0.3, W * 0.92),
    new THREE.MeshStandardMaterial({ map: null, color: 0x9a7b52, roughness: 0.95 })
  );
  deck.position.set(0, 3.6, 0);
  g.add(deck);

  // фальшборт
  const rail = new THREE.Mesh(
    new THREE.BoxGeometry(L * 0.86, 0.5, W * 0.98),
    new THREE.MeshStandardMaterial({ color: 0x6b4f30, roughness: 0.9, transparent: true, opacity: 0.85 })
  );
  rail.position.set(0, 4.1, 0);
  g.add(rail);

  return g;
}

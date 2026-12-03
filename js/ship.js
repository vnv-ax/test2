// ship.js — физика корабля: паруса, сопротивление, руль, качка, cannon-es тело
import * as THREE from '../libs/three.module.min.js';
import * as CANNON from '../libs/cannon-es.js';
import { KNOT } from './config.js';

export class Ship {
  /**
   * @param opts: {model: THREE.Group (визуал), cfg: корабельные ТТХ, ocean, wind, isPlayer}
   */
  constructor(opts) {
    this.cfg = opts.cfg;
    this.ocean = opts.ocean;
    this.wind = opts.wind;
    this.isPlayer = !!opts.isPlayer;
    this.name = opts.cfg.name;

    // --- визуал ---
    this.mesh = opts.model;
    // нос корабля вдоль +X локально

    // --- физическое тело (бокс) ---
    const { length: L, width: W } = this.cfg;
    this.body = new CANNON.Body({
      mass: this.cfg.mass,
      shape: new CANNON.Box(new CANNON.Vec3(L / 2, 2.5, W / 2)),
      linearDamping: 0.0, angularDamping: 0.4,
    });
    this.body.position.set(opts.x || 0, 0, opts.z || 0);
    this.body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), opts.heading || 0);

    // --- состояние WS&IM-стиля ---
    this.state = {
      speedKnots: 0,
      heading: opts.heading || 0,
      sailSet: 1.0,        // 0..1 доля парусов
      rudder: 0,           // -1..1
      // damage
      hull: this.cfg.hullBoxes, hullMax: this.cfg.hullBoxes,
      rigging: this.cfg.riggingSections * this.cfg.riggingPerSection,
      riggingMax: this.cfg.riggingSections * this.cfg.riggingPerSection,
      crew: this.cfg.crew, crewMax: this.cfg.crew,
      sunk: false, struck: false,
      pumps: 0, water: 0,
    };

    // качка
    this.roll = 0; this.pitch = 0;

    // регистрируем в мире позже снаружи
    this._wavePoint = { x: 0, z: 0 };
  }

  addToWorld(world) {
    world.addBody(this.body);
  }

  // угол между носом корабля и ветром (0 = смотрим в нос ветра)
  windAngle() {
    const from = this.wind.from();
    const bow = { x: Math.cos(this.state.heading), z: Math.sin(this.state.heading) };
    const dot = from.x * bow.x + from.z * bow.z;
    return Math.acos(Math.max(-1, Math.min(1, dot))); // 0..PI
  }

  // эффективная тяга парусов (Н): полярная диаграмма упрощённая
  sailThrust() {
    const w = this.wind.speed;
    const rel = this.wind.blowing();
    const ang = this.windAngle(); // 0=в лоб, PI=попутный
    const set = this.state.sailSet * (this.state.sailDamage ?? 1);

    // эффективность по курсу: бейдевинд 0.62, галфвинд 0.85, бакштаг 1.0, фордевинд 0.82
    let eff;
    if (ang < Math.PI / 2) eff = 0.35 + 0.27 * (ang / (Math.PI / 2)); // бейдевинд
    else if (ang < Math.PI * 0.75) eff = 0.62 + 0.38 * ((ang - Math.PI / 2) / (Math.PI / 4));
    else eff = 0.98 - 0.16 * ((ang - Math.PI * 0.75) / (Math.PI / 4));

    // сила ~ скорость² и площадь
    const F = this.cfg.sailForceK * (this.cfg.sailArea / 100) * w * w * 0.01 * eff * set;
    // гасим при больших скоростях (предел)
    return F;
  }

  update(dt) {
    const st = this.state;
    if (st.sunk) return;

    const body = this.body;
    // --- позиция носа в мировых координатах ---
    const q = body.quaternion;
    const fwd = new CANNON.Vec3(1, 0, 0);
    q.vmult(fwd, fwd);

    // --- тяга парусов вдоль носа ---
    const F = this.sailThrust();
    // ветер толкает и вбок (снос)
    const wind = this.wind.vector();
    const rel = { x: wind.x, z: wind.z };
    // угол между ветром и носом для боковой силы: чем острее к ветру, тем больше снос
    const ang = this.windAngle();
    const lateralK = Math.max(0.08, Math.sin(ang)) * 0.55;

    // сила в локальных осях
    const thrustLocal = F;
    const latLocal = lateralK * F * 0.8;

    // применяем как силы в мировых осях через ориентацию
    const right = new CANNON.Vec3(0, 0, 1);
    q.vmult(right, right);

    body.applyForce(new CANNON.Vec3(
      fwd.x * thrustLocal + right.x * latLocal,
      0,
      fwd.z * thrustLocal + right.z * latLocal,
    ), body.position);

    // --- сопротивление: продольное и поперечное ---
    const v = body.velocity;
    const vFwd = v.dot(fwd);
    const vRight = v.dot(right);
    const cdF = -this.cfg.forwardDragK * vFwd * Math.abs(vFwd);
    const cdR = -this.cfg.lateralDragK * vRight * Math.abs(vRight);
    body.applyForce(new CANNON.Vec3(
      fwd.x * cdF + right.x * cdR, 0, fwd.z * cdF + right.z * cdR), body.position);

    // --- руль: момент от скорости потока ---
    const rudderF = this.cfg.rudderArea * 600 * Math.abs(vFwd);
    const turnDir = Math.sign(this.state.rudder || 0.001);
    body.applyTorque(new CANNON.Vec3(
      0, -this.state.rudder * rudderF * 0.55 * (vFwd > 0 ? 1 : -1), 0));

    // --- якорь-эффект при малом ходе ---
    if (Math.abs(vFwd) < 0.15 && F < 20000) {
      body.velocity.x *= 0.995; body.velocity.z *= 0.995;
      body.angularVelocity.y *= 0.98;
    }

    // --- плавучесть: прижимаем к волне ---
    // (суппорт-точки: нос, корма, борт)
    const L = this.cfg.length, W = this.cfg.width;
    const pBow = this.worldPoint(L * 0.4, 0);
    const pStern = this.worldPoint(-L * 0.4, 0);
    const pPort = this.worldPoint(0, -W / 2);
    const pStbd = this.worldPoint(0, W / 2);
    const t = this.ocean.time;
    const hB = this.ocean.sampleHeight(pBow.x, pBow.z, t);
    const hS = this.ocean.sampleHeight(pStern.x, pStern.z, t);
    const hP = this.ocean.sampleHeight(pPort.x, pPort.z, t);
    const hR = this.ocean.sampleHeight(pStbd.x, pStbd.z, t);

    // вертикальная пружина к среднему уровню + тангаж/крен от волн
    const hMid = (hB + hS + hP + hR) / 4;
    const depth = body.position.y - hMid;
    // пружина по вертикали (мягче + демпфер пропорционально шагу)
    const kz = this.cfg.mass * 2.5;
    const cd = 2 * Math.sqrt(kz / this.cfg.mass) * this.cfg.mass * 0.55;
    // архимед + пружина: у поверхности сила = mg (компенсирует гравитацию),
    // глубже — линейно растёт
    const g0 = 9.81;
    const fy = this.cfg.mass * g0 - depth * kz - body.velocity.y * cd;
    body.applyForce(new CANNON.Vec3(0, fy, 0), body.position);

    // ориентация: держим нос вдоль heading — гасим крен/тангаж тела, качку делаем визуально
    const yaw = Math.atan2(fwd.z, fwd.x);
    const want = new CANNON.Quaternion();
    want.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    // мягко доворачиваем текущий кватернион к want (без рысканья)
    const slerped = q.slerp(want, Math.min(1, dt * 6), new CANNON.Quaternion());
    body.quaternion.copy(slerped);
    body.quaternion.normalize();
    body.angularVelocity.set(0, 0, 0);
    body.angularVelocity.y = this._lastYawRate || 0;
    // запоминаем скорость рысканья для инерции руля
    this._lastYawRate = (yaw - (this._lastYaw ?? yaw));
    while (this._lastYawRate > Math.PI) this._lastYawRate -= 2 * Math.PI;
    while (this._lastYawRate < -Math.PI) this._lastYawRate += 2 * Math.PI;
    this._lastYawRate = (this._lastYawRate / Math.max(dt, 1e-4)) * 0.2;
    this._lastYaw = yaw;

    // качка вокруг осей: разница высот
    const pitchT = (hB - hS) / L;   // нос-корма
    const rollT = (hR - hP) / W;    // борт-борт
    this.pitch += ((pitchT * 0.9) - this.pitch) * Math.min(1, dt * 1.8);
    this.roll += ((rollT * 0.85 + (this.state.rudder ? -vFwd * 0.004 * this.state.rudder : 0)) - this.roll) * Math.min(1, dt * 1.4);

    // ограничение скорости
    const vmax = this.cfg.maxSpeedKnots * KNOT;
    const sp = Math.hypot(v.x, v.z);
    if (sp > vmax) { v.x *= vmax / sp; v.z *= vmax / sp; }
    st.speedKnots = sp / KNOT;

    // heading из тела
    st.heading = Math.atan2(fwd.z, fwd.x);
  }

  // получить урон (WS&IM-стиль: H/G/C/R) от залпа
  receiveDamage(dmg, aim, raking, attacker) {
    const st = this.state;
    if (st.sunk || st.struck) return;
    st.hull = Math.max(0, st.hull - dmg.hull);
    st.rigging = Math.max(0, st.rigging - dmg.rigging);
    st.crew = Math.max(0, st.crew - dmg.crew);
    // орудийные «квадраты» уменьшают скорострельность (упрощённо через reload-множитель)
    this.gunDamage = (this.gunDamage || 0) + (dmg.gun || 0);
    // вода в трюме
    st.water += dmg.water || 0;

    // урон такелажу снижает тягу
    const rigFrac = st.rigging / st.riggingMax;
    if (rigFrac < 0.75) this.state.sailDamage = 0.6;
    else if (rigFrac < 0.5) this.state.sailDamage = 0.35;
    else if (rigFrac < 0.25) this.state.sailDamage = 0.15;
    else this.state.sailDamage = 1;

    // капитуляция (WS&IM: striking when hull/crew/rigging gone)
    if (st.hull <= 0 || st.crew <= 8 || st.rigging <= 0) {
      st.struck = true;
    }
    // затопление: вода в трюме
    if (st.water > st.hullMax * 0.6) {
      st.sunk = true;
    }
  }

  worldPoint(lx, lz) {
    const qq = this.body.quaternion;
    const v = new CANNON.Vec3(lx, 0, lz);
    qq.vmult(v, v);
    v.x += this.body.position.x; v.z += this.body.position.z;
    return v;
  }

  // визуал следует за физикой
  syncVisual(dt) {
    const p = this.body.position;
    this.mesh.position.set(p.x, p.y, p.z);
    this.mesh.quaternion.set(this.body.quaternion.x, this.body.quaternion.y, this.body.quaternion.z, this.body.quaternion.w);
    // добавляем качку поверх
    this.mesh.rotateZ(this.roll);
    this.mesh.rotateX(this.pitch);
  }
}

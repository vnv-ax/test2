// guns.js — артиллерия: залпы, снаряды, перезарядка, урон (WS&IM-стиль)
import * as THREE from '../libs/three.module.min.js';
import * as CANNON from '../libs/cannon-es.js';

export class Gunnery {
  /**
   * @param ship — объект Ship
   * @param gunsSpec: [{type:'carronade'|'long', count, side:'port'|'starboard'|'bow'|'stern'}...]
   */
  constructor(ship, gunsSpec, world, effects) {
    this.ship = ship;
    this.world = world;
    this.fx = effects;
    this.broadside = {
      port: { loaded: true, reloadT: 0, guns: [], initial: true },
      starboard: { loaded: true, reloadT: 0, guns: [], initial: true },
    };
    this.projectiles = [];   // активные снаряды
    this.gunsSpec = gunsSpec;

    // расставить орудия визуально по борту
    this.buildGunPositions(gunsSpec);
  }

  buildGunPositions(specs) {
    const L = this.ship.cfg.length;
    // порты пушек: 9 на борт для 18 карронад
    const nPort = Math.floor((specs.find(s => s.type === 'carronade')?.count || 0) / 2);
    for (let side = 0; side < 2; side++) {
      const sideName = side === 0 ? 'port' : 'starboard';
      const zSign = side === 0 ? -1 : 1;
      for (let i = 0; i < nPort; i++) {
        const x = L * 0.32 - i * (L * 0.6 / Math.max(1, nPort - 1));
        this.broadside[sideName].guns.push({
          x, z: zSign * (this.ship.cfg.width / 2 - 0.4), type: 'carronade',
        });
      }
      // длинные пушки: погонные на баке и ретардные на корме
      const longs = specs.filter(s => s.type === 'long');
      for (const s of longs) {
        this.broadside[sideName].guns.push({ x: L * 0.42, z: zSign * 1.2, type: 'long', fwd: true });
      }
    }
  }

  canFire(side) { return this.broadside[side].loaded && !this.ship.state.sunk; }

  // выстрел бортом в цель (возвр. оценки)
  fire(side, targetShip, aim = 'hull') {
    const bs = this.broadside[side];
    if (!bs.loaded || this.ship.state.sunk) return false;
    bs.loaded = false;
    bs.reloadT = 0;
    bs.initial = false;

    const nGuns = bs.guns.filter(g => g.type === 'carronade' || g.type === 'long').length;
    this.fx.broadsideFlash(this.ship, bs.guns, side);

    // ---- аналитическое попадание по WS&IM-таблицам ----
    if (!targetShip) return true;  // сигнальный залп без цели
    const dist = this.distanceTo(targetShip);
    const carronadeRange = 700;
    const effective = bs.guns.filter(g => g.type !== 'carronade' || dist <= carronadeRange).length;
    if (!effective) return true; // залп выпущен, но все вне дальности

    // базовая вероятность
    let p = 0.62 * Math.pow(0.86, Math.max(0, (dist - 100) / 100));
    // рейк (огонь вдоль корпуса)
    const rake = this.rakeAngle(targetShip);
    if (rake > 0.65) p *= 1.75;
    // качество экипажа и первоначальный залп
    if (bs.initial) p *= 1.3;
    // прицел
    p *= (aim === 'rigging') ? 1.15 : 1.0;
    p = Math.max(0.03, Math.min(0.85, p));

    const hits = [];
    for (let i = 0; i < effective; i++) {
      if (Math.random() < p) hits.push(i);
    }
    const dmg = this.computeDamage(hits.length, effective, aim, rake > 0.65);
    targetShip.receiveDamage(dmg, aim, rake > 0.65, this.ship);
    this.fx.splashesAt(targetShip, Math.max(0, effective - hits.length), dist);
    return true;
  }

  computeDamage(hitCount, gunCount, aim, raking) {
    // WS&IM: H/G/C/R типы урона; здесь вероятностно
    const out = { hull: 0, gun: 0, crew: 0, rigging: 0, water: 0 };
    if (hitCount === 0) return out;
    const scale = hitCount;
    if (aim === 'rigging') {
      out.rigging = Math.round(scale * (raking ? 1.7 : 1.0));
      out.crew = Math.round(scale * 0.25);
    } else {
      out.hull = Math.round(scale * (raking ? 1.6 : 1.0));
      out.gun = Math.random() < 0.5 ? Math.round(scale * 0.35) : 0;
      out.crew = Math.round(scale * 0.3);
      if (raking && Math.random() < 0.35) out.water = Math.round(1 + scale * 0.2); // пробоины ватерлинии
    }
    return out;
  }

  distanceTo(target) {
    const a = this.ship.body.position, b = target.body.position;
    return Math.hypot(a.x - b.x, a.z - b.z);
  }

  rakeAngle(target) {
    // косинус между бортом цели и линией огня
    const a = this.ship.body.position, b = target.body.position;
    const fireDir = { x: b.x - a.x, z: b.z - a.z };
    const len = Math.hypot(fireDir.x, fireDir.z) || 1;
    fireDir.x /= len; fireDir.z /= len;
    // нос цели
    const q = target.body.quaternion;
    const fwd = q.vmult ? (() => { const f = new CANNON.Vec3(1, 0, 0); const o = new CANNON.Vec3(); q.vmult(f, o); return o; })() : { x: 1, z: 0 };
    const dot = Math.abs(fwd.x * fireDir.x + fwd.z * fireDir.z);
    return dot; // ~1 = чистый рейк
  }

  update(dt) {
    for (const side of ['port', 'starboard']) {
      const bs = this.broadside[side];
      if (!bs.loaded) {
        bs.reloadT += dt;
        const rl = this.reloadTime(side);
        if (bs.reloadT >= rl) { bs.loaded = true; bs.reloadT = 0; }
      }
    }
  }

  reloadTime(side) {
    const crewFrac = this.ship.state.crew / this.ship.state.crewMax;
    const base = 34 * (1.6 - crewFrac); // мал экипаж — дольше
    return base;
  }
}

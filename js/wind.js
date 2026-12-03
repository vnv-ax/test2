// wind.js — ветер: направление, сила, биение и порывы
import { D2R } from './config.js';

export class Wind {
  constructor(cfg) {
    this.cfg = cfg.wind;
    this.dirDeg = this.cfg.baseDirDeg;   // откуда дует
    this.speed = this.cfg.baseSpeed;     // м/с
    this.t = 0;
  }

  // вектор скорости ветра (м/с, направление куда дует)
  vector() {
    const a = (this.dirDeg + 180) * D2R; // куда дует = откуда + 180
    return new (class {
      constructor(x, z) { this.x = x; this.z = z; }
      get length() { return Math.hypot(this.x, this.z); }
    })(Math.cos(a) * this.speed, Math.sin(a) * this.speed);
  }

  // куда дует, вектор (x,z)
  blowing() {
    const a = (this.dirDeg + 180) * D2R;
    return { x: Math.cos(a), z: Math.sin(a) };
  }

  // откуда дует, вектор (x,z)
  from() {
    const a = this.dirDeg * D2R;
    return { x: Math.cos(a), z: Math.sin(a) };
  }

  beaufort() {
    const s = this.speed;
    if (s < 0.5) return { n: 0, name: 'Штиль' };
    if (s < 1.6) return { n: 1, name: 'Тихий' };
    if (s < 3.4) return { n: 2, name: 'Легкий' };
    if (s < 5.5) return { n: 3, name: 'Слабый' };
    if (s < 8) return { n: 4, name: 'Умеренный' };
    if (s < 10.8) return { n: 5, name: 'Свежий' };
    if (s < 13.9) return { n: 6, name: 'Сильный' };
    if (s < 17.2) return { n: 7, name: 'Крепкий' };
    if (s < 20.8) return { n: 8, name: 'Очень крепкий' };
    return { n: 9, name: 'Шторм' };
  }

  update(dt) {
    this.t += dt;
    const c = this.cfg;
    this.dirDeg = c.baseDirDeg + Math.sin(this.t * 2 * Math.PI / c.swingPeriod) * c.swingDeg;
    this.speed = c.baseSpeed
      + Math.sin(this.t * 2 * Math.PI / c.gustPeriod) * c.gust
      + Math.sin(this.t * 2 * Math.PI / 7.3) * 0.8;
  }
}

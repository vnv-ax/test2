// ai.js — ИИ противника («Идалие»): курсы, попытка борта, уклонение от Т
export class AI {
  constructor(ship, guns) {
    this.ship = ship;
    this.guns = guns;
    this.mode = 'pursue';   // pursue | broadside | repair | flee
    this.timer = 0;
    this.fireDelay = 0;
    this.idealDist = 350;  // держит дистанцию для длинных пушек
    this.aim = 'hull';
  }

  update(dt, player) {
    if (this.ship.state.sunk || this.ship.state.struck) return;
    const s = this.ship, ps = player;
    const d = Math.hypot(
      s.body.position.x - ps.body.position.x,
      s.body.position.z - ps.body.position.z);

    // цель: держать дистанцию 300-450 м и развернуть борт
    const toP = Math.atan2(
      ps.body.position.z - s.body.position.z,
      ps.body.position.x - s.body.position.x);

    // желаемый курс: чуть в сторону от прямой на игрока (параллельный курс)
    let desired;
    if (d > this.idealDist * 1.4) desired = toP;                 // сближение
    else if (d < this.idealDist * 0.55) desired = toP + Math.PI / 2; // отворот
    else desired = toP + Math.PI / 2 * 0.35;                       // параллельно

    // руль к курсу
    let cur = s.state.heading;
    let err = desired - cur;
    while (err > Math.PI) err -= 2 * Math.PI;
    while (err < -Math.PI) err += 2 * Math.PI;
    s.state.rudder = Math.max(-1, Math.min(1, err * 1.6));

    // паруса
    s.state.sailSet = (d > 900) ? 1.0 : 0.8;

    // огонь: когда цель в секторе борта
    this.fireDelay -= dt;
    if (this.fireDelay <= 0 && d < 1500) {
      // какой борт смотрит на игрока?
      const rel = toP - cur;
      const side = Math.sin(rel) > 0 ? 'starboard' : 'port';
      const bs = this.guns.broadside[side];
      if (bs.loaded) {
        // угол от траверза: |rel - ±90°| < 35°
        const ok = Math.abs(Math.abs(rel) - Math.PI / 2) < 0.7;
        if (ok) {
          this.guns.aimMode = this.aim;
          this.guns.fire(side, ps, this.aim);
          this.fireDelay = 4 + Math.random() * 3;
        }
      }
    }
  }
}

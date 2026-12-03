// mission.js — структура миссии: цели, брифинг, победа/поражение
// Миссия 1 «Почтовый рейс»: доставить депешу из Севастополя в Одессу,
// по пути — встреча с турецким фрегатом «Идалие». Прорваться или уйти.

export class Mission {
  constructor(game, spec) {
    this.game = game;
    this.spec = spec;
    this.state = 'briefing';
    this.time = 0;
    this.checks = spec.checks || [];
  }

  start() {
    this.state = 'sailing';
    this.game.hud.setMissionText(this.spec.objective);
    this.game.hud.showBriefing(this.spec.briefing, () => {
      this.game.audio.init();
      this.game.audio.resume();
    });
  }

  update(dt, game) {
    if (this.state === 'done' || this.state === 'failed') return;
    this.time += dt;
    this.spec.onUpdate && this.spec.onUpdate(dt, game, this);
  }

  complete(text) {
    if (this.state !== 'sailing') return;
    this.state = 'done';
    game.hud.showEnd(true, text);
  }

  fail(text) {
    if (this.state !== 'sailing') return;
    this.state = 'failed';
    game.hud.showEnd(false, text);
  }
}

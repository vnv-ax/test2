// hud.js — интерфейс: курс, скорость, ветер, паруса, орудия, урон, задачи миссии
export class HUD {
  constructor(opts) {
    this.root = document.getElementById('hud');
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-block" id="hud-ship">
          <div class="hud-title">БРИГ «МЕРКУРИЙ»</div>
          <div class="row"><span>Курс:</span><b id="hdg">000°</b></div>
          <div class="row"><span>Скорость:</span><b id="spd">0.0 уз</b></div>
          <div class="row"><span>Паруса:</span><b id="sail">полные</b></div>
        </div>
        <div class="hud-block" id="hud-wind">
          <div class="hud-title">ВЕТЕР</div>
          <div class="windrose" id="windrose">
            <canvas id="windrose-canvas" width="120" height="120"></canvas>
          </div>
          <div class="row"><span>Направление:</span><b id="winddir">ЮЗ</b></div>
          <div class="row"><span>Сила:</span><b id="windspd">—</b></div>
        </div>
      </div>

      <div class="hud-bottom">
        <div class="hud-block" id="hud-guns">
          <div class="hud-title">ОРУДИЯ</div>
          <div class="row"><span>Левый борт:</span><b id="gun-p">заряжен</b></div>
          <div class="row"><span>Правый борт:</span><b id="gun-s">заряжен</b></div>
          <div class="row small"><span>Прицел:</span><b id="aim">корпус</b></div>
        </div>
        <div class="hud-block" id="hud-status">
          <div class="hud-title">СОСТОЯНИЕ</div>
          <div class="bar"><label>Корпус</label><div class="bar-track"><div id="bar-hull"></div></div><b id="val-hull"></b></div>
          <div class="bar"><label>Такелаж</label><div class="bar-track"><div id="bar-rig"></div></div><b id="val-rig"></b></div>
          <div class="bar"><label>Экипаж</label><div class="bar-track"><div id="bar-crew"></div></div><b id="val-crew"></b></div>
        </div>
        <div class="hud-block" id="hud-mission">
          <div class="hud-title">ЗАДАНИЕ</div>
          <div id="mission-text" class="mission">—</div>
        </div>
      </div>

      <div id="toast" class="toast"></div>
      <div id="briefing" class="briefing hidden"></div>
      <div id="endscreen" class="endscreen hidden"></div>
      <div id="help-panel" class="help hidden">
        <h3>Управление</h3>
        <table>
          <tr><td>W / S</td><td>руль влево/вправо (только при заднем/переднем ходе)</td></tr>
          <tr><td>Q / E</td><td>поднять / опустить паруса</td></tr>
          <tr><td>Пробел</td><td>залп ближайшим бортом</td></tr>
          <tr><td>1 / 2</td><td>прицел: корпус / такелаж</td></tr>
          <tr><td>ЛКМ перетаскивание</td><td>камера орбита</td></tr>
          <tr><td>колесо</td><td>зум</td></tr>
          <tr><td>C</td><td>вид от борта / сверху</td></tr>
          <tr><td>H</td><td>эта справка</td></tr>
          <tr><td>Esc</td><td>пауза / меню</td></tr>
        </table>
      </div>
    `;
    this.el = {};
    for (const id of ['hdg', 'spd', 'sail', 'winddir', 'windspd', 'gun-p', 'gun-s', 'aim',
      'bar-hull', 'bar-rig', 'bar-crew', 'val-hull', 'val-rig', 'val-crew',
      'mission-text', 'toast', 'briefing', 'endscreen', 'help-panel']) {
      this.el[id] = document.getElementById(id);
    }
    this.windroseCtx = document.getElementById('windrose-canvas').getContext('2d');
  }

  update(ship, wind, guns) {
    const st = ship.state;
    // курс в градусах (0=север?) — у нас 0 = +X (восток)
    let hdg = ((Math.atan2(-st.heading, st.heading) * 180 / Math.PI) % 360 + 360) % 360;
    this.el['hdg'].textContent = Math.round(((st.heading * 180 / Math.PI) % 360 + 360) % 360) + '°';
    this.el['spd'].textContent = st.speedKnots.toFixed(1) + ' уз';
    const sn = ['нет', 'взятые рифы', 'полные'][Math.round(st.sailSet * 2)] || '—';
    this.el['sail'].textContent = st.sailSet <= 0.05 ? 'нет' :
      st.sailSet < 0.5 ? 'рифы' : st.sailSet < 0.95 ? 'неполные' : 'полные';

    const bf = wind.beaufort();
    const dirs = ['С', 'ССВ', 'СВ', 'ВСВ', 'В', 'ВЮВ', 'ЮВ', 'ЮЮВ', 'Ю', 'ЮЮЗ', 'ЮЗ', 'ЗЮЗ', 'З', 'ЗСЗ', 'СЗ', 'ССЗ'];
    const wdir = dirs[Math.round(((wind.dirDeg % 360) + 360) % 360 / 22.5) % 16];
    this.el['winddir'].textContent = wdir;
    this.el['windspd'].textContent = `${bf.n} ${bf.name} (${wind.speed.toFixed(1)} м/с)`;

    // паруса, ЛБ/ПрБ
    const p = guns.broadside.port, s = guns.broadside.starboard;
    this.el['gun-p'].textContent = p.loaded ? (p.initial ? 'заряжен ★' : 'заряжен') : `перезарядка ${Math.max(0, Math.round(guns.reloadTime('port') - p.reloadT))}с`;
    this.el['gun-s'].textContent = s.loaded ? (s.initial ? 'заряжен ★' : 'заряжен') : `перезарядка ${Math.max(0, Math.round(guns.reloadTime('starboard') - s.reloadT))}с`;
    this.el['aim'].textContent = guns.aimMode === 'rigging' ? 'такелаж' : 'корпус';

    // полосы урона
    const setBar = (bar, val, max, valEl) => {
      const f = Math.max(0, val / max);
      bar.style.width = (f * 100) + '%';
      bar.className = f > 0.6 ? 'ok' : f > 0.3 ? 'warn' : 'crit';
      valEl.textContent = `${val}/${max}`;
    };
    setBar(this.el['bar-hull'], st.hull, st.hullMax, this.el['val-hull']);
    setBar(this.el['bar-rig'], st.rigging, st.riggingMax, this.el['val-rig']);
    setBar(this.el['bar-crew'], st.crew, st.crewMax, this.el['val-crew']);

    this.drawWindrose(ship, wind);
  }

  drawWindrose(ship, wind) {
    const ctx = this.windroseCtx;
    const W = 120, C = W / 2;
    ctx.clearRect(0, 0, W, W);
    // фон
    ctx.strokeStyle = 'rgba(200,215,230,0.35)';
    ctx.fillStyle = 'rgba(10,20,30,0.55)';
    ctx.beginPath(); ctx.arc(C, C, 55, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // румбы
    ctx.fillStyle = 'rgba(200,215,230,0.5)';
    ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const x = C + Math.sin(a) * 46, y = C - Math.cos(a) * 46;
      ctx.fillText(['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЮ', 'ЗЮ', 'З'][i], x, y + 3);
    }
    // стрелка ветра: откуда дует = dirDeg (метео). На канве север вверх.
    const wAng = (wind.dirDeg - 90) * Math.PI / 180; // в нашу систему
    ctx.save();
    ctx.translate(C, C);
    ctx.rotate(wAng * 0 + (wind.dirDeg * Math.PI / 180));
    // стрелка ВЕТЕР (куда дует)
    ctx.strokeStyle = '#9fd0ff'; ctx.fillStyle = '#9fd0ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -40);
    ctx.lineTo(0, 18);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 30); ctx.lineTo(-7, 14); ctx.lineTo(7, 14); ctx.closePath();
    ctx.fill();
    ctx.restore();
    // корабль: нос. heading: 0=+X(восток). На канве восток = вправо
    ctx.save();
    ctx.translate(C, C);
    ctx.rotate(ship.state.heading);
    ctx.fillStyle = '#ffd27a';
    ctx.beginPath();
    ctx.moveTo(24, 0); ctx.lineTo(-10, -7); ctx.lineTo(-10, 7); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  toast(msg, ms = 2600) {
    const t = this.el['toast'];
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this._tt);
    this._tt = setTimeout(() => t.classList.remove('show'), ms);
  }

  showBriefing(html, onGo) {
    const b = this.el['briefing'];
    b.innerHTML = html + '<button id="brief-go">Отдать швартовы!</button>';
    b.classList.remove('hidden');
    document.getElementById('brief-go').onclick = () => {
      b.classList.add('hidden');
      onGo && onGo();
    };
  }

  showEnd(win, text) {
    const e = this.el['endscreen'];
    e.innerHTML = `<h2>${win ? 'ПОБЕДА' : 'ПОРАЖЕНИЕ'}</h2><p>${text}</p>
      <button onclick="location.reload()">Выйти в меню</button>`;
    e.classList.remove('hidden');
  }

  setMissionText(t) { this.el['mission-text'].innerHTML = t; }

  toggleHelp() { this.el['help-panel'].classList.toggle('hidden'); }
}

// config.js — все игровые константы и исторические ТТХ
export const CONFIG = {
  world: {
    seaSize: 4000,          // размер квадратного моря, м
    gravity: -9.81,
    timeScale: 1.0,
  },

  // ===== ВОЛНЫ (Герстнер, сумма 4 волн) =====
  waves: [
    // [длина, амплитуда, направление(рад), крутизна]
    { L: 60, A: 0.9, dir: 0.8,  Q: 0.75 },
    { L: 31, A: 0.45, dir: 1.3, Q: 0.65 },
    { L: 18, A: 0.28, dir: 0.4, Q: 0.55 },
    { L: 11, A: 0.14, dir: 1.9, Q: 0.45 },
  ],
  waveHeightScale: 1.0, // множитель силы моря (погода)

  // ===== ВЕТЕР =====
  wind: {
    baseDirDeg: 205,      // откуда дует (SW), градусы
    baseSpeed: 8,         // м/с (бриз)
    swingDeg: 12,         // биение направления
    swingPeriod: 40,      // сек
    gust: 2.5,           // порывы, м/с
    gustPeriod: 23,
  },

  // ===== БРИГ «МЕРКУРИЙ» (историч. ТТХ) =====
  mercury: {
    name: 'Меркурий',
    length: 29.5, width: 9.4, draft: 4.2,
    displacement: 445,     // т
    sailArea: 856,          // м²
    maxSpeedKnots: 12,      // узлов (~6.2 м/с)
    crew: 115,
    // 18×24-фн карронад + 2×3-фн длинные
    carronades: 18,
    longGuns: 2,
    hullBoxes: 24,          // секции корпуса (WS&IM-стиль)
    riggingSections: 4,     // секции такелажа
    riggingPerSection: 6,
    crewSections: 4,
    // физика
    mass: 445000,           // кг
    // аэродинамика: тяга = sailForceK·(S/100)·w²·0.01·эфф; при ветре 8 м/с ≈ 22кН,
    // равновесие с сопротивлением 1350·v² ≈ 4 м/с (7.9 уз) — бригу хватит до 12 уз при порывах
    sailForceK: 6300,
    lateralDragK: 5.5,
    forwardDragK: 1350,    rudderArea: 4.5,
    healStiffness: 900,
  },

  // ===== ФРЕГАТ «ИДАЛИЕ» (противник) =====
  idalie: {
    name: 'Идалие',
    length: 46, width: 12, draft: 5.3,
    displacement: 1400,
    sailArea: 1900,          // м² (фрегат 54 орудия — парусность ~1900)
    maxSpeedKnots: 11,
    crew: 420,
    guns: 54,               // 54 орудия
    hullBoxes: 40,
    riggingSections: 4,
    riggingPerSection: 10,
    crewSections: 8,
    mass: 1400000,
    sailForceK: 6300,      // та же аэродинамика парусности
    lateralDragK: 11,
    forwardDragK: 2600,    // больше сопротивление — фрегат тяжёлый и тихоходнее брига
    rudderArea: 7.0,       // фрегат с большим рулём
  },

  // ===== АРТИЛЛЕРИЯ =====
  guns: {
    // 24-фн карронада «Меркурия»
    carronade: {
      caliber: 24, // фунты
      massKg: 8,
      muzzleVel: 200,   // м/с (короткий ствол)
      reloadSec: 35,
      maxRange: 700,    // м
      accuracyRad: 0.05,
      crewPerGun: 3,
    },
    // 3-фн длинная погонная/ретардная
    long3: {
      caliber: 3,
      massKg: 4.5,
      muzzleVel: 450,
      reloadSec: 45,
      maxRange: 1800,
      accuracyRad: 0.012,
      crewPerGun: 2,
    },
    // 24-фн длинная пушка «Идалие»
    long18: {
      caliber: 24,
      massKg: 8,
      muzzleVel: 450,
      reloadSec: 40,
      maxRange: 1800,
      accuracyRad: 0.014,
    },
  },

  // WS&IM-подобные вероятности попадания (таблицы упрощённые)
  hitTables: {
    // ключ: калибр в фн → базовая вероятность на 100 м
    base: 0.55,     // на 100 м для 9+ орудий залпа
    rangeFalloff: 0.85, // экспонента
    rakeBonus: 1.8,     // продольный огонь
  },

  // ===== КАМЕРА =====
  camera: { fov: 55, near: 0.5, far: 6000 },

  // ===== РЕЖИМ ФИЗИКИ =====
  physics: { step: 1 / 60, substeps: 2 },
};

// Перевод helper
export const KNOT = 0.514444; // м/с в узлах
export const D2R = Math.PI / 180;

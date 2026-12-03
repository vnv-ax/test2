// shipModel.js — процедурная постройка рангоута и парусов брига (модель «Меркурия»)
// ГАБАРИТЫ: киль 29.5 м, ширина 9.4 м, 2 мачты, прямое вооружение + стаксель + кливер + бизань
import * as THREE from '../libs/three.module.min.js';

const T = () => {
  const loader = new THREE.TextureLoader();
  const t = (name, rx = 1, ry = 1) => {
    const tx = loader.load('textures/' + name);
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
    tx.repeat.set(rx, ry);
    tx.colorSpace = THREE.SRGBColorSpace;
    return tx;
  };
  return t;
};

export function buildBrig(hull) {
  // hull: THREE.Group с корпусом (загруженный GLB или процедурный)
  const g = new THREE.Group();
  g.add(hull);

  const tex = T();
  const wood = new THREE.MeshStandardMaterial({ map: tex('planks.png', 3, 2), roughness: 0.85 });
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.9 });
  const sailMat = new THREE.MeshStandardMaterial({
    map: tex('sail.png', 2, 2), side: THREE.DoubleSide, roughness: 0.95,
  });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x8a7a5a, roughness: 1 });

  const ship = {
    group: g,
    sails: [],       // {mesh, area, type, sheet} — управляемые паруса
    masts: [],
    flag: null,
  };

  // ===== мачты =====
  // масштаб: бриг 29.5м. Mainmast высота ~24м, fore ~21м
  const L = 29.5;
  const mastH = [21, 24]; // fore, main
  const mastX = [L * 0.18, -L * 0.22]; // от миделя (нос +x)
  const yards = [
    [ // фор-мачта: [низ(Y), длина рея]
      { y: 9, len: 11.5 }, { y: 14.5, len: 9.5 }, { y: 18.5, len: 7.5 }
    ],
    [ // грот-мачта
      { y: 10, len: 12.5 }, { y: 15.5, len: 10 }, { y: 20, len: 8 }
    ],
  ];
  const booms = [
    { y: 7.5, len: 10 }, // фор-гаф... бриг: грот-гаф на грот-мачте
  ];

  for (let m = 0; m < 2; m++) {
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.42, mastH[m], 10),
      wood
    );
    mast.position.set(mastX[m], mastH[m] / 2 + 2, 0);
    g.add(mast);
    ship.masts.push({ mesh: mast, x: mastX[m], h: mastH[m] });

    // реи
    for (const yd of yards[m]) {
      const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, yd.len, 8), wood);
      yard.rotation.z = Math.PI / 2;
      yard.position.set(mastX[m], yd.y + 2, 0);
      g.add(yard);

      // парус между реем и палубой: плоскость с изгибом
      const sailH = yd.y + 2 - 1.5;
      const sailGeo = makeSailGeo(yd.len * 0.92, sailH, yd.y);
      const sail = new THREE.Mesh(sailGeo, sailMat);
      sail.position.set(mastX[m], 1.5 + sailH / 2 + 0.5, 0);
      g.add(sail);
      ship.sails.push({
        mesh: sail, type: 'square', area: (yd.len * 0.92 * sailH) * 0.62,
        mast: m, y: yd.y, brail: 1.0, // 1 = полный, 0 = подобран
      });
    }
  }

  // бушприт + стаксель/кливер
  const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 9, 8), wood);
  bowsprit.rotation.z = -Math.PI / 2 + 0.12;
  bowsprit.position.set(L * 0.5 - 4.5, 6.2, 0);
  g.add(bowsprit);

  // кливер: треугольный между бушпритом и фор-мачтой
  const jibGeo = makeTriSailGeo(8.5, 9.5);
  const jib = new THREE.Mesh(jibGeo, sailMat);
  jib.position.set(L * 0.5 - 10.5, 10.5, 0);
  jib.rotation.y = Math.PI / 2;
  g.add(jib);
  ship.sails.push({ mesh: jib, type: 'jib', area: 0.5 * 8.5 * 9.5 * 0.5, brail: 1 });

  // гаффельная бизань на грот-мачте
  const gaff = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 8, 8), wood);
  gaff.rotation.z = Math.PI / 2 - 0.5;
  gaff.position.set(mastX[1] - 3.2, 8.8, 0);
  g.add(gaff);
  const spankerGeo = makeSailGeo(7, 6.5, 8, true);
  const spanker = new THREE.Mesh(spankerGeo, sailMat);
  spanker.position.set(mastX[1] - 3.3, 6.5, 0);
  g.add(spanker);
  ship.sails.push({ mesh: spanker, type: 'gaff', area: 7 * 6.5 * 0.5, brail: 1 });

  // ---- флаг на грот-мачте (Андреевский) ----
  const flagTex = new THREE.TextureLoader().load('textures/flag_russia.png');
  flagTex.colorSpace = THREE.SRGBColorSpace;
  const flagGeo = new THREE.PlaneGeometry(3.6, 2.2, 12, 3);
  const flagMat = new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide });
  const flag = new THREE.Mesh(flagGeo, flagMat);
  flag.position.set(mastX[1] - 1.9, mastH[1] + 2.2, 0);
  g.add(flag);
  ship.flag = flag;
  ship.flagBaseX = mastX[1] - 1.9;

  return ship;
}

// прямоугольный парус с провисанием (барель-формой)
function makeSailGeo(w, h, topY, trapezoid = false) {
  const seg = 10;
  const geo = new THREE.PlaneGeometry(w, h, seg, seg);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    // провисание к центру, усиливается вниз
    const xn = x / (w / 2), yn = (y + h / 2) / h;
    const belly = Math.cos(xn * Math.PI / 2) * yn * 0.9;
    pos.setZ(i, belly);
    if (trapezoid) {
      // сузим верх (гафф-парус трапеция)
      const shrink = (1 - yn * 0.35);
      pos.setX(i, x * shrink);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

// треугольный стаксель
function makeTriSailGeo(luff, drop) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0, drop);
  shape.lineTo(luff, 0);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape, 8);
  // добавить лёгкий изгиб
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setZ(i, Math.sin(pos.getX(i) / luff * Math.PI) * 0.5);
  }
  geo.computeVertexNormals();
  return geo;
}

// вьючить парусами: brail 0..1 — масштаб по вертикали к рею (упрощённая бриал-имитация)
export function setSailBrail(sail, brail) {
  sail.brail = Math.max(0.05, Math.min(1, brail));
  const m = sail.mesh;
  const full = sail.fullScaleY || 1;
  m.scale.y = sail.brail;
  m.position.y = sail.baseY - (sail.fullH * (1 - sail.brail)) / 2;
}

// подготовка: запомнить исходные позиции
export function prepareSails(sails) {
  for (const s of sails) {
    s.fullH = s.mesh.scale.y * s.mesh.geometry.parameters
      ? (s.mesh.geometry.parameters && s.mesh.geometry.parameters.height) || 1 : 1;
    s.baseY = s.mesh.position.y;
  }
}

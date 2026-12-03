// port.js — порты и берег: процедурная суша, маяк, мол, зона швартовки
import * as THREE from '../libs/three.module.min.js';

export class Port {
  /**
   * @param scene
   * @param {x, z} центр
   * @param name
   */
  constructor(scene, pos, name = 'Порт') {
    this.scene = scene;
    this.pos = pos;
    this.name = name;
    this.group = new THREE.Group();
    this.group.position.set(pos.x, 0, pos.z);
    scene.add(this.group);
    this.build();
    this.arrived = false;
    this.missionArriveR = 60; // радиус зоны прихода
  }

  build() {
    const stone = new THREE.MeshStandardMaterial({ color: 0x8a8273, roughness: 0.95 });
    const sand = new THREE.MeshStandardMaterial({ color: 0xc7b489, roughness: 1 });

    // берег: низкий пологий островок с песчаной отмелью
    const isle = new THREE.Mesh(new THREE.CylinderGeometry(140, 190, 6, 24), sand);
    isle.position.set(0, 2.5, 0);
    this.group.add(isle);

    // господствующая высота — холм с маяком
    const hill = new THREE.Mesh(new THREE.ConeGeometry(34, 22, 18), stone);
    hill.position.set(-40, 14, -30);
    this.group.add(hill);

    // маяк: башня
    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 4.5, 26, 12),
      new THREE.MeshStandardMaterial({ color: 0xe8e4d8, roughness: 0.8 })
    );
    tower.position.set(-40, 34, -30);
    this.group.add(tower);
    // фонарь
    this.lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 4.2, 5, 12),
      new THREE.MeshStandardMaterial({
        color: 0xffe9b0, emissive: 0xffc23a, emissiveIntensity: 1.4,
      })
    );
    this.lantern.position.set(-40, 48, -30);
    this.group.add(this.lantern);
    const pt = new THREE.PointLight(0xffc23a, 60, 900, 2);
    pt.position.set(-40, 48, -30);
    this.group.add(pt);

    // мол и причалы: каменный пирс к морю
    const pier = new THREE.Mesh(new THREE.BoxGeometry(120, 4, 18), stone);
    pier.position.set(60, 3.5, 30);
    this.group.add(pier);
    // деревянный настил-набережная
    const quay = new THREE.Mesh(
      new THREE.BoxGeometry(70, 2.5, 22),
      new THREE.MeshStandardMaterial({ color: 0x7a5c3c, roughness: 0.9 })
    );
    quay.position.set(10, 5.2, 20);
    this.group.add(quay);

    // домики: пара десятков простых форм
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x8a4a32, roughness: 0.9 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xd8cfb8, roughness: 0.95 });
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 60 + Math.random() * 55;
      const w = 8 + Math.random() * 6;
      const h = 4 + Math.random() * 4;
      const house = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.8), wallMat);
      body.position.y = h / 2 + 4;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.75, h * 0.7, 4), roofMat);
      roof.position.y = h + 4 + h * 0.35;
      roof.rotation.y = Math.PI / 4;
      house.add(body, roof);
      house.position.set(Math.cos(a) * r, 0, Math.sin(a) * r * 0.7);
      house.rotation.y = Math.random() * Math.PI;
      this.group.add(house);
    }

    // склад депеш (целевой домик у мола)
    const office = new THREE.Mesh(
      new THREE.BoxGeometry(16, 7, 12),
      new THREE.MeshStandardMaterial({ color: 0xc9b98a, roughness: 0.95 })
    );
    office.position.set(50, 8.5, 30);
    this.group.add(office);
    this.officePos = { x: this.pos.x + 50, z: this.pos.z + 30 };
  }

  // маркер-буй зоны швартовки
  addMarker(color = 0xff3020) {
    const buoy = new THREE.Mesh(
      new THREE.SphereGeometry(3, 10, 10),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6 })
    );
    buoy.position.set(this.pos.x + 90, 1.5, this.pos.z);
    this.scene.add(buoy);
    this.marker = buoy;
    // столб света
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.5, 2.5, 260, 12, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, depthWrite: false })
    );
    beam.position.set(this.pos.x + 90, 130, this.pos.z);
    this.scene.add(beam);
  }

  update(ocean, ship, dt) {
    // мерцание маяка
    const t = ocean.time;
    this.lantern.material.emissiveIntensity = 1.2 + Math.sin(t * 2) * 0.4;
    if (this.marker) this.marker.position.y = ocean.sampleHeight(this.pos.x + 90, this.pos.z, t) + 1.2;
  }
}

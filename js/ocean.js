// ocean.js — море: герстнеровские вершины на шейдере + CPU-высоты для физики
import * as THREE from '../libs/three.module.min.js';

export class Ocean {
  constructor(scene, config) {
    this.cfg = config;
    this.waves = config.waves;
    // предвычисляем k, omega, фазовую скорость
    this.wavesC = this.waves.map(w => {
      const k = 2 * Math.PI / w.L;
      const c = Math.sqrt(9.81 / k);          // фазовая скорость глубокой воды
      const w_ = Math.sqrt(9.81 * k);          // угловая частота
      return { ...w, k, omega: w_, phi: Math.random() * Math.PI * 2 };
    });
    this.time = 0;

    // ---- вершины волн на CPU для физики ----
    // Gerstner: x = x0 + Q*A*D*sin(...), y = A*cos(...)
    this.buildMesh(scene);
  }

  // высота и наклон поверхности в точке (x,z) — сумма волн без смещения по x
  sampleHeight(x, z, t) {
    let y = 0;
    for (const w of this.wavesC) {
      const f = w.k * (Math.cos(w.dir) * x + Math.sin(w.dir) * z) - w.omega * t + w.phi;
      y += w.A * Math.cos(f) * this.cfg.waveHeightScale;
    }
    return y;
  }

  // волновой уклон (для бортовой качки)
  sampleNormal(x, z, t) {
    // численно
    const e = 0.9;
    const hL = this.sampleHeight(x - e, z, t);
    const hR = this.sampleHeight(x + e, z, t);
    const hD = this.sampleHeight(x, z - e, t);
    const hU = this.sampleHeight(x, z + e, t);
    const nx = (hL - hR) / (2 * e);
    const nz = (hL - hU) / (2 * e);
    const len = Math.sqrt(nx * nx + nz * nz + 1);
    return { x: nx / len, y: 1 / len, z: nz / len };
  }

  buildMesh(scene) {
    const SIZE = 4000, SEG = 220; // ~18м на сегмент — достаточно для дальних волн
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uWaves: { value: this.wavesC.map(w => [w.k, w.A, w.dir, w.Q, w.omega, w.phi]) },
        uHeight: { value: this.cfg.waveHeightScale },
        uSunDir: { value: new THREE.Vector3(0.35, 0.8, 0.45).normalize() },
        uSunColor: { value: new THREE.Color(0xfff2dd) },
        uSkyColor: { value: new THREE.Color(0x7f9fb5) },
        uDeepColor: { value: new THREE.Color(0x0e2231) },
        uShallowColor: { value: new THREE.Color(0x1e4a5e) },
        uFoamTex: { value: null },
        uCamPos: { value: new THREE.Vector3() },
        uWindDir: { value: new THREE.Vector2() },
      },
      vertexShader: /* glsl */`
        uniform float uTime;
        uniform float uHeight;
        varying vec3 vWorld;
        varying float vCrest;
        varying vec3 vNormal;
        // герстнер: 4 волны, параметры заданы константами
        vec3 gerstner(vec3 p, vec2 dirL, float k, float A, float Q, float omega, float phi) {
          float f = k * dot(dirL, p.xz) - omega * uTime + phi;
          float c = cos(f), s = sin(f);
          return vec3(Q * A * dirL.x * s, A * c, Q * A * dirL.y * s);
        }

        void main() {
          vec3 p = position;
          vec3 disp = vec3(0.0);
          float crest = 0.0;
          // соответствие config.waves
          disp += gerstner(p, vec2(0.921,0.391), 0.10472, 0.9, 0.75, 1.016, 0.0) * uHeight;
          disp += gerstner(p, vec2(0.2675,0.9636), 0.20234, 0.45, 0.65, 1.411, 2.1) * uHeight;
          disp += gerstner(p, vec2(0.9211,0.3894), 0.34907, 0.28, 0.55, 1.857, 4.2) * uHeight;
          disp += gerstner(p, vec2(-0.3233,0.9463), 0.57120, 0.14, 0.45, 2.373, 1.7) * uHeight;
          p += disp;
          vCrest = disp.y;
          vWorld = p;
          // нормаль численно по сетке не выйдет — считаем аналитически грубо
          vNormal = normalize(vec3(-disp.x, 1.0, -disp.z));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`
        precision highp float;
        uniform vec3 uSunDir, uSunColor, uSkyColor, uDeepColor, uShallowColor;
        uniform vec3 uCamPos;
        uniform float uHeight;
        varying vec3 vWorld;
        varying float vCrest;
        varying vec3 vNormal;

        void main() {
          vec3 N = normalize(vNormal);
          vec3 V = normalize(uCamPos - vWorld);
          float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
          fres = mix(0.04, 1.0, fres);
          vec3 base = mix(uDeepColor, uShallowColor, smoothstep(-1.5, 1.5, vCrest));
          // солнечный блик
          vec3 H = normalize(uSunDir + V);
          float spec = pow(max(dot(N, H), 0.0), 240.0) * 2.2;
          // рассеянный свет неба
          vec3 col = mix(base, uSkyColor, fres * 0.55);
          col += uSunColor * spec;
          // пена на гребнях
          float foam = smoothstep(0.72, 1.05, vCrest / uHeight);
          col = mix(col, vec3(0.92, 0.95, 0.96), foam * 0.75);
          // лёгкое расстояние — туман к горизонту
          float d = length(uCamPos - vWorld);
          float fog = smoothstep(900.0, 3200.0, d);
          col = mix(col, uSkyColor, fog * 0.8);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.set(2000, 0, -2000); // центр квадрата 0..4000
    this.mesh.rotation.y = 0;
    scene.add(this.mesh);
    this.mat = mat;
  }

  update(dt, camPos, windDir) {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    this.mat.uniforms.uCamPos.value.copy(camPos);
    // море следует за камерой по сетке, чтобы не «уплыть»
    this.mesh.position.x = Math.round(camPos.x / 40) * 40;
    this.mesh.position.z = Math.round(camPos.z / 40) * 40;
  }
}

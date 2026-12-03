// environment.js — небо, солнце, туман, свет
import * as THREE from '../libs/three.module.min.js';

export class Environment {
  constructor(scene, renderer) {
    // небо-купол с градиентом
    const skyGeo = new THREE.SphereGeometry(5000, 32, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x2e5b8f) },
        uMid: { value: new THREE.Color(0x8fb2cc) },
        uBot: { value: new THREE.Color(0xd8e4ec) },
        uSunDir: { value: new THREE.Vector3(0.35, 0.65, 0.45).normalize() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uTop, uMid, uBot, uSunDir;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, -0.1, 1.0);
          vec3 col = mix(uBot, uMid, smoothstep(-0.05, 0.25, h));
          col = mix(col, uTop, smoothstep(0.15, 0.8, h));
          // солнце
          float s = max(dot(normalize(vDir), uSunDir), 0.0);
          col += vec3(1.0, 0.9, 0.7) * pow(s, 600.0) * 1.4;
          col += vec3(0.9, 0.85, 0.75) * pow(s, 8.0) * 0.22;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(skyGeo, skyMat);
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    // солнечный свет
    const sunDir = new THREE.Vector3(0.35, 0.65, 0.45).normalize();
    this.sun = new THREE.DirectionalLight(0xfff2dd, 2.6);
    this.sun.position.copy(sunDir).multiplyScalar(100);
    scene.add(this.sun);
    scene.add(this.sun.target);

    // полусферический (небо+море)
    this.hemi = new THREE.HemisphereLight(0xbdd3e4, 0x0c1a26, 0.85);
    scene.add(this.hemi);

    // туман
    scene.fog = new THREE.Fog(0xa9c1cf, 700, 3400);
    this.scene = scene;
  }

  // облака: простой слой из билбордов не нужен для каркаса
  update(camPos) {
    this.sky.position.set(camPos.x, 0, camPos.z);
    this.sun.position.set(camPos.x + 350, 650, camPos.z + 450);
    this.sun.target.position.set(camPos.x, 0, camPos.z);
  }
}

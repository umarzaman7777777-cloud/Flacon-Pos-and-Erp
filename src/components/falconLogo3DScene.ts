import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';

export interface FalconLogo3DOptions {
  container: HTMLElement;
  reducedMotion?: boolean;
  onProgress?: (progress: number) => void;
  onTimelineComplete?: () => void;
}

export interface FalconLogo3DController {
  dispose: () => void;
}

interface LayerSpec {
  id: string;
  d: string;
  depth: number;
  bevelThickness: number;
  bevelSize: number;
  zOffset: number;
  material: 'gold' | 'goldBright' | 'bronze' | 'bronzeDark';
}

const FALCON_SVG_LAYERS: LayerSpec[] = [
  // 6 individually layered swept wing feathers with staggered depth for sculptural relief
  {
    id: 'wing-1',
    d: 'M 65 45 C 120 115 175 165 270 180 C 230 165 180 130 135 88 C 102 55 80 48 65 45 Z',
    depth: 10,
    bevelThickness: 2.2,
    bevelSize: 1.5,
    zOffset: -10,
    material: 'goldBright'
  },
  {
    id: 'wing-2',
    d: 'M 88 100 C 138 155 192 190 285 200 C 235 185 185 158 148 124 C 120 100 102 98 88 100 Z',
    depth: 11,
    bevelThickness: 2.2,
    bevelSize: 1.5,
    zOffset: -6,
    material: 'gold'
  },
  {
    id: 'wing-3',
    d: 'M 110 150 C 158 195 212 220 300 225 C 250 213 200 190 162 164 C 135 145 120 146 110 150 Z',
    depth: 12,
    bevelThickness: 2.4,
    bevelSize: 1.5,
    zOffset: -2,
    material: 'goldBright'
  },
  {
    id: 'wing-4',
    d: 'M 135 195 C 175 230 228 248 310 250 C 265 241 215 222 178 201 C 156 190 143 192 135 195 Z',
    depth: 13,
    bevelThickness: 2.4,
    bevelSize: 1.6,
    zOffset: 2,
    material: 'gold'
  },
  {
    id: 'wing-5',
    d: 'M 165 237 C 198 260 245 273 322 270 C 282 265 238 251 202 235 C 183 228 172 231 165 237 Z',
    depth: 14,
    bevelThickness: 2.4,
    bevelSize: 1.6,
    zOffset: 5,
    material: 'goldBright'
  },
  {
    id: 'wing-6',
    d: 'M 198 272 C 230 286 272 290 334 285 C 298 280 260 268 228 259 C 210 255 203 261 198 272 Z',
    depth: 14,
    bevelThickness: 2.2,
    bevelSize: 1.4,
    zOffset: 7,
    material: 'gold'
  },
  // Main head, neck arch, torso silhouette
  {
    id: 'body-head',
    d: 'M 290 175 C 335 203 365 230 388 230 C 405 230 428 226 450 235 C 468 241 480 253 474 265 C 462 277 445 273 428 268 C 412 265 400 269 388 277 C 355 303 305 315 245 319 C 172 323 122 293 85 267 C 135 310 208 333 285 327 C 345 323 400 305 435 277 C 446 269 458 269 468 262 C 452 255 435 254 418 255 C 402 257 385 248 368 230 C 345 207 318 190 290 175 Z',
    depth: 18,
    bevelThickness: 3.2,
    bevelSize: 2.0,
    zOffset: 10,
    material: 'goldBright'
  },
  // Hooked beak accent
  {
    id: 'beak',
    d: 'M 450 235 C 470 241 484 253 478 272 C 472 259 463 253 452 249 C 438 247 422 249 405 249 C 422 241 438 237 450 235 Z',
    depth: 17,
    bevelThickness: 2.6,
    bevelSize: 1.5,
    zOffset: 12,
    material: 'bronze'
  },
  // Underbelly & sweeping tail feathers
  {
    id: 'underbelly',
    d: 'M 115 295 C 180 340 270 353 358 328 C 292 345 205 333 142 303 C 128 296 119 294 115 295 Z',
    depth: 13,
    bevelThickness: 2.2,
    bevelSize: 1.4,
    zOffset: 4,
    material: 'gold'
  },
  {
    id: 'tail-upper',
    d: 'M 155 327 C 220 363 308 365 380 337 C 320 356 238 353 178 333 C 167 329 160 327 155 327 Z',
    depth: 12,
    bevelThickness: 2.0,
    bevelSize: 1.3,
    zOffset: 0,
    material: 'goldBright'
  },
  {
    id: 'tail-lower',
    d: 'M 125 347 C 205 381 288 387 355 363 C 282 378 192 371 136 351 C 130 349 126 347 125 347 Z',
    depth: 11,
    bevelThickness: 2.0,
    bevelSize: 1.3,
    zOffset: -4,
    material: 'gold'
  },
  // Thigh feather cushions & talons gripping the rod
  {
    id: 'thigh-left',
    d: 'M 215 358 C 205 373 200 392 208 408 C 220 402 230 387 228 368 Z',
    depth: 14,
    bevelThickness: 2.2,
    bevelSize: 1.4,
    zOffset: 6,
    material: 'gold'
  },
  {
    id: 'claw-left-outer',
    d: 'M 203 398 C 196 408 193 420 197 430 C 203 428 207 420 208 405 Z',
    depth: 14,
    bevelThickness: 1.8,
    bevelSize: 1.0,
    zOffset: 10,
    material: 'bronzeDark'
  },
  {
    id: 'claw-left-inner',
    d: 'M 212 402 C 210 415 208 427 214 434 C 219 432 222 422 220 408 Z',
    depth: 14,
    bevelThickness: 1.8,
    bevelSize: 1.0,
    zOffset: 12,
    material: 'bronze'
  },
  {
    id: 'thigh-right',
    d: 'M 244 365 C 239 382 237 400 246 416 C 255 410 264 394 262 373 Z',
    depth: 14,
    bevelThickness: 2.2,
    bevelSize: 1.4,
    zOffset: 6,
    material: 'gold'
  },
  {
    id: 'claw-right-outer',
    d: 'M 240 405 C 236 416 233 428 238 436 C 243 434 246 424 246 410 Z',
    depth: 14,
    bevelThickness: 1.8,
    bevelSize: 1.0,
    zOffset: 10,
    material: 'bronzeDark'
  },
  {
    id: 'claw-right-inner',
    d: 'M 250 408 C 250 420 250 432 256 438 C 261 435 262 424 260 412 Z',
    depth: 14,
    bevelThickness: 1.8,
    bevelSize: 1.0,
    zOffset: 12,
    material: 'bronze'
  }
];

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createBrushedMetalRoughnessTexture(baseHex: number, streakContrast: number, maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = `rgb(${baseHex},${baseHex},${baseHex})`;
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const seed = Math.sin(y * 12.9898) * 43758.5453;
    const frac = seed - Math.floor(seed);
    const delta = Math.round((frac - 0.5) * streakContrast);
    const val = Math.max(20, Math.min(245, baseHex + delta));
    ctx.fillStyle = `rgb(${val},${val},${val})`;
    ctx.fillRect(0, y, size, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRadialGlowTexture(innerRgba: string, midRgba: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(0.42, midRgba);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSparkTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,250,210,1)');
  grad.addColorStop(0.28, 'rgba(251,191,36,0.9)');
  grad.addColorStop(0.65, 'rgba(217,119,6,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Reusable scratch vectors allocated once outside animation loop
const _tmpVec = new THREE.Vector3();

export function createFalconLogo3DScene({
  container,
  reducedMotion = false,
  onProgress,
  onTimelineComplete
}: FalconLogo3DOptions): FalconLogo3DController {
  const isSoftwareGl = detectSoftwareWebGL();
  const width = Math.max(container.clientWidth || window.innerWidth, 1);
  const height = Math.max(container.clientHeight || window.innerHeight, 1);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    alpha: false
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const bgColor = new THREE.Color('#070b14');
  scene.background = bgColor;
  scene.fog = new THREE.FogExp2('#070b14', 0.068);

  const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);
  camera.position.set(0, 0.35, width < 520 ? 8.2 : 6.4);

  // Studio environment reflections (RoomEnvironment) for realistic gold & brushed steel
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmremGenerator.dispose();

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // Track disposable resources
  const disposables: Array<{ dispose: () => void }> = [envTex];

  // Procedural surface textures
  const goldRoughMap = createBrushedMetalRoughnessTexture(62, 34, maxAniso);
  const steelRoughMap = createBrushedMetalRoughnessTexture(44, 28, maxAniso);
  const haloTex = createRadialGlowTexture('rgba(245,158,11,0.34)', 'rgba(217,119,6,0.12)');
  const contactShadowTex = createRadialGlowTexture('rgba(0,0,0,0.58)', 'rgba(0,0,0,0.22)');
  const sparkTex = createSparkTexture();
  disposables.push(goldRoughMap, steelRoughMap, haloTex, contactShadowTex, sparkTex);

  // Studio PBR Materials (varied roughness & metalness between adjacent parts)
  const matGoldBright = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f8be2e'),
    metalness: 0.94,
    roughness: 0.22,
    roughnessMap: goldRoughMap,
    clearcoat: 0.65,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.35,
    anisotropy: 0.55
  });

  const matGold = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#e08e0c'),
    metalness: 0.92,
    roughness: 0.28,
    roughnessMap: goldRoughMap,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.25,
    anisotropy: 0.45
  });

  const matBronze = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b45309'),
    metalness: 0.86,
    roughness: 0.36,
    envMapIntensity: 1.05
  });

  const matBronzeDark = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#7c2d12'),
    metalness: 0.78,
    roughness: 0.46,
    envMapIntensity: 0.95
  });

  const matSteelRod = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#dbe4ef'),
    metalness: 0.96,
    roughness: 0.15,
    roughnessMap: steelRoughMap,
    clearcoat: 0.4,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.5,
    anisotropy: 0.8,
    anisotropyRotation: Math.PI / 2
  });

  const matDarkBore = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#090d16'),
    metalness: 0.25,
    roughness: 0.85
  });

  const matRingGunmetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1f2a3d'),
    metalness: 0.74,
    roughness: 0.48,
    envMapIntensity: 0.95
  });

  const matEyeWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    metalness: 0.1,
    roughness: 0.18,
    emissive: new THREE.Color('#fef3c7'),
    emissiveIntensity: 0.45
  });

  const matEyeDark = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1c1008'),
    metalness: 0.2,
    roughness: 0.15
  });

  disposables.push(
    matGoldBright,
    matGold,
    matBronze,
    matBronzeDark,
    matSteelRod,
    matDarkBore,
    matRingGunmetal,
    matEyeWhite,
    matEyeDark
  );

  const matLookup = {
    gold: matGold,
    goldBright: matGoldBright,
    bronze: matBronze,
    bronzeDark: matBronzeDark
  };

  // Warm / Cool 3-Point Studio Lighting Rig
  const hemiLight = new THREE.HemisphereLight('#a8c9ff', '#281d0e', 0.82);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#fff2d6', 2.8);
  keyLight.position.set(4.5, 5.2, 6.2);
  keyLight.castShadow = !isSoftwareGl;
  if (!isSoftwareGl) {
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  scene.add(keyLight);

  const sweepLight = new THREE.PointLight('#ffdf8a', 14, 14, 1.8);
  sweepLight.position.set(-4.2, 1.8, 3.2);
  scene.add(sweepLight);

  const rimCoolLight = new THREE.DirectionalLight('#60a5fa', 1.35);
  rimCoolLight.position.set(-5.0, 2.5, -4.5);
  scene.add(rimCoolLight);

  const rimAmberLight = new THREE.DirectionalLight('#f59e0b', 1.5);
  rimAmberLight.position.set(3.8, -2.2, -3.8);
  scene.add(rimAmberLight);

  // Subtle ambient backlight halo behind emblem
  const haloGeo = new THREE.PlaneGeometry(7.2, 7.2);
  const haloMat = new THREE.MeshBasicMaterial({
    map: haloTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.78
  });
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.position.set(0, 0.25, -1.6);
  scene.add(haloMesh);
  disposables.push(haloGeo, haloMat);

  // Master Emblem Group (centers logo at origin)
  const heroGroup = new THREE.Group();
  heroGroup.position.set(0, 0.28, 0);
  scene.add(heroGroup);

  // Build Falcon 3D layers from exact inline SVG paths (zero network fetch / offline-safe)
  const svgLoader = new SVGLoader();
  const falconGroup = new THREE.Group();
  const svgScale = 0.0074;
  // Center SVG coordinate space (viewBox 620 x 460)
  const centerX = 290;
  const centerY = 265;
  const wingFeathers: Array<{ mesh: THREE.Mesh; baseZ: number; idx: number }> = [];

  FALCON_SVG_LAYERS.forEach((layer, idx) => {
    const svgXml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 620 460"><path d="${layer.d}" /></svg>`;
    const parsed = svgLoader.parse(svgXml);

    parsed.paths.forEach((svgPath) => {
      const shapes = SVGLoader.createShapes(svgPath);
      shapes.forEach((shape) => {
        const geo = new THREE.ExtrudeGeometry(shape, {
          depth: layer.depth,
          bevelEnabled: true,
          bevelThickness: layer.bevelThickness,
          bevelSize: layer.bevelSize,
          bevelSegments: 3,
          curveSegments: 20
        });
        // Convert SVG Y-down to Three.js Y-up around logo center
        geo.scale(svgScale, -svgScale, svgScale);
        geo.translate(-centerX * svgScale, centerY * svgScale, (-layer.depth / 2) * svgScale);
        geo.computeVertexNormals();
        disposables.push(geo);

        const mesh = new THREE.Mesh(geo, matLookup[layer.material]);
        const targetZ = layer.zOffset * svgScale;
        mesh.position.z = targetZ;
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = !isSoftwareGl;
        falconGroup.add(mesh);

        if (layer.id.startsWith('wing-')) {
          wingFeathers.push({ mesh, baseZ: targetZ, idx });
        }
      });
    });
  });

  // Sculpted Keen Falcon Eye (at SVG cx=428, cy=249)
  const eyeX = (428 - centerX) * svgScale;
  const eyeY = -(249 - centerY) * svgScale;
  const eyeZ = 22.5 * svgScale;

  const eyeRingGeo = new THREE.SphereGeometry(0.036, 16, 16);
  const eyeRing = new THREE.Mesh(eyeRingGeo, matEyeWhite);
  eyeRing.scale.set(1.3, 0.88, 0.55);
  eyeRing.position.set(eyeX, eyeY, eyeZ);
  falconGroup.add(eyeRing);

  const pupilGeo = new THREE.SphereGeometry(0.022, 16, 16);
  const pupil = new THREE.Mesh(pupilGeo, matEyeDark);
  pupil.scale.set(1, 1, 0.55);
  pupil.position.set(eyeX + 0.005, eyeY, eyeZ + 0.015);
  falconGroup.add(pupil);

  const glintGeo = new THREE.SphereGeometry(0.009, 10, 10);
  const glint = new THREE.Mesh(glintGeo, matEyeWhite);
  glint.position.set(eyeX + 0.012, eyeY + 0.009, eyeZ + 0.024);
  falconGroup.add(glint);
  disposables.push(eyeRingGeo, pupilGeo, glintGeo);

  // Back-side mirror silhouette filler for smooth 360° solid appearance
  heroGroup.add(falconGroup);

  // =========================================================================
  // 2. Machined Stainless-Steel Fan Down-Rod (Composite multi-part model)
  // =========================================================================
  const rodGroup = new THREE.Group();
  const rodLen = 2.86;
  const rodRadius = 0.082;

  const rodBodyGeo = new THREE.CylinderGeometry(rodRadius, rodRadius, rodLen, 36, 1, false);
  rodBodyGeo.rotateZ(Math.PI / 2);
  const rodBody = new THREE.Mesh(rodBodyGeo, matSteelRod);
  rodBody.castShadow = !isSoftwareGl;
  rodBody.receiveShadow = !isSoftwareGl;
  rodGroup.add(rodBody);

  // End bevel rims & dark hollow bores
  const rimGeo = new THREE.TorusGeometry(rodRadius * 0.92, 0.014, 12, 32);
  rimGeo.rotateY(Math.PI / 2);
  const boreGeo = new THREE.CylinderGeometry(rodRadius * 0.66, rodRadius * 0.66, 0.04, 24);
  boreGeo.rotateZ(Math.PI / 2);

  [-1, 1].forEach((side) => {
    const rim = new THREE.Mesh(rimGeo, matSteelRod);
    rim.position.x = side * (rodLen / 2 - 0.006);
    rodGroup.add(rim);

    const bore = new THREE.Mesh(boreGeo, matDarkBore);
    bore.position.x = side * (rodLen / 2 - 0.005);
    rodGroup.add(bore);
  });

  // Drilled cross-pin safety holes on both ends
  const holeGeo = new THREE.CylinderGeometry(0.024, 0.024, rodRadius * 2.08, 16);
  holeGeo.rotateX(Math.PI / 2);
  const holeRimGeo = new THREE.TorusGeometry(0.026, 0.006, 10, 20);

  [-1.22, 1.24].forEach((hx) => {
    const hole = new THREE.Mesh(holeGeo, matDarkBore);
    hole.position.set(hx, 0, 0);
    rodGroup.add(hole);

    [-1, 1].forEach((zs) => {
      const hRim = new THREE.Mesh(holeRimGeo, matSteelRod);
      hRim.position.set(hx, 0, zs * (rodRadius - 0.002));
      rodGroup.add(hRim);
    });
  });

  // Signature 24K Gold Coupling Collar Trim Band
  const collarGeo = new THREE.CylinderGeometry(rodRadius * 1.12, rodRadius * 1.12, 0.046, 36);
  collarGeo.rotateZ(Math.PI / 2);
  const collar = new THREE.Mesh(collarGeo, matGoldBright);
  collar.position.set(1.06, 0, 0);
  rodGroup.add(collar);

  const collarAccentGeo = new THREE.TorusGeometry(rodRadius * 1.12, 0.007, 10, 32);
  collarAccentGeo.rotateY(Math.PI / 2);
  const collarLeftRing = new THREE.Mesh(collarAccentGeo, matBronze);
  collarLeftRing.position.set(1.036, 0, 0);
  rodGroup.add(collarLeftRing);
  const collarRightRing = new THREE.Mesh(collarAccentGeo, matBronze);
  collarRightRing.position.set(1.084, 0, 0);
  rodGroup.add(collarRightRing);

  // Align rod beneath falcon talons at exact logo tilt (-6.5° in Three.js Y-up space)
  rodGroup.position.set((315 - centerX) * svgScale, -(428 - centerY) * svgScale, 0.055);
  rodGroup.rotation.z = -6.5 * (Math.PI / 180);
  heroGroup.add(rodGroup);
  disposables.push(rodBodyGeo, rimGeo, boreGeo, holeGeo, holeRimGeo, collarGeo, collarAccentGeo);

  // =========================================================================
  // 3. Precision Dual Orbital Framing Rings (brushed gunmetal & amber gold)
  // =========================================================================
  const ringsGroup = new THREE.Group();
  ringsGroup.position.set(0, 0.14, -0.35);

  const outerRingGeo = new THREE.TorusGeometry(2.12, 0.022, 16, 120);
  const outerRing = new THREE.Mesh(outerRingGeo, matRingGunmetal);
  ringsGroup.add(outerRing);

  const innerGoldArcGeo = new THREE.TorusGeometry(1.98, 0.011, 14, 120, Math.PI * 1.55);
  const innerGoldArc = new THREE.Mesh(innerGoldArcGeo, matGoldBright);
  innerGoldArc.rotation.z = Math.PI * 0.22;
  ringsGroup.add(innerGoldArc);

  const microTickGeo = new THREE.BoxGeometry(0.06, 0.014, 0.014);
  const tickCount = 24;
  const ticksInstanced = new THREE.InstancedMesh(microTickGeo, matGold, tickCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < tickCount; i++) {
    const angle = (i / tickCount) * Math.PI * 2;
    dummy.position.set(Math.cos(angle) * 2.12, Math.sin(angle) * 2.12, 0);
    dummy.rotation.set(0, 0, angle);
    const scale = i % 6 === 0 ? 1.55 : 0.85;
    dummy.scale.set(scale, scale, 1);
    dummy.updateMatrix();
    ticksInstanced.setMatrixAt(i, dummy.matrix);
  }
  ticksInstanced.instanceMatrix.needsUpdate = true;
  ticksInstanced.computeBoundingSphere();
  ringsGroup.add(ticksInstanced);

  heroGroup.add(ringsGroup);
  disposables.push(outerRingGeo, innerGoldArcGeo, microTickGeo);

  // Soft Grounding Contact Shadow beneath the emblem
  const shadowPlaneGeo = new THREE.PlaneGeometry(4.4, 1.35);
  const shadowPlaneMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72
  });
  const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, -1.62, 0);
  scene.add(shadowPlane);
  disposables.push(shadowPlaneGeo, shadowPlaneMat);

  // Rising Golden Workshop Ember Sparks
  const sparkCount = 42;
  const sparkPositions = new Float32Array(sparkCount * 3);
  const sparkSpeeds = new Float32Array(sparkCount);
  for (let i = 0; i < sparkCount; i++) {
    sparkPositions[i * 3] = (Math.random() - 0.5) * 5.2;
    sparkPositions[i * 3 + 1] = -1.8 + Math.random() * 3.8;
    sparkPositions[i * 3 + 2] = (Math.random() - 0.5) * 2.6 - 0.4;
    sparkSpeeds[i] = 0.25 + Math.random() * 0.55;
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparkMat = new THREE.PointsMaterial({
    map: sparkTex,
    size: 0.09,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.85
  });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  scene.add(sparks);
  disposables.push(sparkGeo, sparkMat);

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  // Handle container resize cleanly
  const handleResize = () => {
    const w = Math.max(container.clientWidth || window.innerWidth, 1);
    const h = Math.max(container.clientHeight || window.innerHeight, 1);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    _tmpVec.set(0, 0.35, w < 520 ? 8.2 : 6.4);
  };
  handleResize();
  window.addEventListener('resize', handleResize);

  // Animation loop & choreography
  const TOTAL_DURATION_S = reducedMotion ? 1.0 : 2.55;
  let elapsed = 0;
  let lastTime = performance.now();
  let frameId = 0;
  let disposed = false;
  let timelineDone = false;

  const afterDraw = (cb: () => void) => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  };

  // Starting cinematic offset before settling
  heroGroup.rotation.y = reducedMotion ? 0 : -0.95;
  heroGroup.rotation.x = reducedMotion ? 0 : 0.22;
  heroGroup.scale.setScalar(reducedMotion ? 0.94 : 0.62);

  const tick = () => {
    if (disposed) return;

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    elapsed += dt;

    const progress = Math.min(1, elapsed / TOTAL_DURATION_S);
    if (onProgress) onProgress(progress);

    if (reducedMotion) {
      heroGroup.rotation.y = THREE.MathUtils.damp(heroGroup.rotation.y, 0, 5.5, dt);
      heroGroup.rotation.x = THREE.MathUtils.damp(heroGroup.rotation.x, 0, 5.5, dt);
      heroGroup.scale.setScalar(THREE.MathUtils.damp(heroGroup.scale.x, 1, 5.5, dt));
    } else {
      // Smooth 3D reveal settling with gentle showcase breathing drift
      const settleTargetY =
        elapsed < 1.35
          ? 0.0
          : Math.sin((elapsed - 1.35) * 1.45) * 0.14;
      const settleTargetX = -0.02 + Math.sin(elapsed * 0.9) * 0.025;
      const dampRate = elapsed < 1.1 ? 3.9 : 2.6;

      heroGroup.rotation.y = THREE.MathUtils.damp(heroGroup.rotation.y, settleTargetY, dampRate, dt);
      heroGroup.rotation.x = THREE.MathUtils.damp(heroGroup.rotation.x, settleTargetX, dampRate, dt);
      heroGroup.position.y = THREE.MathUtils.damp(
        heroGroup.position.y,
        0.3 + Math.sin(elapsed * 1.7) * 0.045,
        3.2,
        dt
      );

      const scaleTarget = 1.0;
      const curScale = THREE.MathUtils.damp(heroGroup.scale.x, scaleTarget, 3.8, dt);
      heroGroup.scale.setScalar(curScale);

      // Subtle wing feather fan-in depth settle
      for (let i = 0; i < wingFeathers.length; i++) {
        const wf = wingFeathers[i];
        const wave = Math.max(0, 1 - elapsed / 1.15);
        wf.mesh.position.z = THREE.MathUtils.damp(
          wf.mesh.position.z,
          wf.baseZ - wave * (0.14 + wf.idx * 0.03),
          5.0,
          dt
        );
      }

      // Counter-rotating precision orbital rings
      outerRing.rotation.z = elapsed * 0.24;
      ticksInstanced.rotation.z = elapsed * 0.24;
      innerGoldArc.rotation.z = Math.PI * 0.22 - elapsed * 0.52;
      ringsGroup.rotation.x = Math.sin(elapsed * 0.8) * 0.08 + 0.12;
      ringsGroup.rotation.y = Math.cos(elapsed * 0.7) * 0.09;

      // Sweeping golden specular highlight across feathers & chrome rod
      const sweepT = Math.min(1, elapsed / 2.2);
      sweepLight.position.x = THREE.MathUtils.lerp(-4.6, 4.8, sweepT);
      sweepLight.position.y = 1.4 + Math.sin(sweepT * Math.PI) * 1.2;

      // Smooth camera push-in to hero framing
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _tmpVec.z, 3.2, dt);
      camera.lookAt(0, 0.16, 0);

      // Rising ember motes
      const posAttr = sparkGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < sparkCount; i++) {
        let sy = posAttr.getY(i) + sparkSpeeds[i] * dt;
        if (sy > 2.2) sy = -1.8;
        posAttr.setY(i, sy);
      }
      posAttr.needsUpdate = true;

      // Breathing glow halo opacity
      haloMat.opacity = 0.55 + Math.sin(elapsed * 2.2) * 0.18;
    }

    renderer.render(scene, camera);

    if (progress >= 1 && !timelineDone) {
      timelineDone = true;
      if (onTimelineComplete) onTimelineComplete();
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  };

  if (isSoftwareGl) {
    renderer.render(scene, camera);
    afterDraw(tick);
  } else {
    frameId = requestAnimationFrame(tick);
  }

  return {
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      disposables.forEach((d) => {
        try {
          d.dispose();
        } catch {}
      });
      scene.environment = null;
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    }
  };
}

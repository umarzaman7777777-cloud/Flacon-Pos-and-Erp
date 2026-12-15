import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  RotateCw,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ZoomIn,
  ZoomOut,
  Layers,
  Focus,
  Maximize2,
  X,
  Crosshair
} from 'lucide-react';
import { RodBlueprintSpecs } from '../types';
import {
  computeRodSpecsWeightKg,
  formatClampTypeLabel,
  formatDiameterMm,
  formatWeightKg,
  getGaugeWallMm,
  normalizeClampType,
  parseDiameterToInches
} from '../utils/helpers';

export interface Rod3DViewerProps {
  specs: RodBlueprintSpecs;
  unitWeightKg?: number;
  productName?: string;
  heightClassName?: string;
  compact?: boolean;
}

type CameraPreset = 'iso' | 'top_clamp' | 'bottom_clamp' | 'front' | 'side';

interface PartSpecMetadata {
  id: string;
  name: string;
  category: string;
  material: string;
  dimensions: string;
  detail: string;
  accentColor: string;
}

// Pre-allocated scratch math helpers (Zero GC in render loop)
const _vTargetPos = new THREE.Vector3();
const _vTargetLook = new THREE.Vector3();
const _offset = new THREE.Vector3();
const _spherical = new THREE.Spherical();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();

const MIN_ZOOM_PCT = 20;
const MAX_ZOOM_PCT = 250;

function zoomPctToRadius(pct: number, minDist: number, fitDist: number, maxDist: number): number {
  const clamped = Math.max(MIN_ZOOM_PCT, Math.min(MAX_ZOOM_PCT, pct));
  if (clamped >= 100) {
    const t = (clamped - 100) / (MAX_ZOOM_PCT - 100);
    return THREE.MathUtils.lerp(fitDist, minDist, t);
  }
  const t = (100 - clamped) / (100 - MIN_ZOOM_PCT);
  return THREE.MathUtils.lerp(fitDist, maxDist, t);
}

function radiusToZoomPct(radius: number, minDist: number, fitDist: number, maxDist: number): number {
  if (radius <= fitDist) {
    const span = Math.max(0.001, fitDist - minDist);
    const t = THREE.MathUtils.clamp((fitDist - radius) / span, 0, 1);
    return Math.round(100 + t * (MAX_ZOOM_PCT - 100));
  }
  const span = Math.max(0.001, maxDist - fitDist);
  const t = THREE.MathUtils.clamp((radius - fitDist) / span, 0, 1);
  return Math.round(100 - t * (100 - MIN_ZOOM_PCT));
}

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function resolveFinishPBRParams(colorName?: string): {
  hex: number;
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  isRawSteel: boolean;
} {
  const c = (colorName || '').toLowerCase();
  if (c.includes('matt') && c.includes('black')) {
    return { hex: 0x1a1d23, roughness: 0.68, metalness: 0.2, clearcoat: 0.12, clearcoatRoughness: 0.6, isRawSteel: false };
  }
  if ((c.includes('shine') || c.includes('gloss')) && c.includes('black')) {
    return { hex: 0x101319, roughness: 0.22, metalness: 0.3, clearcoat: 0.95, clearcoatRoughness: 0.08, isRawSteel: false };
  }
  if (c.includes('black')) {
    return { hex: 0x16191f, roughness: 0.48, metalness: 0.25, clearcoat: 0.35, clearcoatRoughness: 0.35, isRawSteel: false };
  }
  if (c.includes('off-white') || c.includes('ivory') || c.includes('cream')) {
    return { hex: 0xe9e4d8, roughness: 0.34, metalness: 0.08, clearcoat: 0.72, clearcoatRoughness: 0.16, isRawSteel: false };
  }
  if (c.includes('white')) {
    return { hex: 0xf4f6f9, roughness: 0.28, metalness: 0.06, clearcoat: 0.82, clearcoatRoughness: 0.12, isRawSteel: false };
  }
  if (c.includes('brown') || c.includes('copper') || c.includes('bronze')) {
    return { hex: 0x5c3624, roughness: 0.34, metalness: 0.28, clearcoat: 0.75, clearcoatRoughness: 0.15, isRawSteel: false };
  }
  if (c.includes('gold') || c.includes('brass')) {
    return { hex: 0xd9a834, roughness: 0.22, metalness: 0.9, clearcoat: 0.3, clearcoatRoughness: 0.18, isRawSteel: false };
  }
  if (c.includes('smoke') || c.includes('grey') || c.includes('gray')) {
    return { hex: 0x626b78, roughness: 0.38, metalness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.25, isRawSteel: false };
  }
  if (c.includes('silver') || c.includes('chrome')) {
    return { hex: 0xcbd3dc, roughness: 0.18, metalness: 0.94, clearcoat: 0.2, clearcoatRoughness: 0.12, isRawSteel: true };
  }
  // Raw / Galvanized / Unpainted MS Steel
  return { hex: 0xa4adb8, roughness: 0.32, metalness: 0.88, clearcoat: 0.08, clearcoatRoughness: 0.35, isRawSteel: true };
}

function createProceduralFinishTexture(
  baseHex: number,
  isRawSteel: boolean,
  maxAniso: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const col = new THREE.Color(baseHex);
    const r = Math.round(col.r * 255);
    const g = Math.round(col.g * 255);
    const b = Math.round(col.b * 255);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle procedural brushed grain (steel) or fine powder-coat micro-stipple
    if (isRawSteel) {
      for (let i = 0; i < 420; i++) {
        const y = Math.random() * 256;
        const alpha = 0.03 + Math.random() * 0.06;
        ctx.strokeStyle = i % 2 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(256, y + (Math.random() - 0.5) * 2);
        ctx.stroke();
      }
    } else {
      for (let i = 0; i < 650; i++) {
        const x = Math.random() * 256;
        const y = Math.random() * 256;
        const alpha = 0.02 + Math.random() * 0.035;
        ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  tex.anisotropy = Math.max(1, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
    grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.22)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface ExplodablePart {
  obj: THREE.Object3D;
  baseX: number;
  baseY: number;
  baseZ: number;
  dx: number;
  dy: number;
  dz: number;
}

function registerExplodable(
  list: ExplodablePart[],
  obj: THREE.Object3D,
  dx: number,
  dy: number,
  dz: number
) {
  list.push({
    obj,
    baseX: obj.position.x,
    baseY: obj.position.y,
    baseZ: obj.position.z,
    dx,
    dy,
    dz
  });
}

/**
 * Builds a realistic split cotter / garter pin + nut assembly oriented along Z.
 * Optionally registers washer, hex nut, and cotter pin for articulated Exploded View separation.
 */
function buildBoltNutCotterAssembly(
  lengthSpan: number,
  radius: number,
  zincMat: THREE.Material,
  boltHeadMat: THREE.Material,
  explodables?: ExplodablePart[]
): THREE.Group {
  const group = new THREE.Group();

  // Main threaded shaft along Z
  const shaftGeo = new THREE.CylinderGeometry(radius, radius, lengthSpan, 18);
  shaftGeo.rotateX(Math.PI / 2);
  const shaft = new THREE.Mesh(shaftGeo, zincMat);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  group.add(shaft);

  // Subtle helical thread rings near nut side
  for (let i = 0; i < 4; i++) {
    const ringGeo = new THREE.TorusGeometry(radius * 1.12, radius * 0.14, 8, 18);
    const ring = new THREE.Mesh(ringGeo, zincMat);
    ring.position.z = lengthSpan * 0.5 - 0.04 - i * (radius * 0.55);
    group.add(ring);
  }

  // Hex Bolt Head (-Z side)
  const headGeo = new THREE.CylinderGeometry(radius * 2.1, radius * 2.1, radius * 1.4, 6);
  headGeo.rotateX(Math.PI / 2);
  const head = new THREE.Mesh(headGeo, boltHeadMat);
  head.position.z = -lengthSpan * 0.5 - radius * 0.5;
  head.castShadow = true;
  group.add(head);

  // Washer (-Z & +Z)
  const washerGeo = new THREE.CylinderGeometry(radius * 2.15, radius * 2.15, radius * 0.25, 20);
  washerGeo.rotateX(Math.PI / 2);
  const washerLeft = new THREE.Mesh(washerGeo, zincMat);
  washerLeft.position.z = -lengthSpan * 0.5 + radius * 0.3;
  group.add(washerLeft);

  const washerRight = new THREE.Mesh(washerGeo, zincMat);
  washerRight.position.z = lengthSpan * 0.5 - radius * 2.2;
  group.add(washerRight);

  // 6-sided Hex Nut (+Z side)
  const nutGeo = new THREE.CylinderGeometry(radius * 2.05, radius * 2.05, radius * 1.45, 6);
  nutGeo.rotateX(Math.PI / 2);
  const nut = new THREE.Mesh(nutGeo, boltHeadMat);
  nut.position.z = lengthSpan * 0.5 - radius * 1.3;
  nut.castShadow = true;
  group.add(nut);

  // Split cotter pin + eyelet loop grouped for clean axial separation
  const cotterGroup = new THREE.Group();
  const cotterCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, radius * 2.8, lengthSpan * 0.5 - radius * 0.15),
    new THREE.Vector3(0, radius * 0.6, lengthSpan * 0.5 - radius * 0.15),
    new THREE.Vector3(0, -radius * 2.4, lengthSpan * 0.5 - radius * 0.1),
    new THREE.Vector3(0.015, -radius * 3.1, lengthSpan * 0.5 + radius * 0.15)
  ]);
  const cotterGeo = new THREE.TubeGeometry(cotterCurve, 18, radius * 0.24, 8, false);
  const cotter = new THREE.Mesh(cotterGeo, boltHeadMat);
  cotterGroup.add(cotter);

  const loopGeo = new THREE.TorusGeometry(radius * 0.55, radius * 0.22, 8, 16);
  const loop = new THREE.Mesh(loopGeo, boltHeadMat);
  loop.position.set(0, radius * 3.1, lengthSpan * 0.5 - radius * 0.15);
  cotterGroup.add(loop);
  group.add(cotterGroup);

  if (explodables) {
    registerExplodable(explodables, washerRight, 0, 0, radius * 3.2);
    registerExplodable(explodables, nut, 0, 0, radius * 6.0);
    registerExplodable(explodables, cotterGroup, 0, 0, radius * 9.4);
  }

  return group;
}

/**
 * Builds one Non-Welded Y-Shackle Arm matching the factory curved stamped bracket in user photo.
 */
function buildNonWeldedShackleSideArm(
  pipeOuterR: number,
  bobbinHalfWidth: number,
  armSpanY: number,
  armWidthZ: number,
  thickness: number
): THREE.ExtrudeGeometry {
  // Profile in XY plane: grips pipe side at bottom, curves outward cleanly to bobbin width at top
  const shape = new THREE.Shape();
  const xBottomInner = pipeOuterR;
  const xBottomOuter = pipeOuterR + thickness;
  const xTopInner = bobbinHalfWidth;
  const xTopOuter = bobbinHalfWidth + thickness;

  const yBottom = 0;
  const yBendStart = armSpanY * 0.36;
  const yBendEnd = armSpanY * 0.72;
  const yTop = armSpanY;

  shape.moveTo(xBottomInner, yBottom);
  shape.lineTo(xBottomInner, yBendStart);
  shape.bezierCurveTo(
    xBottomInner,
    yBendStart + armSpanY * 0.18,
    xTopInner,
    yBendEnd - armSpanY * 0.14,
    xTopInner,
    yBendEnd
  );
  shape.lineTo(xTopInner, yTop);
  shape.lineTo(xTopOuter, yTop);
  shape.lineTo(xTopOuter, yBendEnd);
  shape.bezierCurveTo(
    xTopOuter,
    yBendEnd - armSpanY * 0.16,
    xBottomOuter,
    yBendStart + armSpanY * 0.16,
    xBottomOuter,
    yBendStart
  );
  shape.lineTo(xBottomOuter, yBottom);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: armWidthZ,
    bevelEnabled: true,
    bevelThickness: thickness * 0.18,
    bevelSize: thickness * 0.14,
    bevelSegments: 2,
    curveSegments: 14
  });
  // Center extrude along Z axis
  geo.translate(0, 0, -armWidthZ * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the black concave grooved rubber bobbin spool for Non-Welded clamp.
 */
function buildRubberBobbinGeometry(halfWidth: number, outerR: number, innerGrooveR: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(outerR * 0.42, -halfWidth),
    new THREE.Vector2(outerR, -halfWidth),
    new THREE.Vector2(outerR, -halfWidth * 0.62),
    new THREE.Vector2(innerGrooveR, -halfWidth * 0.34),
    new THREE.Vector2(innerGrooveR, halfWidth * 0.34),
    new THREE.Vector2(outerR, halfWidth * 0.62),
    new THREE.Vector2(outerR, halfWidth),
    new THREE.Vector2(outerR * 0.42, halfWidth)
  ];
  const geo = new THREE.LatheGeometry(pts, 36);
  // Rotate so spool axis aligns along X (between left & right Y-shackle arms)
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds hollow steel pipe via LatheGeometry reflecting true OD & gauge wall thickness.
 */
function buildHollowTubeGeometry(
  outerR: number,
  innerR: number,
  lengthWorld: number
): THREE.LatheGeometry {
  const halfH = lengthWorld * 0.5;
  const bevel = Math.min(outerR - innerR, outerR * 0.14);
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(innerR, -halfH),
    new THREE.Vector2(outerR - bevel, -halfH),
    new THREE.Vector2(outerR, -halfH + bevel),
    new THREE.Vector2(outerR, halfH - bevel),
    new THREE.Vector2(outerR - bevel, halfH),
    new THREE.Vector2(innerR, halfH),
    new THREE.Vector2(innerR, -halfH)
  ];
  const geo = new THREE.LatheGeometry(pts, 40);
  geo.computeVertexNormals();
  return geo;
}

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach(m => {
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.dispose();
      });
    } else if (mat) {
      const std = mat as THREE.MeshStandardMaterial;
      std.map?.dispose();
      std.dispose();
    }
  });
}

export const Rod3DViewer: React.FC<Rod3DViewerProps> = ({
  specs,
  unitWeightKg,
  productName,
  heightClassName = 'h-72 sm:h-96',
  compact = false
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [explodedPct, setExplodedPct] = useState<number>(0);
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [controlsCollapsed, setControlsCollapsed] = useState<boolean>(compact);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('iso');
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [hoveredTooltip, setHoveredTooltip] = useState<{
    part: PartSpecMetadata;
    x: number;
    y: number;
  } | null>(null);
  const [selectedPart, setSelectedPart] = useState<PartSpecMetadata | null>(null);
  const [selectedCardExpanded, setSelectedCardExpanded] = useState<boolean>(false);
  const [headerSpecExpanded, setHeaderSpecExpanded] = useState<boolean>(false);

  const selectedPartIdRef = useRef<string | null>(null);
  const clearSelectionFnRef = useRef<(() => void) | null>(null);
  const explodedTargetRef = useRef<number>(0);
  const autoRotateRef = useRef<boolean>(false);
  const presetTriggerRef = useRef<{ active: boolean; preset: CameraPreset }>({
    active: false,
    preset: 'iso'
  });
  const sphericalGoalRef = useRef<{
    active: boolean;
    currTheta: number;
    currPhi: number;
    currRadius: number;
    theta: number;
    phi: number;
    radius: number;
  }>({
    active: false,
    currTheta: 0.7,
    currPhi: 1.2,
    currRadius: 5,
    theta: 0.7,
    phi: 1.2,
    radius: 5
  });
  const cameraMetricsRef = useRef<{
    minDist: number;
    fitDist: number;
    maxDist: number;
  }>({
    minDist: 0.55,
    fitDist: 5,
    maxDist: 14
  });
  const cameraAccessorRef = useRef<{
    readCurrentSpherical: () => { theta: number; phi: number; radius: number } | null;
  }>({
    readCurrentSpherical: () => null
  });
  const lastReportedZoomRef = useRef<number>(100);
  const holdTimerRef = useRef<number | null>(null);
  const requestRenderFnRef = useRef<(() => void) | null>(null);

  // Sync React controls to live animation refs without rebuilding WebGL
  useEffect(() => {
    explodedTargetRef.current = explodedPct / 100;
    requestRenderFnRef.current?.();
  }, [explodedPct]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    requestRenderFnRef.current?.();
  }, [autoRotate]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        window.clearInterval(holdTimerRef.current);
        holdTimerRef.current = null;
      }
    };
  }, []);

  const stopHoldRepeat = () => {
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const startHoldRepeat = (action: () => void) => {
    stopHoldRepeat();
    action();
    holdTimerRef.current = window.setInterval(action, 110);
  };

  const handleSelectPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    sphericalGoalRef.current.active = false;
    presetTriggerRef.current = { active: true, preset };
    requestRenderFnRef.current?.();
  };

  const initSphericalGoalFromCamera = () => {
    const goal = sphericalGoalRef.current;
    if (!goal.active) {
      const curr = cameraAccessorRef.current.readCurrentSpherical();
      if (!curr) return false;
      goal.currTheta = curr.theta;
      goal.currPhi = curr.phi;
      goal.currRadius = curr.radius;
      goal.theta = curr.theta;
      goal.phi = curr.phi;
      goal.radius = curr.radius;
    }
    return true;
  };

  const stepRotate = (deltaThetaRad: number, deltaPhiRad: number) => {
    // Pause auto-spin and preset sweep so manual control wins cleanly
    if (autoRotateRef.current) {
      autoRotateRef.current = false;
      setAutoRotate(false);
    }
    presetTriggerRef.current.active = false;
    if (!initSphericalGoalFromCamera()) return;

    const goal = sphericalGoalRef.current;
    goal.theta += deltaThetaRad;
    goal.phi = THREE.MathUtils.clamp(goal.phi + deltaPhiRad, 0.1, Math.PI - 0.1);
    goal.active = true;
    requestRenderFnRef.current?.();
  };

  const applyZoomPctTarget = (nextPct: number) => {
    const clampedPct = Math.max(MIN_ZOOM_PCT, Math.min(MAX_ZOOM_PCT, Math.round(nextPct)));
    presetTriggerRef.current.active = false;
    if (!initSphericalGoalFromCamera()) return;

    const goal = sphericalGoalRef.current;
    const { minDist, fitDist, maxDist } = cameraMetricsRef.current;
    goal.radius = zoomPctToRadius(clampedPct, minDist, fitDist, maxDist);
    goal.active = true;
    lastReportedZoomRef.current = clampedPct;
    setZoomPct(clampedPct);
    requestRenderFnRef.current?.();
  };

  const stepZoom = (deltaPct: number) => {
    const goal = sphericalGoalRef.current;
    const { minDist, fitDist, maxDist } = cameraMetricsRef.current;
    let basePct = lastReportedZoomRef.current;
    if (goal.active) {
      basePct = radiusToZoomPct(goal.radius, minDist, fitDist, maxDist);
    } else {
      const curr = cameraAccessorRef.current.readCurrentSpherical();
      if (curr) {
        basePct = radiusToZoomPct(curr.radius, minDist, fitDist, maxDist);
      }
    }
    applyZoomPctTarget(basePct + deltaPct);
  };

  const clampType = normalizeClampType(specs.clampStyle);
  const clampLabel = formatClampTypeLabel(specs.clampStyle);
  const diaLabel = specs.diameterInches || (specs.rodType === 'pedestal' ? '1"' : '3/4"');
  const specWeightLabel = unitWeightKg ? formatWeightKg(unitWeightKg) : null;

  // Normalized dimensional signature for clean scene rebuilds when specs change
  const specsKey = useMemo(
    () =>
      JSON.stringify({
        rodType: specs.rodType,
        lengthInches: specs.lengthInches,
        diameterInches: diaLabel,
        gauge: specs.gauge,
        finishColor: specs.finishColor,
        clampStyle: clampType,
        hasTopClamp: specs.hasTopClamp,
        hasBottomClamp: specs.hasBottomClamp,
        clampSize: specs.clampSize,
        clampGauge: specs.clampGauge,
        threadType: specs.threadType,
        hasSafetySlit: specs.hasSafetySlit,
        hasWireConduit: specs.hasWireConduit,
        canopyRings: specs.canopyRings,
        hasGarterPin: specs.hasGarterPin,
        garterPinType: specs.garterPinType,
        garterPinMaterial: specs.garterPinMaterial,
        topHoleCount: specs.topHoleCount,
        bottomHoleCount: specs.bottomHoleCount,
        holeSizeMm: specs.holeSizeMm
      }),
    [specs, diaLabel, clampType]
  );

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const initW = Math.max(container.clientWidth || 480, 200);
    const initH = Math.max(container.clientHeight || 320, 180);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgHex = 0x070c14;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.042);

    // Procedural Studio Reflection Environment (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmremGenerator.dispose();

    // Scale physical rod proportions naturally into 3D studio units (1 unit ≈ 5 inches visually balanced)
    const lenIn = Math.max(4, Math.min(240, specs.lengthInches || 18));
    // Gentle logarithmic-linear visual curve so 6" looks stubby and 60"+ looks tall without vanishing off-screen
    const pipeWorldLen = Math.max(2.2, Math.min(8.6, 1.5 + Math.pow(lenIn, 0.72) * 0.25));
    const diaIn = parseDiameterToInches(diaLabel);
    const outerR = Math.max(0.14, Math.min(0.46, 0.14 + Math.sqrt(Math.max(0.125, diaIn)) * 0.145));
    const wallRatio = Math.max(0.1, Math.min(0.32, getGaugeWallMm(specs.gauge) / Math.max(8, diaIn * 25.4)));
    const innerR = outerR * (1 - wallRatio);

    const camera = new THREE.PerspectiveCamera(40, initW / initH, 0.05, 90);
    const fitDistance = Math.max(4.6, pipeWorldLen * 1.18 + 1.4);
    const minDist = 0.55;
    const maxDist = fitDistance * 2.8;
    cameraMetricsRef.current = { minDist, fitDist: fitDistance, maxDist };
    camera.position.set(fitDistance * 0.64, fitDistance * 0.34, fitDistance * 0.76);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = true;
    controls.minDistance = minDist;
    controls.maxDistance = maxDist;
    controls.minPolarAngle = 0.08;
    controls.maxPolarAngle = Math.PI - 0.08;
    controls.target.set(0, 0, 0);
    controls.autoRotate = !isSoftwareGl && autoRotateRef.current;
    controls.autoRotateSpeed = 2.2;

    cameraAccessorRef.current.readCurrentSpherical = () => {
      _offset.copy(camera.position).sub(controls.target);
      _spherical.setFromVector3(_offset);
      return {
        theta: _spherical.theta,
        phi: _spherical.phi,
        radius: _spherical.radius
      };
    };

    // 3-Point Warm/Cool Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
    keyLight.position.set(5.5, 7.5, 6.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 25;
    const d = Math.max(4, pipeWorldLen * 0.75);
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.9);
    fillLight.position.set(-6, 3, -4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xfbbf24, 0.75);
    rimLight.position.set(0.5, -4.5, -5.5);
    scene.add(rimLight);

    // Subtle studio floor contact grounding well below rod
    const assemblyBottomY = -(pipeWorldLen * 0.5 + outerR * 3.8);
    const groundY = assemblyBottomY - 0.35;

    const shadowTex = createContactShadowTexture();
    const shadowPlaneGeo = new THREE.PlaneGeometry(outerR * 12, outerR * 12);
    shadowPlaneGeo.rotateX(-Math.PI / 2);
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.position.y = groundY;
    scene.add(shadowPlane);

    // Subtle precision reference turntable ring on studio floor
    const gridRingGeo = new THREE.RingGeometry(outerR * 3.8, outerR * 3.92, 64);
    gridRingGeo.rotateX(-Math.PI / 2);
    const gridRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide
    });
    const gridRing = new THREE.Mesh(gridRingGeo, gridRingMat);
    gridRing.position.y = groundY + 0.02;
    scene.add(gridRing);

    // Materials Library (Rich Roughness & Metalness contrast between adjacent parts)
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const finishParams = resolveFinishPBRParams(specs.finishColor);
    const finishTex = createProceduralFinishTexture(finishParams.hex, finishParams.isRawSteel, maxAniso);

    const pipeMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: finishTex,
      roughness: finishParams.roughness,
      metalness: finishParams.metalness,
      clearcoat: finishParams.clearcoat,
      clearcoatRoughness: finishParams.clearcoatRoughness,
      envMapIntensity: 1.15
    });

    const zincGoldMat = new THREE.MeshStandardMaterial({
      color: 0xd9ad36,
      roughness: 0.24,
      metalness: 0.88,
      envMapIntensity: 1.3
    });

    const zincBoltMat = new THREE.MeshStandardMaterial({
      color: 0xc59724,
      roughness: 0.34,
      metalness: 0.85,
      envMapIntensity: 1.2
    });

    const darkRubberMat = new THREE.MeshStandardMaterial({
      color: 0x15181d,
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.45
    });

    const clampSteelMat = new THREE.MeshStandardMaterial({
      color: clampType === 'special_type' ? 0x1e293b : 0x334155,
      roughness: 0.32,
      metalness: 0.82,
      envMapIntensity: 1.15
    });

    const weldBeadMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.72,
      metalness: 0.65
    });

    const specialAccentMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      roughness: 0.28,
      metalness: 0.78
    });

    const copperWireMat = new THREE.MeshStandardMaterial({
      color: 0xb45309,
      roughness: 0.42,
      metalness: 0.75
    });

    const boreDarkMat = new THREE.MeshStandardMaterial({
      color: 0x05080f,
      roughness: 0.9,
      metalness: 0.1
    });

    const pinMat = new THREE.MeshStandardMaterial({
      color:
        specs.garterPinMaterial === 'brass'
          ? 0xeab308
          : specs.garterPinMaterial === 'stainless_steel'
          ? 0xe2e8f0
          : 0xfbbf24,
      roughness: 0.22,
      metalness: 0.92
    });

    // =========================================================================
    // COMPOSITE HIERARCHICAL PRODUCT GROUP (3-12+ Multi-Part Assembly)
    // =========================================================================
    const explodableParts: ExplodablePart[] = [];
    const rodRoot = new THREE.Group();
    scene.add(rodRoot);

    const tagPart = (rootObj: THREE.Object3D, spec: PartSpecMetadata) => {
      rootObj.traverse(child => {
        if ((child as THREE.Mesh).isMesh) {
          child.userData.partSpec = spec;
        }
      });
    };

    const diaMmNum = parseFloat(formatDiameterMm(diaLabel)) || 19;
    const wallMmVal = getGaugeWallMm(specs.gauge);
    const idMmVal = Math.max(1, Math.round((diaMmNum - 2 * wallMmVal) * 10) / 10);
    const pinMatLabel =
      specs.garterPinMaterial === 'brass'
        ? 'Solid Brass'
        : specs.garterPinMaterial === 'stainless_steel'
        ? 'SS-304 Stainless Steel'
        : 'Yellow Zinc-Plated Steel';

    // Part 1: Main Pipe Assembly
    const pipeGroup = new THREE.Group();
    const tubeGeo = buildHollowTubeGeometry(outerR, innerR, pipeWorldLen);
    const tubeMesh = new THREE.Mesh(tubeGeo, pipeMat);
    tubeMesh.castShadow = true;
    tubeMesh.receiveShadow = true;
    pipeGroup.add(tubeMesh);

    // Part 2: Threaded ends if configured
    const threadGroups: THREE.Group[] = [];
    const addEndThreads = (yCenter: number) => {
      const threadGroup = new THREE.Group();
      for (let i = 0; i < 8; i++) {
        const ringGeo = new THREE.TorusGeometry(outerR * 1.03, outerR * 0.045, 8, 28);
        ringGeo.rotateX(Math.PI / 2);
        const ring = new THREE.Mesh(ringGeo, zincGoldMat);
        ring.position.y = yCenter + (i - 3.5) * (outerR * 0.12);
        threadGroup.add(ring);
      }
      pipeGroup.add(threadGroup);
      threadGroups.push(threadGroup);
    };
    if (specs.threadType === 'top_only' || specs.threadType === 'both_ends') {
      addEndThreads(pipeWorldLen * 0.5 - outerR * 0.58);
    }
    if (specs.threadType === 'bottom_only' || specs.threadType === 'both_ends') {
      addEndThreads(-pipeWorldLen * 0.5 + outerR * 0.58);
    }

    // Part 3: Safety Slit & Drilled Bore Holes on Pipe
    const boreMeshes: THREE.Mesh[] = [];
    const holeR = Math.max(outerR * 0.22, Math.min(outerR * 0.42, outerR * ((specs.holeSizeMm || 8) / 22)));
    const addCrossHole = (yPos: number) => {
      const collarGeo = new THREE.CylinderGeometry(holeR * 1.15, holeR * 1.15, outerR * 2.08, 18);
      collarGeo.rotateX(Math.PI / 2);
      const holeSleeve = new THREE.Mesh(collarGeo, boreDarkMat);
      holeSleeve.position.y = yPos;
      pipeGroup.add(holeSleeve);
      boreMeshes.push(holeSleeve);
    };
    if ((specs.topHoleCount ?? 1) > 0) {
      addCrossHole(pipeWorldLen * 0.5 - outerR * 1.1);
    }
    if ((specs.bottomHoleCount ?? 2) >= 1) {
      addCrossHole(-pipeWorldLen * 0.5 + outerR * 1.0);
    }
    if ((specs.bottomHoleCount ?? 2) >= 2) {
      addCrossHole(-pipeWorldLen * 0.5 + outerR * 1.9);
    }
    if (specs.hasSafetySlit) {
      const slitGeo = new THREE.BoxGeometry(outerR * 0.26, outerR * 1.4, outerR * 2.06);
      const slitMesh = new THREE.Mesh(slitGeo, boreDarkMat);
      slitMesh.position.y = pipeWorldLen * 0.5 - outerR * 1.9;
      pipeGroup.add(slitMesh);
      boreMeshes.push(slitMesh);
    }

    // Tag main pipe first, then override sub-features (threads, bores, conduit)
    tagPart(pipeGroup, {
      id: 'main_pipe',
      name: 'Main Hollow Steel Pipe',
      category: 'Primary Tube',
      material: `${specs.finishColor || 'MS Steel'} · ${specs.gauge} SWG`,
      dimensions: `L ${specs.lengthInches}" (${Math.round(specs.lengthInches * 25.4)}mm) · OD Ø${diaLabel} (${diaMmNum}mm) · Wall ${wallMmVal.toFixed(2)}mm`,
      detail: `ID Ø${idMmVal}mm · ${
        specs.threadType && specs.threadType !== 'without_thread'
          ? `Machined Thread (${specs.threadType.replace(/_/g, ' ')})`
          : 'Plain Deburred Ends'
      }${unitWeightKg ? ` · Est. ${formatWeightKg(unitWeightKg)}` : ''}`,
      accentColor: '#fbbf24'
    });

    threadGroups.forEach((tg, idx) =>
      tagPart(tg, {
        id: `pipe_threads_${idx}`,
        name: 'Machined End Threads',
        category: 'Pipe End Feature',
        material: 'Rolled Steel / Zinc Chromate',
        dimensions: `Pitch 1.5mm · OD Ø${diaLabel} (${diaMmNum}mm)`,
        detail: `Precision threaded coupling zone (${(specs.threadType || 'threaded').replace(/_/g, ' ')})`,
        accentColor: '#f59e0b'
      })
    );

    boreMeshes.forEach((bm, idx) =>
      tagPart(bm, {
        id: `pipe_bore_${idx}`,
        name: specs.hasSafetySlit && idx === boreMeshes.length - 1 ? 'Safety Wire Slit & Pin Bore' : 'CNC Cross-Drilled Pin Bore',
        category: 'Machined Passage',
        material: 'Chamfered Through-Bore',
        dimensions: `Ø${specs.holeSizeMm || 8}mm Cross-Hole · Top ${specs.topHoleCount ?? 1} / Bot ${specs.bottomHoleCount ?? 2}`,
        detail: 'Burr-free alignment hole for garter safety pin & concealed wiring',
        accentColor: '#38bdf8'
      })
    );

    // Part 4: Internal Wire Conduit (Twin insulated leads emerging gently for inspection when exploded)
    const conduitGroup = new THREE.Group();
    if (specs.hasWireConduit !== false) {
      const curveA = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-innerR * 0.28, -pipeWorldLen * 0.5 - outerR * 0.45, 0),
        new THREE.Vector3(-innerR * 0.22, 0, innerR * 0.12),
        new THREE.Vector3(-innerR * 0.28, pipeWorldLen * 0.5 + outerR * 0.45, 0)
      ]);
      const curveB = new THREE.CatmullRomCurve3([
        new THREE.Vector3(innerR * 0.28, -pipeWorldLen * 0.5 - outerR * 0.45, 0),
        new THREE.Vector3(innerR * 0.22, 0, -innerR * 0.12),
        new THREE.Vector3(innerR * 0.28, pipeWorldLen * 0.5 + outerR * 0.45, 0)
      ]);
      const wireRadius = Math.max(0.014, innerR * 0.12);
      const wireAMesh = new THREE.Mesh(new THREE.TubeGeometry(curveA, 28, wireRadius, 8, false), copperWireMat);
      const wireBMesh = new THREE.Mesh(new THREE.TubeGeometry(curveB, 28, wireRadius, 8, false), darkRubberMat);
      conduitGroup.add(wireAMesh, wireBMesh);
      pipeGroup.add(conduitGroup);
      registerExplodable(explodableParts, conduitGroup, 0, outerR * 2.1, outerR * 1.2);
      tagPart(conduitGroup, {
        id: 'wire_conduit',
        name: 'Internal Twin Wire Conduit',
        category: 'Electrical Routing',
        material: 'PVC-Insulated Copper Core',
        dimensions: `Clearance Core ID Ø${idMmVal}mm · Span ${specs.lengthInches}"+`,
        detail: 'Concealed phase/neutral power leads routed inside hollow rod',
        accentColor: '#fb923c'
      });
    }

    rodRoot.add(pipeGroup);

    // Part 5: Canopy Trim Rings
    const topRingGroup = new THREE.Group();
    const botRingGroup = new THREE.Group();
    const topRingBaseY = pipeWorldLen * 0.5 - outerR * 2.5;
    const botRingBaseY = -pipeWorldLen * 0.5 + outerR * 2.5;
    if (specs.canopyRings) {
      const collarGeo = new THREE.CylinderGeometry(outerR * 1.18, outerR * 1.18, outerR * 0.45, 28);
      const topCollar = new THREE.Mesh(collarGeo, darkRubberMat);
      topCollar.castShadow = true;
      topRingGroup.add(topCollar);
      topRingGroup.position.y = topRingBaseY;
      rodRoot.add(topRingGroup);
      registerExplodable(explodableParts, topRingGroup, 0, outerR * 2.2, 0);
      tagPart(topRingGroup, {
        id: 'top_canopy_ring',
        name: 'Top Canopy Trim Ring',
        category: 'Isolation Collar',
        material: 'Molded Anti-Vibration Elastomer',
        dimensions: `ID Ø${diaMmNum}mm · OD ${(diaMmNum * 1.18).toFixed(1)}mm`,
        detail: 'Seals upper ceiling canopy cup & prevents metal-on-metal rattle',
        accentColor: '#94a3b8'
      });

      const botCollar = new THREE.Mesh(collarGeo, darkRubberMat);
      botCollar.castShadow = true;
      botRingGroup.add(botCollar);
      botRingGroup.position.y = botRingBaseY;
      rodRoot.add(botRingGroup);
      registerExplodable(explodableParts, botRingGroup, 0, -outerR * 2.2, 0);
      tagPart(botRingGroup, {
        id: 'bot_canopy_ring',
        name: 'Bottom Canopy Trim Ring',
        category: 'Isolation Collar',
        material: 'Molded Anti-Vibration Elastomer',
        dimensions: `ID Ø${diaMmNum}mm · OD ${(diaMmNum * 1.18).toFixed(1)}mm`,
        detail: 'Cushions lower motor coupling cup against powder-coat wear',
        accentColor: '#94a3b8'
      });
    }

    // Clamp Assembly Builder (supports all 3 Factory Clamp Types with articulated bolt/weld/bobbin separation!)
    const buildClampAssembly = (isTop: boolean): THREE.Group => {
      const clampGroup = new THREE.Group();
      const posPrefix = isTop ? 'Top' : 'Bottom';
      const idPrefix = isTop ? 'top' : 'bot';
      const clampG = specs.clampGauge || specs.gauge;
      const clampSz = specs.clampSize || diaLabel;

      if (clampType === 'non_welded') {
        // Exact Non-Welded Shackle from user photo:
        // Twin curved yellow-zinc Y-arms + concave black rubber bobbin + upper & lower through-bolts + nuts + split cotter pins
        const armSpan = outerR * 3.15;
        const bobbinHalfW = outerR * 1.32;
        const armThick = Math.max(0.032, outerR * 0.24);
        const armWidthZ = outerR * 1.38;

        const armGeo = buildNonWeldedShackleSideArm(
          outerR,
          bobbinHalfW,
          armSpan,
          armWidthZ,
          armThick
        );

        const armsGroup = new THREE.Group();
        const rightArm = new THREE.Mesh(armGeo, zincGoldMat);
        rightArm.castShadow = true;
        rightArm.receiveShadow = true;
        armsGroup.add(rightArm);
        registerExplodable(explodableParts, rightArm, outerR * 1.25, 0, 0);

        const leftArm = new THREE.Mesh(armGeo, zincGoldMat);
        leftArm.scale.x = -1;
        leftArm.castShadow = true;
        leftArm.receiveShadow = true;
        armsGroup.add(leftArm);
        registerExplodable(explodableParts, leftArm, -outerR * 1.25, 0, 0);

        clampGroup.add(armsGroup);
        tagPart(armsGroup, {
          id: `${idPrefix}_shackle_arms`,
          name: `${posPrefix} Non-Welded Y-Shackle Arms`,
          category: 'Non-Welded Clamp',
          material: `Stamped Yellow-Zinc Steel (${clampG})`,
          dimensions: `Fit ${clampSz} · Twin Formed Y-Brackets`,
          detail: 'Bolt-on curved shackle cheeks — high tensile grip without arc welding',
          accentColor: '#eab308'
        });

        // Concave Grooved Black Rubber Bobbin Spool between upper shackle arms
        const bobbinGeo = buildRubberBobbinGeometry(
          bobbinHalfW * 0.98,
          outerR * 1.05,
          outerR * 0.72
        );
        const bobbinMesh = new THREE.Mesh(bobbinGeo, darkRubberMat);
        bobbinMesh.position.y = armSpan * 0.85;
        bobbinMesh.castShadow = true;
        bobbinMesh.receiveShadow = true;
        clampGroup.add(bobbinMesh);
        registerExplodable(explodableParts, bobbinMesh, 0, outerR * 1.65, 0);
        tagPart(bobbinMesh, {
          id: `${idPrefix}_rubber_bobbin`,
          name: `${posPrefix} Concave Rubber Bobbin`,
          category: 'Vibration Isolator',
          material: 'Shore-70A Nitrile Black Rubber',
          dimensions: `Spool OD ${(diaMmNum * 1.05).toFixed(1)}mm · Grooved Saddle`,
          detail: 'Seats onto ceiling J-hook / fan yoke to absorb oscillation noise',
          accentColor: '#38bdf8'
        });

        // Upper Bobbin Through-Bolt + Hex Nut + Split Cotter Pin (along X)
        const upperBoltLen = (bobbinHalfW + armThick) * 2.55;
        const upperBolt = buildBoltNutCotterAssembly(
          upperBoltLen,
          outerR * 0.19,
          zincGoldMat,
          zincBoltMat,
          explodableParts
        );
        upperBolt.rotation.y = Math.PI / 2;
        upperBolt.position.y = armSpan * 0.85;
        clampGroup.add(upperBolt);
        registerExplodable(explodableParts, upperBolt, -outerR * 2.55, outerR * 1.65, 0);
        tagPart(upperBolt, {
          id: `${idPrefix}_upper_bolt`,
          name: `${posPrefix} Bobbin Pivot Bolt & Cotter`,
          category: 'Mounting Fastener',
          material: 'Zinc-Gold Carbon Steel + Split Cotter',
          dimensions: 'M8 Hex Through-Bolt · Nut + Washer + Cotter Pin',
          detail: 'Carries suspended ceiling hook / rubber spool load between shackle ears',
          accentColor: '#facc15'
        });

        // Lower Clamp Through-Bolt + Hex Nut + Split Cotter Pin clamping onto pipe OD
        const lowerBoltLen = (outerR + armThick) * 2.8;
        const lowerBolt = buildBoltNutCotterAssembly(
          lowerBoltLen,
          outerR * 0.19,
          zincGoldMat,
          zincBoltMat,
          explodableParts
        );
        lowerBolt.rotation.y = Math.PI / 2;
        lowerBolt.position.y = armSpan * 0.18;
        clampGroup.add(lowerBolt);
        registerExplodable(explodableParts, lowerBolt, -outerR * 2.35, -outerR * 0.55, 0);
        tagPart(lowerBolt, {
          id: `${idPrefix}_lower_bolt`,
          name: `${posPrefix} Pipe Clamp Bolt & Cotter`,
          category: 'Mounting Fastener',
          material: 'Zinc-Gold Carbon Steel + Split Cotter',
          dimensions: 'M8 Cross-Bolt · Fits Ø' + (specs.holeSizeMm || 8) + 'mm Bore',
          detail: 'Locks non-welded shackle arms securely across the downrod pipe',
          accentColor: '#facc15'
        });
      } else if (clampType === 'special_type') {
        // Heavy-duty Stepped Reinforced Flange + Gusset Ribs + Lock Collar + Cross Bolt
        const sleeveH = outerR * 2.15;
        const flangeBodyGroup = new THREE.Group();

        const mainFlangeGeo = new THREE.CylinderGeometry(outerR * 1.52, outerR * 1.52, sleeveH, 32);
        const mainFlange = new THREE.Mesh(mainFlangeGeo, clampSteelMat);
        mainFlange.position.y = sleeveH * 0.35;
        mainFlange.castShadow = true;
        flangeBodyGroup.add(mainFlange);

        // 4 Reinforcement Gusset Ribs around flange
        const ribGeo = new THREE.BoxGeometry(outerR * 0.22, sleeveH * 0.85, outerR * 0.55);
        for (let i = 0; i < 4; i++) {
          const rib = new THREE.Mesh(ribGeo, clampSteelMat);
          const angle = (i * Math.PI) / 2;
          rib.position.set(
            Math.sin(angle) * outerR * 1.52,
            sleeveH * 0.35,
            Math.cos(angle) * outerR * 1.52
          );
          rib.rotation.y = angle;
          flangeBodyGroup.add(rib);
        }

        // Twin heavy mounting lugs
        const lugGeo = new THREE.BoxGeometry(outerR * 0.36, outerR * 1.25, outerR * 0.9);
        const lugL = new THREE.Mesh(lugGeo, clampSteelMat);
        lugL.position.set(-outerR * 0.72, sleeveH * 1.08, 0);
        const lugR = new THREE.Mesh(lugGeo, clampSteelMat);
        lugR.position.set(outerR * 0.72, sleeveH * 1.08, 0);
        flangeBodyGroup.add(lugL, lugR);
        clampGroup.add(flangeBodyGroup);
        tagPart(flangeBodyGroup, {
          id: `${idPrefix}_special_flange`,
          name: `${posPrefix} Special Reinforced Flange`,
          category: 'Special Type Clamp',
          material: `Heavy-Duty Alloy Steel (${clampG})`,
          dimensions: `4-Ribbed Collar · Sleeve OD Ø${(diaMmNum * 1.52).toFixed(1)}mm`,
          detail: 'High-torque commercial clamp flange with quad anti-flex gusset ribs',
          accentColor: '#34d399'
        });

        // Accent stepped crown lock ring separates cleanly above flange
        const stepRingGeo = new THREE.TorusGeometry(outerR * 1.5, outerR * 0.14, 12, 32);
        stepRingGeo.rotateX(Math.PI / 2);
        const stepRing = new THREE.Mesh(stepRingGeo, specialAccentMat);
        stepRing.position.y = sleeveH * 0.82;
        clampGroup.add(stepRing);
        registerExplodable(explodableParts, stepRing, 0, outerR * 1.45, 0);
        tagPart(stepRing, {
          id: `${idPrefix}_special_lockring`,
          name: `${posPrefix} Stepped Retention Lock Ring`,
          category: 'Anti-Slip Collar',
          material: 'Anodized Hardened Steel',
          dimensions: `Ring OD Ø${(diaMmNum * 1.5).toFixed(1)}mm · Taper Seat`,
          detail: 'Prevents rotational creep under high-RPM industrial ceiling fans',
          accentColor: '#10b981'
        });

        const crossBolt = buildBoltNutCotterAssembly(
          outerR * 2.4,
          outerR * 0.17,
          specialAccentMat,
          zincBoltMat,
          explodableParts
        );
        crossBolt.rotation.y = Math.PI / 2;
        crossBolt.position.y = sleeveH * 1.15;
        clampGroup.add(crossBolt);
        registerExplodable(explodableParts, crossBolt, -outerR * 2.45, outerR * 0.9, 0);
        tagPart(crossBolt, {
          id: `${idPrefix}_special_bolt`,
          name: `${posPrefix} Heavy Lug Cross-Bolt`,
          category: 'Mounting Fastener',
          material: 'Hardened Grade-8.8 Steel + Split Cotter',
          dimensions: 'M10 Cross Through-Bolt · Dual Lock Nuts',
          detail: 'Primary structural fastener joining heavy flange lugs to motor/hook yoke',
          accentColor: '#facc15'
        });
      } else {
        // Welded Local Collar Sleeve + Arc Weld Bead Seam + U-ears + Pinch Bolt
        const collarH = outerR * 2.1;
        const collarBodyGroup = new THREE.Group();

        const collarGeo = new THREE.CylinderGeometry(outerR * 1.38, outerR * 1.38, collarH, 32);
        const collarMesh = new THREE.Mesh(collarGeo, clampSteelMat);
        collarMesh.position.y = collarH * 0.34;
        collarMesh.castShadow = true;
        collarBodyGroup.add(collarMesh);

        // Twin stamped mounting ears
        const earGeo = new THREE.BoxGeometry(outerR * 0.28, outerR * 1.1, outerR * 0.95);
        const earL = new THREE.Mesh(earGeo, clampSteelMat);
        earL.position.set(-outerR * 0.66, collarH * 1.05, 0);
        const earR = new THREE.Mesh(earGeo, clampSteelMat);
        earR.position.set(outerR * 0.66, collarH * 1.05, 0);
        collarBodyGroup.add(earL, earR);
        clampGroup.add(collarBodyGroup);
        tagPart(collarBodyGroup, {
          id: `${idPrefix}_welded_clamp`,
          name: `${posPrefix} Welded Local Collar Clamp`,
          category: 'Welded Clamp',
          material: `Pressed MS Steel Sleeve (${clampG})`,
          dimensions: `Clamp ${clampSz} · Sleeve OD Ø${(diaMmNum * 1.38).toFixed(1)}mm`,
          detail: 'Heavy collar sleeve with twin U-ears welded flush to downrod end',
          accentColor: '#38bdf8'
        });

        // Local Weld Seam Bead stays midway between rod & collar when exploded for weld inspection
        const weldGeo = new THREE.TorusGeometry(outerR * 1.12, outerR * 0.13, 10, 32);
        weldGeo.rotateX(Math.PI / 2);
        const weldBead = new THREE.Mesh(weldGeo, weldBeadMat);
        weldBead.position.y = -collarH * 0.15;
        clampGroup.add(weldBead);
        registerExplodable(explodableParts, weldBead, 0, -outerR * 1.85, 0);
        tagPart(weldBead, {
          id: `${idPrefix}_weld_bead`,
          name: `${posPrefix} 360° Arc Weld Seam Bead`,
          category: 'Structural Joint',
          material: 'MIG / Arc Fused Steel Bead',
          dimensions: `Continuous Fillet Ring · Ø${(diaMmNum * 1.12).toFixed(1)}mm`,
          detail: 'Full-circumference fusion weld bonding clamp collar rigidly to pipe',
          accentColor: '#f59e0b'
        });

        // Mounting Pinch Bolt + Hex Nut + Split Cotter Pin separates laterally out of U-ears
        const pinchBolt = buildBoltNutCotterAssembly(
          outerR * 2.25,
          outerR * 0.16,
          zincGoldMat,
          zincBoltMat,
          explodableParts
        );
        pinchBolt.rotation.y = Math.PI / 2;
        pinchBolt.position.y = collarH * 1.12;
        clampGroup.add(pinchBolt);
        registerExplodable(explodableParts, pinchBolt, -outerR * 2.35, outerR * 0.85, 0);
        tagPart(pinchBolt, {
          id: `${idPrefix}_mounting_bolt`,
          name: `${posPrefix} Clamp Mounting Pinch Bolt`,
          category: 'Mounting Fastener',
          material: 'Zinc-Gold Steel + Hex Nut + Cotter Pin',
          dimensions: 'M8 Through-Bolt · Washer & Split Lock Pin',
          detail: 'Fastens ceiling shackle or motor shaft securely between clamp U-ears',
          accentColor: '#facc15'
        });
      }

      if (!isTop) {
        clampGroup.rotation.z = Math.PI;
      }
      return clampGroup;
    };

    // Part 6 & 7: Top & Bottom Clamps
    const topClampGroup = specs.hasTopClamp ? buildClampAssembly(true) : null;
    const topClampBaseY = pipeWorldLen * 0.5 - outerR * 1.15;
    if (topClampGroup) {
      topClampGroup.position.y = topClampBaseY;
      rodRoot.add(topClampGroup);
      registerExplodable(explodableParts, topClampGroup, 0, outerR * 4.4, 0);
    }

    const botClampGroup = specs.hasBottomClamp ? buildClampAssembly(false) : null;
    const botClampBaseY = -pipeWorldLen * 0.5 + outerR * 1.15;
    if (botClampGroup) {
      botClampGroup.position.y = botClampBaseY;
      rodRoot.add(botClampGroup);
      registerExplodable(explodableParts, botClampGroup, 0, -outerR * 4.4, 0);
    }

    // Part 8: Standalone Garter Safety Pin (extracts along +Z hole axis when exploded)
    let garterPinGroup: THREE.Group | null = null;
    const garterBaseY = pipeWorldLen * 0.5 - outerR * 1.1;
    const garterBaseZ = outerR * 0.0;
    if (specs.hasGarterPin !== false) {
      garterPinGroup = new THREE.Group();
      const pinBody = buildBoltNutCotterAssembly(
        outerR * 2.55,
        outerR * 0.14,
        pinMat,
        pinMat,
        explodableParts
      );
      garterPinGroup.add(pinBody);
      garterPinGroup.position.set(0, garterBaseY, garterBaseZ);
      rodRoot.add(garterPinGroup);
      registerExplodable(explodableParts, garterPinGroup, 0, outerR * 0.75, outerR * 4.2);
      tagPart(garterPinGroup, {
        id: 'garter_safety_pin',
        name: 'Garter Safety Retention Pin',
        category: 'Fail-Safe Lock',
        material: `${pinMatLabel} (${specs.garterPinType || 'Standard'})`,
        dimensions: `Ø${Math.max(4, (specs.holeSizeMm || 8) - 1)}mm Shaft · + Split Cotter`,
        detail: 'Secondary anti-drop safety pin through upper downrod bore',
        accentColor: '#fbbf24'
      });
    }

    // Clone materials per logical part ID so highlighting one part never illuminates unrelated parts,
    // and enable Layer 1 on every inspectable mesh for layer-filtered raycasting.
    const partMaterialsMap = new Map<string, THREE.MeshStandardMaterial[]>();
    const partClonedCache = new Map<string, Map<THREE.Material, THREE.MeshStandardMaterial>>();
    rodRoot.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.layers.enable(1);
      const spec = mesh.userData.partSpec as PartSpecMetadata | undefined;
      if (!spec || Array.isArray(mesh.material) || !mesh.material) return;

      let cacheForPart = partClonedCache.get(spec.id);
      if (!cacheForPart) {
        cacheForPart = new Map();
        partClonedCache.set(spec.id, cacheForPart);
      }
      let clonedMat = cacheForPart.get(mesh.material);
      if (!clonedMat) {
        clonedMat = (mesh.material as THREE.MeshStandardMaterial).clone();
        cacheForPart.set(mesh.material, clonedMat);
        const list = partMaterialsMap.get(spec.id) || [];
        list.push(clonedMat);
        partMaterialsMap.set(spec.id, list);
      }
      mesh.material = clonedMat;
    });

    let activeHoveredId: string | null = null;
    const syncPartHighlights = () => {
      const selectedId = selectedPartIdRef.current;
      partMaterialsMap.forEach((mats, partId) => {
        const isSelected = selectedId === partId;
        const isHovered = activeHoveredId === partId;
        for (let i = 0; i < mats.length; i++) {
          const m = mats[i];
          if (isSelected) {
            m.emissive.setHex(0xd97706);
            m.emissiveIntensity = 0.72;
          } else if (isHovered) {
            m.emissive.setHex(0x0284c7);
            m.emissiveIntensity = 0.55;
          } else {
            m.emissive.setHex(0x000000);
            m.emissiveIntensity = 0;
          }
        }
      });
    };

    // Pre-compile shaders cleanly on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // =========================================================================
    // RENDER-ON-DEMAND + SMOOTH DAMPING LOOP
    // =========================================================================
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let currentExplode = 0;
    let lastTime = performance.now();

    const applyPresetGoal = (preset: CameraPreset) => {
      const expOffset = outerR * 2.4 * explodedTargetRef.current;
      if (preset === 'top_clamp') {
        _vTargetLook.set(0, pipeWorldLen * 0.45 + expOffset, 0);
        _vTargetPos.set(outerR * 6.4, pipeWorldLen * 0.56 + expOffset * 1.2, outerR * 7.0);
      } else if (preset === 'bottom_clamp') {
        _vTargetLook.set(0, -pipeWorldLen * 0.45 - expOffset, 0);
        _vTargetPos.set(outerR * 6.4, -pipeWorldLen * 0.56 - expOffset * 1.2, outerR * 7.0);
      } else if (preset === 'front') {
        _vTargetLook.set(0, 0, 0);
        _vTargetPos.set(0, 0.28, fitDistance * 1.0);
      } else if (preset === 'side') {
        _vTargetLook.set(0, 0, 0);
        _vTargetPos.set(fitDistance * 1.0, 0.28, 0);
      } else {
        _vTargetLook.set(0, 0, 0);
        _vTargetPos.set(fitDistance * 0.64, fitDistance * 0.34, fitDistance * 0.76);
      }
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(now => {
        if (disposed) return;
        renderDirty = false;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        let needsMoreFrames = false;

        // 1. Exponentially damped Exploded View animation across all registered sub-parts
        const targetExp = explodedTargetRef.current;
        if (Math.abs(currentExplode - targetExp) > 0.0015) {
          currentExplode = THREE.MathUtils.damp(currentExplode, targetExp, 9.5, dt);
          needsMoreFrames = true;
        } else {
          currentExplode = targetExp;
        }

        for (let i = 0; i < explodableParts.length; i++) {
          const p = explodableParts[i];
          p.obj.position.set(
            p.baseX + p.dx * currentExplode,
            p.baseY + p.dy * currentExplode,
            p.baseZ + p.dz * currentExplode
          );
        }

        // 2. Smooth Damped Camera Preset Transitions (yields immediately on user orbit)
        if (presetTriggerRef.current.active) {
          applyPresetGoal(presetTriggerRef.current.preset);
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _vTargetPos.x, 7.5, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _vTargetPos.y, 7.5, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _vTargetPos.z, 7.5, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _vTargetLook.x, 8.5, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _vTargetLook.y, 8.5, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _vTargetLook.z, 8.5, dt);
          if (
            camera.position.distanceTo(_vTargetPos) < 0.025 &&
            controls.target.distanceTo(_vTargetLook) < 0.025
          ) {
            camera.position.copy(_vTargetPos);
            controls.target.copy(_vTargetLook);
            presetTriggerRef.current.active = false;
          } else {
            needsMoreFrames = true;
          }
        }

        // 3. Smooth Damped Spherical Rotation & Zoom Button Transitions
        if (sphericalGoalRef.current.active) {
          const goal = sphericalGoalRef.current;
          goal.currTheta = THREE.MathUtils.damp(goal.currTheta, goal.theta, 11, dt);
          goal.currPhi = THREE.MathUtils.damp(goal.currPhi, goal.phi, 11, dt);
          goal.currRadius = THREE.MathUtils.damp(goal.currRadius, goal.radius, 11, dt);

          _spherical.set(goal.currRadius, goal.currPhi, goal.currTheta);
          _offset.setFromSpherical(_spherical);
          camera.position.copy(controls.target).add(_offset);

          if (
            Math.abs(goal.currTheta - goal.theta) < 0.004 &&
            Math.abs(goal.currPhi - goal.phi) < 0.004 &&
            Math.abs(goal.currRadius - goal.radius) < 0.015
          ) {
            _spherical.set(goal.radius, goal.phi, goal.theta);
            _offset.setFromSpherical(_spherical);
            camera.position.copy(controls.target).add(_offset);
            goal.currTheta = goal.theta;
            goal.currPhi = goal.phi;
            goal.currRadius = goal.radius;
            goal.active = false;
          } else {
            needsMoreFrames = true;
          }
        }

        controls.autoRotate = !isSoftwareGl && autoRotateRef.current;
        const controlsMoved = controls.update();
        if (controls.autoRotate || controlsMoved) {
          needsMoreFrames = true;
        }

        // Sync zoom % readout only when changed meaningfully
        const currDist = camera.position.distanceTo(controls.target);
        const liveZoomPct = radiusToZoomPct(currDist, minDist, fitDistance, maxDist);
        if (Math.abs(liveZoomPct - lastReportedZoomRef.current) >= 2) {
          lastReportedZoomRef.current = liveZoomPct;
          setZoomPct(liveZoomPct);
        }

        renderer.render(scene, camera);

        const finish = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || needsMoreFrames)) {
            requestRender();
          }
        };

        if (isSoftwareGl) afterDraw(finish);
        else finish();
      });
    };

    requestRenderFnRef.current = requestRender;

    const onControlStart = () => {
      // Cancel automated camera preset / button transitions immediately when user grabs canvas
      presetTriggerRef.current.active = false;
      sphericalGoalRef.current.active = false;
    };
    const onControlChange = () => requestRender();
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    // Raycasting for throttled hover engineering tooltip & click-to-highlight
    let lastRaycastTime = 0;
    let pointerDownPos: { x: number; y: number } | null = null;

    const raycastPartAtClientPos = (
      clientX: number,
      clientY: number
    ): { part: PartSpecMetadata; localX: number; localY: number } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      _pointerNdc.x = (localX / rect.width) * 2 - 1;
      _pointerNdc.y = -(localY / rect.height) * 2 + 1;
      _raycaster.layers.set(1);
      _raycaster.setFromCamera(_pointerNdc, camera);
      const hits = _raycaster.intersectObjects(rodRoot.children, true);
      for (let i = 0; i < hits.length; i++) {
        const spec = hits[i].object.userData?.partSpec as PartSpecMetadata | undefined;
        if (spec) {
          return { part: spec, localX, localY };
        }
      }
      return null;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (disposed || e.buttons !== 0) {
        if (activeHoveredId !== null) {
          activeHoveredId = null;
          syncPartHighlights();
          setHoveredTooltip(null);
          requestRender();
        }
        return;
      }
      const now = performance.now();
      if (now - lastRaycastTime < 45) return;
      lastRaycastTime = now;

      const hit = raycastPartAtClientPos(e.clientX, e.clientY);
      if (hit) {
        renderer.domElement.style.cursor = 'pointer';
        const changed = activeHoveredId !== hit.part.id;
        activeHoveredId = hit.part.id;
        setHoveredTooltip({ part: hit.part, x: hit.localX, y: hit.localY });
        if (changed) {
          syncPartHighlights();
          requestRender();
        }
      } else {
        renderer.domElement.style.cursor = 'grab';
        if (activeHoveredId !== null) {
          activeHoveredId = null;
          syncPartHighlights();
          setHoveredTooltip(null);
          requestRender();
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (disposed || !pointerDownPos) return;
      const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      pointerDownPos = null;
      if (moveDist >= 6) return; // Dragging to orbit should never trigger part selection

      const hit = raycastPartAtClientPos(e.clientX, e.clientY);
      if (hit) {
        const nextId = selectedPartIdRef.current === hit.part.id ? null : hit.part.id;
        selectedPartIdRef.current = nextId;
        setSelectedPart(nextId ? hit.part : null);
        setSelectedCardExpanded(false);
      } else {
        selectedPartIdRef.current = null;
        setSelectedPart(null);
        setSelectedCardExpanded(false);
      }
      syncPartHighlights();
      requestRender();
    };

    const onPointerLeave = () => {
      pointerDownPos = null;
      renderer.domElement.style.cursor = 'grab';
      if (activeHoveredId !== null) {
        activeHoveredId = null;
        syncPartHighlights();
        setHoveredTooltip(null);
        requestRender();
      }
    };

    clearSelectionFnRef.current = () => {
      selectedPartIdRef.current = null;
      setSelectedPart(null);
      setSelectedCardExpanded(false);
      syncPartHighlights();
      requestRender();
    };

    const domEl = renderer.domElement;
    domEl.addEventListener('pointermove', onPointerMove);
    domEl.addEventListener('pointerdown', onPointerDown);
    domEl.addEventListener('pointerup', onPointerUp);
    domEl.addEventListener('pointerleave', onPointerLeave);

    // Responsive ResizeObserver
    const ro = new ResizeObserver(entries => {
      if (disposed) return;
      for (const entry of entries) {
        const w = Math.max(100, Math.floor(entry.contentRect.width));
        const h = Math.max(100, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    ro.observe(container);

    // Initial render
    requestRender();

    return () => {
      disposed = true;
      requestRenderFnRef.current = null;
      clearSelectionFnRef.current = null;
      selectedPartIdRef.current = null;
      setSelectedPart(null);
      setHoveredTooltip(null);
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      domEl.removeEventListener('pointermove', onPointerMove);
      domEl.removeEventListener('pointerdown', onPointerDown);
      domEl.removeEventListener('pointerup', onPointerUp);
      domEl.removeEventListener('pointerleave', onPointerLeave);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      disposeObjectTree(scene);
      envRT.dispose();
      renderer.dispose();
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [specsKey]);

  const hoveredPart = hoveredTooltip?.part ?? null;

  const getRecommendedPresetForPart = (partId: string): CameraPreset => {
    if (partId.startsWith('top_') || partId === 'garter_safety_pin') return 'top_clamp';
    if (partId.startsWith('bot_')) return 'bottom_clamp';
    return 'iso';
  };

  const headerDiaMm = formatDiameterMm(diaLabel);
  const headerWallMm = getGaugeWallMm(specs.gauge);
  const headerIdMm = Math.max(1, Math.round((parseFloat(headerDiaMm) - 2 * headerWallMm) * 10) / 10);
  const headerWeightBreakdown = useMemo(
    () => computeRodSpecsWeightKg(specs),
    [specs]
  );

  return (
    <div
      className={`relative w-full ${heightClassName} rounded-xl bg-[#070c14] border border-[#1e293b] overflow-hidden select-none`}
    >
      {/* Isolated Empty WebGL Container */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Minimal Top-Left Collapsible Engineering Spec Card + Selected Part Detail Card */}
      <div className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-2">
        <div className="flex flex-col items-start gap-1.5 max-w-[72%]">
          <div className="pointer-events-auto rounded-lg bg-[#0b1322]/95 border border-slate-700/90 shadow-sm max-w-full font-mono text-[10px] overflow-hidden">
            <button
              type="button"
              aria-expanded={headerSpecExpanded}
              onClick={() => setHeaderSpecExpanded(prev => !prev)}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-1 text-left text-slate-200 hover:bg-slate-800/60 transition cursor-pointer tabular-nums focus:outline-none"
              title={headerSpecExpanded ? 'Collapse engineering specifications' : 'Click to expand full engineering specifications and component metrics'}
            >
              <span className="truncate">
                {productName ? <span className="text-amber-300 font-bold mr-1.5">{productName} ·</span> : null}
                <span>
                  {specs.lengthInches}&quot; ({Math.round(specs.lengthInches * 25.4)}mm) · Ø{diaLabel} (
                  {headerDiaMm}mm) · {specs.gauge}
                  {specWeightLabel ? ` · ${specWeightLabel}` : ''}
                </span>
              </span>
              <span className="inline-flex items-center gap-0.5 text-[9px] text-sky-300 shrink-0">
                <span>{headerSpecExpanded ? 'Less' : 'Details'}</span>
                {headerSpecExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
              </span>
            </button>

            {headerSpecExpanded && (
              <div className="px-2.5 pb-2 pt-1.5 border-t border-slate-800/90 grid grid-cols-2 gap-x-3 gap-y-1 text-[9px] leading-snug tabular-nums">
                <div>
                  <span className="text-slate-400 block">Pipe Bore &amp; Wall</span>
                  <span className="text-slate-200 font-semibold">
                    OD {headerDiaMm}mm · ID {headerIdMm}mm · {headerWallMm.toFixed(2)}mm
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Component Weights</span>
                  <span className="text-amber-300 font-semibold">
                    Pipe {headerWeightBreakdown.pipeWeightKg.toFixed(2)} + Clamp{' '}
                    {headerWeightBreakdown.fittingsWeightKg.toFixed(2)} kg
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Clamp &amp; Gauge</span>
                  <span className="text-sky-300 font-semibold">
                    {clampLabel} · {specs.clampSize || diaLabel} ({specs.clampGauge || specs.gauge})
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Bores &amp; Routing</span>
                  <span className="text-slate-200">
                    Ø{specs.holeSizeMm || 8}mm · Top {specs.topHoleCount ?? 1} / Bot {specs.bottomHoleCount ?? 2}
                    {specs.hasWireConduit !== false ? ' · Conduit' : ''}
                  </span>
                </div>
              </div>
            )}
          </div>

          {selectedPart && (
            <div className="pointer-events-auto rounded-lg bg-[#0b1322]/95 border border-amber-400/70 shadow-lg w-[min(320px,100%)] font-mono text-[10px] overflow-hidden">
              <div className="flex items-start justify-between gap-1.5 px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedCardExpanded(prev => !prev)}
                  aria-expanded={selectedCardExpanded}
                  className="flex-1 min-w-0 text-left cursor-pointer group focus:outline-none"
                  title={selectedCardExpanded ? 'Collapse engineering details' : 'Expand engineering details'}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Crosshair size={11} className="text-amber-400 shrink-0" />
                    <span className="font-bold text-amber-300 group-hover:text-amber-200 truncate">
                      {selectedPart.name}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[9px] text-slate-400 group-hover:text-amber-300 shrink-0 ml-auto">
                      <span>{selectedCardExpanded ? 'Less' : 'Specs'}</span>
                      {selectedCardExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[9px] text-slate-300 truncate tabular-nums">
                    {selectedPart.category} · {selectedPart.dimensions}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => clearSelectionFnRef.current?.()}
                  className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer shrink-0"
                  title="Clear highlighted part"
                >
                  <X size={11} />
                </button>
              </div>

              {selectedCardExpanded && (
                <div className="px-2.5 pb-2 pt-1.5 border-t border-slate-800/90 space-y-1.5">
                  <div className="grid grid-cols-[68px_1fr] gap-x-2 gap-y-1 text-[9px] leading-snug">
                    <span className="text-slate-400">Dimensions</span>
                    <span className="text-sky-300 font-semibold tabular-nums">{selectedPart.dimensions}</span>

                    <span className="text-slate-400">Material</span>
                    <span className="text-slate-200">{selectedPart.material}</span>

                    <span className="text-slate-400">Function</span>
                    <span className="text-slate-300">{selectedPart.detail}</span>

                    <span className="text-slate-400">Assembly</span>
                    <span className="text-slate-400 tabular-nums">
                      {clampLabel} · {specs.gauge} SWG{specWeightLabel ? ` · ${specWeightLabel}` : ''}
                    </span>
                  </div>

                  <div className="pt-1.5 border-t border-slate-800/80 flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSelectPreset(getRecommendedPresetForPart(selectedPart.id))}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-[9px] text-sky-300 hover:border-sky-400/60 hover:text-white transition cursor-pointer whitespace-nowrap"
                    >
                      <Focus size={10} />
                      <span>Focus Part</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExplodedPct(prev => (prev >= 50 ? 0 : 100))}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-[9px] text-amber-300 hover:border-amber-400/60 hover:text-white transition cursor-pointer whitespace-nowrap"
                    >
                      <Layers size={10} />
                      <span>{explodedPct >= 50 ? 'Assemble' : 'Explode View'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col items-end gap-1.5 shrink-0 max-w-[46%]">
          <div className="px-2 py-1 rounded-lg bg-[#0b1322]/90 border border-sky-500/40 text-[10px] font-mono font-bold text-sky-300 whitespace-nowrap">
            3D · {clampLabel}
          </div>

          {/* Live Engineering Spec Hover Card (Non-occluding top-right readout, zero inline styles) */}
          {hoveredPart && hoveredPart.id !== selectedPart?.id && (
            <div className="pointer-events-none w-[238px] max-w-full rounded-lg bg-[#08101d]/95 border border-sky-400/60 px-2.5 py-2 shadow-xl font-mono text-[10px]">
              <div className="text-[9px] text-sky-300 truncate">{hoveredPart.category}</div>
              <div className="font-bold text-white truncate">{hoveredPart.name}</div>
              <div className="mt-1 text-[9px] text-amber-300 font-semibold tabular-nums">
                {hoveredPart.dimensions}
              </div>
              <div className="text-[9px] text-slate-300">{hoveredPart.material}</div>
              <div className="mt-0.5 text-[9px] text-slate-400 leading-snug">
                {hoveredPart.detail}
              </div>
              <div className="mt-1 pt-1 border-t border-slate-800 text-[8px] text-sky-400/90">
                Click part to highlight &amp; inspect card
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Bottom Control Dock (Zero Viewport Occlusion, no backdrop-filter over WebGL) */}
      <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 w-[min(680px,95%)] flex flex-col items-center pointer-events-none">
        <div className="pointer-events-auto mb-1 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setExplodedPct(prev => (prev >= 50 ? 0 : 100))}
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-t-lg border border-b-0 text-[10px] font-mono font-bold transition cursor-pointer ${
              explodedPct >= 50
                ? 'bg-amber-400 text-black border-amber-400'
                : 'bg-[#0b1322]/95 border-slate-700 text-amber-300 hover:bg-slate-800'
            }`}
            title="Toggle Exploded View to separate rod, clamp, bolts, nuts & cotter pins"
          >
            <Layers size={11} />
            <span>{explodedPct >= 50 ? 'Assembled View' : 'Exploded View'}</span>
          </button>

          <button
            type="button"
            onClick={() => setControlsCollapsed(prev => !prev)}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-t-lg bg-[#0b1322]/95 border border-b-0 border-slate-700 text-[10px] font-mono font-bold text-slate-300 hover:text-amber-300 transition cursor-pointer"
          >
            {controlsCollapsed ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            <span>{controlsCollapsed ? 'Show Orbit, Zoom & View Controls' : 'Hide Controls'}</span>
          </button>
        </div>

        {!controlsCollapsed && (
          <div className="pointer-events-auto w-full rounded-xl bg-[#0b1322]/95 border border-slate-700/90 px-3 py-2 shadow-xl flex flex-col gap-2 text-[10px] font-mono">
            {/* Row 1: Camera Presets + Exploded View Toggle & Progressive Slider */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 flex-wrap">
                {(
                  [
                    { id: 'iso', label: '3D Iso' },
                    { id: 'top_clamp', label: 'Top Clamp' },
                    { id: 'bottom_clamp', label: 'Bottom' },
                    { id: 'front', label: 'Front' },
                    { id: 'side', label: 'Side' }
                  ] as { id: CameraPreset; label: string }[]
                ).map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p.id)}
                    className={`px-2 py-1 rounded border transition cursor-pointer ${
                      cameraPreset === p.id
                        ? 'bg-amber-400 text-black border-amber-400 font-bold'
                        : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:border-amber-400/60 hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => {
                    setExplodedPct(0);
                    handleSelectPreset('iso');
                  }}
                  className="p-1 rounded bg-slate-800/90 border border-slate-700 text-slate-300 hover:text-amber-300 cursor-pointer"
                  title="Reset camera, zoom & assembly"
                >
                  <Focus size={12} />
                </button>

                <button
                  type="button"
                  onClick={() => setAutoRotate(prev => !prev)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border transition cursor-pointer ${
                    autoRotate
                      ? 'bg-sky-500 text-black border-sky-400 font-bold'
                      : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:text-white'
                  }`}
                  title="Toggle continuous 360° turntable spin"
                >
                  <RotateCw size={11} />
                  <span>Spin</span>
                </button>
              </div>

              {/* Exploded View Toggle + Fine Separation Slider */}
              <div className="flex items-center gap-2 min-w-[175px] flex-1 sm:max-w-[245px]">
                <button
                  type="button"
                  onClick={() => setExplodedPct(prev => (prev > 0 ? 0 : 100))}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border transition whitespace-nowrap cursor-pointer ${
                    explodedPct > 0
                      ? 'bg-amber-400 text-black border-amber-400 font-bold'
                      : 'bg-slate-800/90 border-slate-700 text-amber-300 hover:border-amber-400/60'
                  }`}
                  title="Toggle Exploded View (separate rod, clamp, bolts, nuts & cotter pins)"
                >
                  <Layers size={11} />
                  <span>{explodedPct > 0 ? 'Exploded' : 'Explode'}</span>
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={explodedPct}
                  onChange={e => setExplodedPct(parseInt(e.target.value, 10) || 0)}
                  className="w-full accent-amber-400 cursor-pointer h-1.5"
                  title="Adjust assembly separation (0% assembled – 100% exploded)"
                />
                <span className="w-7 text-right text-slate-300 tabular-nums">{explodedPct}%</span>
              </div>
            </div>

            {/* Row 2: Interactive Rotation Pad + Zoom Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-800">
              {/* Rotation Buttons (Tap or Hold) */}
              <div className="flex items-center gap-1">
                <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold mr-1">
                  Rotate
                </span>
                <button
                  type="button"
                  onPointerDown={() => startHoldRepeat(() => stepRotate(-Math.PI / 6, 0))}
                  onPointerUp={stopHoldRepeat}
                  onPointerLeave={stopHoldRepeat}
                  onPointerCancel={stopHoldRepeat}
                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-slate-800/90 border border-slate-700 text-slate-200 hover:border-amber-400/70 hover:text-amber-300 active:scale-95 transition cursor-pointer"
                  title="Rotate Left (Hold to spin)"
                >
                  <RotateCcw size={11} />
                  <span>L</span>
                </button>
                <button
                  type="button"
                  onPointerDown={() => startHoldRepeat(() => stepRotate(Math.PI / 6, 0))}
                  onPointerUp={stopHoldRepeat}
                  onPointerLeave={stopHoldRepeat}
                  onPointerCancel={stopHoldRepeat}
                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-slate-800/90 border border-slate-700 text-slate-200 hover:border-amber-400/70 hover:text-amber-300 active:scale-95 transition cursor-pointer"
                  title="Rotate Right (Hold to spin)"
                >
                  <span>R</span>
                  <RotateCw size={11} />
                </button>
                <button
                  type="button"
                  onPointerDown={() => startHoldRepeat(() => stepRotate(0, -Math.PI / 10))}
                  onPointerUp={stopHoldRepeat}
                  onPointerLeave={stopHoldRepeat}
                  onPointerCancel={stopHoldRepeat}
                  className="p-1 rounded bg-slate-800/90 border border-slate-700 text-slate-200 hover:border-amber-400/70 hover:text-amber-300 active:scale-95 transition cursor-pointer"
                  title="Tilt Up (Top Clamp View)"
                >
                  <ArrowUp size={12} />
                </button>
                <button
                  type="button"
                  onPointerDown={() => startHoldRepeat(() => stepRotate(0, Math.PI / 10))}
                  onPointerUp={stopHoldRepeat}
                  onPointerLeave={stopHoldRepeat}
                  onPointerCancel={stopHoldRepeat}
                  className="p-1 rounded bg-slate-800/90 border border-slate-700 text-slate-200 hover:border-amber-400/70 hover:text-amber-300 active:scale-95 transition cursor-pointer"
                  title="Tilt Down (Underside View)"
                >
                  <ArrowDown size={12} />
                </button>
              </div>

              {/* Zoom Controls (Out, Slider, In, Readout) */}
              <div className="flex items-center gap-1.5 flex-1 min-w-[180px] sm:max-w-[280px]">
                <span className="text-[9px] uppercase tracking-wider text-sky-400 font-bold whitespace-nowrap">
                  Zoom
                </span>
                <button
                  type="button"
                  onPointerDown={() => startHoldRepeat(() => stepZoom(-20))}
                  onPointerUp={stopHoldRepeat}
                  onPointerLeave={stopHoldRepeat}
                  onPointerCancel={stopHoldRepeat}
                  className="p-1 rounded bg-slate-800/90 border border-slate-700 text-slate-200 hover:border-sky-400/70 hover:text-sky-300 active:scale-95 transition cursor-pointer"
                  title="Zoom Out"
                >
                  <ZoomOut size={12} />
                </button>
                <input
                  type="range"
                  min={MIN_ZOOM_PCT}
                  max={MAX_ZOOM_PCT}
                  step={5}
                  value={zoomPct}
                  onChange={e => applyZoomPctTarget(parseInt(e.target.value, 10) || 100)}
                  className="w-full accent-sky-400 cursor-pointer h-1.5"
                  title="Zoom level (250% macro clamp inspection)"
                />
                <button
                  type="button"
                  onPointerDown={() => startHoldRepeat(() => stepZoom(20))}
                  onPointerUp={stopHoldRepeat}
                  onPointerLeave={stopHoldRepeat}
                  onPointerCancel={stopHoldRepeat}
                  className="p-1 rounded bg-slate-800/90 border border-slate-700 text-slate-200 hover:border-sky-400/70 hover:text-sky-300 active:scale-95 transition cursor-pointer"
                  title="Zoom In (Inspect Bolts & Clamps)"
                >
                  <ZoomIn size={12} />
                </button>
                <span className="w-9 text-right text-sky-300 font-bold tabular-nums">{zoomPct}%</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Subtle Bottom-Right Gesture Hint when Collapsed */}
      {controlsCollapsed && (
        <div className="pointer-events-none absolute bottom-2 right-2.5 px-2 py-0.5 rounded bg-[#0b1322]/85 border border-slate-700/70 text-[9px] font-mono text-slate-400 inline-flex items-center gap-1">
          <Maximize2 size={9} />
          <span>Drag to Orbit · Pinch/Scroll Zoom</span>
        </div>
      )}
    </div>
  );
};

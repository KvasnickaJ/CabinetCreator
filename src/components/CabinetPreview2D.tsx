import { useId, useMemo, useRef, useState } from 'react';
import {
  type Box3D,
  type CabinetCalculationResult,
  type CalculatedPanel,
  faceCoordsToHorni,
  getDefaultMaterialsCatalog,
  localToWorld,
} from '../engine';
import type { MaterialItem } from '../types/cabinet';
import {
  computeQuadTextureProjection,
  getDirectionalFaceShade,
  getMaterialTextureEntry,
  type MaterialTextureEntry,
} from '../utils/materialTextures';
import {
  type CabinetPlacement,
  type CabinetWorldBox,
  collectInteriorPanelKeyMap,
  ensureCabinetPlacements,
  expandCabinetSetInstances,
  getCabinetWorldBox,
  getRotatedCabinetSize,
  normalizeCabinetRotation,
  resolveFloorWallDragPosition,
  type SnapGuide,
  snapCabinetPlacement,
} from '../utils/storage';

export type PreviewViewMode = '3d' | 'both-2d';

interface CabinetPreview2DProps {
  calculation: CabinetCalculationResult;
  materialsCatalog?: MaterialItem[];
  selectedPanelId?: string;
  onSelectPanel?: (panelId: string) => void;
  selectedZoneId?: string;
  onSelectZone?: (zoneId: string) => void;
  hideFronts?: boolean;
  onToggleHideFronts?: () => void;
  showTextures?: boolean;
  onToggleShowTextures?: () => void;
  viewMode?: PreviewViewMode;
  onViewModeChange?: (mode: PreviewViewMode) => void;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface RenderBoxItem {
  id: string;
  cabinetId?: string;
  instanceId?: string;
  panelId?: string;
  materialId?: number;
  label: string;
  title: string;
  box: Box3D;
  kind:
    | 'carcass'
    | 'back'
    | 'plinth'
    | 'leg'
    | 'divider'
    | 'fixed-shelf'
    | 'adj-shelf'
    | 'front'
    | 'drawer-box'
    | 'drawer-rail';
  isSelected: boolean;
  textureEntry?: MaterialTextureEntry;
  panelWorldOrigin?: Vec3;
  panelWorldAxisX?: Vec3;
  panelWorldAxisY?: Vec3;
  panelWorldAxisZ?: Vec3;
  panelLengthMm?: number;
  panelWidthMm?: number;
}

interface QuadTextureMeta {
  isBroadFace: boolean;
  isSelected: boolean;
  entry: MaterialTextureEntry;
  panelWorldBox: Box3D;
  panelWorldOrigin: Vec3;
  panelWorldAxisX: Vec3;
  panelWorldAxisY: Vec3;
  panelLengthMm: number;
  panelWidthMm: number;
}

interface ProjectedPoint {
  sx: number;
  sy: number;
}

type AxisName = 'x' | 'y' | 'z';

interface BspQuad {
  id: string;
  axis: AxisName;
  c: number;
  normalSign: 1 | -1;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  strokeEdges: [boolean, boolean, boolean, boolean];
  fill: string;
  stroke: string;
  strokeWidth: number;
  cabinetId?: string;
  instanceId?: string;
  panelId?: string;
  materialId?: number;
  title: string;
  textureMeta?: QuadTextureMeta;
}

interface BspNode {
  axis: AxisName;
  c: number;
  coplanar: BspQuad[];
  neg: BspNode | null;
  pos: BspNode | null;
}

function isAdjustableShelfPanel(panel: CalculatedPanel): boolean {
  return panel.id.includes(':prestavitelna-police-');
}

function isFixedShelfPanel(panel: CalculatedPanel): boolean {
  return panel.id.includes(':pevna-police-');
}

function isFrontPanel(panel: CalculatedPanel): boolean {
  return panel.role === 'dvirka' || panel.role === 'celo-zasuvky';
}

function isDrawerBoxPanel(panel: CalculatedPanel): boolean {
  return panel.role === 'dno-zasuvky' || panel.role === 'zada-zasuvky';
}

function isSystem32Op(op: CalculatedPanel['cncOperations'][number]): boolean {
  return op.id.includes(':sys32-') || Boolean(op.note?.includes('Systém 32'));
}

function getPanelFill(panel: CalculatedPanel, isSelected: boolean): string {
  if (isSelected) return '#d1fae5';
  if (isFrontPanel(panel)) return '#fafaf9';
  if (isDrawerBoxPanel(panel)) return '#f1f5f9';
  if (isAdjustableShelfPanel(panel)) return '#e0f2fe';
  if (panel.role === 'pricka' || isFixedShelfPanel(panel)) return '#e2e8f0';
  switch (panel.role) {
    case 'zada':
      return '#fef3c7';
    case 'sokl':
      return '#e2e8f0';
    default:
      return '#f8fafc';
  }
}

function getPanelStroke(panel: CalculatedPanel, isSelected: boolean): string {
  if (isSelected) return '#047857';
  if (isFrontPanel(panel)) return '#1e293b';
  if (isDrawerBoxPanel(panel)) return '#475569';
  if (panel.role === 'zada') return '#92400e';
  if (isAdjustableShelfPanel(panel)) return '#0369a1';
  if (panel.role === 'pricka') return '#334155';
  return '#0f172a';
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = Number.parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function shadeHexColor(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgb(${clamp(r)}, ${clamp(g)}, ${clamp(b)})`;
}

function getBoxBaseColor(kind: RenderBoxItem['kind'], isSelected: boolean): string {
  if (isSelected) return '#6ee7b7';
  switch (kind) {
    case 'back':
      return '#fde68a';
    case 'plinth':
      return '#cbd5e1';
    case 'leg':
      return '#64748b';
    case 'divider':
      return '#e2e8f0';
    case 'fixed-shelf':
      return '#e5e7eb';
    case 'adj-shelf':
      return '#e0f2fe';
    case 'front':
      return '#fafaf9';
    case 'drawer-box':
      return '#e2e8f0';
    case 'drawer-rail':
      return '#cbd5e1';
    default:
      return '#f1f5f9';
  }
}

function getBoxStrokeColor(kind: RenderBoxItem['kind'], isSelected: boolean): string {
  if (isSelected) return '#065f46';
  switch (kind) {
    case 'back':
      return '#b45309';
    case 'leg':
      return '#334155';
    case 'adj-shelf':
      return '#0369a1';
    case 'divider':
      return '#334155';
    case 'front':
      return '#1e293b';
    case 'drawer-box':
    case 'drawer-rail':
      return '#475569';
    default:
      return '#475569';
  }
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-9) return { x: 1, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function buildMaterialsMap(catalog?: MaterialItem[]): Map<number, MaterialItem> {
  const list = catalog ?? getDefaultMaterialsCatalog();
  return new Map(list.map((m) => [m.id, m]));
}

function resolvePanelMaterialItem(
  panel: CalculatedPanel,
  calculation: CabinetCalculationResult,
  materialsById?: Map<number, MaterialItem>,
): MaterialItem {
  const fromCatalog = materialsById?.get(panel.materialId);
  if (fromCatalog) return fromCatalog;
  if (panel.materialId === calculation.frontMaterial.id) return calculation.frontMaterial;
  if (panel.materialId === calculation.backMaterial.id) return calculation.backMaterial;
  if (panel.materialId === calculation.drawerMaterial.id) return calculation.drawerMaterial;
  return calculation.carcassMaterial;
}

function buildQuadTextureMeta(
  item: RenderBoxItem,
  axis: AxisName,
): QuadTextureMeta | undefined {
  if (
    !item.textureEntry ||
    !item.panelWorldOrigin ||
    !item.panelWorldAxisX ||
    !item.panelWorldAxisY ||
    !item.panelWorldAxisZ ||
    item.panelLengthMm === undefined ||
    item.panelWidthMm === undefined
  ) {
    return undefined;
  }
  const isBroadFace = Math.abs(item.panelWorldAxisZ[axis]) > 0.85;
  return {
    isBroadFace,
    isSelected: item.isSelected,
    entry: item.textureEntry,
    panelWorldBox: item.box,
    panelWorldOrigin: item.panelWorldOrigin,
    panelWorldAxisX: item.panelWorldAxisX,
    panelWorldAxisY: item.panelWorldAxisY,
    panelLengthMm: item.panelLengthMm,
    panelWidthMm: item.panelWidthMm,
  };
}

function boxToBspQuads(item: RenderBoxItem): BspQuad[] {
  const { minX, maxX, minY, maxY, minZ, maxZ } = item.box;
  const baseColor = getBoxBaseColor(item.kind, item.isSelected);
  const stroke = getBoxStrokeColor(item.kind, item.isSelected);
  const strokeWidth = item.isSelected ? 1.5 : 0.9;
  const allEdges: [boolean, boolean, boolean, boolean] = [true, true, true, true];

  const metaX = buildQuadTextureMeta(item, 'x');
  const metaY = buildQuadTextureMeta(item, 'y');
  const metaZ = buildQuadTextureMeta(item, 'z');

  return [
    {
      id: `${item.id}:+x`,
      axis: 'x',
      c: maxX,
      normalSign: 1,
      u0: minY,
      u1: maxY,
      v0: minZ,
      v1: maxZ,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 0.87),
      stroke,
      strokeWidth,
      cabinetId: item.cabinetId,
      instanceId: item.instanceId,
      panelId: item.panelId,
      materialId: item.materialId,
      title: item.title,
      textureMeta: metaX,
    },
    {
      id: `${item.id}:-x`,
      axis: 'x',
      c: minX,
      normalSign: -1,
      u0: minY,
      u1: maxY,
      v0: minZ,
      v1: maxZ,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 0.83),
      stroke,
      strokeWidth,
      cabinetId: item.cabinetId,
      instanceId: item.instanceId,
      panelId: item.panelId,
      materialId: item.materialId,
      title: item.title,
      textureMeta: metaX,
    },
    {
      id: `${item.id}:+y`,
      axis: 'y',
      c: maxY,
      normalSign: 1,
      u0: minX,
      u1: maxX,
      v0: minZ,
      v1: maxZ,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 1.0),
      stroke,
      strokeWidth,
      cabinetId: item.cabinetId,
      instanceId: item.instanceId,
      panelId: item.panelId,
      materialId: item.materialId,
      title: item.title,
      textureMeta: metaY,
    },
    {
      id: `${item.id}:-y`,
      axis: 'y',
      c: minY,
      normalSign: -1,
      u0: minX,
      u1: maxX,
      v0: minZ,
      v1: maxZ,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 0.72),
      stroke,
      strokeWidth,
      cabinetId: item.cabinetId,
      instanceId: item.instanceId,
      panelId: item.panelId,
      materialId: item.materialId,
      title: item.title,
      textureMeta: metaY,
    },
    {
      id: `${item.id}:+z`,
      axis: 'z',
      c: maxZ,
      normalSign: 1,
      u0: minX,
      u1: maxX,
      v0: minY,
      v1: maxY,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 0.94),
      stroke,
      strokeWidth,
      cabinetId: item.cabinetId,
      instanceId: item.instanceId,
      panelId: item.panelId,
      materialId: item.materialId,
      title: item.title,
      textureMeta: metaZ,
    },
    {
      id: `${item.id}:-z`,
      axis: 'z',
      c: minZ,
      normalSign: -1,
      u0: minX,
      u1: maxX,
      v0: minY,
      v1: maxY,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 0.78),
      stroke,
      strokeWidth,
      cabinetId: item.cabinetId,
      instanceId: item.instanceId,
      panelId: item.panelId,
      materialId: item.materialId,
      title: item.title,
      textureMeta: metaZ,
    },
  ];
}

function getQuadAxisBounds(q: BspQuad, ax: AxisName): { min: number; max: number; usesU: boolean } {
  if (q.axis === ax) return { min: q.c, max: q.c, usesU: true };
  if (ax === 'x') return { min: q.u0, max: q.u1, usesU: true };
  if (ax === 'z') return { min: q.v0, max: q.v1, usesU: false };
  // ax === 'y'
  if (q.axis === 'x') return { min: q.u0, max: q.u1, usesU: true };
  return { min: q.v0, max: q.v1, usesU: false };
}

function countQuadSplits(splitter: BspQuad, quads: BspQuad[]): number {
  const eps = 1e-4;
  let count = 0;
  for (const q of quads) {
    const b = getQuadAxisBounds(q, splitter.axis);
    if (b.min < splitter.c - eps && b.max > splitter.c + eps) {
      count += 1;
    }
  }
  return count;
}

function buildBspTree(quads: BspQuad[], depth = 0): BspNode | null {
  if (quads.length === 0) return null;
  if (depth > 32) {
    return {
      axis: quads[0].axis,
      c: quads[0].c,
      coplanar: quads,
      neg: null,
      pos: null,
    };
  }

  let bestSplitter = quads[0];
  let bestSplits = Number.POSITIVE_INFINITY;
  for (const candidate of quads) {
    const splits = countQuadSplits(candidate, quads);
    if (splits < bestSplits) {
      bestSplits = splits;
      bestSplitter = candidate;
      if (splits === 0) break;
    }
  }

  const { axis, c } = bestSplitter;
  const eps = 1e-4;
  const coplanar: BspQuad[] = [];
  const neg: BspQuad[] = [];
  const pos: BspQuad[] = [];

  for (const q of quads) {
    if (q.axis === axis && Math.abs(q.c - c) <= eps) {
      coplanar.push(q);
      continue;
    }
    const b = getQuadAxisBounds(q, axis);
    if (b.max <= c + eps) {
      neg.push(q);
    } else if (b.min >= c - eps) {
      pos.push(q);
    } else if (b.usesU) {
      neg.push({
        ...q,
        id: `${q.id}:L`,
        u1: c,
        strokeEdges: [q.strokeEdges[0], q.strokeEdges[1], false, q.strokeEdges[3]],
      });
      pos.push({
        ...q,
        id: `${q.id}:R`,
        u0: c,
        strokeEdges: [false, q.strokeEdges[1], q.strokeEdges[2], q.strokeEdges[3]],
      });
    } else {
      neg.push({
        ...q,
        id: `${q.id}:B`,
        v1: c,
        strokeEdges: [q.strokeEdges[0], false, q.strokeEdges[2], q.strokeEdges[3]],
      });
      pos.push({
        ...q,
        id: `${q.id}:F`,
        v0: c,
        strokeEdges: [q.strokeEdges[0], q.strokeEdges[1], q.strokeEdges[2], false],
      });
    }
  }

  return {
    axis,
    c,
    coplanar,
    neg: buildBspTree(neg, depth + 1),
    pos: buildBspTree(pos, depth + 1),
  };
}

function collectBspBackToFront(node: BspNode | null, camPos: Vec3, out: BspQuad[]): void {
  if (!node) return;
  const camVal = camPos[node.axis];
  const eps = 1e-4;

  if (camVal > node.c + eps) {
    collectBspBackToFront(node.neg, camPos, out);
    for (const q of node.coplanar) {
      if (q.normalSign === 1) out.push(q);
    }
    collectBspBackToFront(node.pos, camPos, out);
  } else if (camVal < node.c - eps) {
    collectBspBackToFront(node.pos, camPos, out);
    for (const q of node.coplanar) {
      if (q.normalSign === -1) out.push(q);
    }
    collectBspBackToFront(node.neg, camPos, out);
  } else {
    collectBspBackToFront(node.neg, camPos, out);
    collectBspBackToFront(node.pos, camPos, out);
  }
}

function getBspQuadCorners(q: BspQuad): [Vec3, Vec3, Vec3, Vec3] {
  if (q.axis === 'x') {
    return [
      { x: q.c, y: q.u0, z: q.v0 },
      { x: q.c, y: q.u0, z: q.v1 },
      { x: q.c, y: q.u1, z: q.v1 },
      { x: q.c, y: q.u1, z: q.v0 },
    ];
  }
  if (q.axis === 'y') {
    return [
      { x: q.u0, y: q.c, z: q.v0 },
      { x: q.u0, y: q.c, z: q.v1 },
      { x: q.u1, y: q.c, z: q.v1 },
      { x: q.u1, y: q.c, z: q.v0 },
    ];
  }
  return [
    { x: q.u0, y: q.v0, z: q.c },
    { x: q.u0, y: q.v1, z: q.c },
    { x: q.u1, y: q.v1, z: q.c },
    { x: q.u1, y: q.v0, z: q.c },
  ];
}

function buildVisualBoxForPanel(
  panel: CalculatedPanel,
  calculation: CabinetCalculationResult,
): Box3D {
  const b = panel.bounds3D;
  if (panel.role !== 'zada' || calculation.cabinet.back.mode === 'naložená') {
    return b;
  }

  const tLeft = calculation.geometry.tLeft ?? calculation.carcassMaterial.thicknessMm;
  const tRight = calculation.geometry.tRight ?? calculation.carcassMaterial.thicknessMm;
  const tBottom = calculation.geometry.tBottom ?? calculation.carcassMaterial.thicknessMm;
  const tTop = calculation.geometry.tTop ?? calculation.carcassMaterial.thicknessMm;
  const W = calculation.geometry.outerWidthMm;
  const H = calculation.geometry.outerHeightMm;
  const hPlinth = calculation.geometry.plinthHeightMm;
  const yTopLimit = calculation.geometry.topHasBackGroove ? H - tTop : H;

  return {
    minX: Math.max(b.minX, tLeft),
    maxX: Math.min(b.maxX, W - tRight),
    minY: Math.max(b.minY, hPlinth + tBottom),
    maxY: Math.min(b.maxY, yTopLimit),
    minZ: b.minZ,
    maxZ: b.maxZ,
  };
}

function getOrientationLabel(yawDeg: number, pitchDeg: number): string {
  const normYaw = ((yawDeg % 360) + 360) % 360;
  if (pitchDeg > 55) return 'SHORA';
  if (pitchDeg < -55) return 'ZDOLA';
  if (normYaw >= 315 || normYaw < 45) return 'PŘEDNÍ';
  if (normYaw >= 45 && normYaw < 135) return 'PRAVÁ';
  if (normYaw >= 135 && normYaw < 225) return 'ZADNÍ';
  return 'LEVÁ';
}

interface OrbitCamera {
  cx: number;
  cy: number;
  cz: number;
  svgW: number;
  svgH: number;
  camDist: number;
  baseScale: number;
  camPos: Vec3;
  camDir: Vec3;
  rightAxis: Vec3;
  upAxis: Vec3;
  project: (pt: Vec3) => ProjectedPoint;
  getRayDir: (sx: number, sy: number) => Vec3;
}

function buildOrbitCamera(params: {
  cx: number;
  cy: number;
  cz: number;
  diag: number;
  maxSpan: number;
  yawDeg: number;
  pitchDeg: number;
  zoom: number;
  svgW: number;
  svgH: number;
}): OrbitCamera {
  const { cx, cy, cz, diag, maxSpan, yawDeg, pitchDeg, zoom, svgW, svgH } = params;
  const camDist = Math.max(400, maxSpan * 2.9);
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;

  const camDir: Vec3 = {
    x: Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: Math.cos(yaw) * Math.cos(pitch),
  };
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const rightAxis = norm3(cross3(worldUp, camDir));
  const upAxis = cross3(camDir, rightAxis);

  const camPos: Vec3 = {
    x: cx + camDir.x * camDist,
    y: cy + camDir.y * camDist,
    z: cz + camDir.z * camDist,
  };

  const baseScale =
    (Math.min(svgW * 0.78, svgH * 0.78) / Math.max(100, diag)) * 1.32 * zoom;

  const project = (pt: Vec3): ProjectedPoint => {
    const rel = { x: pt.x - cx, y: pt.y - cy, z: pt.z - cz };
    const vx = dot3(rel, rightAxis);
    const vy = dot3(rel, upAxis);
    const vz = dot3(rel, camDir);
    const persp = camDist / Math.max(camDist * 0.25, camDist - vz);
    return {
      sx: svgW / 2 + vx * baseScale * persp,
      sy: svgH / 2 - vy * baseScale * persp,
    };
  };

  const getRayDir = (sx: number, sy: number): Vec3 => {
    const u = (sx - svgW / 2) / (baseScale * camDist);
    const v = -(sy - svgH / 2) / (baseScale * camDist);
    return {
      x: rightAxis.x * u + upAxis.x * v - camDir.x,
      y: rightAxis.y * u + upAxis.y * v - camDir.y,
      z: rightAxis.z * u + upAxis.z * v - camDir.z,
    };
  };

  return {
    cx,
    cy,
    cz,
    svgW,
    svgH,
    camDist,
    baseScale,
    camPos,
    camDir,
    rightAxis,
    upAxis,
    project,
    getRayDir,
  };
}

function clientToSvgPoint(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  svgW: number,
  svgH: number,
): { sx: number; sy: number } {
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return { sx: svgW / 2, sy: svgH / 2 };
  }
  const scale = Math.min(rect.width / svgW, rect.height / svgH);
  const renderedW = svgW * scale;
  const renderedH = svgH * scale;
  const offsetX = rect.left + (rect.width - renderedW) / 2;
  const offsetY = rect.top + (rect.height - renderedH) / 2;
  return {
    sx: (clientX - offsetX) / scale,
    sy: (clientY - offsetY) / scale,
  };
}

function transformBoxByPlacement(
  box: Box3D,
  cabinetW: number,
  cabinetD: number,
  placement: CabinetPlacement,
): Box3D {
  const rot = normalizeCabinetRotation(placement.rotationDeg);
  let rMinX = box.minX;
  let rMaxX = box.maxX;
  let rMinZ = box.minZ;
  let rMaxZ = box.maxZ;

  if (rot === 90) {
    rMinX = box.minZ;
    rMaxX = box.maxZ;
    rMinZ = cabinetW - box.maxX;
    rMaxZ = cabinetW - box.minX;
  } else if (rot === 180) {
    rMinX = cabinetW - box.maxX;
    rMaxX = cabinetW - box.minX;
    rMinZ = cabinetD - box.maxZ;
    rMaxZ = cabinetD - box.minZ;
  } else if (rot === 270) {
    rMinX = cabinetD - box.maxZ;
    rMaxX = cabinetD - box.minZ;
    rMinZ = box.minX;
    rMaxZ = box.maxX;
  }

  return {
    minX: rMinX + placement.xMm,
    maxX: rMaxX + placement.xMm,
    minY: box.minY + placement.yMm,
    maxY: box.maxY + placement.yMm,
    minZ: rMinZ + placement.zMm,
    maxZ: rMaxZ + placement.zMm,
  };
}

function buildCabinetRenderBoxes(
  calculation: CabinetCalculationResult,
  options: {
    selectedPanelId?: string;
    isCabinetHighlighted?: boolean;
    placement?: CabinetPlacement;
    instanceId?: string;
    instanceLabel?: string;
    hideFronts?: boolean;
    materialsById?: Map<number, MaterialItem>;
  } = {},
): RenderBoxItem[] {
  const { cabinet, geometry, panels, frontVisuals } = calculation;
  const W = Math.max(100, geometry.outerWidthMm);
  const D = Math.max(100, geometry.outerDepthMm);
  const hPlinth = geometry.plinthHeightMm;
  const placement = options.placement ?? { xMm: 0, yMm: 0, zMm: 0, rotationDeg: 0 };
  const resolvedInstanceId = options.instanceId ?? cabinet.id;
  const resolvedLabel = options.instanceLabel ?? cabinet.name;

  const visiblePanels = options.hideFronts
    ? panels.filter((panel) => !isFrontPanel(panel))
    : panels;

  const rawBoxes: RenderBoxItem[] = visiblePanels.map((panel) => {
    const kind: RenderBoxItem['kind'] =
      panel.role === 'zada'
        ? 'back'
        : panel.role === 'sokl'
          ? 'plinth'
          : isFrontPanel(panel)
            ? 'front'
            : isDrawerBoxPanel(panel)
              ? 'drawer-box'
              : isAdjustableShelfPanel(panel)
                ? 'adj-shelf'
                : isFixedShelfPanel(panel)
                  ? 'fixed-shelf'
                  : panel.role === 'pricka'
                    ? 'divider'
                    : 'carcass';

    const panelMaterial = resolvePanelMaterialItem(panel, calculation, options.materialsById);
    const textureEntry = getMaterialTextureEntry(panelMaterial);

    return {
      id: `${resolvedInstanceId}:${panel.id}`,
      cabinetId: cabinet.id,
      instanceId: resolvedInstanceId,
      panelId: panel.id,
      materialId: panel.materialId,
      label: panel.name,
      title: `${resolvedLabel} · ${panel.name}: ${panel.lengthMm} × ${panel.widthMm} × ${panel.thicknessMm} mm (${panelMaterial.name})`,
      box: transformBoxByPlacement(buildVisualBoxForPanel(panel, calculation), W, D, placement),
      kind,
      isSelected:
        options.isCabinetHighlighted !== undefined
          ? options.isCabinetHighlighted && panel.role !== 'zada'
          : panel.id === options.selectedPanelId,
      textureEntry,
      panelWorldOrigin: transformPointByPlacement(panel.frame3D.origin, W, D, placement),
      panelWorldAxisX: transformDirByPlacement(panel.frame3D.axisX, placement),
      panelWorldAxisY: transformDirByPlacement(panel.frame3D.axisY, placement),
      panelWorldAxisZ: transformDirByPlacement(panel.frame3D.axisZ, placement),
      panelLengthMm: panel.lengthMm,
      panelWidthMm: panel.widthMm,
    };
  });

  // Render metal drawer sides / rails from frontVisuals
  for (const slide of frontVisuals.drawerSlides) {
    const railTitle = `${resolvedLabel} · Kovová bočnice / výsuv ${slide.slideCode} (NL ${slide.nominalLengthMm} mm, H ${slide.sideHeightMm} mm)`;
    rawBoxes.push(
      {
        id: `${resolvedInstanceId}:${slide.id}:L`,
        cabinetId: cabinet.id,
        instanceId: resolvedInstanceId,
        label: `Výsuv ${slide.slideCode} (L)`,
        title: railTitle,
        box: transformBoxByPlacement(slide.leftRailWorld, W, D, placement),
        kind: 'drawer-rail',
        isSelected: false,
      },
      {
        id: `${resolvedInstanceId}:${slide.id}:R`,
        cabinetId: cabinet.id,
        instanceId: resolvedInstanceId,
        label: `Výsuv ${slide.slideCode} (P)`,
        title: railTitle,
        box: transformBoxByPlacement(slide.rightRailWorld, W, D, placement),
        kind: 'drawer-rail',
        isSelected: false,
      },
    );
  }

  if (cabinet.baseMode === 'nozky' && hPlinth > 0) {
    const legHalf = 14;
    const soklPanel = panels.find((p) => p.role === 'sokl');
    const tSokl = soklPanel?.thicknessMm ?? calculation.carcassMaterial.thicknessMm;
    const xLeft = Math.min(70, W * 0.16);
    const xRight = Math.max(W - 70, W * 0.84);
    const zBack = Math.max(45, D * 0.12);
    const maxZBehindSokl = cabinet.plinth.includeFrontPlinthBoard
      ? D - cabinet.plinth.frontRecessMm - tSokl - legHalf - 4
      : D - 30;
    const zFront = Math.max(
      zBack + 30,
      Math.min(D - cabinet.plinth.frontRecessMm - 50, maxZBehindSokl),
    );

    for (const leg of [
      { id: 'leg-bl', x: xLeft, z: zBack },
      { id: 'leg-br', x: xRight, z: zBack },
      { id: 'leg-fl', x: xLeft, z: zFront },
      { id: 'leg-fr', x: xRight, z: zFront },
    ]) {
      rawBoxes.push({
        id: `${resolvedInstanceId}:${leg.id}`,
        cabinetId: cabinet.id,
        instanceId: resolvedInstanceId,
        label: 'Soklová noha',
        title: `${resolvedLabel} · Soklová noha (${cabinet.plinth.legHardwareCode}, ${hPlinth} mm)`,
        box: transformBoxByPlacement(
          {
            minX: leg.x - legHalf,
            maxX: leg.x + legHalf,
            minY: 0,
            maxY: hPlinth,
            minZ: leg.z - legHalf,
            maxZ: leg.z + legHalf,
          },
          W,
          D,
          placement,
        ),
        kind: 'leg',
        isSelected: false,
      });
    }
  }

  return rawBoxes;
}

interface VisibleConnectionMarker3D {
  id: string;
  instanceId: string;
  panelId: string;
  kind: 'excentr' | 'konfirmat' | 'sys32';
  center: Vec3;
  axis: AxisName;
  c: number;
  normalSign: 1 | -1;
  u: number;
  v: number;
  t1: Vec3;
  t2: Vec3;
  radiusMm: number;
  title: string;
}

interface ShelfPinMarker3D {
  id: string;
  instanceId: string;
  wallPanelId: string;
  code: string;
  center: Vec3;
  axis: AxisName;
  c: number;
  normalSign: 1 | -1;
  u: number;
  v: number;
  t1: Vec3;
  t2: Vec3;
  inwardNormal: Vec3;
  title: string;
}

function getShelfPinZPositions(
  minZ: number,
  maxZ: number,
  frontOffsetMm = 50,
  rearOffsetMm = 50,
): [number, number] {
  const safeRear = Math.min(maxZ - 12, Math.max(minZ + 12, minZ + rearOffsetMm));
  const safeFront = Math.max(minZ + 12, Math.min(maxZ - 12, maxZ - frontOffsetMm));
  return [safeRear, safeFront];
}

function buildCabinetShelfPinMarkers(
  calculation: CabinetCalculationResult,
  options: {
    instanceId?: string;
    placement?: CabinetPlacement;
  } = {},
): ShelfPinMarker3D[] {
  const { cabinet, geometry, panels, zones, hardwareProfile } = calculation;
  const W = Math.max(100, geometry.outerWidthMm);
  const D = Math.max(100, geometry.outerDepthMm);
  const placement = options.placement ?? { xMm: 0, yMm: 0, zMm: 0, rotationDeg: 0 };
  const resolvedInstanceId = options.instanceId ?? cabinet.id;
  const panelById = new Map(panels.map((p) => [p.id, p]));
  const ownerMap = collectInteriorPanelKeyMap(cabinet.interior);
  const markers: ShelfPinMarker3D[] = [];

  for (const zone of zones) {
    const leftWall = zone.leftWallPanelId ? panelById.get(zone.leftWallPanelId) : undefined;
    const rightWall = zone.rightWallPanelId ? panelById.get(zone.rightWallPanelId) : undefined;
    for (const shelfPanelId of zone.shelfPanelIds) {
      const shelfPanel = panelById.get(shelfPanelId);
      if (!shelfPanel || !isAdjustableShelfPanel(shelfPanel)) continue;
      const key = shelfPanel.id.slice(cabinet.id.length + 1);
      const owner = ownerMap.get(key);
      const pinCode =
        owner?.kind === 'shelf' && owner.shelf.shelfPinCode
          ? owner.shelf.shelfPinCode
          : hardwareProfile.shelfPinCode;
      const [zRear, zFront] = getShelfPinZPositions(
        shelfPanel.bounds3D.minZ,
        shelfPanel.bounds3D.maxZ,
        50,
        50,
      );
      const yPin = shelfPanel.bounds3D.minY - 2.5;

      const sides: Array<{
        panel: CalculatedPanel | undefined;
        xLocal: number;
        normalLocal: Vec3;
        sideTag: string;
      }> = [
        { panel: leftWall, xLocal: zone.bounds3D.minX, normalLocal: { x: 1, y: 0, z: 0 }, sideTag: 'L' },
        { panel: rightWall, xLocal: zone.bounds3D.maxX, normalLocal: { x: -1, y: 0, z: 0 }, sideTag: 'R' },
      ];

      for (const side of sides) {
        if (!side.panel) continue;
        const worldNormal = transformDirByPlacement(side.normalLocal, placement);
        let axis: AxisName = 'x';
        if (Math.abs(worldNormal.y) > 0.9) axis = 'y';
        else if (Math.abs(worldNormal.z) > 0.9) axis = 'z';
        const normalSign: 1 | -1 = worldNormal[axis] >= 0 ? 1 : -1;
        const t1: Vec3 = axis === 'x' ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
        const t2: Vec3 = axis === 'z' ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };

        for (const [zIdx, zPin] of [zRear, zFront].entries()) {
          const worldCenter = transformPointByPlacement(
            { x: side.xLocal, y: yPin, z: zPin },
            W,
            D,
            placement,
          );
          const c = worldCenter[axis];
          const u = axis === 'x' ? worldCenter.y : worldCenter.x;
          const v = axis === 'z' ? worldCenter.y : worldCenter.z;
          markers.push({
            id: `${resolvedInstanceId}:pin:${shelfPanel.id}:${side.sideTag}:${zIdx}`,
            instanceId: resolvedInstanceId,
            wallPanelId: side.panel.id,
            code: pinCode,
            center: worldCenter,
            axis,
            c,
            normalSign,
            u,
            v,
            t1,
            t2,
            inwardNormal: worldNormal,
            title: `Podpěrka police ${pinCode}${pinCode === 'M0100203' ? ' (se zajištěním)' : ''} (${shelfPanel.name})`,
          });
        }
      }
    }
  }

  return markers;
}

function transformPointByPlacement(
  pt: Vec3,
  cabinetW: number,
  cabinetD: number,
  placement: CabinetPlacement,
): Vec3 {
  const rot = normalizeCabinetRotation(placement.rotationDeg);
  let rx = pt.x;
  let rz = pt.z;
  if (rot === 90) {
    rx = pt.z;
    rz = cabinetW - pt.x;
  } else if (rot === 180) {
    rx = cabinetW - pt.x;
    rz = cabinetD - pt.z;
  } else if (rot === 270) {
    rx = cabinetD - pt.z;
    rz = pt.x;
  }
  return {
    x: rx + placement.xMm,
    y: pt.y + placement.yMm,
    z: rz + placement.zMm,
  };
}

function transformDirByPlacement(v: Vec3, placement: CabinetPlacement): Vec3 {
  const rot = normalizeCabinetRotation(placement.rotationDeg);
  if (rot === 90) return { x: v.z, y: v.y, z: -v.x };
  if (rot === 180) return { x: -v.x, y: v.y, z: -v.z };
  if (rot === 270) return { x: -v.z, y: v.y, z: v.x };
  return v;
}

function buildCabinetConnectionMarkers(
  calculation: CabinetCalculationResult,
  options: {
    instanceId?: string;
    placement?: CabinetPlacement;
  } = {},
): VisibleConnectionMarker3D[] {
  const { cabinet, geometry, panels } = calculation;
  const W = Math.max(100, geometry.outerWidthMm);
  const D = Math.max(100, geometry.outerDepthMm);
  const placement = options.placement ?? { xMm: 0, yMm: 0, zMm: 0, rotationDeg: 0 };
  const resolvedInstanceId = options.instanceId ?? cabinet.id;

  const isCoveredByOtherPanel = (pt: Vec3, selfPanelId: string): boolean => {
    for (const other of panels) {
      if (other.id === selfPanelId || other.role === 'zada') continue;
      const b = other.bounds3D;
      if (
        pt.x >= b.minX - 0.5 &&
        pt.x <= b.maxX + 0.5 &&
        pt.y >= b.minY - 0.5 &&
        pt.y <= b.maxY + 0.5 &&
        pt.z >= b.minZ - 0.5 &&
        pt.z <= b.maxZ + 0.5
      ) {
        return true;
      }
    }
    return false;
  };

  const markers: VisibleConnectionMarker3D[] = [];

  for (const panel of panels) {
    if (panel.role === 'zada') continue;
    const az = panel.cncFrame3D.axisZ;

    for (const op of panel.cncOperations) {
      if (op.id.includes(':handle-') || op.id.includes(':hinge-cup-')) continue;
      const sys32 = isSystem32Op(op);
      if (
        !sys32 &&
        op.Typ !== 'Průchozí' &&
        !(op.Typ === 'Neprůchozí' && (op.Ø ?? 0) >= 12)
      ) {
        continue;
      }

      const horni = faceCoordsToHorni(op.Plocha, op.X, op.Y, panel.cncWidthMm);
      const surfaces: Array<{
        faceName: 'Horní' | 'Spodní';
        zLocal: number;
        normalLocal: Vec3;
      }> =
        op.Typ === 'Průchozí'
          ? [
              { faceName: 'Horní', zLocal: panel.thicknessMm, normalLocal: az },
              {
                faceName: 'Spodní',
                zLocal: 0,
                normalLocal: { x: -az.x, y: -az.y, z: -az.z },
              },
            ]
          : [
              {
                faceName: op.Plocha,
                zLocal: op.Plocha === 'Horní' ? panel.thicknessMm : 0,
                normalLocal:
                  op.Plocha === 'Horní'
                    ? az
                    : { x: -az.x, y: -az.y, z: -az.z },
              },
            ];

      for (const surf of surfaces) {
        const localCenter = localToWorld(
          panel.cncFrame3D,
          horni.xHorni,
          horni.yHorni,
          surf.zLocal,
        );
        if (isCoveredByOtherPanel(localCenter, panel.id)) continue;

        const worldCenter = transformPointByPlacement(localCenter, W, D, placement);
        const worldNormal = transformDirByPlacement(surf.normalLocal, placement);

        let axis: AxisName = 'z';
        if (Math.abs(worldNormal.x) > 0.9) axis = 'x';
        else if (Math.abs(worldNormal.y) > 0.9) axis = 'y';

        const normalSign: 1 | -1 = worldNormal[axis] >= 0 ? 1 : -1;
        const c = worldCenter[axis];
        const u = axis === 'x' ? worldCenter.y : worldCenter.x;
        const v = axis === 'z' ? worldCenter.y : worldCenter.z;
        const t1: Vec3 =
          axis === 'x' ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
        const t2: Vec3 =
          axis === 'z' ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };

        const kind: VisibleConnectionMarker3D['kind'] = sys32
          ? 'sys32'
          : op.Typ === 'Průchozí'
            ? 'konfirmat'
            : 'excentr';
        const dia = op.Ø ?? (kind === 'excentr' ? 15 : kind === 'sys32' ? 5 : 7);
        const radiusMm =
          kind === 'konfirmat'
            ? Math.max(4.5, dia / 2)
            : kind === 'sys32'
              ? Math.max(2.5, dia / 2)
              : dia / 2;

        markers.push({
          id: `${resolvedInstanceId}:${op.id}:${surf.faceName}`,
          instanceId: resolvedInstanceId,
          panelId: panel.id,
          kind,
          center: worldCenter,
          axis,
          c,
          normalSign,
          u,
          v,
          t1,
          t2,
          radiusMm,
          title:
            kind === 'sys32'
              ? `Systém 32 otvor Ø ${dia} mm (${panel.name} · ${surf.faceName}${op.Typ === 'Průchozí' ? ' · průchozí' : ` · hl. ${op['d / hl'] ?? 10} mm`})`
              : kind === 'excentr'
                ? `Matice excentru Ø ${dia} mm (${panel.name} · ${surf.faceName})`
                : `Konfirmát Ø ${dia} mm (${panel.name} · průchozí vrut)`,
        });
      }
    }
  }

  return markers;
}

function renderVisibleConnectionsForQuad(
  q: BspQuad,
  markers: ReadonlyArray<VisibleConnectionMarker3D>,
  project: (pt: Vec3) => ProjectedPoint,
  drawnIds: Set<string>,
) {
  if (!q.panelId) return null;
  const matched = markers.filter(
    (m) =>
      !drawnIds.has(m.id) &&
      m.panelId === q.panelId &&
      (q.instanceId === undefined || m.instanceId === q.instanceId) &&
      m.axis === q.axis &&
      m.normalSign === q.normalSign &&
      Math.abs(m.c - q.c) < 0.6 &&
      m.u >= q.u0 - 0.6 &&
      m.u <= q.u1 + 0.6 &&
      m.v >= q.v0 - 0.6 &&
      m.v <= q.v1 + 0.6,
  );
  if (matched.length === 0) return null;

  const steps = 10;
  return matched.map((m) => {
    drawnIds.add(m.id);
    const circlePts: ProjectedPoint[] = [];
    for (let i = 0; i < steps; i += 1) {
      const ang = (i / steps) * Math.PI * 2;
      const ca = Math.cos(ang) * m.radiusMm;
      const sa = Math.sin(ang) * m.radiusMm;
      circlePts.push(
        project({
          x: m.center.x + m.t1.x * ca + m.t2.x * sa,
          y: m.center.y + m.t1.y * ca + m.t2.y * sa,
          z: m.center.z + m.t1.z * ca + m.t2.z * sa,
        }),
      );
    }
    const ptsStr = circlePts.map((p) => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ');

    if (m.kind === 'excentr') {
      const slotR = m.radiusMm * 0.58;
      const x1 = project({
        x: m.center.x - m.t1.x * slotR,
        y: m.center.y - m.t1.y * slotR,
        z: m.center.z - m.t1.z * slotR,
      });
      const x2 = project({
        x: m.center.x + m.t1.x * slotR,
        y: m.center.y + m.t1.y * slotR,
        z: m.center.z + m.t1.z * slotR,
      });
      const y1 = project({
        x: m.center.x - m.t2.x * slotR,
        y: m.center.y - m.t2.y * slotR,
        z: m.center.z - m.t2.z * slotR,
      });
      const y2 = project({
        x: m.center.x + m.t2.x * slotR,
        y: m.center.y + m.t2.y * slotR,
        z: m.center.z + m.t2.z * slotR,
      });
      return (
        <g key={m.id} data-connection-kind="excentr">
          <title>{m.title}</title>
          <polygon
            points={ptsStr}
            fill="#fef3c7"
            fillOpacity={0.92}
            stroke="#b45309"
            strokeWidth="1.1"
          />
          <line
            x1={x1.sx}
            y1={x1.sy}
            x2={x2.sx}
            y2={x2.sy}
            stroke="#92400e"
            strokeWidth="0.9"
          />
          <line
            x1={y1.sx}
            y1={y1.sy}
            x2={y2.sx}
            y2={y2.sy}
            stroke="#92400e"
            strokeWidth="0.9"
          />
        </g>
      );
    }

    if (m.kind === 'sys32') {
      return (
        <g key={m.id} data-connection-kind="sys32">
          <title>{m.title}</title>
          <polygon
            points={ptsStr}
            fill="#475569"
            fillOpacity={0.78}
            stroke="#0f172a"
            strokeWidth="0.6"
          />
        </g>
      );
    }

    const innerPts: ProjectedPoint[] = [];
    for (let i = 0; i < 6; i += 1) {
      const ang = (i / 6) * Math.PI * 2;
      const ca = Math.cos(ang) * m.radiusMm * 0.45;
      const sa = Math.sin(ang) * m.radiusMm * 0.45;
      innerPts.push(
        project({
          x: m.center.x + m.t1.x * ca + m.t2.x * sa,
          y: m.center.y + m.t1.y * ca + m.t2.y * sa,
          z: m.center.z + m.t1.z * ca + m.t2.z * sa,
        }),
      );
    }
    const innerStr = innerPts.map((p) => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ');

    return (
      <g key={m.id} data-connection-kind="konfirmat">
        <title>{m.title}</title>
        <polygon
          points={ptsStr}
          fill="#e2e8f0"
          fillOpacity={0.95}
          stroke="#334155"
          strokeWidth="0.9"
        />
        <polygon points={innerStr} fill="#475569" />
      </g>
    );
  });
}

function renderShelfPinsForQuad(
  q: BspQuad,
  pins: ReadonlyArray<ShelfPinMarker3D>,
  project: (pt: Vec3) => ProjectedPoint,
  drawnIds: Set<string>,
) {
  if (!q.panelId) return null;
  const matched = pins.filter(
    (p) =>
      !drawnIds.has(p.id) &&
      p.wallPanelId === q.panelId &&
      (q.instanceId === undefined || p.instanceId === q.instanceId) &&
      p.axis === q.axis &&
      p.normalSign === q.normalSign &&
      Math.abs(p.c - q.c) < 1.2 &&
      p.u >= q.u0 - 4 &&
      p.u <= q.u1 + 4 &&
      p.v >= q.v0 - 4 &&
      p.v <= q.v1 + 4,
  );
  if (matched.length === 0) return null;

  return matched.map((pin) => {
    drawnIds.add(pin.id);
    const tip = project({
      x: pin.center.x + pin.inwardNormal.x * 7,
      y: pin.center.y + pin.inwardNormal.y * 7,
      z: pin.center.z + pin.inwardNormal.z * 7,
    });
    const base = project(pin.center);
    const isLocking = pin.code === 'M0100203';
    return (
      <g key={pin.id} data-hardware-kind="shelf-pin" data-pin-code={pin.code}>
        <title>{pin.title}</title>
        <line
          x1={base.sx.toFixed(1)}
          y1={base.sy.toFixed(1)}
          x2={tip.sx.toFixed(1)}
          y2={tip.sy.toFixed(1)}
          stroke={isLocking ? '#1d4ed8' : '#475569'}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <circle
          cx={tip.sx.toFixed(1)}
          cy={tip.sy.toFixed(1)}
          r={isLocking ? 2.4 : 2.1}
          fill={isLocking ? '#93c5fd' : '#e2e8f0'}
          stroke={isLocking ? '#1d4ed8' : '#334155'}
          strokeWidth="0.9"
        />
      </g>
    );
  });
}

type FrontMarker3D =
  | {
      kind: 'handle';
      id: string;
      instanceId: string;
      panelId: string;
      handleCode: string;
      axis: AxisName;
      c: number;
      normalSign: 1 | -1;
      u: number;
      v: number;
      normalWorld: Vec3;
      centerWorld: Vec3;
      holePointsWorld: Vec3[];
      title: string;
    }
  | {
      kind: 'hinge-cup';
      id: string;
      instanceId: string;
      panelId: string;
      hingeCode: string;
      axis: AxisName;
      c: number;
      normalSign: 1 | -1;
      u: number;
      v: number;
      t1: Vec3;
      t2: Vec3;
      centerWorld: Vec3;
      radiusMm: number;
      title: string;
    }
  | {
      kind: 'hinge-plate';
      id: string;
      instanceId: string;
      panelId: string;
      plateCode: string;
      axis: AxisName;
      c: number;
      normalSign: 1 | -1;
      u: number;
      v: number;
      tY: Vec3;
      tZ: Vec3;
      centerWorld: Vec3;
      title: string;
    };

function resolveWorldQuadCoords(worldNormal: Vec3, worldPt: Vec3): {
  axis: AxisName;
  normalSign: 1 | -1;
  c: number;
  u: number;
  v: number;
  t1: Vec3;
  t2: Vec3;
} {
  let axis: AxisName = 'z';
  if (Math.abs(worldNormal.x) > 0.9) axis = 'x';
  else if (Math.abs(worldNormal.y) > 0.9) axis = 'y';
  const normalSign: 1 | -1 = worldNormal[axis] >= 0 ? 1 : -1;
  const c = worldPt[axis];
  const u = axis === 'x' ? worldPt.y : worldPt.x;
  const v = axis === 'z' ? worldPt.y : worldPt.z;
  const t1: Vec3 = axis === 'x' ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const t2: Vec3 = axis === 'z' ? { x: 0, y: 1, z: 0 } : { x: 0, y: 0, z: 1 };
  return { axis, normalSign, c, u, v, t1, t2 };
}

function buildCabinetFrontHardwareMarkers(
  calculation: CabinetCalculationResult,
  options: {
    instanceId?: string;
    placement?: CabinetPlacement;
    hideFronts?: boolean;
  } = {},
): FrontMarker3D[] {
  const { cabinet, geometry, frontVisuals } = calculation;
  const W = Math.max(100, geometry.outerWidthMm);
  const D = Math.max(100, geometry.outerDepthMm);
  const placement = options.placement ?? { xMm: 0, yMm: 0, zMm: 0, rotationDeg: 0 };
  const resolvedInstanceId = options.instanceId ?? cabinet.id;
  const markers: FrontMarker3D[] = [];

  if (!options.hideFronts) {
    for (const handle of frontVisuals.handles) {
      const worldCenter = transformPointByPlacement(handle.centerWorld, W, D, placement);
      const worldNormal = transformDirByPlacement({ x: 0, y: 0, z: 1 }, placement);
      const coords = resolveWorldQuadCoords(worldNormal, worldCenter);
      markers.push({
        kind: 'handle',
        id: `${resolvedInstanceId}:${handle.id}`,
        instanceId: resolvedInstanceId,
        panelId: handle.panelId,
        handleCode: handle.handleCode,
        axis: coords.axis,
        c: coords.c,
        normalSign: coords.normalSign,
        u: coords.u,
        v: coords.v,
        normalWorld: worldNormal,
        centerWorld: worldCenter,
        holePointsWorld: handle.holePointsWorld.map((pt) =>
          transformPointByPlacement(pt, W, D, placement),
        ),
        title: `${handle.handleName} (${handle.handleCode})`,
      });
    }

    for (const hinge of frontVisuals.hinges) {
      const worldCup = transformPointByPlacement(hinge.cupCenterWorld, W, D, placement);
      const cupNormal = transformDirByPlacement({ x: 0, y: 0, z: -1 }, placement);
      const cupCoords = resolveWorldQuadCoords(cupNormal, worldCup);
      markers.push({
        kind: 'hinge-cup',
        id: `${resolvedInstanceId}:${hinge.id}:cup`,
        instanceId: resolvedInstanceId,
        panelId: hinge.doorPanelId,
        hingeCode: hinge.hingeCode,
        axis: cupCoords.axis,
        c: cupCoords.c,
        normalSign: cupCoords.normalSign,
        u: cupCoords.u,
        v: cupCoords.v,
        t1: cupCoords.t1,
        t2: cupCoords.t2,
        centerWorld: worldCup,
        radiusMm: hinge.cupDiameterMm / 2,
        title: `Miska pantu Ø ${hinge.cupDiameterMm} mm (${hinge.hingeCode})`,
      });
    }
  }

  for (const hinge of frontVisuals.hinges) {
    if (!hinge.wallPanelId) continue;
    const worldPlate = transformPointByPlacement(hinge.plateCenterWorld, W, D, placement);
    const wallNormalLocal: Vec3 =
      hinge.side === 'left' ? { x: 1, y: 0, z: 0 } : { x: -1, y: 0, z: 0 };
    const plateNormal = transformDirByPlacement(wallNormalLocal, placement);
    const plateCoords = resolveWorldQuadCoords(plateNormal, worldPlate);
    const tY: Vec3 = { x: 0, y: 1, z: 0 };
    const tZ = transformDirByPlacement({ x: 0, y: 0, z: 1 }, placement);
    markers.push({
      kind: 'hinge-plate',
      id: `${resolvedInstanceId}:${hinge.id}:plate`,
      instanceId: resolvedInstanceId,
      panelId: hinge.wallPanelId,
      plateCode: hinge.mountingPlateCode ?? hinge.hingeCode,
      axis: plateCoords.axis,
      c: plateCoords.c,
      normalSign: plateCoords.normalSign,
      u: plateCoords.u,
      v: plateCoords.v,
      tY,
      tZ,
      centerWorld: worldPlate,
      title: `Podložka pantu (${hinge.mountingPlateCode ?? hinge.hingeCode})`,
    });
  }

  return markers;
}

function renderFrontHardwareForQuad(
  q: BspQuad,
  markers: ReadonlyArray<FrontMarker3D>,
  project: (pt: Vec3) => ProjectedPoint,
  drawnIds: Set<string>,
) {
  if (!q.panelId) return null;
  const matched = markers.filter(
    (m) =>
      !drawnIds.has(m.id) &&
      m.panelId === q.panelId &&
      (q.instanceId === undefined || m.instanceId === q.instanceId) &&
      m.axis === q.axis &&
      m.normalSign === q.normalSign &&
      Math.abs(m.c - q.c) < 1.2 &&
      m.u >= q.u0 - 4 &&
      m.u <= q.u1 + 4 &&
      m.v >= q.v0 - 4 &&
      m.v <= q.v1 + 4,
  );
  if (matched.length === 0) return null;

  return matched.map((m) => {
    drawnIds.add(m.id);
    if (m.kind === 'handle') {
      const n = m.normalWorld;
      const standoffMm = 18;
      if (m.holePointsWorld.length >= 2) {
        const b1 = project(m.holePointsWorld[0]);
        const b2 = project(m.holePointsWorld[1]);
        const t1 = project({
          x: m.holePointsWorld[0].x + n.x * standoffMm,
          y: m.holePointsWorld[0].y + n.y * standoffMm,
          z: m.holePointsWorld[0].z + n.z * standoffMm,
        });
        const t2 = project({
          x: m.holePointsWorld[1].x + n.x * standoffMm,
          y: m.holePointsWorld[1].y + n.y * standoffMm,
          z: m.holePointsWorld[1].z + n.z * standoffMm,
        });
        return (
          <g key={m.id} data-hardware-kind="handle" data-handle-code={m.handleCode}>
            <title>{m.title}</title>
            <line
              x1={b1.sx.toFixed(1)}
              y1={b1.sy.toFixed(1)}
              x2={t1.sx.toFixed(1)}
              y2={t1.sy.toFixed(1)}
              stroke="#475569"
              strokeWidth="2.2"
            />
            <line
              x1={b2.sx.toFixed(1)}
              y1={b2.sy.toFixed(1)}
              x2={t2.sx.toFixed(1)}
              y2={t2.sy.toFixed(1)}
              stroke="#475569"
              strokeWidth="2.2"
            />
            <line
              x1={t1.sx.toFixed(1)}
              y1={t1.sy.toFixed(1)}
              x2={t2.sx.toFixed(1)}
              y2={t2.sy.toFixed(1)}
              stroke="#1e293b"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <line
              x1={t1.sx.toFixed(1)}
              y1={t1.sy.toFixed(1)}
              x2={t2.sx.toFixed(1)}
              y2={t2.sy.toFixed(1)}
              stroke="#cbd5e1"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </g>
        );
      }

      const b = project(m.centerWorld);
      const tip = project({
        x: m.centerWorld.x + n.x * 16,
        y: m.centerWorld.y + n.y * 16,
        z: m.centerWorld.z + n.z * 16,
      });
      return (
        <g key={m.id} data-hardware-kind="handle" data-handle-code={m.handleCode}>
          <title>{m.title}</title>
          <line
            x1={b.sx.toFixed(1)}
            y1={b.sy.toFixed(1)}
            x2={tip.sx.toFixed(1)}
            y2={tip.sy.toFixed(1)}
            stroke="#475569"
            strokeWidth="2.4"
          />
          <circle
            cx={tip.sx.toFixed(1)}
            cy={tip.sy.toFixed(1)}
            r={4.2}
            fill="#64748b"
            stroke="#1e293b"
            strokeWidth="1.1"
          />
        </g>
      );
    }

    if (m.kind === 'hinge-cup') {
      const steps = 12;
      const pts: ProjectedPoint[] = [];
      for (let i = 0; i < steps; i += 1) {
        const ang = (i / steps) * Math.PI * 2;
        const ca = Math.cos(ang) * m.radiusMm;
        const sa = Math.sin(ang) * m.radiusMm;
        pts.push(
          project({
            x: m.centerWorld.x + m.t1.x * ca + m.t2.x * sa,
            y: m.centerWorld.y + m.t1.y * ca + m.t2.y * sa,
            z: m.centerWorld.z + m.t1.z * ca + m.t2.z * sa,
          }),
        );
      }
      return (
        <g key={m.id} data-hardware-kind="hinge-cup" data-hinge-code={m.hingeCode}>
          <title>{m.title}</title>
          <polygon
            points={pts.map((p) => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ')}
            fill="#cbd5e1"
            fillOpacity={0.9}
            stroke="#334155"
            strokeWidth="1.1"
          />
        </g>
      );
    }

    // hinge-plate
    const hy = 20;
    const hz = 10;
    const corners = [
      project({
        x: m.centerWorld.x - m.tY.x * hy - m.tZ.x * hz,
        y: m.centerWorld.y - m.tY.y * hy - m.tZ.y * hz,
        z: m.centerWorld.z - m.tY.z * hy - m.tZ.z * hz,
      }),
      project({
        x: m.centerWorld.x + m.tY.x * hy - m.tZ.x * hz,
        y: m.centerWorld.y + m.tY.y * hy - m.tZ.y * hz,
        z: m.centerWorld.z + m.tY.z * hy - m.tZ.z * hz,
      }),
      project({
        x: m.centerWorld.x + m.tY.x * hy + m.tZ.x * hz,
        y: m.centerWorld.y + m.tY.y * hy + m.tZ.y * hz,
        z: m.centerWorld.z + m.tY.z * hy + m.tZ.z * hz,
      }),
      project({
        x: m.centerWorld.x - m.tY.x * hy + m.tZ.x * hz,
        y: m.centerWorld.y - m.tY.y * hy + m.tZ.y * hz,
        z: m.centerWorld.z - m.tY.z * hy + m.tZ.z * hz,
      }),
    ];
    return (
      <g key={m.id} data-hardware-kind="hinge-plate" data-plate-code={m.plateCode}>
        <title>{m.title}</title>
        <polygon
          points={corners.map((p) => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ')}
          fill="#94a3b8"
          fillOpacity={0.9}
          stroke="#334155"
          strokeWidth="0.9"
        />
      </g>
    );
  });
}

function TextureSvgDefs({ prefixId }: { prefixId: string }) {
  return (
    <defs>
      <linearGradient id={`${prefixId}-gloss`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.06" />
        <stop offset="34%" stopColor="#ffffff" stopOpacity="0.04" />
        <stop offset="47%" stopColor="#ffffff" stopOpacity="0.54" />
        <stop offset="56%" stopColor="#ffffff" stopOpacity="0.12" />
        <stop offset="100%" stopColor="#ffffff" stopOpacity="0.04" />
      </linearGradient>
      <linearGradient id={`${prefixId}-matte`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.12" />
        <stop offset="55%" stopColor="#94a3b8" stopOpacity="0.02" />
        <stop offset="100%" stopColor="#0f172a" stopOpacity="0.12" />
      </linearGradient>
      <pattern id={`${prefixId}-pores`} width="14" height="6" patternUnits="userSpaceOnUse">
        <line x1="0" y1="2" x2="10" y2="2" stroke="#0f172a" strokeOpacity="0.13" strokeWidth="0.7" />
        <line x1="5" y1="5" x2="14" y2="5" stroke="#ffffff" strokeOpacity="0.1" strokeWidth="0.6" />
      </pattern>
      <pattern id={`${prefixId}-pearl`} width="8" height="8" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="0.8" fill="#ffffff" fillOpacity="0.22" />
        <circle cx="6" cy="5.5" r="0.7" fill="#1e293b" fillOpacity="0.12" />
      </pattern>
      <pattern id={`${prefixId}-proc-stone`} width="20" height="20" patternUnits="userSpaceOnUse">
        <circle cx="5" cy="5" r="1.4" fill="#1e293b" fillOpacity="0.14" />
        <circle cx="14" cy="11" r="2" fill="#475569" fillOpacity="0.1" />
        <circle cx="9" cy="17" r="1" fill="#ffffff" fillOpacity="0.16" />
      </pattern>
      <pattern id={`${prefixId}-proc-raw`} width="18" height="18" patternUnits="userSpaceOnUse">
        <line x1="2" y1="4" x2="9" y2="6" stroke="#6b4f2b" strokeOpacity="0.22" strokeWidth="0.8" />
        <line x1="10" y1="12" x2="16" y2="10" stroke="#6b4f2b" strokeOpacity="0.18" strokeWidth="0.8" />
      </pattern>
    </defs>
  );
}

function sanitizeSvgId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function formatSvgPoints(pts: readonly { x: number; y: number }[]): string {
  return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function renderBspQuadVisuals(params: {
  q: BspQuad;
  pts: ProjectedPoint[];
  showTextures: boolean;
  defsPrefix: string;
  failedTextures: ReadonlySet<string>;
  onTextureError: (path: string) => void;
}) {
  const { q, pts, showTextures, defsPrefix, failedTextures, onTextureError } = params;
  const ptsStr = pts.map((p) => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ');
  const allEdgesStroked =
    q.strokeEdges[0] && q.strokeEdges[1] && q.strokeEdges[2] && q.strokeEdges[3];
  const meta = q.textureMeta;

  if (!showTextures || !meta) {
    return (
      <>
        <polygon
          points={ptsStr}
          fill={q.fill}
          stroke={allEdgesStroked ? q.stroke : 'none'}
          strokeWidth={allEdgesStroked ? q.strokeWidth : 0}
          strokeLinejoin="round"
        />
        {!allEdgesStroked &&
          ([0, 1, 2, 3] as const).map((edgeIdx) => {
            if (!q.strokeEdges[edgeIdx]) return null;
            const a = pts[edgeIdx];
            const b = pts[(edgeIdx + 1) % 4];
            return (
              <line
                key={edgeIdx}
                x1={a.sx.toFixed(1)}
                y1={a.sy.toFixed(1)}
                x2={b.sx.toFixed(1)}
                y2={b.sy.toFixed(1)}
                stroke={q.stroke}
                strokeWidth={q.strokeWidth}
                strokeLinecap="round"
              />
            );
          })}
      </>
    );
  }

  const shade = getDirectionalFaceShade(q.axis, q.normalSign);
  const shadedBase = shadeHexColor(meta.entry.dominantColorHex, shade.factor);
  const clipBase = `${defsPrefix}-${sanitizeSvgId(q.id)}`;
  const texPath = meta.entry.texturePath;
  const canRenderImage = Boolean(texPath && !failedTextures.has(texPath));

  const corners3D = getBspQuadCorners(q);
  const projection = meta.isBroadFace
    ? computeQuadTextureProjection({
        corners3D,
        projected2D: [
          { x: pts[0].sx, y: pts[0].sy },
          { x: pts[1].sx, y: pts[1].sy },
          { x: pts[2].sx, y: pts[2].sy },
          { x: pts[3].sx, y: pts[3].sy },
        ],
        panelWorldBox: meta.panelWorldBox,
        panelOriginWorld: meta.panelWorldOrigin,
        grainAxisWorld: meta.panelWorldAxisX,
        crossAxisWorld: meta.panelWorldAxisY,
        panelLengthMm: meta.panelLengthMm,
        panelWidthMm: meta.panelWidthMm,
        textureGrainAxis: meta.entry.grainAxis,
      })
    : null;

  const edgeStroke = meta.isSelected ? '#065f46' : '#334155';
  const edgeWidth = meta.isSelected ? 1.6 : 0.75;
  const edgeOpacity = meta.isSelected ? 1 : 0.65;

  const finishOverlayFill =
    meta.entry.finishCategory === 'high-gloss' || meta.entry.finishCategory === 'gloss'
      ? `url(#${defsPrefix}-gloss)`
      : meta.entry.finishCategory === 'wood-pore' || meta.entry.finishCategory === 'deep-pore'
        ? `url(#${defsPrefix}-pores)`
        : meta.entry.finishCategory === 'pearl' || meta.entry.finishCategory === 'stone'
          ? `url(#${defsPrefix}-pearl)`
          : meta.entry.finishCategory === 'matte' || meta.entry.finishCategory === 'satin'
            ? `url(#${defsPrefix}-matte)`
            : null;

  const finishOverlayOpacity =
    meta.entry.finishCategory === 'high-gloss' || meta.entry.finishCategory === 'gloss'
      ? Math.min(0.88, meta.entry.sheenStrength * 0.9)
      : meta.entry.finishCategory === 'deep-pore'
        ? 0.55
        : meta.entry.finishCategory === 'wood-pore'
          ? 0.36
          : 0.42;

  return (
    <>
      <polygon
        points={ptsStr}
        fill={shadedBase}
        data-face-role={meta.isBroadFace ? 'broad' : 'edge'}
        data-finish-category={meta.entry.finishCategory}
      />

      {meta.isBroadFace && projection && canRenderImage && texPath && (
        <g data-textured-face="image" data-texture-path={texPath}>
          <defs>
            <clipPath id={`${clipBase}-q`}>
              <polygon points={ptsStr} />
            </clipPath>
            {projection.triangles.map((tri, triIdx) => (
              <clipPath key={triIdx} id={`${clipBase}-t${triIdx}`}>
                <polygon points={formatSvgPoints(tri.clipPoints)} />
              </clipPath>
            ))}
          </defs>
          <g clipPath={`url(#${clipBase}-q)`}>
            {projection.triangles.map((tri, triIdx) => (
              <g key={triIdx} clipPath={`url(#${clipBase}-t${triIdx})`}>
                <image
                  href={texPath}
                  x={0}
                  y={0}
                  width={projection.texWidth}
                  height={projection.texHeight}
                  preserveAspectRatio="xMidYMid slice"
                  transform={tri.matrix.matrixString}
                  onError={() => onTextureError(texPath)}
                />
              </g>
            ))}
          </g>
        </g>
      )}

      {meta.isBroadFace && (!canRenderImage || !projection) && meta.entry.visualKind === 'wood' && projection && (
        <g data-textured-face="procedural-wood">
          <defs>
            <clipPath id={`${clipBase}-pq`}>
              <polygon points={ptsStr} />
            </clipPath>
            {projection.triangles.map((tri, triIdx) => (
              <clipPath key={triIdx} id={`${clipBase}-pt${triIdx}`}>
                <polygon points={formatSvgPoints(tri.clipPoints)} />
              </clipPath>
            ))}
          </defs>
          <g clipPath={`url(#${clipBase}-pq)`}>
            {projection.triangles.map((tri, triIdx) => (
              <g key={triIdx} clipPath={`url(#${clipBase}-pt${triIdx})`}>
                <g transform={tri.matrix.matrixString}>
                  <g
                    stroke={meta.entry.accentColorHex}
                    strokeOpacity={0.55}
                    strokeWidth={3.5}
                    fill="none"
                  >
                    <path d="M 24 0 Q 32 80 20 160 T 26 256" />
                    <path d="M 68 0 Q 58 90 74 170 T 66 256" />
                    <path d="M 118 0 Q 128 70 112 150 T 122 256" />
                    <path d="M 168 0 Q 158 100 174 185 T 165 256" />
                    <path d="M 218 0 Q 226 85 212 165 T 220 256" />
                  </g>
                </g>
              </g>
            ))}
          </g>
        </g>
      )}

      {meta.isBroadFace &&
        (!canRenderImage || !projection) &&
        (meta.entry.visualKind === 'stone' || meta.entry.visualKind === 'raw') && (
          <polygon
            points={ptsStr}
            fill={`url(#${defsPrefix}-proc-${meta.entry.visualKind})`}
            data-textured-face={`procedural-${meta.entry.visualKind}`}
            className="pointer-events-none"
          />
        )}

      {meta.isBroadFace && shade.darknessOpacity > 0 && (
        <polygon
          points={ptsStr}
          fill="#0f172a"
          fillOpacity={shade.darknessOpacity}
          className="pointer-events-none"
        />
      )}

      {meta.isBroadFace && shade.highlightOpacity > 0 && (
        <polygon
          points={ptsStr}
          fill="#ffffff"
          fillOpacity={shade.highlightOpacity}
          className="pointer-events-none"
        />
      )}

      {meta.isBroadFace && finishOverlayFill && (
        <polygon
          points={ptsStr}
          fill={finishOverlayFill}
          fillOpacity={finishOverlayOpacity}
          className="pointer-events-none"
        />
      )}

      {meta.isSelected && (
        <polygon
          points={ptsStr}
          fill="#10b981"
          fillOpacity={0.28}
          className="pointer-events-none"
        />
      )}

      {allEdgesStroked ? (
        <polygon
          points={ptsStr}
          fill="none"
          stroke={edgeStroke}
          strokeOpacity={edgeOpacity}
          strokeWidth={edgeWidth}
          strokeLinejoin="round"
          className="pointer-events-none"
        />
      ) : (
        ([0, 1, 2, 3] as const).map((edgeIdx) => {
          if (!q.strokeEdges[edgeIdx]) return null;
          const a = pts[edgeIdx];
          const b = pts[(edgeIdx + 1) % 4];
          return (
            <line
              key={edgeIdx}
              x1={a.sx.toFixed(1)}
              y1={a.sy.toFixed(1)}
              x2={b.sx.toFixed(1)}
              y2={b.sy.toFixed(1)}
              stroke={edgeStroke}
              strokeOpacity={edgeOpacity}
              strokeWidth={edgeWidth}
              strokeLinecap="round"
              className="pointer-events-none"
            />
          );
        })
      )}
    </>
  );
}

interface Cabinet3DOrbitViewProps {
  calculation: CabinetCalculationResult;
  materialsById: Map<number, MaterialItem>;
  showTextures: boolean;
  failedTextures: ReadonlySet<string>;
  onTextureError: (path: string) => void;
  selectedPanelId?: string;
  onSelectPanel?: (panelId: string) => void;
  selectedZoneId?: string;
  onSelectZone?: (zoneId: string) => void;
  hideFronts?: boolean;
}

function Cabinet3DOrbitView({
  calculation,
  materialsById,
  showTextures,
  failedTextures,
  onTextureError,
  selectedPanelId,
  onSelectPanel,
  selectedZoneId,
  onSelectZone,
  hideFronts = false,
}: Cabinet3DOrbitViewProps) {
  const defsPrefix = `c3d-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [yawDeg, setYawDeg] = useState(34);
  const [pitchDeg, setPitchDeg] = useState(20);
  const [zoom, setZoom] = useState(1);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  const { cabinet, geometry, panels } = calculation;
  const W = Math.max(100, geometry.outerWidthMm);
  const H = Math.max(100, geometry.outerHeightMm);
  const D = Math.max(100, geometry.outerDepthMm);

  const svgW = 760;
  const svgH = 490;
  const camera = buildOrbitCamera({
    cx: W / 2,
    cy: H / 2,
    cz: D / 2,
    diag: Math.hypot(W, H, D),
    maxSpan: Math.max(W, H, D),
    yawDeg,
    pitchDeg,
    zoom,
    svgW,
    svgH,
  });
  const { project, camPos } = camera;

  const bspTree = useMemo(() => {
    const boxes = buildCabinetRenderBoxes(calculation, {
      selectedPanelId,
      hideFronts,
      materialsById,
    });
    return buildBspTree(boxes.flatMap(boxToBspQuads));
  }, [calculation, selectedPanelId, hideFronts, materialsById]);

  const connectionMarkers = useMemo(
    () => buildCabinetConnectionMarkers(calculation),
    [calculation],
  );

  const shelfPinMarkers = useMemo(
    () => buildCabinetShelfPinMarkers(calculation),
    [calculation],
  );

  const frontHardwareMarkers = useMemo(
    () => buildCabinetFrontHardwareMarkers(calculation, { hideFronts }),
    [calculation, hideFronts],
  );

  const orderedQuads: BspQuad[] = [];
  collectBspBackToFront(bspTree, camPos, orderedQuads);
  const drawnMarkerIds = new Set<string>();
  const drawnShelfPinIds = new Set<string>();
  const drawnFrontMarkerIds = new Set<string>();

  const selectedPanel = panels.find((p) => p.id === selectedPanelId);
  const selectedZone =
    calculation.zones.length > 1 && selectedZoneId
      ? calculation.zones.find((z) => z.id === selectedZoneId) ?? null
      : null;

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      yaw: yawDeg,
      pitch: pitchDeg,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!isDragging && Math.hypot(dx, dy) > 3) {
      setIsDragging(true);
    }
    if (Math.hypot(dx, dy) > 3 || isDragging) {
      setYawDeg(start.yaw - dx * 0.45);
      setPitchDeg(Math.max(-75, Math.min(75, start.pitch + dy * 0.35)));
    }
  };

  const endDrag = () => {
    dragStartRef.current = null;
    if (isDragging) {
      setTimeout(() => setIsDragging(false), 0);
    }
  };

  const floorPad = 80;
  const f0 = project({ x: -floorPad, y: 0, z: -floorPad });
  const f1 = project({ x: W + floorPad, y: 0, z: -floorPad });
  const f2 = project({ x: W + floorPad, y: 0, z: D + floorPad });
  const f3 = project({ x: -floorPad, y: 0, z: D + floorPad });

  const dimW1 = project({ x: 0, y: H + 28, z: D });
  const dimW2 = project({ x: W, y: H + 28, z: D });
  const dimWLabel = project({ x: W / 2, y: H + 44, z: D });

  const dimH1 = project({ x: -32, y: 0, z: D });
  const dimH2 = project({ x: -32, y: H, z: D });
  const dimHLabel = project({ x: -58, y: H / 2, z: D });

  const dimD1 = project({ x: W + 28, y: 0, z: 0 });
  const dimD2 = project({ x: W + 28, y: 0, z: D });
  const dimDLabel = project({ x: W + 48, y: 12, z: D / 2 });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Non-overlapping 3D toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-1.5 text-[11px]">
        <div className="flex items-center gap-1.5">
          {selectedPanel ? (
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-900">
              <span>
                Dílec: {selectedPanel.name} ({selectedPanel.lengthMm} × {selectedPanel.widthMm} mm)
              </span>
              <button
                type="button"
                onClick={() => onSelectPanel?.('')}
                title="Zrušit výběr dílce"
                aria-label="Zrušit výběr dílce"
                className="rounded px-1 text-emerald-700 hover:bg-emerald-200/70"
              >
                ×
              </button>
            </span>
          ) : (
            <span className="text-slate-500">
              Klikněte na dílec pro úpravu parametrů · kliknutím mimo skříňku výběr zrušíte
            </span>
          )}
          {calculation.zones.length > 1 && onSelectZone && (
            <div className="ml-1 inline-flex items-center gap-0.5" role="group" aria-label="Výběr zóny v 3D">
              {calculation.zones.map((z, zIdx) => {
                const active = !selectedPanel && selectedZoneId === z.id;
                return (
                  <button
                    key={z.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectZone(z.id)}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                      active
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Z{zIdx + 1}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white">
            {getOrientationLabel(yawDeg, pitchDeg)}
          </span>
          <button
            type="button"
            onClick={() => {
              setYawDeg(34);
              setPitchDeg(20);
              setZoom(1);
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Izometrie
          </button>
          <button
            type="button"
            onClick={() => {
              setYawDeg(0);
              setPitchDeg(6);
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Zepředu
          </button>
          <button
            type="button"
            onClick={() => {
              setYawDeg(90);
              setPitchDeg(8);
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Z boku
          </button>
          <button
            type="button"
            onClick={() => {
              setYawDeg(155);
              setPitchDeg(18);
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Zezadu
          </button>
          <span className="mx-0.5 h-3.5 w-px bg-slate-300" />
          <button
            type="button"
            aria-label="Oddálit 3D pohled"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
            className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100"
          >
            −
          </button>
          <span className="min-w-9 text-center tabular-nums text-slate-600">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Přiblížit 3D pohled"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100"
          >
            +
          </button>
        </div>
      </div>

      <div className="relative min-h-0 w-full flex-1 overflow-hidden">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          preserveAspectRatio="xMidYMid meet"
          data-textured-mode={showTextures ? 'textures' : 'technical'}
          className={`block h-full w-full select-none touch-none bg-gradient-to-b from-slate-50 via-white to-slate-100/90 ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          role="img"
          aria-label={`3D pohled na skříňku ${cabinet.name}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
          onPointerCancel={endDrag}
          onClick={() => {
            if (!isDragging) {
              onSelectPanel?.('');
            }
          }}
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.1 : -0.1;
            setZoom((z) => Math.max(0.6, Math.min(2.2, Number((z + delta).toFixed(2)))));
          }}
        >
        <TextureSvgDefs prefixId={defsPrefix} />
        <polygon
          points={`${f0.sx},${f0.sy} ${f1.sx},${f1.sy} ${f2.sx},${f2.sy} ${f3.sx},${f3.sy}`}
          fill="#e2e8f0"
          fillOpacity={0.38}
          stroke="#cbd5e1"
          strokeWidth="1"
          strokeDasharray="5 4"
        />

        {orderedQuads.map((q) => {
          const pts = getBspQuadCorners(q).map(project);

          return (
            <g
              key={q.id}
              data-panel-id={q.panelId}
              data-panel-material-id={q.materialId}
              onClick={(e) => {
                e.stopPropagation();
                if (!isDragging && q.panelId) {
                  onSelectPanel?.(q.panelId);
                }
              }}
              className={q.panelId ? 'cursor-pointer' : undefined}
            >
              <title>{q.title}</title>
              {renderBspQuadVisuals({
                q,
                pts,
                showTextures,
                defsPrefix,
                failedTextures,
                onTextureError,
              })}
              {renderVisibleConnectionsForQuad(q, connectionMarkers, project, drawnMarkerIds)}
              {renderShelfPinsForQuad(q, shelfPinMarkers, project, drawnShelfPinIds)}
              {renderFrontHardwareForQuad(q, frontHardwareMarkers, project, drawnFrontMarkerIds)}
            </g>
          );
        })}

        {selectedZone && !selectedPanel && (() => {
          const pad = 2;
          const b = selectedZone.bounds3D;
          const corners = [
            project({ x: b.minX + pad, y: b.minY + pad, z: b.maxZ }),
            project({ x: b.maxX - pad, y: b.minY + pad, z: b.maxZ }),
            project({ x: b.maxX - pad, y: b.maxY - pad, z: b.maxZ }),
            project({ x: b.minX + pad, y: b.maxY - pad, z: b.maxZ }),
          ];
          return (
            <polygon
              data-testid="selected-zone-highlight-3d"
              points={corners.map((p) => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ')}
              fill="#10b981"
              fillOpacity={0.07}
              stroke="#059669"
              strokeWidth="1.6"
              strokeDasharray="5 3"
              className="pointer-events-none"
            />
          );
        })()}

        <g className="pointer-events-none">
          <line
            x1={dimW1.sx}
            y1={dimW1.sy}
            x2={dimW2.sx}
            y2={dimW2.sy}
            stroke="#0f172a"
            strokeWidth="1"
            strokeDasharray="3 2"
          />
          <text
            x={dimWLabel.sx}
            y={dimWLabel.sy}
            textAnchor="middle"
            fontSize="11"
            fontWeight="600"
            fill="#0f172a"
          >
            Š {W} mm
          </text>

          <line
            x1={dimH1.sx}
            y1={dimH1.sy}
            x2={dimH2.sx}
            y2={dimH2.sy}
            stroke="#0f172a"
            strokeWidth="1"
            strokeDasharray="3 2"
          />
          <text
            x={dimHLabel.sx}
            y={dimHLabel.sy}
            textAnchor="middle"
            fontSize="11"
            fontWeight="600"
            fill="#0f172a"
          >
            V {H} mm
          </text>

          <line
            x1={dimD1.sx}
            y1={dimD1.sy}
            x2={dimD2.sx}
            y2={dimD2.sy}
            stroke="#047857"
            strokeWidth="1"
            strokeDasharray="3 2"
          />
          <text
            x={dimDLabel.sx}
            y={dimDLabel.sy}
            textAnchor="middle"
            fontSize="11"
            fontWeight="600"
            fill="#047857"
          >
            H {D} mm
          </text>
        </g>
        </svg>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white/90 px-3 py-1.5 text-[11px] text-slate-600">
        <span>
          Tažením myší otáčejte 3D model · kolečkem přibližujte · kliknutím na dílec zobrazíte jeho parametry
        </span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-xs border border-slate-600 bg-slate-100" />
            Korpus
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-xs border border-amber-600 bg-amber-200" />
            Záda
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-xs border border-emerald-700 bg-emerald-200" />
            Vybraný
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-amber-700 bg-amber-100" />
            Excentr
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-slate-700 bg-slate-200" />
            Konfirmát
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-xs border border-sky-700 bg-sky-100" />
            Přest. police
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-slate-600" />
            Systém 32
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full border border-blue-700 bg-blue-300" />
            Podpěrka
          </span>
        </div>
      </div>
    </div>
  );
}

interface SetAssemblyPreviewProps {
  cabinets: CabinetCalculationResult[];
  materialsCatalog?: MaterialItem[];
  placements: Record<string, CabinetPlacement>;
  selectedCabinetId: string;
  hideFronts?: boolean;
  showTextures?: boolean;
  onToggleShowTextures?: () => void;
  onSelectCabinet: (cabinetId: string) => void;
  onChangePlacement: (cabinetId: string, placement: CabinetPlacement) => void;
  onArrangeInRow: () => void;
}

type SetDragMode = 'xz' | 'xy';

interface ActiveCabDragState {
  instanceId: string;
  cabinetId: string;
  axisMode: 'xz' | 'xy' | 'y';
  startPlacement: CabinetPlacement;
  startSvg: { sx: number; sy: number };
  startHitWorld: Vec3;
  grabOffset: { x: number; y: number; z: number };
  planeNormal: Vec3;
  planePoint: Vec3;
  wallPlaneZ: number;
  cameraSnapshot: OrbitCamera;
  others: CabinetWorldBox[];
  movingSize: { widthMm: number; heightMm: number; depthMm: number };
}

interface ActiveOrbitDragState {
  clientX: number;
  clientY: number;
  yaw: number;
  pitch: number;
}

function intersectRayPlane(
  camera: OrbitCamera,
  sx: number,
  sy: number,
  planePoint: Vec3,
  planeNormal: Vec3,
): Vec3 | null {
  const rayDir = camera.getRayDir(sx, sy);
  const denom = dot3(rayDir, planeNormal);
  if (Math.abs(denom) < 0.08) return null;
  const diff: Vec3 = {
    x: planePoint.x - camera.camPos.x,
    y: planePoint.y - camera.camPos.y,
    z: planePoint.z - camera.camPos.z,
  };
  const d = dot3(diff, planeNormal) / denom;
  if (d <= 0.15 * camera.camDist) return null;
  return {
    x: camera.camPos.x + rayDir.x * d,
    y: camera.camPos.y + rayDir.y * d,
    z: camera.camPos.z + rayDir.z * d,
  };
}

export function SetAssemblyPreview({
  cabinets,
  materialsCatalog,
  placements,
  selectedCabinetId,
  hideFronts = false,
  showTextures: controlledShowTextures,
  onToggleShowTextures,
  onSelectCabinet,
  onChangePlacement,
  onArrangeInRow,
}: SetAssemblyPreviewProps) {
  const defsPrefix = `set3d-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [internalShowTextures, setInternalShowTextures] = useState(true);
  const [failedTextures, setFailedTextures] = useState<Set<string>>(() => new Set());
  const showTextures = controlledShowTextures ?? internalShowTextures;
  const markTextureFailed = (path: string) => {
    setFailedTextures((prev) => {
      if (prev.has(path)) return prev;
      const next = new Set(prev);
      next.add(path);
      return next;
    });
  };
  const materialsById = useMemo(() => buildMaterialsMap(materialsCatalog), [materialsCatalog]);

  const [yawDeg, setYawDeg] = useState(32);
  const [pitchDeg, setPitchDeg] = useState(22);
  const [zoom, setZoom] = useState(1);
  const [dragAxisMode, setDragAxisMode] = useState<SetDragMode>('xz');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [activeGuides, setActiveGuides] = useState<SnapGuide[]>([]);
  const [dragKind, setDragKind] = useState<'none' | 'orbit' | 'cabinet'>('none');
  const [frozenCamera, setFrozenCamera] = useState<OrbitCamera | null>(null);
  const [selectedInstanceIdState, setSelectedInstanceIdState] = useState<string>(selectedCabinetId);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const orbitDragRef = useRef<ActiveOrbitDragState | null>(null);
  const cabDragRef = useRef<ActiveCabDragState | null>(null);

  const setInstances = useMemo(() => {
    const byCabId = new Map(cabinets.map((c) => [c.cabinet.id, c]));
    return expandCabinetSetInstances(cabinets.map((c) => c.cabinet))
      .map((inst) => {
        const calc = byCabId.get(inst.cabinet.id);
        return calc ? { ...inst, calc } : null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [cabinets]);

  const effectiveSelectedInstanceId =
    setInstances.find(
      (inst) =>
        inst.instanceId === selectedInstanceIdState && inst.cabinet.id === selectedCabinetId,
    )?.instanceId ??
    setInstances.find((inst) => inst.cabinet.id === selectedCabinetId)?.instanceId ??
    setInstances[0]?.instanceId ??
    selectedCabinetId;

  const normalizedPlacements = useMemo(
    () =>
      ensureCabinetPlacements(
        cabinets.map((c) => c.cabinet),
        placements,
      ),
    [cabinets, placements],
  );

  const worldBoxes = useMemo(
    () =>
      setInstances.map((inst) =>
        getCabinetWorldBox(
          {
            id: inst.instanceId,
            name: inst.label,
            widthMm: inst.cabinet.widthMm,
            heightMm: inst.cabinet.heightMm,
            depthMm: inst.cabinet.depthMm,
          },
          normalizedPlacements[inst.instanceId],
        ),
      ),
    [setInstances, normalizedPlacements],
  );

  const bounds = useMemo(() => {
    if (worldBoxes.length === 0) {
      return { minX: 0, maxX: 600, minY: 0, maxY: 820, minZ: 0, maxZ: 560 };
    }
    return {
      minX: Math.min(...worldBoxes.map((b) => b.minX)),
      maxX: Math.max(...worldBoxes.map((b) => b.maxX)),
      minY: Math.min(0, ...worldBoxes.map((b) => b.minY)),
      maxY: Math.max(...worldBoxes.map((b) => b.maxY)),
      minZ: Math.min(...worldBoxes.map((b) => b.minZ)),
      maxZ: Math.max(...worldBoxes.map((b) => b.maxZ)),
    };
  }, [worldBoxes]);

  const spanW = Math.max(400, bounds.maxX - bounds.minX);
  const spanH = Math.max(400, bounds.maxY - bounds.minY);
  const spanD = Math.max(400, bounds.maxZ - bounds.minZ);
  const svgW = 860;
  const svgH = 520;

  const liveCamera = buildOrbitCamera({
    cx: (bounds.minX + bounds.maxX) / 2,
    cy: (bounds.minY + bounds.maxY) / 2,
    cz: (bounds.minZ + bounds.maxZ) / 2,
    diag: Math.hypot(spanW, spanH, spanD),
    maxSpan: Math.max(spanW, spanH, spanD),
    yawDeg,
    pitchDeg,
    zoom,
    svgW,
    svgH,
  });

  const activeCamera = dragKind === 'cabinet' && frozenCamera ? frozenCamera : liveCamera;
  const { project, camPos } = activeCamera;

  const bspTree = useMemo(() => {
    const allBoxes = setInstances.flatMap((inst) =>
      buildCabinetRenderBoxes(inst.calc, {
        isCabinetHighlighted: inst.instanceId === effectiveSelectedInstanceId,
        placement: normalizedPlacements[inst.instanceId],
        instanceId: inst.instanceId,
        instanceLabel: inst.label,
        hideFronts,
        materialsById,
      }),
    );
    return buildBspTree(allBoxes.flatMap(boxToBspQuads));
  }, [setInstances, normalizedPlacements, effectiveSelectedInstanceId, hideFronts, materialsById]);

  const connectionMarkers = useMemo(
    () =>
      setInstances.flatMap((inst) =>
        buildCabinetConnectionMarkers(inst.calc, {
          instanceId: inst.instanceId,
          placement: normalizedPlacements[inst.instanceId],
        }),
      ),
    [setInstances, normalizedPlacements],
  );

  const setShelfPinMarkers = useMemo(
    () =>
      setInstances.flatMap((inst) =>
        buildCabinetShelfPinMarkers(inst.calc, {
          instanceId: inst.instanceId,
          placement: normalizedPlacements[inst.instanceId],
        }),
      ),
    [setInstances, normalizedPlacements],
  );

  const setFrontHardwareMarkers = useMemo(
    () =>
      setInstances.flatMap((inst) =>
        buildCabinetFrontHardwareMarkers(inst.calc, {
          instanceId: inst.instanceId,
          placement: normalizedPlacements[inst.instanceId],
          hideFronts,
        }),
      ),
    [setInstances, normalizedPlacements, hideFronts],
  );

  const orderedQuads: BspQuad[] = [];
  collectBspBackToFront(bspTree, camPos, orderedQuads);
  const drawnSetMarkerIds = new Set<string>();
  const drawnSetPinIds = new Set<string>();
  const drawnSetFrontMarkerIds = new Set<string>();

  const selectedInstance =
    setInstances.find((inst) => inst.instanceId === effectiveSelectedInstanceId) ?? setInstances[0];
  const selectedCabinetInstances = selectedInstance
    ? setInstances.filter((inst) => inst.cabinet.id === selectedInstance.cabinet.id)
    : [];
  const selectedPlacement = selectedInstance
    ? normalizedPlacements[selectedInstance.instanceId]
    : { xMm: 0, yMm: 0, zMm: 0, rotationDeg: 0 as const };
  const selectedBox = worldBoxes.find((b) => b.id === selectedInstance?.instanceId);

  const startCabinetDrag = (
    e: React.PointerEvent<SVGElement>,
    instanceId: string,
    overrideAxis?: 'xz' | 'xy' | 'y',
  ) => {
    e.stopPropagation();
    const svg = svgRef.current;
    if (!svg) return;

    const inst = setInstances.find((entry) => entry.instanceId === instanceId);
    if (!inst) return;

    setSelectedInstanceIdState(inst.instanceId);
    onSelectCabinet(inst.cabinet.id);

    const currentPlacement = normalizedPlacements[inst.instanceId];
    const movingSize = getRotatedCabinetSize(inst.cabinet, currentPlacement.rotationDeg);
    const axisMode =
      overrideAxis ?? (e.shiftKey ? (dragAxisMode === 'xz' ? 'xy' : 'xz') : dragAxisMode);

    const svgPt = clientToSvgPoint(svg, e.clientX, e.clientY, svgW, svgH);
    const boxCenter: Vec3 = {
      x: currentPlacement.xMm + movingSize.widthMm / 2,
      y: currentPlacement.yMm + movingSize.heightMm / 2,
      z: currentPlacement.zMm + movingSize.depthMm / 2,
    };

    const horizLen = Math.hypot(liveCamera.camDir.x, liveCamera.camDir.z);
    const verticalPlaneNormal: Vec3 =
      horizLen > 0.05
        ? {
            x: liveCamera.camDir.x / horizLen,
            y: 0,
            z: liveCamera.camDir.z / horizLen,
          }
        : { x: 0, y: 0, z: 1 };

    const startsOnWallElevated = currentPlacement.yMm > 0 && currentPlacement.zMm <= 1;
    const planeNormal: Vec3 =
      axisMode === 'xz' && !startsOnWallElevated
        ? { x: 0, y: 1, z: 0 }
        : axisMode === 'xz' && startsOnWallElevated
          ? { x: 0, y: 0, z: 1 }
          : verticalPlaneNormal;
    const planePoint: Vec3 =
      axisMode === 'xz' && !startsOnWallElevated
        ? { x: boxCenter.x, y: currentPlacement.yMm, z: boxCenter.z }
        : boxCenter;

    const startHit =
      intersectRayPlane(liveCamera, svgPt.sx, svgPt.sy, planePoint, planeNormal) ?? boxCenter;

    const grabOffset = {
      x: startHit.x - currentPlacement.xMm,
      y: axisMode === 'xz' && !startsOnWallElevated ? 0 : startHit.y - currentPlacement.yMm,
      z: startHit.z - currentPlacement.zMm,
    };

    cabDragRef.current = {
      instanceId: inst.instanceId,
      cabinetId: inst.cabinet.id,
      axisMode,
      startPlacement: { ...currentPlacement },
      startSvg: svgPt,
      startHitWorld: startHit,
      grabOffset,
      planeNormal,
      planePoint,
      wallPlaneZ: grabOffset.z,
      cameraSnapshot: liveCamera,
      others: worldBoxes.filter((b) => b.id !== inst.instanceId),
      movingSize,
    };
    orbitDragRef.current = null;
    setFrozenCamera(liveCamera);
    setActiveGuides([]);
    setDragKind('cabinet');
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    orbitDragRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      yaw: yawDeg,
      pitch: pitchDeg,
    };
    cabDragRef.current = null;
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const cabDrag = cabDragRef.current;
    if (cabDrag && svgRef.current) {
      const svgPt = clientToSvgPoint(svgRef.current, e.clientX, e.clientY, svgW, svgH);
      const { startPlacement, startHitWorld, grabOffset, cameraSnapshot, axisMode, wallPlaneZ } =
        cabDrag;

      let rawX = startPlacement.xMm;
      let rawY = startPlacement.yMm;
      let rawZ = startPlacement.zMm;
      let effectiveSnapAxis: 'xz' | 'xy' | 'y' = axisMode;

      if (axisMode === 'xz') {
        const hitFloor = intersectRayPlane(
          cameraSnapshot,
          svgPt.sx,
          svgPt.sy,
          { x: startHitWorld.x, y: 0, z: startHitWorld.z },
          { x: 0, y: 1, z: 0 },
        );
        const hitWall = intersectRayPlane(
          cameraSnapshot,
          svgPt.sx,
          svgPt.sy,
          { x: 0, y: 0, z: wallPlaneZ },
          { x: 0, y: 0, z: 1 },
        );

        if (hitFloor || hitWall) {
          const resolved = resolveFloorWallDragPosition({
            startPlacement,
            grabOffset,
            hitFloor: hitFloor ? { x: hitFloor.x, z: hitFloor.z } : null,
            hitWall: hitWall ? { x: hitWall.x, y: hitWall.y } : null,
          });
          rawX = resolved.rawX;
          rawY = resolved.rawY;
          rawZ = resolved.rawZ;
          effectiveSnapAxis = resolved.effectiveAxis;
        } else {
          const dxScreen = (svgPt.sx - cabDrag.startSvg.sx) / cameraSnapshot.baseScale;
          const dyScreen = (svgPt.sy - cabDrag.startSvg.sy) / cameraSnapshot.baseScale;
          rawX = startPlacement.xMm + dxScreen * cameraSnapshot.rightAxis.x;
          const pushedZ = startPlacement.zMm + dxScreen * cameraSnapshot.rightAxis.z - dyScreen;
          if (pushedZ < -15) {
            rawZ = 0;
            rawY = Math.max(0, -pushedZ - 15);
            effectiveSnapAxis = 'xy';
          } else {
            rawZ = Math.max(0, pushedZ);
          }
        }
      } else {
        const hit = intersectRayPlane(
          cameraSnapshot,
          svgPt.sx,
          svgPt.sy,
          cabDrag.planePoint,
          cabDrag.planeNormal,
        );
        if (hit) {
          if (axisMode === 'xy') {
            rawX = startPlacement.xMm + (hit.x - startHitWorld.x);
            rawY = Math.max(0, startPlacement.yMm + (hit.y - startHitWorld.y));
          } else {
            rawY = Math.max(0, startPlacement.yMm + (hit.y - startHitWorld.y));
          }
        } else {
          const dxScreen = (svgPt.sx - cabDrag.startSvg.sx) / cameraSnapshot.baseScale;
          const dyScreen = (svgPt.sy - cabDrag.startSvg.sy) / cameraSnapshot.baseScale;
          rawY = Math.max(0, startPlacement.yMm - dyScreen);
          if (axisMode === 'xy') {
            rawX = startPlacement.xMm + dxScreen * cameraSnapshot.rightAxis.x;
          }
        }
      }

      const snapped = snapCabinetPlacement({
        movingSize: cabDrag.movingSize,
        raw: {
          xMm: rawX,
          yMm: rawY,
          zMm: rawZ,
          rotationDeg: startPlacement.rotationDeg,
        },
        others: cabDrag.others,
        axisMode: effectiveSnapAxis,
        snapEnabled,
        wallClamp: true,
      });

      setActiveGuides(snapped.guides);
      onChangePlacement(cabDrag.instanceId, snapped.placement);
      return;
    }

    const orbit = orbitDragRef.current;
    if (!orbit) return;
    const dx = e.clientX - orbit.clientX;
    const dy = e.clientY - orbit.clientY;
    if (dragKind !== 'orbit' && Math.hypot(dx, dy) > 3) {
      setDragKind('orbit');
    }
    if (Math.hypot(dx, dy) > 3 || dragKind === 'orbit') {
      setYawDeg(orbit.yaw - dx * 0.45);
      setPitchDeg(Math.max(-65, Math.min(86, orbit.pitch + dy * 0.35)));
    }
  };

  const endAnyDrag = () => {
    const hadCabDrag = cabDragRef.current !== null;
    cabDragRef.current = null;
    orbitDragRef.current = null;
    setFrozenCamera(null);
    if (hadCabDrag) {
      setActiveGuides([]);
    }
    if (dragKind !== 'none') {
      setDragKind('none');
    }
  };

  const floorPad = 140;
  const fMinX = bounds.minX - floorPad;
  const fMaxX = bounds.maxX + floorPad;
  const fMinZ = 0;
  const fMaxZ = Math.max(bounds.maxZ + floorPad, 800);
  const wallHeightMm = Math.max(2200, bounds.maxY + 400);
  const f0 = project({ x: fMinX, y: 0, z: fMinZ });
  const f1 = project({ x: fMaxX, y: 0, z: fMinZ });
  const f2 = project({ x: fMaxX, y: 0, z: fMaxZ });
  const f3 = project({ x: fMinX, y: 0, z: fMaxZ });

  const wBL = f0;
  const wBR = f1;
  const wTR = project({ x: fMaxX, y: wallHeightMm, z: 0 });
  const wTL = project({ x: fMinX, y: wallHeightMm, z: 0 });
  const wallLabelPt = project({ x: fMinX + 80, y: wallHeightMm - 60, z: 0 });
  const counterGuideA = project({ x: fMinX, y: 820, z: 0 });
  const counterGuideB = project({ x: fMaxX, y: 820, z: 0 });
  const upperGuideA = project({ x: fMinX, y: 1450, z: 0 });
  const upperGuideB = project({ x: fMaxX, y: 1450, z: 0 });
  const viewingWallFront = camPos.z >= 0;

  const updateSelectedCoord = (field: 'xMm' | 'yMm' | 'zMm', rawVal: string) => {
    if (!selectedInstance) return;
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return;
    const nextRaw: CabinetPlacement = {
      ...selectedPlacement,
      [field]:
        field === 'yMm' || field === 'zMm'
          ? Math.max(0, Math.round(num))
          : Math.round(num),
    };
    onChangePlacement(selectedInstance.instanceId, nextRaw);
  };

  const handleRotateSelected = () => {
    if (!selectedInstance) return;
    const nextRot = normalizeCabinetRotation((selectedPlacement.rotationDeg ?? 0) + 90);
    onChangePlacement(selectedInstance.instanceId, {
      ...selectedPlacement,
      rotationDeg: nextRot,
    });
  };

  const liftHandleWorld: Vec3 | null = selectedBox
    ? {
        x: (selectedBox.minX + selectedBox.maxX) / 2,
        y: selectedBox.maxY + 26,
        z: (selectedBox.minZ + selectedBox.maxZ) / 2,
      }
    : null;
  const liftHandlePt = liftHandleWorld ? project(liftHandleWorld) : null;

  return (
    <section
      className="flex min-h-0 flex-1 flex-col"
      aria-label="Přehled sestavy skříněk 3D a přesun s přichytáváním"
    >
      {/* Row 1: Active cabinet transform + camera controls */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {selectedInstance && (
            <>
              <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-900">
                {selectedInstance.label}
              </span>
              {selectedCabinetInstances.length > 1 && (
                <div
                  className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white p-0.5"
                  role="group"
                  aria-label="Výběr kusu skříňky v sestavě"
                >
                  {selectedCabinetInstances.map((inst) => (
                    <button
                      key={inst.instanceId}
                      type="button"
                      aria-pressed={inst.instanceId === selectedInstance.instanceId}
                      onClick={() => setSelectedInstanceIdState(inst.instanceId)}
                      className={`rounded px-1.5 py-0.2 text-[10px] font-semibold ${
                        inst.instanceId === selectedInstance.instanceId
                          ? 'bg-emerald-700 text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      #{inst.instanceIndex + 1}
                    </button>
                  ))}
                </div>
              )}
              <label className="inline-flex items-center gap-1 text-slate-600">
                <span>X</span>
                <input
                  type="number"
                  aria-label="Pozice X v sestavě (mm)"
                  step={10}
                  value={selectedPlacement.xMm}
                  onChange={(e) => updateSelectedCoord('xMm', e.target.value)}
                  className="w-15 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] tabular-nums text-slate-900"
                />
              </label>
              <label className="inline-flex items-center gap-1 text-slate-600">
                <span>Y</span>
                <input
                  type="number"
                  aria-label="Výška Y v sestavě (mm)"
                  min={0}
                  step={10}
                  value={selectedPlacement.yMm}
                  onChange={(e) => updateSelectedCoord('yMm', e.target.value)}
                  className="w-15 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] tabular-nums text-slate-900"
                />
              </label>
              <label className="inline-flex items-center gap-1 text-slate-600">
                <span>Z</span>
                <input
                  type="number"
                  aria-label="Pozice Z v sestavě (mm)"
                  min={0}
                  step={10}
                  value={selectedPlacement.zMm}
                  onChange={(e) => updateSelectedCoord('zMm', e.target.value)}
                  className="w-15 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] tabular-nums text-slate-900"
                />
              </label>
              <button
                type="button"
                onClick={handleRotateSelected}
                className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                Otočit +90° ({normalizeCabinetRotation(selectedPlacement.rotationDeg)}°)
              </button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white">
            {getOrientationLabel(yawDeg, pitchDeg)}
          </span>
          <button
            type="button"
            onClick={() => {
              setYawDeg(32);
              setPitchDeg(22);
              setZoom(1);
              setDragAxisMode('xz');
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Izometrie
          </button>
          <button
            type="button"
            onClick={() => {
              setYawDeg(0);
              setPitchDeg(0);
              setDragAxisMode('xy');
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Zepředu
          </button>
          <button
            type="button"
            onClick={() => {
              setYawDeg(0);
              setPitchDeg(86);
              setDragAxisMode('xz');
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Shora
          </button>
          <span className="mx-0.5 h-3.5 w-px bg-slate-300" />
          <button
            type="button"
            aria-label="Oddálit pohled sestavy"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
            className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100"
          >
            −
          </button>
          <span className="min-w-9 text-center tabular-nums text-slate-600">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Přiblížit pohled sestavy"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100"
          >
            +
          </button>
        </div>
      </div>

      {/* Row 2: Drag axis mode + snap switch + auto-pack */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-1 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded border border-slate-300 bg-white p-0.5"
            role="group"
            aria-label="Osa tažení skříňky v sestavě"
          >
            <button
              type="button"
              aria-pressed={dragAxisMode === 'xz'}
              onClick={() => setDragAxisMode('xz')}
              className={`rounded px-2 py-0.5 font-semibold transition ${
                dragAxisMode === 'xz'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Podlaha / stěna (X, Z → Y)
            </button>
            <button
              type="button"
              aria-pressed={dragAxisMode === 'xy'}
              onClick={() => setDragAxisMode('xy')}
              className={`rounded px-2 py-0.5 font-semibold transition ${
                dragAxisMode === 'xy'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Výška / na skříňku (X, Y)
            </button>
          </div>

          <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={snapEnabled}
              onChange={(e) => setSnapEnabled(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
            />
            Přichytávání (Snap)
          </label>

          <button
            type="button"
            onClick={onArrangeInRow}
            className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Srovnat do řady
          </button>

          {controlledShowTextures === undefined && (
            <div
              className="inline-flex rounded border border-slate-300 bg-white p-0.5"
              role="group"
              aria-label="Režim zobrazení materiálů"
            >
              <button
                type="button"
                aria-pressed={showTextures}
                onClick={() => (onToggleShowTextures ? onToggleShowTextures() : setInternalShowTextures(true))}
                className={`rounded px-2 py-0.5 font-semibold transition ${
                  showTextures
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                Reálné textury
              </button>
              <button
                type="button"
                aria-pressed={!showTextures}
                onClick={() => (onToggleShowTextures ? onToggleShowTextures() : setInternalShowTextures(false))}
                className={`rounded px-2 py-0.5 font-semibold transition ${
                  !showTextures
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                Technický pohled
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-slate-600">
          {activeGuides.length > 0 ? (
            <span className="rounded bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-900">
              Přichyceno: {activeGuides.map((g) => g.label).join(' · ')}
            </span>
          ) : (
            <span className="tabular-nums">
              Sestava: Š {Math.round(bounds.maxX - bounds.minX)} × V{' '}
              {Math.round(bounds.maxY - bounds.minY)} × H {Math.round(bounds.maxZ - bounds.minZ)} mm (
              {setInstances.length} ks)
            </span>
          )}
        </div>
      </div>

      {/* Main 3D/2D Interactive Set Canvas */}
      <div className="relative min-h-0 w-full flex-1 overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${svgW} ${svgH}`}
          preserveAspectRatio="xMidYMid meet"
          data-textured-mode={showTextures ? 'textures' : 'technical'}
          className={`block h-full w-full select-none touch-none bg-gradient-to-b from-slate-50 via-white to-slate-100/90 ${
            dragKind === 'cabinet'
              ? 'cursor-move'
              : dragKind === 'orbit'
                ? 'cursor-grabbing'
                : 'cursor-grab'
          }`}
          role="img"
          aria-label="Přehled celé sestavy skříněk"
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={endAnyDrag}
          onPointerLeave={endAnyDrag}
          onPointerCancel={endAnyDrag}
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.1 : -0.1;
            setZoom((z) => Math.max(0.5, Math.min(2.2, Number((z + delta).toFixed(2)))));
          }}
        >
          <TextureSvgDefs prefixId={defsPrefix} />
          {/* Back Wall (Z = 0) and Floor (Y = 0) */}
          {viewingWallFront && (
            <g className="pointer-events-none">
              <polygon
                points={`${wBL.sx},${wBL.sy} ${wBR.sx},${wBR.sy} ${wTR.sx},${wTR.sy} ${wTL.sx},${wTL.sy}`}
                fill="#e2e8f0"
                fillOpacity={0.38}
                stroke="#94a3b8"
                strokeWidth="1.2"
              />
              <line
                x1={counterGuideA.sx}
                y1={counterGuideA.sy}
                x2={counterGuideB.sx}
                y2={counterGuideB.sy}
                stroke="#cbd5e1"
                strokeWidth="0.9"
                strokeDasharray="4 4"
              />
              <line
                x1={upperGuideA.sx}
                y1={upperGuideA.sy}
                x2={upperGuideB.sx}
                y2={upperGuideB.sy}
                stroke="#cbd5e1"
                strokeWidth="0.9"
                strokeDasharray="4 4"
              />
              <text
                x={wallLabelPt.sx}
                y={wallLabelPt.sy}
                fontSize="10"
                fontWeight="600"
                fill="#64748b"
              >
                Stěna (Z = 0 · zatlačením do stěny vyjedete nahoru)
              </text>
            </g>
          )}
          <polygon
            points={`${f0.sx},${f0.sy} ${f1.sx},${f1.sy} ${f2.sx},${f2.sy} ${f3.sx},${f3.sy}`}
            fill="#e2e8f0"
            fillOpacity={0.32}
            stroke="#cbd5e1"
            strokeWidth="1"
            strokeDasharray="5 4"
          />
          <line
            x1={wBL.sx}
            y1={wBL.sy}
            x2={wBR.sx}
            y2={wBR.sy}
            stroke="#475569"
            strokeWidth="1.8"
          />

          {orderedQuads.map((q) => {
            const pts = getBspQuadCorners(q).map(project);

            return (
              <g
                key={q.id}
                data-panel-id={q.panelId}
                data-panel-material-id={q.materialId}
                onPointerDown={(e) => {
                  const targetInstance = q.instanceId ?? q.cabinetId;
                  if (targetInstance) {
                    startCabinetDrag(e, targetInstance);
                  }
                }}
                className={q.instanceId || q.cabinetId ? 'cursor-move' : undefined}
              >
                <title>{q.title}</title>
                {renderBspQuadVisuals({
                  q,
                  pts,
                  showTextures,
                  defsPrefix,
                  failedTextures,
                  onTextureError: markTextureFailed,
                })}
                {renderVisibleConnectionsForQuad(q, connectionMarkers, project, drawnSetMarkerIds)}
                {renderShelfPinsForQuad(q, setShelfPinMarkers, project, drawnSetPinIds)}
                {renderFrontHardwareForQuad(q, setFrontHardwareMarkers, project, drawnSetFrontMarkerIds)}
              </g>
            );
          })}

          {/* Snap plane guides */}
          {activeGuides.map((g, idx) => {
            let gA: ProjectedPoint;
            let gB: ProjectedPoint;
            if (g.axis === 'x') {
              gA = project({ x: g.valueMm, y: 0, z: fMinZ });
              gB = project({ x: g.valueMm, y: 0, z: fMaxZ });
            } else if (g.axis === 'z') {
              gA = project({ x: fMinX, y: 0, z: g.valueMm });
              gB = project({ x: fMaxX, y: 0, z: g.valueMm });
            } else {
              gA = project({ x: fMinX, y: g.valueMm, z: bounds.minZ });
              gB = project({ x: fMaxX, y: g.valueMm, z: bounds.maxZ });
            }
            return (
              <line
                key={`${g.axis}-${idx}`}
                x1={gA.sx}
                y1={gA.sy}
                x2={gB.sx}
                y2={gB.sy}
                stroke="#059669"
                strokeWidth="2"
                strokeDasharray="6 3"
                className="pointer-events-none"
              />
            );
          })}

          {/* Selected cabinet vertical lift handle */}
          {selectedInstance && liftHandlePt && (
            <g
              onPointerDown={(e) => startCabinetDrag(e, selectedInstance.instanceId, 'y')}
              className="cursor-ns-resize"
            >
              <title>Tažením nahoru/dolů změníte výšku a položíte skříňku na jinou</title>
              <rect
                x={liftHandlePt.sx - 24}
                y={liftHandlePt.sy - 11}
                width={48}
                height={20}
                rx={10}
                fill="#047857"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <text
                x={liftHandlePt.sx}
                y={liftHandlePt.sy + 3}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="#ffffff"
              >
                ↕ Y
              </text>
            </g>
          )}
        </svg>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white/90 px-3 py-1.5 text-[11px] text-slate-600">
        <span>
          Tažením za skříňku ji posouváte po podlaze a zatlačením do stěny (Z = 0) plynule vyjede
          nahoru na jinou skříňku · tažením za <strong className="text-emerald-800">↕ Y</strong>{' '}
          změníte výšku přímo · tažením pozadí otáčíte 3D pohled
        </span>
        {setInstances.length < 2 && (
          <span className="font-medium text-emerald-800">
            Přidejte další skříňku (nebo zvyšte Počet ks) pro skládání vedle sebe a na sebe
          </span>
        )}
      </div>
    </section>
  );
}

interface TechnicalDrawing2DProps {
  calculation: CabinetCalculationResult;
  materialsById: Map<number, MaterialItem>;
  showTextures: boolean;
  failedTextures: ReadonlySet<string>;
  onTextureError: (path: string) => void;
  selectedPanelId?: string;
  onSelectPanel?: (panelId: string) => void;
  selectedZoneId?: string;
  onSelectZone?: (zoneId: string) => void;
  hideFronts?: boolean;
}

function TechnicalDrawing2D({
  calculation,
  materialsById,
  showTextures,
  failedTextures,
  onTextureError,
  selectedPanelId,
  onSelectPanel,
  selectedZoneId,
  onSelectZone,
  hideFronts = false,
}: TechnicalDrawing2DProps) {
  const defsPrefix = `t2d-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { cabinet, geometry, panels, carcassMaterial, backMaterial, zones, frontVisuals } =
    calculation;
  const W = Math.max(100, geometry.outerWidthMm);
  const H = Math.max(100, geometry.outerHeightMm);
  const D = Math.max(100, geometry.outerDepthMm);
  const hPlinth = geometry.plinthHeightMm;
  const tLeft = geometry.tLeft ?? carcassMaterial.thicknessMm;
  const tRight = geometry.tRight ?? carcassMaterial.thicknessMm;

  const sheetW = 920;
  const sheetH = 540;
  const margin = 16;

  const frontRegion = { x: 74, y: 74, w: 400, h: 350 };
  const sideRegion = { x: 520, y: 74, w: 340, h: 350 };

  const sharedScale = Math.min(frontRegion.w / W, sideRegion.w / D, frontRegion.h / H);

  const frontBoxW = W * sharedScale;
  const frontBoxH = H * sharedScale;
  const frontOriginX = frontRegion.x + (frontRegion.w - frontBoxW) / 2;
  const frontOriginY = frontRegion.y + (frontRegion.h - frontBoxH) / 2;

  const sideBoxW = D * sharedScale;
  const sideBoxH = H * sharedScale;
  const sideOriginX = sideRegion.x + (sideRegion.w - sideBoxW) / 2;
  const sideOriginY = frontOriginY;

  const visible2DPanels = hideFronts
    ? panels.filter((p) => !isFrontPanel(p))
    : panels;

  const panelPatternDefs = useMemo(() => {
    const map = new Map<
      string,
      {
        patternId: string;
        entry: MaterialTextureEntry;
        rotate90: boolean;
      }
    >();
    for (const panel of visible2DPanels) {
      const mat = resolvePanelMaterialItem(panel, calculation, materialsById);
      const entry = getMaterialTextureEntry(mat);
      const horizontalGrain = Math.abs(panel.frame3D.axisX.x) > 0.7 || Math.abs(panel.frame3D.axisX.z) > 0.7;
      const rotate90 =
        entry.grainAxis === 'vertical'
          ? horizontalGrain
          : entry.grainAxis === 'horizontal'
            ? !horizontalGrain
            : false;
      const key = `${mat.id}:${rotate90 ? 'H' : 'V'}`;
      if (!map.has(key)) {
        map.set(key, {
          patternId: `${defsPrefix}-pat-${mat.id}-${rotate90 ? 'H' : 'V'}`,
          entry,
          rotate90,
        });
      }
    }
    return map;
  }, [visible2DPanels, calculation, materialsById, defsPrefix]);

  const get2DPanelPatternInfo = (panel: CalculatedPanel) => {
    const mat = resolvePanelMaterialItem(panel, calculation, materialsById);
    const entry = getMaterialTextureEntry(mat);
    const horizontalGrain = Math.abs(panel.frame3D.axisX.x) > 0.7 || Math.abs(panel.frame3D.axisX.z) > 0.7;
    const rotate90 =
      entry.grainAxis === 'vertical'
        ? horizontalGrain
        : entry.grainAxis === 'horizontal'
          ? !horizontalGrain
          : false;
    return panelPatternDefs.get(`${mat.id}:${rotate90 ? 'H' : 'V'}`);
  };

  const orderedForFront = [...visible2DPanels].sort((a, b) => {
    const rank = (p: CalculatedPanel) =>
      p.role === 'zada'
        ? 0
        : isFrontPanel(p)
          ? 4
          : p.role === 'sokl'
            ? 3
            : isDrawerBoxPanel(p)
              ? 2
              : 1;
    return rank(a) - rank(b);
  });

  const orderedForSide = [...visible2DPanels].sort((a, b) => {
    const rank = (p: CalculatedPanel) =>
      p.role === 'bok-levy' || p.role === 'bok-pravy'
        ? 0
        : isFrontPanel(p)
          ? 3
          : p.role === 'zada'
            ? 2
            : 1;
    return rank(a) - rank(b);
  });

  const legPositionsX =
    cabinet.baseMode === 'nozky' && hPlinth > 0
      ? [Math.min(70, W * 0.15), Math.max(W - 70, W * 0.85)]
      : [];

  const interiorOwnerMap = useMemo(
    () => collectInteriorPanelKeyMap(cabinet.interior),
    [cabinet.interior],
  );

  const sideSys32Points = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ id: string; z: number; y: number; dia: number; title: string }> = [];
    for (const panel of panels) {
      if (panel.role !== 'bok-levy' && panel.role !== 'bok-pravy' && panel.role !== 'pricka') {
        continue;
      }
      for (const op of panel.cncOperations) {
        if (!isSystem32Op(op)) continue;
        const horni = faceCoordsToHorni(op.Plocha, op.X, op.Y, panel.cncWidthMm);
        const worldPt = localToWorld(panel.cncFrame3D, horni.xHorni, horni.yHorni, 0);
        const key = `${Math.round(worldPt.z * 2)}:${Math.round(worldPt.y * 2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: op.id,
          z: worldPt.z,
          y: worldPt.y,
          dia: op.Ø ?? 5,
          title: `Systém 32 Ø ${op.Ø ?? 5} mm (${panel.name})`,
        });
      }
    }
    return out;
  }, [panels]);

  const adjustableShelfPins2D = useMemo(() => {
    const out: Array<{
      id: string;
      minX: number;
      maxX: number;
      y: number;
      zRear: number;
      zFront: number;
      code: string;
      name: string;
    }> = [];
    const panelById = new Map(panels.map((p) => [p.id, p]));
    for (const zone of zones) {
      for (const shelfId of zone.shelfPanelIds) {
        const panel = panelById.get(shelfId);
        if (!panel || !isAdjustableShelfPanel(panel)) continue;
        const key = panel.id.slice(cabinet.id.length + 1);
        const owner = interiorOwnerMap.get(key);
        const pinCode =
          owner?.kind === 'shelf' && owner.shelf.shelfPinCode
            ? owner.shelf.shelfPinCode
            : calculation.hardwareProfile.shelfPinCode;
        const [zRear, zFront] = getShelfPinZPositions(panel.bounds3D.minZ, panel.bounds3D.maxZ);
        out.push({
          id: panel.id,
          minX: zone.bounds3D.minX,
          maxX: zone.bounds3D.maxX,
          y: panel.bounds3D.minY - 2.5,
          zRear,
          zFront,
          code: pinCode,
          name: panel.name,
        });
      }
    }
    return out;
  }, [zones, panels, cabinet.id, interiorOwnerMap, calculation.hardwareProfile.shelfPinCode]);

  const interiorSeamMarkers2D = useMemo(() => {
    const out: Array<{ id: string; x: number; y: number; z: number; kind: 'excentr' | 'konfirmat'; title: string }> = [];
    for (const panel of panels) {
      if (panel.role !== 'pricka' && !isFixedShelfPanel(panel)) continue;
      for (const op of panel.cncOperations) {
        if (isSystem32Op(op)) continue;
        if (op.Typ !== 'Neprůchozí' || (op.Ø ?? 0) < 12) continue;
        const horni = faceCoordsToHorni(op.Plocha, op.X, op.Y, panel.cncWidthMm);
        const worldPt = localToWorld(
          panel.cncFrame3D,
          horni.xHorni,
          horni.yHorni,
          op.Plocha === 'Horní' ? panel.thicknessMm : 0,
        );
        out.push({
          id: op.id,
          x: worldPt.x,
          y: worldPt.y,
          z: worldPt.z,
          kind: 'excentr',
          title: `Excentr Ø ${op.Ø ?? 15} mm (${panel.name})`,
        });
      }
    }
    return out;
  }, [panels]);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white p-2">
      <div className="relative min-h-0 w-full flex-1 overflow-hidden rounded border border-slate-300 bg-white">
        <svg
          viewBox={`0 0 ${sheetW} ${sheetH}`}
          preserveAspectRatio="xMidYMid meet"
          data-textured-mode={showTextures ? 'textures' : 'technical'}
          className="block h-full w-full bg-white"
          role="img"
          aria-label={`Technický výkres 2D pohled zepředu a boční řez skříňky ${cabinet.name}`}
          onClick={() => onSelectPanel?.('')}
        >
        <defs>
          <linearGradient id={`${defsPrefix}-gloss`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.06" />
            <stop offset="47%" stopColor="#ffffff" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.04" />
          </linearGradient>
          <pattern id="tech-grid-minor" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#f1f5f9" strokeWidth="0.7" />
          </pattern>
          <pattern id="tech-grid-major" width="100" height="100" patternUnits="userSpaceOnUse">
            <rect width="100" height="100" fill="url(#tech-grid-minor)" />
            <path d="M 100 0 L 0 0 0 100" fill="none" stroke="#e2e8f0" strokeWidth="1" />
          </pattern>
          <pattern
            id="section-hatch"
            width="6"
            height="6"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              stroke="#475569"
              strokeWidth="0.9"
              strokeOpacity="0.45"
            />
          </pattern>
          <marker
            id="dim-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 2 L 10 5 L 0 8 z" fill="#1e293b" />
          </marker>
          {Array.from(panelPatternDefs.values()).map(({ patternId, entry, rotate90 }) => {
            const canUseImg = Boolean(entry.texturePath && !failedTextures.has(entry.texturePath));
            return (
              <pattern
                key={patternId}
                id={patternId}
                width="80"
                height="80"
                patternUnits="userSpaceOnUse"
                patternTransform={rotate90 ? 'rotate(90 40 40)' : undefined}
              >
                <rect width="80" height="80" fill={entry.dominantColorHex} />
                {canUseImg && entry.texturePath ? (
                  <image
                    href={entry.texturePath}
                    x="0"
                    y="0"
                    width="80"
                    height="80"
                    preserveAspectRatio="xMidYMid slice"
                    onError={() => onTextureError(entry.texturePath!)}
                  />
                ) : entry.visualKind === 'wood' ? (
                  <g stroke={entry.accentColorHex} strokeOpacity="0.55" strokeWidth="1.2" fill="none">
                    <path d="M 10 0 Q 15 25 8 50 T 12 80" />
                    <path d="M 32 0 Q 26 30 35 60 T 30 80" />
                    <path d="M 54 0 Q 60 22 50 48 T 56 80" />
                    <path d="M 72 0 Q 66 28 74 58 T 70 80" />
                  </g>
                ) : entry.visualKind === 'stone' ? (
                  <g fill={entry.accentColorHex} fillOpacity="0.35">
                    <circle cx="16" cy="18" r="2.2" />
                    <circle cx="46" cy="34" r="3" />
                    <circle cx="64" cy="14" r="1.8" />
                    <circle cx="28" cy="64" r="2.5" />
                  </g>
                ) : null}
              </pattern>
            );
          })}
        </defs>

        <rect x="0" y="0" width={sheetW} height={sheetH} fill="url(#tech-grid-major)" />
        <rect
          x={margin}
          y={margin}
          width={sheetW - margin * 2}
          height={sheetH - margin * 2}
          fill="none"
          stroke="#1e293b"
          strokeWidth="1.5"
        />

        <line
          x1={frontOriginX + frontBoxW}
          y1={frontOriginY}
          x2={sideOriginX}
          y2={sideOriginY}
          stroke="#cbd5e1"
          strokeWidth="0.8"
          strokeDasharray="3 3"
        />
        <line
          x1={frontOriginX + frontBoxW}
          y1={frontOriginY + frontBoxH}
          x2={sideOriginX}
          y2={sideOriginY + sideBoxH}
          stroke="#cbd5e1"
          strokeWidth="0.8"
          strokeDasharray="3 3"
        />

        {/* FRONT ELEVATION */}
        <g role="img" aria-label={`Pohled zepředu na skříňku ${cabinet.name}`}>
          <text
            x={frontOriginX + frontBoxW / 2}
            y={38}
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            letterSpacing="0.8"
            fill="#0f172a"
          >
            POHLED ZEPŘEDU (Š × V)
          </text>

          <line
            x1={frontOriginX - 24}
            y1={frontOriginY + frontBoxH}
            x2={frontOriginX + frontBoxW + 24}
            y2={frontOriginY + frontBoxH}
            stroke="#64748b"
            strokeWidth="1"
            strokeDasharray="8 3 2 3"
          />

          <line
            x1={frontOriginX + frontBoxW / 2}
            y1={frontOriginY - 12}
            x2={frontOriginX + frontBoxW / 2}
            y2={frontOriginY + frontBoxH + 12}
            stroke="#94a3b8"
            strokeWidth="0.8"
            strokeDasharray="10 3 2 3"
          />

          {legPositionsX.map((lx, idx) => {
            const svgX = frontOriginX + lx * sharedScale;
            const legH = hPlinth * sharedScale;
            const legY = frontOriginY + frontBoxH - legH;
            return (
              <rect
                key={idx}
                x={svgX - 5}
                y={legY}
                width={10}
                height={legH}
                fill="#94a3b8"
                fillOpacity={0.35}
                stroke="#475569"
                strokeWidth="0.8"
                strokeDasharray="2 2"
              />
            );
          })}

          {orderedForFront.map((panel) => {
            const b = panel.bounds3D;
            const x = frontOriginX + b.minX * sharedScale;
            const y = frontOriginY + (H - b.maxY) * sharedScale;
            const w = Math.max(1.5, (b.maxX - b.minX) * sharedScale);
            const h = Math.max(1.5, (b.maxY - b.minY) * sharedScale);
            const isSelected = panel.id === selectedPanelId;
            const isBack = panel.role === 'zada';
            const patInfo = showTextures ? get2DPanelPatternInfo(panel) : undefined;
            const isBroadFrontFace = isFrontPanel(panel) || isBack || panel.role === 'sokl';
            const fillValue =
              showTextures && patInfo
                ? isBroadFrontFace
                  ? `url(#${patInfo.patternId})`
                  : shadeHexColor(patInfo.entry.dominantColorHex, 0.9)
                : getPanelFill(panel, isSelected);
            const isGlossy =
              showTextures &&
              patInfo &&
              isBroadFrontFace &&
              (patInfo.entry.finishCategory === 'high-gloss' ||
                patInfo.entry.finishCategory === 'gloss');

            return (
              <g
                key={panel.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPanel?.(panel.id);
                }}
                className={onSelectPanel ? 'cursor-pointer' : undefined}
              >
                <title>
                  {`${panel.name}: ${panel.lengthMm} × ${panel.widthMm} × ${panel.thicknessMm} mm`}
                </title>
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={fillValue}
                  fillOpacity={isBack ? 0.68 : panel.role === 'sokl' ? 0.9 : 0.98}
                  stroke={getPanelStroke(panel, isSelected)}
                  strokeWidth={isSelected ? 2 : 1.1}
                  strokeDasharray={isBack ? '4 2' : undefined}
                  data-panel-id={panel.id}
                  data-panel-material-id={panel.materialId}
                  data-textured-2d={showTextures && isBroadFrontFace ? 'true' : undefined}
                />
                {isGlossy && (
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill={`url(#${defsPrefix}-gloss)`}
                    className="pointer-events-none"
                  />
                )}
                {showTextures && isSelected && (
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill="#10b981"
                    fillOpacity={0.28}
                    className="pointer-events-none"
                  />
                )}
              </g>
            );
          })}

          {/* 2D Front metal drawer sides / rails (visible behind/when fronts hidden) */}
          {frontVisuals.drawerSlides.map((slide) => {
            const drawRailRect = (b: Box3D, tag: string) => (
              <rect
                key={`fr-${slide.id}-${tag}`}
                data-hardware-kind="drawer-slide"
                data-slide-code={slide.slideCode}
                x={frontOriginX + b.minX * sharedScale}
                y={frontOriginY + (H - b.maxY) * sharedScale}
                width={Math.max(2, (b.maxX - b.minX) * sharedScale)}
                height={Math.max(2, (b.maxY - b.minY) * sharedScale)}
                fill="#cbd5e1"
                fillOpacity={0.75}
                stroke="#475569"
                strokeWidth="0.9"
                className="pointer-events-none"
              >
                <title>{`Výsuv ${slide.slideCode} (NL ${slide.nominalLengthMm} mm, H ${slide.sideHeightMm} mm)`}</title>
              </rect>
            );
            return hideFronts ? (
              <g key={`fr-g-${slide.id}`}>
                {drawRailRect(slide.leftRailWorld, 'L')}
                {drawRailRect(slide.rightRailWorld, 'R')}
              </g>
            ) : null;
          })}

          {/* 2D Front hinge opening lines and handles (when fronts are visible) */}
          {!hideFronts &&
            (() => {
              const hingesByDoor = new Map<string, typeof frontVisuals.hinges>();
              for (const h of frontVisuals.hinges) {
                const list = hingesByDoor.get(h.doorPanelId) ?? [];
                list.push(h);
                hingesByDoor.set(h.doorPanelId, list);
              }
              return Array.from(hingesByDoor.entries()).map(([doorId, doorHinges]) => {
                const doorPanel = visible2DPanels.find((p) => p.id === doorId);
                if (!doorPanel) return null;
                const b = doorPanel.bounds3D;
                const xL = frontOriginX + b.minX * sharedScale;
                const xR = frontOriginX + b.maxX * sharedScale;
                const yT = frontOriginY + (H - b.maxY) * sharedScale;
                const yB = frontOriginY + (H - b.minY) * sharedScale;
                const yMid = (yT + yB) / 2;
                const isLeftHinged = doorHinges[0].side === 'left';
                const hingeX = isLeftHinged ? xL : xR;
                const openX = isLeftHinged ? xR : xL;
                return (
                  <g
                    key={`fh-${doorId}`}
                    data-hardware-kind="hinge-swing"
                    className="pointer-events-none"
                  >
                    <polyline
                      points={`${hingeX},${yT} ${openX},${yMid} ${hingeX},${yB}`}
                      fill="none"
                      stroke="#64748b"
                      strokeWidth="0.9"
                      strokeDasharray="4 3"
                    />
                    {doorHinges.map((h) => (
                      <rect
                        key={h.id}
                        data-hardware-kind="hinge-cup"
                        data-hinge-code={h.hingeCode}
                        x={isLeftHinged ? xL + 1 : xR - 5}
                        y={frontOriginY + (H - h.cupCenterWorld.y) * sharedScale - 3}
                        width={4}
                        height={6}
                        fill="#94a3b8"
                        stroke="#334155"
                        strokeWidth="0.6"
                      />
                    ))}
                  </g>
                );
              });
            })()}

          {!hideFronts &&
            frontVisuals.handles.map((handle) => {
              if (handle.holePointsWorld.length >= 2) {
                const p1 = handle.holePointsWorld[0];
                const p2 = handle.holePointsWorld[1];
                return (
                  <line
                    key={`f-hdl-${handle.id}`}
                    data-hardware-kind="handle"
                    data-handle-code={handle.handleCode}
                    x1={frontOriginX + p1.x * sharedScale}
                    y1={frontOriginY + (H - p1.y) * sharedScale}
                    x2={frontOriginX + p2.x * sharedScale}
                    y2={frontOriginY + (H - p2.y) * sharedScale}
                    stroke="#1e293b"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    className="pointer-events-none"
                  >
                    <title>{`${handle.handleName} (${handle.handleCode})`}</title>
                  </line>
                );
              }
              return (
                <circle
                  key={`f-hdl-${handle.id}`}
                  data-hardware-kind="handle"
                  data-handle-code={handle.handleCode}
                  cx={frontOriginX + handle.centerWorld.x * sharedScale}
                  cy={frontOriginY + (H - handle.centerWorld.y) * sharedScale}
                  r={3}
                  fill="#475569"
                  stroke="#0f172a"
                  strokeWidth="0.8"
                  className="pointer-events-none"
                >
                  <title>{`${handle.handleName} (${handle.handleCode})`}</title>
                </circle>
              );
            })}

          {/* 2D Front Shelf Pins (Podpěrky) under adjustable shelves */}
          {adjustableShelfPins2D.map((pin) => {
            const isLocking = pin.code === 'M0100203';
            const py = frontOriginY + (H - pin.y) * sharedScale;
            const xL = frontOriginX + (pin.minX + 3) * sharedScale;
            const xR = frontOriginX + (pin.maxX - 3) * sharedScale;
            return (
              <g
                key={`fp-${pin.id}`}
                data-hardware-kind="shelf-pin"
                data-pin-code={pin.code}
                className="pointer-events-none"
              >
                <title>{`Podpěrka police ${pin.code} (${pin.name})`}</title>
                <circle
                  cx={xL}
                  cy={py}
                  r={2.5}
                  fill={isLocking ? '#93c5fd' : '#e2e8f0'}
                  stroke={isLocking ? '#1d4ed8' : '#334155'}
                  strokeWidth="0.9"
                />
                <circle
                  cx={xR}
                  cy={py}
                  r={2.5}
                  fill={isLocking ? '#93c5fd' : '#e2e8f0'}
                  stroke={isLocking ? '#1d4ed8' : '#334155'}
                  strokeWidth="0.9"
                />
              </g>
            );
          })}

          {/* 2D Front Interior Seam Markers (Excentr) */}
          {interiorSeamMarkers2D.map((m) => (
            <circle
              key={`fm-${m.id}`}
              data-connection-kind={m.kind}
              cx={frontOriginX + m.x * sharedScale}
              cy={frontOriginY + (H - m.y) * sharedScale}
              r={2.2}
              fill="#fef3c7"
              stroke="#b45309"
              strokeWidth="0.8"
              className="pointer-events-none"
            >
              <title>{m.title}</title>
            </circle>
          ))}

          {/* 2D Front Interactive Zone Highlights & Badges */}
          {zones.length > 1 &&
            zones.map((zone, zIdx) => {
              const zx = frontOriginX + zone.bounds3D.minX * sharedScale;
              const zy = frontOriginY + (H - zone.bounds3D.maxY) * sharedScale;
              const zw = Math.max(4, (zone.bounds3D.maxX - zone.bounds3D.minX) * sharedScale);
              const zh = Math.max(4, (zone.bounds3D.maxY - zone.bounds3D.minY) * sharedScale);
              const isSelectedZone = selectedZoneId === zone.id && !selectedPanelId;
              return (
                <g key={`fz-${zone.id}`}>
                  {isSelectedZone && (
                    <rect
                      data-testid="selected-zone-highlight-2d"
                      x={zx + 1.5}
                      y={zy + 1.5}
                      width={Math.max(2, zw - 3)}
                      height={Math.max(2, zh - 3)}
                      fill="#10b981"
                      fillOpacity={0.07}
                      stroke="#059669"
                      strokeWidth="1.4"
                      strokeDasharray="4 2"
                      className="pointer-events-none"
                    />
                  )}
                  {onSelectZone && zw >= 24 && zh >= 24 && (
                    <g
                      role="button"
                      tabIndex={0}
                      aria-label={`Vybrat zónu Z${zIdx + 1}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectZone(zone.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          onSelectZone(zone.id);
                        }
                      }}
                      className="cursor-pointer"
                    >
                      <rect
                        x={zx + 4}
                        y={zy + 4}
                        width={20}
                        height={13}
                        rx={3}
                        fill={isSelectedZone ? '#047857' : '#ffffff'}
                        fillOpacity={0.92}
                        stroke={isSelectedZone ? '#047857' : '#64748b'}
                        strokeWidth="0.9"
                      />
                      <text
                        x={zx + 14}
                        y={zy + 13.5}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontWeight="700"
                        fill={isSelectedZone ? '#ffffff' : '#334155'}
                      >
                        Z{zIdx + 1}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

          <line
            x1={frontOriginX}
            y1={frontOriginY}
            x2={frontOriginX}
            y2={frontOriginY - 22}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={frontOriginX + frontBoxW}
            y1={frontOriginY}
            x2={frontOriginX + frontBoxW}
            y2={frontOriginY - 22}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={frontOriginX}
            y1={frontOriginY - 16}
            x2={frontOriginX + frontBoxW}
            y2={frontOriginY - 16}
            stroke="#1e293b"
            strokeWidth="1"
            markerStart="url(#dim-arrow)"
            markerEnd="url(#dim-arrow)"
          />
          <text
            x={frontOriginX + frontBoxW / 2}
            y={frontOriginY - 21}
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="700"
            fill="#0f172a"
          >
            {W}
          </text>

          {W > tLeft + tRight && zones.length <= 1 && (
            <>
              <line
                x1={frontOriginX + tLeft * sharedScale}
                y1={frontOriginY + frontBoxH * 0.45}
                x2={frontOriginX + (W - tRight) * sharedScale}
                y2={frontOriginY + frontBoxH * 0.45}
                stroke="#475569"
                strokeWidth="0.8"
                markerStart="url(#dim-arrow)"
                markerEnd="url(#dim-arrow)"
              />
              <rect
                x={frontOriginX + frontBoxW / 2 - 22}
                y={frontOriginY + frontBoxH * 0.45 - 8}
                width="44"
                height="14"
                fill="#ffffff"
                fillOpacity="0.9"
              />
              <text
                x={frontOriginX + frontBoxW / 2}
                y={frontOriginY + frontBoxH * 0.45 + 3}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                fill="#334155"
              >
                sv. {Math.round(W - tLeft - tRight)}
              </text>
            </>
          )}

          <line
            x1={frontOriginX}
            y1={frontOriginY}
            x2={frontOriginX - 24}
            y2={frontOriginY}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={frontOriginX}
            y1={frontOriginY + frontBoxH}
            x2={frontOriginX - 24}
            y2={frontOriginY + frontBoxH}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={frontOriginX - 18}
            y1={frontOriginY}
            x2={frontOriginX - 18}
            y2={frontOriginY + frontBoxH}
            stroke="#1e293b"
            strokeWidth="1"
            markerStart="url(#dim-arrow)"
            markerEnd="url(#dim-arrow)"
          />
          <text
            x={frontOriginX - 24}
            y={frontOriginY + frontBoxH / 2}
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="700"
            fill="#0f172a"
            transform={`rotate(-90 ${frontOriginX - 24} ${frontOriginY + frontBoxH / 2})`}
          >
            {H}
          </text>

          {hPlinth > 0 && (
            <g>
              <line
                x1={frontOriginX + frontBoxW}
                y1={frontOriginY + frontBoxH - hPlinth * sharedScale}
                x2={frontOriginX + frontBoxW + 22}
                y2={frontOriginY + frontBoxH - hPlinth * sharedScale}
                stroke="#047857"
                strokeWidth="0.8"
              />
              <line
                x1={frontOriginX + frontBoxW}
                y1={frontOriginY + frontBoxH}
                x2={frontOriginX + frontBoxW + 22}
                y2={frontOriginY + frontBoxH}
                stroke="#047857"
                strokeWidth="0.8"
              />
              <line
                x1={frontOriginX + frontBoxW + 16}
                y1={frontOriginY + frontBoxH - hPlinth * sharedScale}
                x2={frontOriginX + frontBoxW + 16}
                y2={frontOriginY + frontBoxH}
                stroke="#047857"
                strokeWidth="1"
                markerStart="url(#dim-arrow)"
                markerEnd="url(#dim-arrow)"
              />
              <text
                x={frontOriginX + frontBoxW + 24}
                y={frontOriginY + frontBoxH - (hPlinth * sharedScale) / 2 + 3.5}
                fontSize="9.5"
                fontWeight="700"
                fill="#047857"
              >
                {hPlinth}
              </text>
            </g>
          )}
        </g>

        {/* SIDE CROSS-SECTION */}
        <g role="img" aria-label={`Boční řez skříňkou ${cabinet.name}`}>
          <text
            x={sideOriginX + sideBoxW / 2}
            y={38}
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            letterSpacing="0.8"
            fill="#0f172a"
          >
            BOČNÍ ŘEZ A–A (HLOUBKA × VÝŠKA)
          </text>

          <line
            x1={sideOriginX - 20}
            y1={sideOriginY + sideBoxH}
            x2={sideOriginX + sideBoxW + 20}
            y2={sideOriginY + sideBoxH}
            stroke="#64748b"
            strokeWidth="1"
            strokeDasharray="8 3 2 3"
          />

          {cabinet.baseMode === 'nozky' && hPlinth > 0 && (
            <>
              <rect
                x={sideOriginX + Math.min(60, D * 0.15) * sharedScale - 4}
                y={sideOriginY + sideBoxH - hPlinth * sharedScale}
                width={8}
                height={hPlinth * sharedScale}
                fill="#94a3b8"
                fillOpacity={0.35}
                stroke="#475569"
                strokeWidth="0.8"
                strokeDasharray="2 2"
              />
              <rect
                x={
                  sideOriginX +
                  Math.max(D - cabinet.plinth.frontRecessMm - 35, D * 0.7) * sharedScale -
                  4
                }
                y={sideOriginY + sideBoxH - hPlinth * sharedScale}
                width={8}
                height={hPlinth * sharedScale}
                fill="#94a3b8"
                fillOpacity={0.35}
                stroke="#475569"
                strokeWidth="0.8"
                strokeDasharray="2 2"
              />
            </>
          )}

          {orderedForSide.map((panel) => {
            if (panel.role === 'bok-pravy') return null;

            const b = panel.bounds3D;
            const x = sideOriginX + b.minZ * sharedScale;
            const y = sideOriginY + (H - b.maxY) * sharedScale;
            const w = Math.max(2, (b.maxZ - b.minZ) * sharedScale);
            const h = Math.max(2, (b.maxY - b.minY) * sharedScale);
            const isSide = panel.role === 'bok-levy';
            const isVerticalDivider =
              panel.role === 'pricka' && panel.id.includes(':pricka-');
            const isAdjShelf = isAdjustableShelfPanel(panel);
            const isSelected = panel.id === selectedPanelId;
            const patInfo = showTextures ? get2DPanelPatternInfo(panel) : undefined;
            const sideFill = showTextures && patInfo
              ? isSide
                ? `url(#${patInfo.patternId})`
                : isVerticalDivider
                  ? 'none'
                  : patInfo.entry.dominantColorHex
              : isSide || isVerticalDivider
                ? 'none'
                : getPanelFill(panel, isSelected);
            const sideFillOpacity =
              showTextures && patInfo
                ? isSide
                  ? 0.16
                  : isVerticalDivider
                    ? 0
                    : 0.92
                : isSide || isVerticalDivider
                  ? 0
                  : 0.92;

            return (
              <g
                key={panel.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPanel?.(panel.id);
                }}
                className={onSelectPanel ? 'cursor-pointer' : undefined}
              >
                <title>
                  {`${panel.name}: Z=[${b.minZ}..${b.maxZ}], Y=[${b.minY}..${b.maxY}] mm`}
                </title>
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={sideFill}
                  fillOpacity={sideFillOpacity}
                  stroke={getPanelStroke(panel, isSelected)}
                  strokeWidth={isSelected ? 2 : isVerticalDivider ? 0.9 : 1.1}
                  strokeDasharray={isSide ? '6 3' : isVerticalDivider ? '3 3' : undefined}
                  data-panel-id={panel.id}
                  data-panel-material-id={panel.materialId}
                />
                {!isSide && !isVerticalDivider && !isAdjShelf && (
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill="url(#section-hatch)"
                    className="pointer-events-none"
                  />
                )}
              </g>
            );
          })}

          {/* 2D Side metal drawer slides / rails */}
          {frontVisuals.drawerSlides.map((slide) => {
            const b = slide.leftRailWorld;
            return (
              <rect
                key={`sr-${slide.id}`}
                data-hardware-kind="drawer-slide"
                data-slide-code={slide.slideCode}
                x={sideOriginX + b.minZ * sharedScale}
                y={sideOriginY + (H - b.maxY) * sharedScale}
                width={Math.max(2, (b.maxZ - b.minZ) * sharedScale)}
                height={Math.max(2, (b.maxY - b.minY) * sharedScale)}
                fill="#cbd5e1"
                fillOpacity={0.22}
                stroke="#475569"
                strokeWidth="0.9"
                strokeDasharray="3 2"
                className="pointer-events-none"
              >
                <title>{`Výsuv ${slide.slideCode} (NL ${slide.nominalLengthMm} mm, H ${slide.sideHeightMm} mm)`}</title>
              </rect>
            );
          })}

          {/* 2D Side hinge mounting plates & cups */}
          {frontVisuals.hinges.map((hinge) => (
            <g key={`sh-${hinge.id}`} className="pointer-events-none">
              <circle
                data-hardware-kind="hinge-plate"
                data-plate-code={hinge.mountingPlateCode ?? hinge.hingeCode}
                cx={sideOriginX + hinge.plateCenterWorld.z * sharedScale}
                cy={sideOriginY + (H - hinge.plateCenterWorld.y) * sharedScale}
                r={2.4}
                fill="#94a3b8"
                stroke="#334155"
                strokeWidth="0.8"
              />
              {!hideFronts && (
                <circle
                  data-hardware-kind="hinge-cup"
                  data-hinge-code={hinge.hingeCode}
                  cx={sideOriginX + hinge.cupCenterWorld.z * sharedScale}
                  cy={sideOriginY + (H - hinge.cupCenterWorld.y) * sharedScale}
                  r={2.6}
                  fill="#cbd5e1"
                  stroke="#334155"
                  strokeWidth="0.8"
                />
              )}
            </g>
          ))}

          {/* 2D Side handles protruding on +Z */}
          {!hideFronts &&
            frontVisuals.handles.map((handle) => {
              const xBase = sideOriginX + handle.centerWorld.z * sharedScale;
              const xTip = xBase + 16 * sharedScale;
              const ys =
                handle.holePointsWorld.length >= 2
                  ? handle.holePointsWorld.map((pt) => sideOriginY + (H - pt.y) * sharedScale)
                  : [sideOriginY + (H - handle.centerWorld.y) * sharedScale];
              const yMin = Math.min(...ys);
              const yMax = Math.max(...ys);
              return (
                <g
                  key={`s-hdl-${handle.id}`}
                  data-hardware-kind="handle"
                  data-handle-code={handle.handleCode}
                  className="pointer-events-none"
                >
                  <line x1={xBase} y1={yMin} x2={xTip} y2={yMin} stroke="#334155" strokeWidth="1.4" />
                  {yMax !== yMin && (
                    <line x1={xBase} y1={yMax} x2={xTip} y2={yMax} stroke="#334155" strokeWidth="1.4" />
                  )}
                  <line
                    x1={xTip}
                    y1={yMin}
                    x2={xTip}
                    y2={yMax === yMin ? yMin + 0.1 : yMax}
                    stroke="#1e293b"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                </g>
              );
            })}

          {/* 2D Side System 32 pin hole columns */}
          {sideSys32Points.map((pt) => (
            <circle
              key={`s32-${pt.id}`}
              data-connection-kind="sys32"
              cx={sideOriginX + pt.z * sharedScale}
              cy={sideOriginY + (H - pt.y) * sharedScale}
              r={Math.max(1.5, (pt.dia / 2) * sharedScale)}
              fill="#475569"
              fillOpacity={0.78}
              stroke="#0f172a"
              strokeWidth="0.5"
              className="pointer-events-none"
            >
              <title>{pt.title}</title>
            </circle>
          ))}

          {/* 2D Side Shelf Pins (Podpěrky) */}
          {adjustableShelfPins2D.map((pin) => {
            const isLocking = pin.code === 'M0100203';
            const py = sideOriginY + (H - pin.y) * sharedScale;
            return (
              <g
                key={`sp-${pin.id}`}
                data-hardware-kind="shelf-pin"
                data-pin-code={pin.code}
                className="pointer-events-none"
              >
                <title>{`Podpěrka police ${pin.code} (${pin.name})`}</title>
                <circle
                  cx={sideOriginX + pin.zRear * sharedScale}
                  cy={py}
                  r={2.5}
                  fill={isLocking ? '#93c5fd' : '#e2e8f0'}
                  stroke={isLocking ? '#1d4ed8' : '#334155'}
                  strokeWidth="0.9"
                />
                <circle
                  cx={sideOriginX + pin.zFront * sharedScale}
                  cy={py}
                  r={2.5}
                  fill={isLocking ? '#93c5fd' : '#e2e8f0'}
                  stroke={isLocking ? '#1d4ed8' : '#334155'}
                  strokeWidth="0.9"
                />
              </g>
            );
          })}

          {/* 2D Side Interior Excentr Markers */}
          {interiorSeamMarkers2D.map((m) => (
            <circle
              key={`sm-${m.id}`}
              data-connection-kind={m.kind}
              cx={sideOriginX + m.z * sharedScale}
              cy={sideOriginY + (H - m.y) * sharedScale}
              r={2.4}
              fill="#fef3c7"
              stroke="#b45309"
              strokeWidth="0.8"
              className="pointer-events-none"
            >
              <title>{m.title}</title>
            </circle>
          ))}

          <line
            x1={sideOriginX}
            y1={sideOriginY}
            x2={sideOriginX}
            y2={sideOriginY - 22}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={sideOriginX + sideBoxW}
            y1={sideOriginY}
            x2={sideOriginX + sideBoxW}
            y2={sideOriginY - 22}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={sideOriginX}
            y1={sideOriginY - 16}
            x2={sideOriginX + sideBoxW}
            y2={sideOriginY - 16}
            stroke="#1e293b"
            strokeWidth="1"
            markerStart="url(#dim-arrow)"
            markerEnd="url(#dim-arrow)"
          />
          <text
            x={sideOriginX + sideBoxW / 2}
            y={sideOriginY - 21}
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="700"
            fill="#0f172a"
          >
            {D}
          </text>

          {hPlinth > 0 && cabinet.plinth.includeFrontPlinthBoard && cabinet.plinth.frontRecessMm > 0 && (
            <g>
              <line
                x1={sideOriginX + (D - cabinet.plinth.frontRecessMm) * sharedScale}
                y1={sideOriginY + sideBoxH + 10}
                x2={sideOriginX + sideBoxW}
                y2={sideOriginY + sideBoxH + 10}
                stroke="#047857"
                strokeWidth="0.9"
                markerStart="url(#dim-arrow)"
                markerEnd="url(#dim-arrow)"
              />
              <text
                x={sideOriginX + (D - cabinet.plinth.frontRecessMm / 2) * sharedScale}
                y={sideOriginY + sideBoxH + 22}
                textAnchor="middle"
                fontSize="9"
                fontWeight="600"
                fill="#047857"
              >
                {cabinet.plinth.frontRecessMm}
              </text>
            </g>
          )}

          <text
            x={sideOriginX}
            y={sideOriginY + sideBoxH + 22}
            textAnchor="start"
            fontSize="9"
            fill="#64748b"
          >
            Z=0 (zadní)
          </text>
          <text
            x={sideOriginX + sideBoxW}
            y={sideOriginY + sideBoxH - sideBoxH - 4}
            textAnchor="end"
            fontSize="9"
            fill="#64748b"
          >
            Přední Z={D}
          </text>
        </g>

        <g transform={`translate(${margin}, ${sheetH - margin - 62})`}>
          <rect
            x="0"
            y="0"
            width={sheetW - margin * 2}
            height="62"
            fill="#f8fafc"
            stroke="#1e293b"
            strokeWidth="1.2"
          />
          <line x1="250" y1="0" x2="250" y2="62" stroke="#1e293b" strokeWidth="1" />
          <line x1="560" y1="0" x2="560" y2="62" stroke="#1e293b" strokeWidth="1" />
          <line x1="760" y1="0" x2="760" y2="62" stroke="#1e293b" strokeWidth="1" />
          <line
            x1="0"
            y1="31"
            x2={sheetW - margin * 2}
            y2="31"
            stroke="#cbd5e1"
            strokeWidth="0.9"
          />

          <text x="10" y="13" fontSize="8.5" fill="#64748b">
            NÁZEV SKŘÍŇKY / SESTAVA
          </text>
          <text x="10" y="25" fontSize="10.5" fontWeight="700" fill="#0f172a">
            {cabinet.name} ({cabinet.quantity} ks)
          </text>
          <text x="10" y="43" fontSize="8.5" fill="#64748b">
            ROZMĚRY (Š × V × H)
          </text>
          <text x="10" y="55" fontSize="10" fontWeight="700" fill="#0f172a">
            {W} × {H} × {D} mm (sokl {hPlinth} mm)
          </text>

          <text x="260" y="13" fontSize="8.5" fill="#64748b">
            MATERIÁL KORPUSU
          </text>
          <text x="260" y="25" fontSize="9.5" fontWeight="600" fill="#0f172a">
            {carcassMaterial.name}
          </text>
          <text x="260" y="43" fontSize="8.5" fill="#64748b">
            MATERIÁL ZAD
          </text>
          <text x="260" y="55" fontSize="9.5" fontWeight="600" fill="#0f172a">
            {backMaterial.name}
          </text>

          <text x="570" y="13" fontSize="8.5" fill="#64748b">
            KONSTRUKCE
          </text>
          <text x="570" y="25" fontSize="9.5" fill="#0f172a">
            Dno: {geometry.bottomMode} · Horní: {cabinet.topMode}
          </text>
          <text x="570" y="43" fontSize="8.5" fill="#64748b">
            ULOŽENÍ ZAD
          </text>
          <text x="570" y="55" fontSize="9.5" fill="#0f172a">
            {cabinet.back.mode}
            {cabinet.back.useEdgeRabbet ? ' (polodrážka)' : ''}
            {cabinet.back.mode === 'v-drazce' && !cabinet.back.useEdgeRabbet
              ? ` ${cabinet.back.grooveWidthMm}×${cabinet.back.grooveDepthMm} / ods. ${cabinet.back.backInsetMm} mm`
              : ''}
          </text>

          <text x="770" y="13" fontSize="8.5" fill="#64748b">
            JEDNOTKY
          </text>
          <text x="770" y="25" fontSize="10" fontWeight="700" fill="#0f172a">
            mm
          </text>
          <text x="770" y="43" fontSize="8.5" fill="#64748b">
            MĚŘÍTKO
          </text>
          <text x="770" y="55" fontSize="10" fontWeight="600" fill="#0f172a">
            1 : {Math.max(1, Math.round(1 / sharedScale))}
          </text>
        </g>
        </svg>
      </div>
    </div>
  );
}

export function CabinetPreview2D({
  calculation,
  materialsCatalog,
  selectedPanelId,
  onSelectPanel,
  selectedZoneId,
  onSelectZone,
  hideFronts: controlledHideFronts,
  onToggleHideFronts,
  showTextures: controlledShowTextures,
  onToggleShowTextures,
  viewMode: controlledViewMode,
  onViewModeChange,
}: CabinetPreview2DProps) {
  const [internalViewMode, setInternalViewMode] = useState<PreviewViewMode>('3d');
  const [internalHideFronts, setInternalHideFronts] = useState(false);
  const [internalShowTextures, setInternalShowTextures] = useState(true);
  const [failedTextures, setFailedTextures] = useState<Set<string>>(() => new Set());
  const viewMode = controlledViewMode ?? internalViewMode;
  const setViewMode = onViewModeChange ?? setInternalViewMode;
  const hideFronts = controlledHideFronts ?? internalHideFronts;
  const toggleHideFronts = onToggleHideFronts ?? (() => setInternalHideFronts((v) => !v));
  const showTextures = controlledShowTextures ?? internalShowTextures;
  const materialsById = useMemo(() => buildMaterialsMap(materialsCatalog), [materialsCatalog]);
  const markTextureFailed = (path: string) => {
    setFailedTextures((prev) => {
      if (prev.has(path)) return prev;
      const next = new Set(prev);
      next.add(path);
      return next;
    });
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="Přehled skříňky 3D a 2D výkres">
      {controlledViewMode === undefined && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
          <div className="text-xs font-semibold text-slate-800">
            Přehled skříňky ({calculation.geometry.outerWidthMm} ×{' '}
            {calculation.geometry.outerHeightMm} × {calculation.geometry.outerDepthMm} mm)
          </div>
          <div className="flex items-center gap-2">
            <div
              className="flex items-center gap-1"
              role="group"
              aria-label="Přepnutí pohledu skříňky"
            >
              {(
                [
                  { id: '3d', label: '3D pohled' },
                  { id: 'both-2d', label: '2D oba pohledy' },
                ] as const
              ).map((mode) => {
                const active = viewMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setViewMode(mode.id)}
                    className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                      active
                        ? 'bg-emerald-700 text-white'
                        : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
            {controlledShowTextures === undefined && (
              <div
                className="inline-flex rounded border border-slate-300 bg-white p-0.5"
                role="group"
                aria-label="Režim zobrazení materiálů"
              >
                <button
                  type="button"
                  aria-pressed={showTextures}
                  onClick={() =>
                    onToggleShowTextures ? onToggleShowTextures() : setInternalShowTextures(true)
                  }
                  className={`rounded px-2 py-0.5 text-xs font-semibold transition ${
                    showTextures
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Reálné textury
                </button>
                <button
                  type="button"
                  aria-pressed={!showTextures}
                  onClick={() =>
                    onToggleShowTextures ? onToggleShowTextures() : setInternalShowTextures(false)
                  }
                  className={`rounded px-2 py-0.5 text-xs font-semibold transition ${
                    !showTextures
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Technický pohled
                </button>
              </div>
            )}
            <button
              type="button"
              aria-pressed={hideFronts}
              onClick={toggleHideFronts}
              className={`rounded border px-2.5 py-1 text-xs font-semibold transition ${
                hideFronts
                  ? 'border-amber-400 bg-amber-100 text-amber-950'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              Skrýt dvířka a čela
            </button>
          </div>
        </div>
      )}

      {viewMode === '3d' ? (
        <Cabinet3DOrbitView
          calculation={calculation}
          materialsById={materialsById}
          showTextures={showTextures}
          failedTextures={failedTextures}
          onTextureError={markTextureFailed}
          selectedPanelId={selectedPanelId}
          onSelectPanel={onSelectPanel}
          selectedZoneId={selectedZoneId}
          onSelectZone={onSelectZone}
          hideFronts={hideFronts}
        />
      ) : (
        <TechnicalDrawing2D
          calculation={calculation}
          materialsById={materialsById}
          showTextures={showTextures}
          failedTextures={failedTextures}
          onTextureError={markTextureFailed}
          selectedPanelId={selectedPanelId}
          onSelectPanel={onSelectPanel}
          selectedZoneId={selectedZoneId}
          onSelectZone={onSelectZone}
          hideFronts={hideFronts}
        />
      )}
    </section>
  );
}

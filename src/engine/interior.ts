import {
  DEFAULT_DOWEL_EDGE_DEPTH_MM,
  DEFAULT_JOINT_EDGE_OFFSET_MM,
  DEFAULT_MIDDLE_JOINT_THRESHOLD_MM,
} from '../data/hardwareProfiles';
import type {
  CabinetConfig,
  CabinetPartRole,
  CncEdgeName,
  CncFace,
  CncOperation,
  DowelMode,
  EdgeBandingThicknessMm,
  HardwareProfile,
  InteriorJointOverride,
  JointVisibility,
  LayoutNode,
  LayoutSplitHorizontalNode,
  LayoutSplitVerticalNode,
  LayoutZoneNode,
  MaterialItem,
  PanelCncEdges,
  PanelEdgeOverride,
  PanelGrainOrientation,
  SharedDividerPinMode,
  SplitSizingMode,
  System32Config,
  ZoneShelfItem,
} from '../types/cabinet';
import { type CarcassGeometrySummary, resolvePanelMaterialOverride } from './carcass';
import {
  type Box3D,
  type CalculatedPanel,
  computePanelWorldBox3D,
  createCncMachineFrame,
  createPanelFrame3D,
  dotVec,
  faceCoordsToHorni,
  getEdgeOutwardNormalWorld,
  getGrooveLocalBounds3D,
  projectWorldFaceHole,
  roundMm,
  shouldRotateForLibovolne,
  type Vec3,
  vec3,
  worldToLocal,
} from './cnc';
import {
  computeSeamStationsZ,
  createEmptyJoineryHardwareCounts,
  type JoineryHardwareCounts,
  type JointStationZ,
  type MatingHolePair3D,
  mergeJoineryHardwareCounts,
  projectSeamJoinery,
  resolveMatingFaceOnPanel,
} from './joinery';
import type { ValidationIssue } from './validator';

export interface CalculatedZone {
  id: string;
  label?: string;
  bounds3D: Box3D;
  clearWidthMm: number;
  clearHeightMm: number;
  clearDepthMm: number;
  parentDividerPanelIds: string[];
  leftWallPanelId: string | null;
  rightWallPanelId: string | null;
  bottomWallPanelId: string | null;
  topWallPanelId: string | null;
  shelfPanelIds: string[];
  adjustableShelfCount: number;
  fixedShelfCount: number;
}

export interface InteriorBuildResult {
  panels: CalculatedPanel[];
  cncOperations: CncOperation[];
  matingPairs: MatingHolePair3D[];
  hardwareCounts: JoineryHardwareCounts;
  shelfPinCountsByCode: Record<string, number>;
  zones: CalculatedZone[];
  issues: ValidationIssue[];
}

export interface BuildInteriorParams {
  cabinet: CabinetConfig;
  carcassPanels: CalculatedPanel[];
  geometry: CarcassGeometrySummary;
  carcassMaterial: MaterialItem;
  materialsCatalog?: MaterialItem[];
  profile: HardwareProfile;
}

const WORLD_POS_X = vec3(1, 0, 0);
const WORLD_NEG_X = vec3(-1, 0, 0);
const WORLD_POS_Y = vec3(0, 1, 0);
const WORLD_NEG_Y = vec3(0, -1, 0);
const WORLD_POS_Z = vec3(0, 0, 1);
const WORLD_NEG_Z = vec3(0, 0, -1);

const DEFAULT_ADJUSTABLE_SIDE_CLEARANCE_MM = 1;
const DEFAULT_ADJUSTABLE_SETBACK_FRONT_MM = 2;
const DEFAULT_SYSTEM32_FRONT_OFFSET_MM = 50;
const DEFAULT_SYSTEM32_REAR_OFFSET_MM = 50;
const DEFAULT_SYSTEM32_AROUND_SHELF_COUNT = 3;
const DEFAULT_SYSTEM32_EDGE_CLEARANCE_MM = 32;
const OPPOSING_SEAM_AXIS_TOLERANCE_MM = 16;
const MIN_SEAM_HOLE_CLEARANCE_MM = 14;
const EPS = 1e-4;

// ---------------------------------------------------------------------------
// Pure immutable tree helper factories (exported for UI & tests)
// ---------------------------------------------------------------------------

export function createEmptyInteriorZone(id = 'zone-root', label?: string): LayoutZoneNode {
  return {
    id,
    kind: 'zone',
    shelves: [],
    ...(label ? { label } : {}),
  };
}

export function findLayoutNodeById(root: LayoutNode, nodeId: string): LayoutNode | null {
  if (root.id === nodeId) return root;
  if (root.kind === 'zone') return null;
  for (const child of root.children) {
    const found = findLayoutNodeById(child, nodeId);
    if (found) return found;
  }
  return null;
}

function mapLayoutTree(
  node: LayoutNode,
  transform: (current: LayoutNode) => LayoutNode,
): LayoutNode {
  const transformed = transform(node);
  if (transformed !== node) {
    return transformed;
  }
  if (node.kind === 'zone') {
    return node;
  }
  let changed = false;
  const nextChildren = node.children.map((child) => {
    const next = mapLayoutTree(child, transform);
    if (next !== child) changed = true;
    return next;
  });
  if (!changed) return node;
  return { ...node, children: nextChildren };
}

export function splitZoneNode(
  root: LayoutNode,
  targetZoneId: string,
  direction: 'vertical' | 'horizontal',
  options?: {
    count?: number;
    sizingMode?: SplitSizingMode;
    sizes?: number[];
    splitId?: string;
  },
): LayoutNode {
  const count = Math.max(2, Math.round(options?.count ?? 2));
  const sizingMode: SplitSizingMode = options?.sizingMode ?? 'ratio';
  const defaultSizes = Array.from({ length: count }, () => 1);
  const sizes =
    options?.sizes && options.sizes.length === count ? [...options.sizes] : defaultSizes;

  return mapLayoutTree(root, (current) => {
    if (current.id !== targetZoneId || current.kind !== 'zone') {
      return current;
    }
    const splitId = options?.splitId ?? `${targetZoneId}-${direction === 'vertical' ? 'sv' : 'sh'}`;
    const children: LayoutZoneNode[] = Array.from({ length: count }, (_, idx) => ({
      id: `${splitId}-z${idx + 1}`,
      kind: 'zone',
      shelves: idx === 0 ? current.shelves.map((s) => ({ ...s })) : [],
      ...(idx === 0 && current.system32 ? { system32: { ...current.system32 } } : {}),
    }));

    if (direction === 'vertical') {
      const split: LayoutSplitVerticalNode = {
        id: splitId,
        kind: 'split-vertical',
        sizingMode,
        sizes,
        children,
      };
      return split;
    }
    const split: LayoutSplitHorizontalNode = {
      id: splitId,
      kind: 'split-horizontal',
      sizingMode,
      sizes,
      children,
    };
    return split;
  });
}

export function removeSplitNode(
  root: LayoutNode,
  targetSplitId: string,
  keepChildIndex = 0,
): LayoutNode {
  return mapLayoutTree(root, (current) => {
    if (current.id !== targetSplitId || current.kind === 'zone') {
      return current;
    }
    const safeIdx = Math.max(0, Math.min(current.children.length - 1, keepChildIndex));
    return current.children[safeIdx] ?? createEmptyInteriorZone(current.id);
  });
}

export function updateSplitSizes(
  root: LayoutNode,
  targetSplitId: string,
  sizes: number[],
  sizingMode?: SplitSizingMode,
): LayoutNode {
  return mapLayoutTree(root, (current) => {
    if (current.id !== targetSplitId || current.kind === 'zone') {
      return current;
    }
    return {
      ...current,
      sizingMode: sizingMode ?? current.sizingMode,
      sizes: [...sizes],
    };
  });
}

export function updateDividerJointOverride(
  root: LayoutNode,
  targetSplitId: string,
  dividerIndex: number,
  override: InteriorJointOverride | undefined,
): LayoutNode {
  return mapLayoutTree(root, (current) => {
    if (current.id !== targetSplitId || current.kind === 'zone') {
      return current;
    }
    const nextOverrides: Record<number, InteriorJointOverride> = {
      ...(current.dividerJointOverrides ?? {}),
    };
    if (override) {
      nextOverrides[dividerIndex] = { ...override };
    } else {
      delete nextOverrides[dividerIndex];
    }
    return {
      ...current,
      dividerJointOverrides: nextOverrides,
    };
  });
}

export function addShelfToZone(
  root: LayoutNode,
  targetZoneId: string,
  shelf: Omit<ZoneShelfItem, 'id'> & { id?: string },
): LayoutNode {
  return mapLayoutTree(root, (current) => {
    if (current.id !== targetZoneId || current.kind !== 'zone') {
      return current;
    }
    const nextId = shelf.id ?? `${targetZoneId}-shelf-${current.shelves.length + 1}`;
    const newShelf: ZoneShelfItem = {
      ...shelf,
      id: nextId,
    };
    return {
      ...current,
      shelves: [...current.shelves, newShelf],
    };
  });
}

export function updateShelfInZone(
  root: LayoutNode,
  targetZoneId: string,
  shelfId: string,
  patch: Partial<ZoneShelfItem>,
): LayoutNode {
  return mapLayoutTree(root, (current) => {
    if (current.id !== targetZoneId || current.kind !== 'zone') {
      return current;
    }
    return {
      ...current,
      shelves: current.shelves.map((s) => (s.id === shelfId ? { ...s, ...patch } : s)),
    };
  });
}

export function removeShelfFromZone(
  root: LayoutNode,
  targetZoneId: string,
  shelfId: string,
): LayoutNode {
  return mapLayoutTree(root, (current) => {
    if (current.id !== targetZoneId || current.kind !== 'zone') {
      return current;
    }
    return {
      ...current,
      shelves: current.shelves.filter((s) => s.id !== shelfId),
    };
  });
}

export function updateZoneSystem32(
  root: LayoutNode,
  targetZoneId: string,
  patch: Partial<System32Config>,
): LayoutNode {
  return mapLayoutTree(root, (current) => {
    if (current.id !== targetZoneId || current.kind !== 'zone') {
      return current;
    }
    return {
      ...current,
      system32: {
        ...(current.system32 ?? {}),
        ...patch,
      },
    };
  });
}

// ---------------------------------------------------------------------------
// Internal panel instantiation (mirrors carcass.ts grain & ABS edge rules)
// ---------------------------------------------------------------------------

interface SemanticEdgeExposure {
  frontEdge: EdgeBandingThicknessMm;
  rearEdge: EdgeBandingThicknessMm;
  positiveSecondaryEdge: EdgeBandingThicknessMm;
  negativeSecondaryEdge: EdgeBandingThicknessMm;
  primaryFrontNormal: Vec3;
  primaryRearNormal: Vec3;
  positiveSecondaryNormal: Vec3;
  negativeSecondaryNormal: Vec3;
}

function resolveInteriorPanelRotation(params: {
  panelKey: string;
  role: CabinetPartRole;
  isVerticalCanonical: boolean;
  cabinet: CabinetConfig;
  material: MaterialItem;
  spanU: number;
  spanV: number;
}): { grainOrientation: PanelGrainOrientation; rotate90: boolean } {
  const { panelKey, role, isVerticalCanonical, cabinet, material, spanU, spanV } = params;
  const explicitOverride =
    cabinet.panelKeyGrainOverrides?.[panelKey] ?? cabinet.panelGrainOverrides[role];

  let effectiveOrientation: PanelGrainOrientation;
  if (explicitOverride) {
    effectiveOrientation = explicitOverride;
  } else if (material.defaultGrainDirection === 'libovolne') {
    effectiveOrientation = 'libovolne';
  } else if (isVerticalCanonical) {
    effectiveOrientation = cabinet.grainOrientation;
  } else {
    effectiveOrientation = cabinet.grainOrientation === 'libovolne' ? 'libovolne' : 'vodorovne';
  }

  if (effectiveOrientation === 'libovolne') {
    return {
      grainOrientation: 'libovolne',
      rotate90: shouldRotateForLibovolne(spanU, spanV, material),
    };
  }

  if (isVerticalCanonical) {
    return {
      grainOrientation: effectiveOrientation,
      rotate90: effectiveOrientation === 'vodorovne',
    };
  }

  return {
    grainOrientation: effectiveOrientation,
    rotate90: effectiveOrientation === 'svisle',
  };
}

function resolveInteriorPanelEdges(params: {
  material: MaterialItem;
  frame: CalculatedPanel['frame3D'];
  exposure: SemanticEdgeExposure;
  override?: PanelEdgeOverride;
}): PanelCncEdges {
  const { material, frame, exposure, override } = params;
  const isThinBoard = material.thicknessMm < 8;

  const frontVal = override?.frontMm ?? (isThinBoard ? 0 : exposure.frontEdge);
  const rearVal = override?.backMm ?? (isThinBoard ? 0 : exposure.rearEdge);
  const posSecVal = override?.topOrLeftMm ?? (isThinBoard ? 0 : exposure.positiveSecondaryEdge);
  const negSecVal =
    override?.bottomOrRightMm ?? (isThinBoard ? 0 : exposure.negativeSecondaryEdge);

  const mapSingleEdge = (edge: CncEdgeName): EdgeBandingThicknessMm => {
    const outNormal = getEdgeOutwardNormalWorld(frame, edge);
    if (dotVec(outNormal, exposure.primaryFrontNormal) > 0.99) return frontVal;
    if (dotVec(outNormal, exposure.primaryRearNormal) > 0.99) return rearVal;
    if (dotVec(outNormal, exposure.positiveSecondaryNormal) > 0.99) return posSecVal;
    if (dotVec(outNormal, exposure.negativeSecondaryNormal) > 0.99) return negSecVal;
    return 0;
  };

  return {
    hrana1Mm: override?.hrana1Mm ?? mapSingleEdge('Hrana 1'),
    hrana2Mm: override?.hrana2Mm ?? mapSingleEdge('Hrana 2'),
    hrana3Mm: override?.hrana3Mm ?? mapSingleEdge('Hrana 3'),
    hrana4Mm: override?.hrana4Mm ?? mapSingleEdge('Hrana 4'),
  };
}

function lookupInteriorEdgeOverride(
  cabinet: CabinetConfig,
  panelKey: string,
  role: CabinetPartRole,
): PanelEdgeOverride | undefined {
  if (!cabinet.panelEdgeOverrides) return undefined;
  return cabinet.panelEdgeOverrides[panelKey] ?? cabinet.panelEdgeOverrides[role];
}

function instantiateInteriorPanel(params: {
  cabinet: CabinetConfig;
  panelKey: string;
  role: CabinetPartRole;
  isVerticalCanonical: boolean;
  name: string;
  material: MaterialItem;
  baseOrigin: Vec3;
  axisU: Vec3;
  spanU: number;
  axisV: Vec3;
  spanV: number;
  exposure: SemanticEdgeExposure;
}): CalculatedPanel {
  const {
    cabinet,
    panelKey,
    role,
    isVerticalCanonical,
    name,
    material,
    baseOrigin,
    axisU,
    spanU,
    axisV,
    spanV,
    exposure,
  } = params;

  const { grainOrientation, rotate90 } = resolveInteriorPanelRotation({
    panelKey,
    role,
    isVerticalCanonical,
    cabinet,
    material,
    spanU,
    spanV,
  });

  const { frame, lengthMm, widthMm } = createPanelFrame3D({
    baseOrigin,
    axisU,
    spanU,
    axisV,
    spanV,
    rotate90,
  });

  const override = lookupInteriorEdgeOverride(cabinet, panelKey, role);
  const edges = resolveInteriorPanelEdges({
    material,
    frame,
    exposure,
    override,
  });

  const cutLengthMm = roundMm(lengthMm - edges.hrana4Mm - edges.hrana2Mm);
  const cutWidthMm = roundMm(widthMm - edges.hrana1Mm - edges.hrana3Mm);
  const bounds3D = computePanelWorldBox3D(frame, lengthMm, widthMm, material.thicknessMm);
  const cncMachine = createCncMachineFrame(frame, lengthMm, widthMm, edges);

  return {
    id: `${cabinet.id}:${panelKey}`,
    cabinetId: cabinet.id,
    role,
    name,
    materialId: material.id,
    materialName: material.name,
    lengthMm,
    widthMm,
    thicknessMm: material.thicknessMm,
    cutLengthMm,
    cutWidthMm,
    grainOrientation,
    isRotated90: rotate90,
    edges,
    quantity: 1,
    frame3D: frame,
    ...cncMachine,
    bounds3D,
    cncOperations: [],
    materialMaxX: material.maxX,
    materialMaxY: material.maxY,
  };
}

// ---------------------------------------------------------------------------
// Split sizing & seam station stagger helpers
// ---------------------------------------------------------------------------

function computeSplitSpans(params: {
  totalSpan: number;
  dividerThicknesses: number[];
  childCount: number;
  sizingMode: SplitSizingMode;
  sizes: number[];
}): { spans: number[]; overflow: boolean } {
  const { totalSpan, dividerThicknesses, childCount, sizingMode, sizes } = params;
  if (childCount <= 1) {
    return { spans: [roundMm(totalSpan)], overflow: totalSpan <= 0 };
  }

  const dividersTotal = dividerThicknesses.reduce((sum, t) => sum + t, 0);
  const availSpan = roundMm(totalSpan - dividersTotal);
  if (availSpan <= 0) {
    return { spans: [], overflow: true };
  }

  if (sizingMode === 'ratio') {
    const weights = Array.from({ length: childCount }, (_, i) => {
      const raw = sizes[i];
      return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1;
    });
    const totalWeight = weights.reduce((acc, w) => acc + w, 0);
    const spans: number[] = [];
    let consumed = 0;
    for (let i = 0; i < childCount - 1; i += 1) {
      const w = roundMm(availSpan * (weights[i] / totalWeight));
      spans.push(w);
      consumed = roundMm(consumed + w);
    }
    const last = roundMm(availSpan - consumed);
    spans.push(last);
    return { spans, overflow: spans.some((s) => s <= 0) };
  }

  // 'fixed-mm': honor fixed widths/heights for children 0..n-2; last child absorbs remaining span
  const spans: number[] = [];
  let consumed = 0;
  for (let i = 0; i < childCount - 1; i += 1) {
    const raw = sizes[i];
    const w =
      typeof raw === 'number' && Number.isFinite(raw) && raw > 0
        ? roundMm(raw)
        : roundMm(availSpan / childCount);
    spans.push(w);
    consumed = roundMm(consumed + w);
  }
  const last = roundMm(availSpan - consumed);
  if (last <= 0) {
    return { spans: [], overflow: true };
  }
  spans.push(last);
  return { spans, overflow: spans.some((s) => s <= 0) };
}

function collectStationZs(stations: JointStationZ[]): number[] {
  const zs: number[] = [];
  for (const s of stations) {
    zs.push(s.dowelZ);
    if (s.fastenerZ !== null) {
      zs.push(s.fastenerZ);
    }
  }
  return zs;
}

function areStationsSafe(
  candidate: JointStationZ[],
  zMin: number,
  zMax: number,
  opposingZs: number[],
  minMarginMm = 16,
): boolean {
  const zs = collectStationZs(candidate);
  if (zs.length === 0) return false;

  for (let i = 0; i < zs.length; i += 1) {
    const z = zs[i];
    if (z < zMin + minMarginMm - EPS || z > zMax - minMarginMm + EPS) {
      return false;
    }
    for (let j = i + 1; j < zs.length; j += 1) {
      if (Math.abs(z - zs[j]) < MIN_SEAM_HOLE_CLEARANCE_MM - EPS) {
        return false;
      }
    }
    for (const oppZ of opposingZs) {
      if (Math.abs(z - oppZ) < MIN_SEAM_HOLE_CLEARANCE_MM - EPS) {
        return false;
      }
    }
  }
  return true;
}

function computeStaggeredSeamStationsZ(params: {
  baseStations: JointStationZ[];
  zMin: number;
  zMax: number;
  spacingMm: number;
  hasFastener: boolean;
  opposingZs: number[];
}): JointStationZ[] {
  const { baseStations, zMin, zMax, spacingMm, hasFastener, opposingZs } = params;
  const shiftInward = (stations: JointStationZ[], delta: number): JointStationZ[] => {
    const zMid = (zMin + zMax) / 2;
    return stations.map((st, idx) => {
      const center = st.fastenerZ !== null ? (st.fastenerZ + st.dowelZ) / 2 : st.dowelZ;
      let sign: number;
      if (stations.length === 1) {
        sign = 1;
      } else if (idx === 0) {
        sign = 1; // rear pair shifts inward (+Z)
      } else if (idx === stations.length - 1) {
        sign = -1; // front pair shifts inward (-Z)
      } else {
        sign = center <= zMid ? 1 : -1;
      }
      return {
        fastenerZ: st.fastenerZ === null ? null : roundMm(st.fastenerZ + sign * delta),
        dowelZ: roundMm(st.dowelZ + sign * delta),
      };
    });
  };

  const shiftUniform = (stations: JointStationZ[], delta: number): JointStationZ[] =>
    stations.map((st) => ({
      fastenerZ: st.fastenerZ === null ? null : roundMm(st.fastenerZ + delta),
      dowelZ: roundMm(st.dowelZ + delta),
    }));

  // 1. Try System 32 inward stagger (+32 mm for dowel-only, +64 mm for fastener+dowel to clear the 32 mm pair)
  const candidates: JointStationZ[][] = [];
  if (!hasFastener) {
    candidates.push(
      shiftInward(baseStations, 32),
      shiftUniform(baseStations, 32),
      shiftUniform(baseStations, -32),
      shiftInward(baseStations, 16),
      shiftUniform(baseStations, 16),
    );
  } else {
    candidates.push(
      shiftInward(baseStations, spacingMm + 32), // +64 mm inward keeps full 32 mm System 32 grid & >= 32 mm clearance
      shiftUniform(baseStations, spacingMm + 32),
      shiftInward(baseStations, 16), // half-pitch 16 mm stagger works on shallow cabinets (D = 250..330 mm)
      shiftUniform(baseStations, 16),
      shiftUniform(baseStations, -16),
      shiftInward(baseStations, 32),
    );
  }

  for (const cand of candidates) {
    if (areStationsSafe(cand, zMin, zMax, opposingZs, 16)) {
      return cand;
    }
  }

  // Fallback for very narrow seams: single centered pair offset cleanly from opposingZs
  const zMid = roundMm((zMin + zMax) / 2);
  const pitch = Math.min(spacingMm, Math.max(16, roundMm((zMax - zMin) / 3)));
  for (const offset of [0, 16, -16, 32, -32, 48, -48, 24, -24]) {
    const single: JointStationZ[] = hasFastener
      ? [{ fastenerZ: roundMm(zMid + offset - pitch / 2), dowelZ: roundMm(zMid + offset + pitch / 2) }]
      : [{ fastenerZ: null, dowelZ: roundMm(zMid + offset) }];
    if (areStationsSafe(single, zMin, zMax, opposingZs, 12)) {
      return single;
    }
  }

  return shiftInward(baseStations, 16);
}

// ---------------------------------------------------------------------------
// Pending seams & System 32 pin hole collision checks
// ---------------------------------------------------------------------------

interface PendingInteriorSeam {
  jointId: string;
  edgePanel: CalculatedPanel;
  facePanel: CalculatedPanel;
  /** Shared axis coordinate (world Y for horizontal panels meeting vertical walls; world X for vertical dividers meeting horizontal walls) */
  axisCoord: number;
  matingFace: CncFace;
  seamPointAtZ: (z: number) => Vec3;
  inwardIntoEdgePanel: Vec3;
  zMin: number;
  zMax: number;
  override?: InteriorJointOverride;
  isHorizontalEdgePanel: boolean;
}

interface PendingPinHole {
  zoneId: string;
  wallPanel: CalculatedPanel;
  face: CncFace;
  worldX: number;
  worldY: number;
  worldZ: number;
  diameterMm: number;
  requestedDepthMm: number;
  sharedDividerPinMode: SharedDividerPinMode;
  zoneMinZ: number;
  zoneMaxZ: number;
  column: 'rear' | 'front';
}

function resolveInteriorJointMode(
  cabinet: CabinetConfig,
  override?: InteriorJointOverride,
): { fastenerKind: 'excentr' | 'konfirmat' | 'none'; dowelMode: DowelMode } {
  const dowelMode: DowelMode = override?.dowelMode ?? cabinet.joinery.dowelMode;

  if (override?.visibility) {
    return {
      fastenerKind: override.visibility === 'Viditelná' ? 'excentr' : 'konfirmat',
      dowelMode,
    };
  }
  if (override?.method === 'kolik') {
    return { fastenerKind: 'none', dowelMode };
  }
  if (override?.method === 'konfirmat') {
    return { fastenerKind: 'konfirmat', dowelMode };
  }
  if (override?.method === 'excentr-kolik') {
    return { fastenerKind: 'excentr', dowelMode };
  }

  if (cabinet.joinery.method === 'kolik') {
    return { fastenerKind: 'none', dowelMode };
  }
  const globalVis: JointVisibility =
    cabinet.joinery.visibility ??
    (cabinet.joinery.method === 'konfirmat' ? 'Skrytá' : 'Viditelná');
  return {
    fastenerKind: globalVis === 'Viditelná' ? 'excentr' : 'konfirmat',
    dowelMode,
  };
}

function resolveInteriorCamHousingFace(
  cabinet: CabinetConfig,
  isHorizontalEdgePanel: boolean,
  override?: InteriorJointOverride,
): CncFace {
  const mode = override?.camHousingFace ?? cabinet.joinery.camHousingFaceMode ?? 'auto';
  if (mode === 'horni' || mode === 'Horní') return 'Horní';
  if (mode === 'spodni' || mode === 'Spodní') return 'Spodní';
  // Hide ø15 cam housing on the underside (Spodní) of horizontal shelves & fixed horizontal dividers
  return isHorizontalEdgePanel ? 'Spodní' : 'Horní';
}

function wouldPinCollideWithExistingOps(
  panel: CalculatedPanel,
  worldPoint: Vec3,
  face: CncFace,
  through: boolean,
  diameterMm: number,
  depthMm: number,
): boolean {
  const local = worldToLocal(panel.cncFrame3D, worldPoint);
  const xHorni = roundMm(local.xHorni);
  const yHorni = roundMm(local.yHorni);
  const radius = diameterMm / 2;

  if (
    xHorni - radius < -EPS ||
    xHorni + radius > panel.cncLengthMm + EPS ||
    yHorni - radius < -EPS ||
    yHorni + radius > panel.cncWidthMm + EPS
  ) {
    return true;
  }

  const zMin = through
    ? 0
    : face === 'Horní'
      ? Math.max(0, panel.thicknessMm - depthMm)
      : 0;
  const zMax = through
    ? panel.thicknessMm
    : face === 'Horní'
      ? panel.thicknessMm
      : Math.min(panel.thicknessMm, depthMm);

  for (const op of panel.cncOperations) {
    if (op.Typ === 'Průchozí' || op.Typ === 'Neprůchozí') {
      const otherRadius = (op.Ø ?? 0) / 2;
      const otherHorni = faceCoordsToHorni(op.Plocha, op.X, op.Y, panel.cncWidthMm);
      const distXY = Math.hypot(xHorni - otherHorni.xHorni, yHorni - otherHorni.yHorni);
      if (distXY >= radius + otherRadius + 1) continue;

      const otherThrough = op.Typ === 'Průchozí';
      const otherDepth = otherThrough ? panel.thicknessMm : (op['d / hl'] ?? 0);
      const sameFaceOrThrough = face === op.Plocha || through || otherThrough;
      const opposingExceeds = face !== op.Plocha && depthMm + otherDepth > panel.thicknessMm - EPS;
      if (sameFaceOrThrough || opposingExceeds) {
        return true;
      }
    } else if (op.Typ === 'Jen vrtání' || op.Typ === 'Kolík 8x35') {
      const otherRadius = (op.Ø ?? 0) / 2;
      const otherZCenter = op.Z ?? panel.thicknessMm / 2;
      const otherZMin = otherZCenter - otherRadius;
      const otherZMax = otherZCenter + otherRadius;
      if (Math.min(zMax, otherZMax) - Math.max(zMin, otherZMin) <= EPS) continue;

      const otherDepth = op.Typ === 'Kolík 8x35' ? 20 : (op['d / hl'] ?? 0);
      const edge = (op.Hrana as CncEdgeName | null) ?? 'Hrana 1';
      let xSegMin = op.X;
      let xSegMax = op.X;
      let ySegMin = op.Y;
      let ySegMax = op.Y;
      if (edge === 'Hrana 1') {
        ySegMin = 0;
        ySegMax = otherDepth;
      } else if (edge === 'Hrana 3') {
        ySegMin = panel.cncWidthMm - otherDepth;
        ySegMax = panel.cncWidthMm;
      } else if (edge === 'Hrana 4') {
        xSegMin = 0;
        xSegMax = otherDepth;
      } else if (edge === 'Hrana 2') {
        xSegMin = panel.cncLengthMm - otherDepth;
        xSegMax = panel.cncLengthMm;
      }
      const clampedX = Math.max(xSegMin, Math.min(xHorni, xSegMax));
      const clampedY = Math.max(ySegMin, Math.min(yHorni, ySegMax));
      if (Math.hypot(xHorni - clampedX, yHorni - clampedY) < radius + otherRadius + 1) {
        return true;
      }
    } else if (op.Typ === 'Řezání drážky') {
      const g = getGrooveLocalBounds3D(panel, op);
      if (Math.min(zMax, g.maxZ) - Math.max(zMin, g.minZ) <= EPS) continue;
      const clampedX = Math.max(g.minX, Math.min(xHorni, g.maxX));
      const clampedY = Math.max(g.minY, Math.min(yHorni, g.maxY));
      if (Math.hypot(xHorni - clampedX, yHorni - clampedY) < radius + 1) {
        return true;
      }
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// Main Interior Layout Builder
// ---------------------------------------------------------------------------

interface WallContext {
  leftWall: CalculatedPanel | null;
  rightWall: CalculatedPanel | null;
  bottomWall: CalculatedPanel | null;
  topWalls: CalculatedPanel[];
  parentDividerPanelIds: string[];
}

/**
 * Pure TypeScript recursive 2D/3D interior layout engine:
 * - Evaluates `cabinet.interior` (`zone`, `split-vertical` -> `Příčka`, `split-horizontal` -> `Pevná přepážka`)
 * - Generates fixed shelves (`Pevná police`) and adjustable shelves (`Přestavitelná police`)
 * - Projects `0.0 mm`-aligned 3D joinery onto carcass walls & interior dividers with automatic
 *   opposing-side stagger & Excentr selection on shared dividers
 * - Generates System 32 `Ø 5 mm` pin rows with `'shallow-8mm' | 'through' | 'stagger-z'` shared-divider modes
 * - Aggregates shelf-pin SKU quantities (`M0100121` / `M0100203`) and interior joinery hardware counts
 */
export function buildInteriorLayout(params: BuildInteriorParams): InteriorBuildResult {
  const { cabinet, carcassPanels, geometry, carcassMaterial, materialsCatalog, profile } = params;

  const byKey = new Map<string, CalculatedPanel>();
  for (const panel of carcassPanels) {
    const shortKey = panel.id.slice(cabinet.id.length + 1);
    byKey.set(shortKey, panel);
  }

  const bokLevy = byKey.get('bok-levy') ?? null;
  const bokPravy = byKey.get('bok-pravy') ?? null;
  const dno = byKey.get('dno') ?? null;
  const puda = byKey.get('puda') ?? null;
  const trnozPredni = byKey.get('trnoz-predni') ?? null;
  const trnozZadni = byKey.get('trnoz-zadni') ?? null;
  const zada = byKey.get('zada') ?? null;

  const minX = bokLevy ? bokLevy.bounds3D.maxX : geometry.tLeft;
  const maxX = bokPravy ? bokPravy.bounds3D.minX : roundMm(cabinet.widthMm - geometry.tRight);
  const minY = dno ? dno.bounds3D.maxY : roundMm(geometry.plinthHeightMm + geometry.tBottom);
  const maxY = puda ? puda.bounds3D.minY : roundMm(cabinet.heightMm - geometry.tTop);

  const rearGrooveFrontZ = geometry.hasBackGrooveOrRabbet
    ? roundMm(geometry.backCenterlineZMm + geometry.backCutWidthZMm / 2)
    : 0;
  const backFrontZ = zada ? zada.bounds3D.maxZ : geometry.carcassRearZMm;
  const minZ = roundMm(Math.max(backFrontZ, rearGrooveFrontZ));
  const maxZ = roundMm(geometry.interiorFrontZMm ?? cabinet.depthMm);

  const rootBounds: Box3D = { minX, maxX, minY, maxY, minZ, maxZ };
  const rootTopWalls: CalculatedPanel[] = puda
    ? [puda]
    : [trnozPredni, trnozZadni].filter((p): p is CalculatedPanel => p !== null);

  // Backward-compatible fast path when cabinet.interior is omitted
  if (!cabinet.interior) {
    return {
      panels: [],
      cncOperations: [],
      matingPairs: [],
      hardwareCounts: createEmptyJoineryHardwareCounts(),
      shelfPinCountsByCode: {},
      zones: [
        {
          id: 'zone-root',
          bounds3D: rootBounds,
          clearWidthMm: roundMm(maxX - minX),
          clearHeightMm: roundMm(maxY - minY),
          clearDepthMm: roundMm(maxZ - minZ),
          parentDividerPanelIds: [],
          leftWallPanelId: bokLevy?.id ?? null,
          rightWallPanelId: bokPravy?.id ?? null,
          bottomWallPanelId: dno?.id ?? null,
          topWallPanelId: rootTopWalls[0]?.id ?? null,
          shelfPanelIds: [],
          adjustableShelfCount: 0,
          fixedShelfCount: 0,
        },
      ],
      issues: [],
    };
  }

  const edgeDefaults = cabinet.defaultEdgeBanding;
  const edgeOffsetMm = cabinet.joinery.edgeOffsetMm ?? DEFAULT_JOINT_EDGE_OFFSET_MM;
  const middleJointThresholdMm =
    cabinet.joinery.middleJointThresholdMm ?? DEFAULT_MIDDLE_JOINT_THRESHOLD_MM;
  const spacingMm = cabinet.joinery.fastenerDowelSpacingMm ?? profile.system32PitchMm;
  const dowelEdgeDepthMm =
    cabinet.joinery.dowelEdgeDepthMm > 0
      ? cabinet.joinery.dowelEdgeDepthMm
      : profile.defaultDowelEdgeDepthMm || DEFAULT_DOWEL_EDGE_DEPTH_MM;

  const panels: CalculatedPanel[] = [];
  const zones: CalculatedZone[] = [];
  const issues: ValidationIssue[] = [];
  const pendingSeams: PendingInteriorSeam[] = [];
  const pendingPinHoles: PendingPinHole[] = [];
  const shelfPinCountsByCode: Record<string, number> = {};

  let verticalDividerCounter = 0;
  let horizontalDividerCounter = 0;
  let fixedShelfCounter = 0;
  let adjustableShelfCounter = 0;

  const addShelfPinCount = (code: string, qty: number): void => {
    if (!code || qty <= 0) return;
    shelfPinCountsByCode[code] = (shelfPinCountsByCode[code] ?? 0) + qty;
  };

  const pushPendingSeam = (paramsSeam: Omit<PendingInteriorSeam, 'matingFace'>): void => {
    const sampleZ = roundMm((paramsSeam.zMin + paramsSeam.zMax) / 2);
    const sampleWorld = paramsSeam.seamPointAtZ(sampleZ);
    const matingFace = resolveMatingFaceOnPanel(paramsSeam.facePanel, sampleWorld);
    pendingSeams.push({
      ...paramsSeam,
      matingFace,
    });
  };

  const visitNode = (node: LayoutNode, bounds: Box3D, walls: WallContext): void => {
    const clearW = roundMm(bounds.maxX - bounds.minX);
    const clearH = roundMm(bounds.maxY - bounds.minY);
    const clearD = roundMm(bounds.maxZ - bounds.minZ);

    if (clearW <= 0 || clearH <= 0 || clearD <= 0) {
      issues.push({
        code: 'PANEL_INVALID_DIMENSIONS',
        severity: 'error',
        cabinetId: cabinet.id,
        message: `Vnitřní zóna „${node.label ?? node.id}“ má neplatné světlé rozměry (${clearW} × ${clearH} × ${clearD} mm).`,
      });
      return;
    }

    if (node.kind === 'split-vertical') {
      const childCount = node.children.length;
      if (childCount === 0) return;
      if (childCount === 1) {
        visitNode(node.children[0], bounds, walls);
        return;
      }

      const dividerKeys = Array.from(
        { length: childCount - 1 },
        (_, idx) => `pricka-${verticalDividerCounter + idx + 1}`,
      );
      const dividerMaterials = dividerKeys.map((key) =>
        resolvePanelMaterialOverride(cabinet, key, carcassMaterial, materialsCatalog),
      );

      const { spans, overflow } = computeSplitSpans({
        totalSpan: clearW,
        dividerThicknesses: dividerMaterials.map((m) => m.thicknessMm),
        childCount,
        sizingMode: node.sizingMode,
        sizes: node.sizes,
      });

      if (overflow) {
        issues.push({
          code: 'PANEL_INVALID_DIMENSIONS',
          severity: 'error',
          cabinetId: cabinet.id,
          message: `Svislé dělení „${node.label ?? node.id}“ přesahuje dostupnou vnitřní šířku korpusu (${clearW} mm).`,
        });
        return;
      }

      // First instantiate all vertical dividers between adjacent children
      const dividerPanels: CalculatedPanel[] = [];
      const childRanges: Array<{ minX: number; maxX: number }> = [];
      let cursorX = bounds.minX;

      for (let i = 0; i < childCount; i += 1) {
        const childMinX = cursorX;
        const childMaxX = roundMm(cursorX + spans[i]);
        childRanges.push({ minX: childMinX, maxX: childMaxX });

        if (i < childCount - 1) {
          verticalDividerCounter += 1;
          const panelKey = `pricka-${verticalDividerCounter}`;
          const divName = `Příčka ${verticalDividerCounter}`;
          const divMat = dividerMaterials[i];
          const tDiv = divMat.thicknessMm;
          const xDiv = childMaxX;

          const divider = instantiateInteriorPanel({
            cabinet,
            panelKey,
            role: 'pricka',
            isVerticalCanonical: true,
            name: divName,
            material: divMat,
            baseOrigin: vec3(xDiv, bounds.minY, bounds.minZ),
            axisU: WORLD_POS_Y,
            spanU: clearH,
            axisV: WORLD_POS_Z,
            spanV: clearD,
            exposure: {
              frontEdge: edgeDefaults.frontMm,
              rearEdge: 0,
              positiveSecondaryEdge: 0,
              negativeSecondaryEdge: 0,
              primaryFrontNormal: WORLD_POS_Z,
              primaryRearNormal: WORLD_NEG_Z,
              positiveSecondaryNormal: WORLD_POS_Y,
              negativeSecondaryNormal: WORLD_NEG_Y,
            },
          });

          panels.push(divider);
          dividerPanels.push(divider);

          const jointOverride = node.dividerJointOverrides?.[i];
          const xMid = roundMm(xDiv + tDiv / 2);

          // Bottom seam of vertical divider -> bottomWall (Dno or Pevná přepážka)
          if (walls.bottomWall) {
            const zMinSeam = Math.max(divider.bounds3D.minZ, walls.bottomWall.bounds3D.minZ);
            const zMaxSeam = Math.min(divider.bounds3D.maxZ, walls.bottomWall.bounds3D.maxZ);
            if (zMaxSeam - zMinSeam >= 24) {
              pushPendingSeam({
                jointId: `${panelKey}-dole`,
                edgePanel: divider,
                facePanel: walls.bottomWall,
                axisCoord: xMid,
                seamPointAtZ: (z) => vec3(xMid, bounds.minY, z),
                inwardIntoEdgePanel: WORLD_POS_Y,
                zMin: zMinSeam,
                zMax: zMaxSeam,
                override: jointOverride,
                isHorizontalEdgePanel: false,
              });
            }
          }

          // Top seam(s) of vertical divider -> Půda / Pevná přepážka / Trnože
          walls.topWalls.forEach((topWall, twIdx) => {
            const isGroovedRearStretcher =
              topWall.role === 'trnoz' &&
              topWall.id.endsWith(':trnoz-zadni') &&
              geometry.topHasBackGroove;
            const safeTopMinZ = isGroovedRearStretcher
              ? Math.max(
                  topWall.bounds3D.minZ,
                  roundMm(geometry.backCenterlineZMm + geometry.backCutWidthZMm / 2 + 2),
                )
              : topWall.bounds3D.minZ;
            const zMinSeam = Math.max(divider.bounds3D.minZ, safeTopMinZ);
            const zMaxSeam = Math.min(divider.bounds3D.maxZ, topWall.bounds3D.maxZ);
            if (zMaxSeam - zMinSeam >= 24) {
              pushPendingSeam({
                jointId:
                  walls.topWalls.length > 1
                    ? `${panelKey}-nahore-${twIdx + 1}`
                    : `${panelKey}-nahore`,
                edgePanel: divider,
                facePanel: topWall,
                axisCoord: xMid,
                seamPointAtZ: (z) => vec3(xMid, bounds.maxY, z),
                inwardIntoEdgePanel: WORLD_NEG_Y,
                zMin: zMinSeam,
                zMax: zMaxSeam,
                override: jointOverride,
                isHorizontalEdgePanel: false,
              });
            }
          });

          cursorX = roundMm(xDiv + tDiv);
        }
      }

      // Recurse into each child column left-to-right
      for (let i = 0; i < childCount; i += 1) {
        const leftWall = i === 0 ? walls.leftWall : dividerPanels[i - 1];
        const rightWall = i === childCount - 1 ? walls.rightWall : dividerPanels[i];
        const parentIds = [...walls.parentDividerPanelIds];
        if (i > 0) parentIds.push(dividerPanels[i - 1].id);
        if (i < childCount - 1) parentIds.push(dividerPanels[i].id);

        visitNode(
          node.children[i],
          {
            ...bounds,
            minX: childRanges[i].minX,
            maxX: childRanges[i].maxX,
          },
          {
            leftWall,
            rightWall,
            bottomWall: walls.bottomWall,
            topWalls: walls.topWalls,
            parentDividerPanelIds: parentIds,
          },
        );
      }
      return;
    }

    if (node.kind === 'split-horizontal') {
      const childCount = node.children.length;
      if (childCount === 0) return;
      if (childCount === 1) {
        visitNode(node.children[0], bounds, walls);
        return;
      }

      const dividerKeys = Array.from(
        { length: childCount - 1 },
        (_, idx) => `pevna-prepazka-${horizontalDividerCounter + idx + 1}`,
      );
      const dividerMaterials = dividerKeys.map((key) =>
        resolvePanelMaterialOverride(cabinet, key, carcassMaterial, materialsCatalog),
      );

      const { spans, overflow } = computeSplitSpans({
        totalSpan: clearH,
        dividerThicknesses: dividerMaterials.map((m) => m.thicknessMm),
        childCount,
        sizingMode: node.sizingMode,
        sizes: node.sizes,
      });

      if (overflow) {
        issues.push({
          code: 'PANEL_INVALID_DIMENSIONS',
          severity: 'error',
          cabinetId: cabinet.id,
          message: `Vodorovné dělení „${node.label ?? node.id}“ přesahuje dostupnou vnitřní výšku korpusu (${clearH} mm).`,
        });
        return;
      }

      const dividerPanels: CalculatedPanel[] = [];
      const childRanges: Array<{ minY: number; maxY: number }> = [];
      let cursorY = bounds.minY;

      for (let i = 0; i < childCount; i += 1) {
        const childMinY = cursorY;
        const childMaxY = roundMm(cursorY + spans[i]);
        childRanges.push({ minY: childMinY, maxY: childMaxY });

        if (i < childCount - 1) {
          horizontalDividerCounter += 1;
          const panelKey = `pevna-prepazka-${horizontalDividerCounter}`;
          const divName = `Pevná přepážka ${horizontalDividerCounter}`;
          const divMat = dividerMaterials[i];
          const tDiv = divMat.thicknessMm;
          const yDiv = childMaxY;

          const divider = instantiateInteriorPanel({
            cabinet,
            panelKey,
            role: 'pricka',
            isVerticalCanonical: false,
            name: divName,
            material: divMat,
            baseOrigin: vec3(bounds.minX, yDiv, bounds.maxZ),
            axisU: WORLD_POS_X,
            spanU: clearW,
            axisV: WORLD_NEG_Z,
            spanV: clearD,
            exposure: {
              frontEdge: edgeDefaults.frontMm,
              rearEdge: 0,
              positiveSecondaryEdge: 0,
              negativeSecondaryEdge: 0,
              primaryFrontNormal: WORLD_POS_Z,
              primaryRearNormal: WORLD_NEG_Z,
              positiveSecondaryNormal: WORLD_NEG_X,
              negativeSecondaryNormal: WORLD_POS_X,
            },
          });

          panels.push(divider);
          dividerPanels.push(divider);

          const jointOverride = node.dividerJointOverrides?.[i];
          const yMid = roundMm(yDiv + tDiv / 2);

          if (walls.leftWall) {
            const zMinSeam = Math.max(divider.bounds3D.minZ, walls.leftWall.bounds3D.minZ);
            const zMaxSeam = Math.min(divider.bounds3D.maxZ, walls.leftWall.bounds3D.maxZ);
            if (zMaxSeam - zMinSeam >= 24) {
              pushPendingSeam({
                jointId: `${panelKey}-levy`,
                edgePanel: divider,
                facePanel: walls.leftWall,
                axisCoord: yMid,
                seamPointAtZ: (z) => vec3(bounds.minX, yMid, z),
                inwardIntoEdgePanel: WORLD_POS_X,
                zMin: zMinSeam,
                zMax: zMaxSeam,
                override: jointOverride,
                isHorizontalEdgePanel: true,
              });
            }
          }

          if (walls.rightWall) {
            const zMinSeam = Math.max(divider.bounds3D.minZ, walls.rightWall.bounds3D.minZ);
            const zMaxSeam = Math.min(divider.bounds3D.maxZ, walls.rightWall.bounds3D.maxZ);
            if (zMaxSeam - zMinSeam >= 24) {
              pushPendingSeam({
                jointId: `${panelKey}-pravy`,
                edgePanel: divider,
                facePanel: walls.rightWall,
                axisCoord: yMid,
                seamPointAtZ: (z) => vec3(bounds.maxX, yMid, z),
                inwardIntoEdgePanel: WORLD_NEG_X,
                zMin: zMinSeam,
                zMax: zMaxSeam,
                override: jointOverride,
                isHorizontalEdgePanel: true,
              });
            }
          }

          cursorY = roundMm(yDiv + tDiv);
        }
      }

      // Recurse into each child row bottom-to-top
      for (let i = 0; i < childCount; i += 1) {
        const bottomWall = i === 0 ? walls.bottomWall : dividerPanels[i - 1];
        const topWalls = i === childCount - 1 ? walls.topWalls : [dividerPanels[i]];
        const parentIds = [...walls.parentDividerPanelIds];
        if (i > 0) parentIds.push(dividerPanels[i - 1].id);
        if (i < childCount - 1) parentIds.push(dividerPanels[i].id);

        visitNode(
          node.children[i],
          {
            ...bounds,
            minY: childRanges[i].minY,
            maxY: childRanges[i].maxY,
          },
          {
            leftWall: walls.leftWall,
            rightWall: walls.rightWall,
            bottomWall,
            topWalls,
            parentDividerPanelIds: parentIds,
          },
        );
      }
      return;
    }

    // Leaf 'zone': instantiate fixed & adjustable shelves and queue System 32 pin holes
    const zoneShelfPanelIds: string[] = [];
    const adjustableShelfPanels: Array<{ item: ZoneShelfItem; panel: CalculatedPanel }> = [];
    let fixedCount = 0;
    let adjustableCount = 0;

    let previewFixedCounter = fixedShelfCounter;
    let previewAdjustableCounter = adjustableShelfCounter;
    const shelfEntries = node.shelves.map((shelfItem) => {
      const previewKey =
        shelfItem.kind === 'fixed'
          ? `pevna-police-${(previewFixedCounter += 1)}`
          : `prestavitelna-police-${(previewAdjustableCounter += 1)}`;
      const shelfMat = resolvePanelMaterialOverride(
        cabinet,
        previewKey,
        carcassMaterial,
        materialsCatalog,
      );
      return { shelfItem, shelfMat };
    });

    const autoEvenEntries = shelfEntries.filter(
      (entry) => entry.shelfItem.positionMode === 'auto-even',
    );
    const autoEvenCount = autoEvenEntries.length;
    const autoEvenThicknessTotal = autoEvenEntries.reduce(
      (sum, entry) => sum + entry.shelfMat.thicknessMm,
      0,
    );
    const autoEvenGap =
      autoEvenCount > 0 ? (clearH - autoEvenThicknessTotal) / (autoEvenCount + 1) : 0;

    let autoEvenIdx = 0;
    let autoEvenPriorThickness = 0;
    for (const { shelfItem, shelfMat } of shelfEntries) {
      const tShelf = shelfMat.thicknessMm;
      let yBottom: number;
      if (shelfItem.positionMode === 'from-bottom-mm') {
        yBottom = roundMm(bounds.minY + (shelfItem.positionMm ?? 0));
      } else if (shelfItem.positionMode === 'ratio') {
        const clampedRatio = Math.max(0.05, Math.min(0.95, shelfItem.ratio ?? 0.5));
        yBottom = roundMm(bounds.minY + clampedRatio * (clearH - tShelf));
      } else {
        yBottom = roundMm(
          bounds.minY + (autoEvenIdx + 1) * autoEvenGap + autoEvenPriorThickness,
        );
        autoEvenIdx += 1;
        autoEvenPriorThickness += tShelf;
      }

      if (yBottom < bounds.minY - EPS || yBottom + tShelf > bounds.maxY + EPS) {
        issues.push({
          code: 'PANEL_INVALID_DIMENSIONS',
          severity: 'error',
          cabinetId: cabinet.id,
          message: `Police „${shelfItem.label ?? shelfItem.id}“ v zóně „${node.label ?? node.id}“ zasahuje mimo světlou výšku zóny.`,
        });
        continue;
      }

      if (shelfItem.kind === 'fixed') {
        fixedShelfCounter += 1;
        fixedCount += 1;
        const panelKey = `pevna-police-${fixedShelfCounter}`;
        const shelfName = `Pevná police ${fixedShelfCounter}`;
        const resolvedFixedMat = resolvePanelMaterialOverride(
          cabinet,
          panelKey,
          carcassMaterial,
          materialsCatalog,
        );

        const shelfPanel = instantiateInteriorPanel({
          cabinet,
          panelKey,
          role: 'police',
          isVerticalCanonical: false,
          name: shelfName,
          material: resolvedFixedMat,
          baseOrigin: vec3(bounds.minX, yBottom, bounds.maxZ),
          axisU: WORLD_POS_X,
          spanU: clearW,
          axisV: WORLD_NEG_Z,
          spanV: clearD,
          exposure: {
            frontEdge: edgeDefaults.frontMm,
            rearEdge: 0,
            positiveSecondaryEdge: 0,
            negativeSecondaryEdge: 0,
            primaryFrontNormal: WORLD_POS_Z,
            primaryRearNormal: WORLD_NEG_Z,
            positiveSecondaryNormal: WORLD_NEG_X,
            negativeSecondaryNormal: WORLD_POS_X,
          },
        });

        panels.push(shelfPanel);
        zoneShelfPanelIds.push(shelfPanel.id);

        const yMid = roundMm(yBottom + resolvedFixedMat.thicknessMm / 2);

        if (walls.leftWall) {
          const zMinSeam = Math.max(shelfPanel.bounds3D.minZ, walls.leftWall.bounds3D.minZ);
          const zMaxSeam = Math.min(shelfPanel.bounds3D.maxZ, walls.leftWall.bounds3D.maxZ);
          if (zMaxSeam - zMinSeam >= 24) {
            pushPendingSeam({
              jointId: `${panelKey}-levy`,
              edgePanel: shelfPanel,
              facePanel: walls.leftWall,
              axisCoord: yMid,
              seamPointAtZ: (z) => vec3(bounds.minX, yMid, z),
              inwardIntoEdgePanel: WORLD_POS_X,
              zMin: zMinSeam,
              zMax: zMaxSeam,
              override: shelfItem.jointOverride,
              isHorizontalEdgePanel: true,
            });
          }
        }

        if (walls.rightWall) {
          const zMinSeam = Math.max(shelfPanel.bounds3D.minZ, walls.rightWall.bounds3D.minZ);
          const zMaxSeam = Math.min(shelfPanel.bounds3D.maxZ, walls.rightWall.bounds3D.maxZ);
          if (zMaxSeam - zMinSeam >= 24) {
            pushPendingSeam({
              jointId: `${panelKey}-pravy`,
              edgePanel: shelfPanel,
              facePanel: walls.rightWall,
              axisCoord: yMid,
              seamPointAtZ: (z) => vec3(bounds.maxX, yMid, z),
              inwardIntoEdgePanel: WORLD_NEG_X,
              zMin: zMinSeam,
              zMax: zMaxSeam,
              override: shelfItem.jointOverride,
              isHorizontalEdgePanel: true,
            });
          }
        }
      } else {
        // Adjustable shelf ('Přestavitelná police')
        adjustableShelfCounter += 1;
        adjustableCount += 1;
        const panelKey = `prestavitelna-police-${adjustableShelfCounter}`;
        const shelfName = `Přestavitelná police ${adjustableShelfCounter}`;
        const resolvedAdjMat = resolvePanelMaterialOverride(
          cabinet,
          panelKey,
          carcassMaterial,
          materialsCatalog,
        );

        const sideClearance = Math.max(
          0,
          shelfItem.sideClearanceMm ?? DEFAULT_ADJUSTABLE_SIDE_CLEARANCE_MM,
        );
        const setbackFront = Math.max(
          0,
          shelfItem.setbackFrontMm ?? DEFAULT_ADJUSTABLE_SETBACK_FRONT_MM,
        );
        const shelfWidthX = roundMm(clearW - 2 * sideClearance);
        const shelfDepthZ = roundMm(clearD - setbackFront);

        if (shelfWidthX <= 0 || shelfDepthZ <= 0) {
          issues.push({
            code: 'PANEL_INVALID_DIMENSIONS',
            severity: 'error',
            cabinetId: cabinet.id,
            message: `Přestavitelná police „${shelfItem.label ?? shelfName}“ má po započtení vůlí neplatné rozměry (${shelfWidthX} × ${shelfDepthZ} mm).`,
          });
          continue;
        }

        const shelfSideLeftEdge: EdgeBandingThicknessMm =
          edgeDefaults.topOrLeftMm > 0 ? edgeDefaults.topOrLeftMm : 0.45;
        const shelfSideRightEdge: EdgeBandingThicknessMm =
          edgeDefaults.bottomOrRightMm > 0 ? edgeDefaults.bottomOrRightMm : 0.45;

        const shelfPanel = instantiateInteriorPanel({
          cabinet,
          panelKey,
          role: 'police',
          isVerticalCanonical: false,
          name: shelfName,
          material: resolvedAdjMat,
          baseOrigin: vec3(
            roundMm(bounds.minX + sideClearance),
            yBottom,
            roundMm(bounds.maxZ - setbackFront),
          ),
          axisU: WORLD_POS_X,
          spanU: shelfWidthX,
          axisV: WORLD_NEG_Z,
          spanV: shelfDepthZ,
          exposure: {
            frontEdge: edgeDefaults.frontMm,
            rearEdge: edgeDefaults.backMm,
            positiveSecondaryEdge: shelfSideLeftEdge,
            negativeSecondaryEdge: shelfSideRightEdge,
            primaryFrontNormal: WORLD_POS_Z,
            primaryRearNormal: WORLD_NEG_Z,
            positiveSecondaryNormal: WORLD_NEG_X,
            negativeSecondaryNormal: WORLD_POS_X,
          },
        });

        panels.push(shelfPanel);
        zoneShelfPanelIds.push(shelfPanel.id);
        adjustableShelfPanels.push({ item: shelfItem, panel: shelfPanel });

        const pinCode = shelfItem.shelfPinCode || profile.shelfPinCode;
        addShelfPinCount(pinCode, 4);
      }
    }

    // Queue System 32 Ø5 mm shelf-pin rows on left and right bounding walls/dividers
    const sys32 = node.system32;
    const shouldDrillSys32 =
      sys32?.enabled !== false &&
      (adjustableShelfPanels.length > 0 || sys32?.rangeMode === 'full-zone');

    if (shouldDrillSys32 && (walls.leftWall || walls.rightWall)) {
      const pitchMm = sys32?.pitchMm ?? profile.system32PitchMm ?? 32;
      const frontOffsetMm = sys32?.frontOffsetMm ?? DEFAULT_SYSTEM32_FRONT_OFFSET_MM;
      const rearOffsetMm = sys32?.rearOffsetMm ?? DEFAULT_SYSTEM32_REAR_OFFSET_MM;
      const holeDiameterMm = sys32?.holeDiameterMm ?? profile.shelfPinHoleDiameterMm ?? 5;
      const holeDepthMm = sys32?.holeDepthMm ?? profile.shelfPinHoleDepthMm ?? 10;
      const rangeMode = sys32?.rangeMode ?? 'around-shelf';
      const aroundCount = Math.max(0, Math.round(sys32?.aroundShelfCount ?? DEFAULT_SYSTEM32_AROUND_SHELF_COUNT));
      const sharedMode: SharedDividerPinMode =
        sys32?.sharedDividerPinMode ?? profile.sharedDividerPinMode ?? 'shallow-8mm';
      const edgeClearanceMm = sys32?.edgeClearanceMm ?? DEFAULT_SYSTEM32_EDGE_CLEARANCE_MM;

      let zRear = roundMm(bounds.minZ + rearOffsetMm);
      let zFront = roundMm(bounds.maxZ - frontOffsetMm);
      if (zFront - zRear < 16) {
        const zMid = roundMm((bounds.minZ + bounds.maxZ) / 2);
        zRear = roundMm(Math.max(bounds.minZ + 16, zMid - 16));
        zFront = roundMm(Math.min(bounds.maxZ - 16, zMid + 16));
      }

      const rawPinYs: number[] = [];
      if (rangeMode === 'full-zone') {
        const yLow = roundMm(bounds.minY + edgeClearanceMm);
        const yHigh = roundMm(bounds.maxY - edgeClearanceMm);
        if (yHigh >= yLow) {
          const count = Math.floor((yHigh - yLow) / pitchMm) + 1;
          const span = (count - 1) * pitchMm;
          const yStart = roundMm(yLow + (yHigh - yLow - span) / 2);
          for (let k = 0; k < count; k += 1) {
            rawPinYs.push(roundMm(yStart + k * pitchMm));
          }
        }
      } else {
        const minAllowedY = roundMm(bounds.minY + Math.min(edgeClearanceMm, 16));
        const maxAllowedY = roundMm(bounds.maxY - Math.min(edgeClearanceMm, 16));
        for (const { panel: shelfPanel } of adjustableShelfPanels) {
          // Pin center tangent to underside of adjustable shelf
          const yCenter = roundMm(shelfPanel.bounds3D.minY - holeDiameterMm / 2);
          for (let step = -aroundCount; step <= aroundCount; step += 1) {
            const y = roundMm(yCenter + step * pitchMm);
            if (y >= minAllowedY - EPS && y <= maxAllowedY + EPS) {
              rawPinYs.push(y);
            }
          }
        }
      }

      // Deduplicate close Y values within the same zone
      rawPinYs.sort((a, b) => a - b);
      const pinYs: number[] = [];
      for (const y of rawPinYs) {
        if (pinYs.length === 0 || y - pinYs[pinYs.length - 1] >= holeDiameterMm + 4) {
          pinYs.push(y);
        }
      }

      const zCols: Array<{ z: number; col: 'rear' | 'front' }> =
        Math.abs(zFront - zRear) >= holeDiameterMm + 4
          ? [
              { z: zRear, col: 'rear' },
              { z: zFront, col: 'front' },
            ]
          : [{ z: roundMm((zRear + zFront) / 2), col: 'rear' }];

      const queueForWall = (wallPanel: CalculatedPanel, worldX: number): void => {
        const sampleFace = resolveMatingFaceOnPanel(
          wallPanel,
          vec3(worldX, roundMm((bounds.minY + bounds.maxY) / 2), zRear),
        );
        for (const y of pinYs) {
          for (const { z, col } of zCols) {
            pendingPinHoles.push({
              zoneId: node.id,
              wallPanel,
              face: sampleFace,
              worldX,
              worldY: y,
              worldZ: z,
              diameterMm: holeDiameterMm,
              requestedDepthMm: holeDepthMm,
              sharedDividerPinMode: sharedMode,
              zoneMinZ: bounds.minZ,
              zoneMaxZ: bounds.maxZ,
              column: col,
            });
          }
        }
      };

      if (walls.leftWall) {
        queueForWall(walls.leftWall, bounds.minX);
      }
      if (walls.rightWall) {
        queueForWall(walls.rightWall, bounds.maxX);
      }
    }

    zones.push({
      id: node.id,
      ...(node.label ? { label: node.label } : {}),
      bounds3D: { ...bounds },
      clearWidthMm: clearW,
      clearHeightMm: clearH,
      clearDepthMm: clearD,
      parentDividerPanelIds: [...walls.parentDividerPanelIds],
      leftWallPanelId: walls.leftWall?.id ?? null,
      rightWallPanelId: walls.rightWall?.id ?? null,
      bottomWallPanelId: walls.bottomWall?.id ?? null,
      topWallPanelId: walls.topWalls[0]?.id ?? null,
      shelfPanelIds: zoneShelfPanelIds,
      adjustableShelfCount: adjustableCount,
      fixedShelfCount: fixedCount,
    });
  };

  visitNode(cabinet.interior, rootBounds, {
    leftWall: bokLevy,
    rightWall: bokPravy,
    bottomWall: dno,
    topWalls: rootTopWalls,
    parentDividerPanelIds: [],
  });

  // -------------------------------------------------------------------------
  // Pass 2: Project all structural interior seams with opposing-side conflict
  //         prevention on shared dividers
  // -------------------------------------------------------------------------
  const cncOperations: CncOperation[] = [];
  const matingPairs: MatingHolePair3D[] = [];
  let hardwareCounts = createEmptyJoineryHardwareCounts();

  const seamsByFacePanel = new Map<string, PendingInteriorSeam[]>();
  for (const seam of pendingSeams) {
    const list = seamsByFacePanel.get(seam.facePanel.id) ?? [];
    list.push(seam);
    seamsByFacePanel.set(seam.facePanel.id, list);
  }

  for (const panelSeams of seamsByFacePanel.values()) {
    // Identify opposing seam conflicts (opposite faces of the same panel within ±16 mm along shared axis)
    const hasOpposing = new Set<string>();
    const staggerJointIds = new Set<string>();

    for (let i = 0; i < panelSeams.length; i += 1) {
      for (let j = i + 1; j < panelSeams.length; j += 1) {
        const a = panelSeams[i];
        const b = panelSeams[j];
        if (a.matingFace === b.matingFace) continue;
        if (Math.abs(a.axisCoord - b.axisCoord) > OPPOSING_SEAM_AXIS_TOLERANCE_MM + EPS) continue;

        hasOpposing.add(a.jointId);
        hasOpposing.add(b.jointId);
        // Right / upper side corresponds to 'Horní' face of vertical Příčka (+X) and horizontal Pevná přepážka (+Y)
        if (a.matingFace === 'Horní') {
          staggerJointIds.add(a.jointId);
        } else {
          staggerJointIds.add(b.jointId);
        }
      }
    }

    // Sort so non-staggered (left / lower / Spodní) seams project first and record their occupied Z stations
    const orderedSeams = [...panelSeams].sort((a, b) => {
      const aStag = staggerJointIds.has(a.jointId) ? 1 : 0;
      const bStag = staggerJointIds.has(b.jointId) ? 1 : 0;
      return aStag - bStag;
    });

    const projectedBySeam: Array<{ seam: PendingInteriorSeam; stationZs: number[] }> = [];

    for (const seam of orderedSeams) {
      const resolved = resolveInteriorJointMode(cabinet, seam.override);
      let fastenerKind = resolved.fastenerKind;

      // Never allow opposing through-Confirmats on a shared divider — force Excentr when opposed
      if (hasOpposing.has(seam.jointId) && fastenerKind === 'konfirmat') {
        fastenerKind = 'excentr';
      }

      const baseStations = computeSeamStationsZ({
        zMin: seam.zMin,
        zMax: seam.zMax,
        cabinetDepthMm: cabinet.depthMm,
        edgeOffsetMm,
        spacingMm,
        middleJointThresholdMm,
        hasFastener: fastenerKind !== 'none',
      });

      let stations = baseStations;
      if (staggerJointIds.has(seam.jointId)) {
        const opposingZs: number[] = [];
        for (const prev of projectedBySeam) {
          if (
            prev.seam.matingFace !== seam.matingFace &&
            Math.abs(prev.seam.axisCoord - seam.axisCoord) <= OPPOSING_SEAM_AXIS_TOLERANCE_MM + EPS
          ) {
            opposingZs.push(...prev.stationZs);
          }
        }
        stations = computeStaggeredSeamStationsZ({
          baseStations,
          zMin: seam.zMin,
          zMax: seam.zMax,
          spacingMm,
          hasFastener: fastenerKind !== 'none',
          opposingZs,
        });
      }

      const seamResult = projectSeamJoinery({
        cabinetId: cabinet.id,
        jointId: seam.jointId,
        edgePanel: seam.edgePanel,
        facePanel: seam.facePanel,
        seamPointAtZ: seam.seamPointAtZ,
        inwardIntoEdgePanel: seam.inwardIntoEdgePanel,
        stations,
        fastenerKind,
        dowelMode: resolved.dowelMode,
        dowelEdgeDepthMm,
        profile,
        camHousingFace: resolveInteriorCamHousingFace(
          cabinet,
          seam.isHorizontalEdgePanel,
          seam.override,
        ),
      });

      cncOperations.push(...seamResult.operations);
      matingPairs.push(...seamResult.matingPairs);
      hardwareCounts = mergeJoineryHardwareCounts(hardwareCounts, seamResult.hardwareCounts);
      projectedBySeam.push({ seam, stationZs: collectStationZs(stations) });
    }
  }

  // -------------------------------------------------------------------------
  // Pass 3: Project System 32 Ø5 mm shelf-pin rows with shared-divider modes
  //         ('shallow-8mm' | 'through' | 'stagger-z')
  // -------------------------------------------------------------------------
  const pinsByWall = new Map<string, PendingPinHole[]>();
  for (const pin of pendingPinHoles) {
    const list = pinsByWall.get(pin.wallPanel.id) ?? [];
    list.push(pin);
    pinsByWall.set(pin.wallPanel.id, list);
  }

  for (const wallPins of pinsByWall.values()) {
    const wallPanel = wallPins[0].wallPanel;
    const isSharedDivider = wallPanel.role === 'pricka';

    if (!isSharedDivider) {
      // Outer carcass wall (Bok levý / Bok pravý): single interior face ('Horní')
      let pinIdx = 0;
      for (const pin of wallPins) {
        const depth = Math.min(pin.requestedDepthMm, roundMm(wallPanel.thicknessMm - 2));
        const worldPt = vec3(pin.worldX, pin.worldY, pin.worldZ);
        if (wouldPinCollideWithExistingOps(wallPanel, worldPt, pin.face, false, pin.diameterMm, depth)) {
          continue;
        }
        pinIdx += 1;
        const op = projectWorldFaceHole({
          id: `${wallPanel.id}:sys32-${pin.zoneId}-${pinIdx}`,
          partId: wallPanel.id,
          frame: wallPanel.cncFrame3D,
          widthMm: wallPanel.cncWidthMm,
          thicknessMm: wallPanel.thicknessMm,
          worldEntryPoint: worldPt,
          face: pin.face,
          through: false,
          diameterMm: pin.diameterMm,
          depthMm: depth,
          note: `Systém 32 podpěrka police Ø${pin.diameterMm} mm`,
        });
        wallPanel.cncOperations.push(op);
        cncOperations.push(op);
      }
      continue;
    }

    // Shared interior divider (Příčka): prefer any explicit zone override over profile default
    const hasSpodni = wallPins.some((p) => p.face === 'Spodní');
    const hasHorni = wallPins.some((p) => p.face === 'Horní');
    const hasBothSides = hasSpodni && hasHorni;
    const effectiveMode: SharedDividerPinMode =
      wallPins.find((p) => p.sharedDividerPinMode !== profile.sharedDividerPinMode)
        ?.sharedDividerPinMode ?? wallPins[0].sharedDividerPinMode;

    if (effectiveMode === 'through') {
      // Merge coincident opposing holes (within diameterMm in Y and Z) into single Průchozí Ø5 mm holes
      const emittedCoords: Array<{ y: number; z: number; d: number }> = [];
      let pinIdx = 0;
      for (const pin of wallPins) {
        const duplicate = emittedCoords.some(
          (e) =>
            Math.hypot(e.y - pin.worldY, e.z - pin.worldZ) < (e.d + pin.diameterMm) / 2 + 1,
        );
        if (duplicate) continue;

        const worldPt = vec3(wallPanel.bounds3D.maxX, pin.worldY, pin.worldZ);
        if (
          wouldPinCollideWithExistingOps(
            wallPanel,
            worldPt,
            'Horní',
            true,
            pin.diameterMm,
            wallPanel.thicknessMm,
          )
        ) {
          continue;
        }
        pinIdx += 1;
        const op = projectWorldFaceHole({
          id: `${wallPanel.id}:sys32-through-${pinIdx}`,
          partId: wallPanel.id,
          frame: wallPanel.cncFrame3D,
          widthMm: wallPanel.cncWidthMm,
          thicknessMm: wallPanel.thicknessMm,
          worldEntryPoint: worldPt,
          face: 'Horní',
          through: true,
          diameterMm: pin.diameterMm,
          note: `Systém 32 průchozí podpěrka police Ø${pin.diameterMm} mm (sdílená příčka)`,
        });
        wallPanel.cncOperations.push(op);
        cncOperations.push(op);
        emittedCoords.push({ y: pin.worldY, z: pin.worldZ, d: pin.diameterMm });
      }
      continue;
    }

    if (effectiveMode === 'stagger-z') {
      // Left side ('Spodní') stays at base Z; right side ('Horní') offsets Z by +32 mm (clamped/inverted if near front edge)
      let pinIdx = 0;
      for (const pin of wallPins) {
        let targetZ = pin.worldZ;
        if (pin.face === 'Horní') {
          const shiftedPlus = roundMm(pin.worldZ + 32);
          const safeFrontLimit = roundMm(pin.zoneMaxZ - Math.max(10, pin.diameterMm + 4));
          targetZ =
            shiftedPlus <= safeFrontLimit
              ? shiftedPlus
              : roundMm(Math.max(pin.zoneMinZ + 16, pin.worldZ - 32));
        }
        const depth = Math.min(pin.requestedDepthMm, roundMm(wallPanel.thicknessMm - 2));
        const worldPt = vec3(pin.worldX, pin.worldY, targetZ);
        if (wouldPinCollideWithExistingOps(wallPanel, worldPt, pin.face, false, pin.diameterMm, depth)) {
          continue;
        }
        pinIdx += 1;
        const op = projectWorldFaceHole({
          id: `${wallPanel.id}:sys32-${pin.zoneId}-${pinIdx}`,
          partId: wallPanel.id,
          frame: wallPanel.cncFrame3D,
          widthMm: wallPanel.cncWidthMm,
          thicknessMm: wallPanel.thicknessMm,
          worldEntryPoint: worldPt,
          face: pin.face,
          through: false,
          diameterMm: pin.diameterMm,
          depthMm: depth,
          note:
            pin.face === 'Horní'
              ? `Systém 32 podpěrka police Ø${pin.diameterMm} mm (posun +32 mm)`
              : `Systém 32 podpěrka police Ø${pin.diameterMm} mm`,
        });
        wallPanel.cncOperations.push(op);
        cncOperations.push(op);
      }
      continue;
    }

    // Default 'shallow-8mm': blind 8 mm depth on both sides of shared >= 18 mm divider so 8 + 8 = 16 <= 18 mm
    const maxSafeOpposingDepth = Math.max(4, Math.floor((wallPanel.thicknessMm - 2) / 2));
    const shallowDepth = Math.min(wallPins[0].requestedDepthMm, maxSafeOpposingDepth);
    let pinIdx = 0;
    for (const pin of wallPins) {
      const depth = hasBothSides
        ? shallowDepth
        : Math.min(pin.requestedDepthMm, maxSafeOpposingDepth);
      const worldPt = vec3(pin.worldX, pin.worldY, pin.worldZ);
      if (wouldPinCollideWithExistingOps(wallPanel, worldPt, pin.face, false, pin.diameterMm, depth)) {
        continue;
      }
      pinIdx += 1;
      const op = projectWorldFaceHole({
        id: `${wallPanel.id}:sys32-${pin.zoneId}-${pinIdx}`,
        partId: wallPanel.id,
        frame: wallPanel.cncFrame3D,
        widthMm: wallPanel.cncWidthMm,
        thicknessMm: wallPanel.thicknessMm,
        worldEntryPoint: worldPt,
        face: pin.face,
        through: false,
        diameterMm: pin.diameterMm,
        depthMm: depth,
        note: `Systém 32 podpěrka police Ø${pin.diameterMm} mm (sdílená příčka hl. ${depth} mm)`,
      });
      wallPanel.cncOperations.push(op);
      cncOperations.push(op);
    }
  }

  return {
    panels,
    cncOperations,
    matingPairs,
    hardwareCounts,
    shelfPinCountsByCode,
    zones,
    issues,
  };
}

import {
  DEFAULT_HARDWARE_CODES,
  DEFAULT_HINGE_CUP_DEPTH_MM,
  DEFAULT_HINGE_CUP_DIAMETER_MM,
  DEFAULT_HINGE_CUP_EDGE_DISTANCE_MM,
  DEFAULT_HINGE_EDGE_OFFSET_MM,
  DEFAULT_HINGE_PLATE_HOLE_DEPTH_MM,
  DEFAULT_HINGE_PLATE_HOLE_DIAMETER_MM,
  DEFAULT_HINGE_PLATE_SETBACK_MM,
  DEFAULT_STRONGBOX_BACK_HEIGHTS_MM,
} from '../data/hardwareProfiles';
import type {
  CabinetConfig,
  CabinetPartRole,
  CncEdgeName,
  CncFace,
  CncOperation,
  DoorMountType,
  DrawerSideHeightMm,
  DrawerSystemKind,
  EdgeBandingThicknessMm,
  FourSideOverlay,
  HandleOrientation,
  HandlePlacement,
  HandlePositionPreset,
  HardwareItem,
  HardwareProfile,
  LayoutNode,
  LayoutZoneNode,
  MaterialItem,
  OuterCarcassFrontFraming,
  PanelCncEdges,
  PanelEdgeOverride,
  PanelGrainOrientation,
  StrongBoxSideHeightMm,
  ZoneDoorConfig,
  ZoneDrawerItem,
  ZoneDrawersConfig,
  ZoneFrontConfig,
} from '../types/cabinet';
import {
  hasAnyFramingWall,
  normalizeOuterCarcassFrontFraming,
  resolvePanelMaterialOverride,
} from './carcass';
import {
  type Box3D,
  type CalculatedPanel,
  computePanelWorldBox3D,
  createCncMachineFrame,
  createPanelFrame3D,
  dotVec,
  faceCoordsToHorni,
  getEdgeOutwardNormalWorld,
  projectWorldFaceHole,
  roundMm,
  shouldRotateForLibovolne,
  type Vec3,
  vec3,
  worldToLocal,
} from './cnc';
import type { CalculatedZone } from './interior';
import { resolveMatingFaceOnPanel } from './joinery';
import type { ValidationIssue } from './validator';

export const DEFAULT_FRONT_GAP_MM = 2;
export const DEFAULT_FRONT_BUFFER_Z_MM = 2;
export const DEFAULT_FRONT_ABS_MM: EdgeBandingThicknessMm = 2;
export const DEFAULT_DRAWER_BACK_TOP_ABS_MM: EdgeBandingThicknessMm = 0.45;
export const DRAWER_DEPTH_CLEARANCE_MM = 10;
export const DRAWER_TOP_BOTTOM_CLEARANCE_MM = 20;
export const HINGE_PLATE_VERTICAL_PITCH_MM = 32;
export const HINGE_PLATE_COLLISION_HALF_BAND_MM = 24;
export const HANDLE_HOLE_DIAMETER_MM = 5;
export const DEFAULT_HANDLE_EDGE_OFFSET_X_MM = 40;
export const DEFAULT_HANDLE_EDGE_OFFSET_Y_MM = 50;

const WORLD_POS_X = vec3(1, 0, 0);
const WORLD_NEG_X = vec3(-1, 0, 0);
const WORLD_POS_Y = vec3(0, 1, 0);
const WORLD_NEG_Y = vec3(0, -1, 0);
const WORLD_POS_Z = vec3(0, 0, 1);
const WORLD_NEG_Z = vec3(0, 0, -1);

const EPS = 1e-4;

export interface DrawerSlideOption {
  code: string;
  name: string;
  system: DrawerSystemKind;
  lengthMm: number;
  sideHeightMm: number;
  railCount: number;
  priceExclVat: number;
  stockQty: number;
  item: HardwareItem;
}

export interface FrontHingeVisual {
  id: string;
  zoneId: string;
  doorPanelId: string;
  wallPanelId: string | null;
  hingeCode: string;
  mountingPlateCode: string | null;
  mountType: DoorMountType;
  side: 'left' | 'right';
  cupCenterWorld: Vec3;
  plateCenterWorld: Vec3;
  cupDiameterMm: number;
  cupOperationId: string;
  plateOperationIds: string[];
}

export interface FrontHandleVisual {
  id: string;
  zoneId: string;
  panelId: string;
  handleCode: string;
  handleName: string;
  orientation: HandleOrientation;
  centerWorld: Vec3;
  holePointsWorld: Vec3[];
  mountingSpacingMm: number;
}

export interface FrontDrawerSlideVisual {
  id: string;
  zoneId: string;
  drawerIndex: number;
  system: DrawerSystemKind;
  slideCode: string;
  slideName: string;
  nominalLengthMm: number;
  sideHeightMm: number;
  leftRailWorld: Box3D;
  rightRailWorld: Box3D;
}

export interface FrontVisualsSummary {
  hinges: FrontHingeVisual[];
  handles: FrontHandleVisual[];
  drawerSlides: FrontDrawerSlideVisual[];
}

export interface FrontsBuildResult {
  panels: CalculatedPanel[];
  cncOperations: CncOperation[];
  hardwareCountsByCode: Record<string, number>;
  issues: ValidationIssue[];
  visuals: FrontVisualsSummary;
}

export interface BuildZoneFrontsParams {
  cabinet: CabinetConfig;
  zones: CalculatedZone[];
  existingPanels: CalculatedPanel[];
  carcassMaterial: MaterialItem;
  frontMaterial: MaterialItem;
  drawerMaterial: MaterialItem;
  materialsCatalog: MaterialItem[];
  hardwareCatalog: HardwareItem[];
  profile: HardwareProfile;
}

// ---------------------------------------------------------------------------
// Pure catalog query helpers (exported for engine, tests & Stage 3 UI)
// ---------------------------------------------------------------------------

function classifyDrawerSlideSystem(item: HardwareItem): DrawerSystemKind | null {
  if (item.category !== 'Výsuvy') return null;
  const lower = item.name.toLowerCase();
  if (lower.includes('strongbox')) return 'strongbox';
  if (lower.includes('kolečkový strong') || lower.includes('strongroll')) return 'strongroll';
  return null;
}

export function listDrawerSlideOptions(
  system: DrawerSystemKind,
  hardwareCatalog: HardwareItem[],
): DrawerSlideOption[] {
  const options: DrawerSlideOption[] = [];
  for (const item of hardwareCatalog) {
    const detected = classifyDrawerSlideSystem(item);
    if (detected !== system) continue;
    const lengthMm = item.specs.lengthMm;
    const sideHeightMm = item.specs.sideHeightMm;
    if (typeof lengthMm !== 'number' || typeof sideHeightMm !== 'number') continue;
    options.push({
      code: item.code,
      name: item.name,
      system,
      lengthMm,
      sideHeightMm,
      railCount: item.specs.railCount ?? 0,
      priceExclVat: item.priceExclVat,
      stockQty: item.stockQty,
      item,
    });
  }
  options.sort((a, b) => a.sideHeightMm - b.sideHeightMm || a.lengthMm - b.lengthMm);
  return options;
}

export function getAvailableDrawerSideHeights(
  system: DrawerSystemKind,
  hardwareCatalog: HardwareItem[],
): number[] {
  const heights = new Set<number>();
  for (const opt of listDrawerSlideOptions(system, hardwareCatalog)) {
    heights.add(opt.sideHeightMm);
  }
  return Array.from(heights).sort((a, b) => a - b);
}

export function getAvailableDrawerLengths(
  system: DrawerSystemKind,
  sideHeightMm: number,
  hardwareCatalog: HardwareItem[],
): number[] {
  const lengths = new Set<number>();
  for (const opt of listDrawerSlideOptions(system, hardwareCatalog)) {
    if (opt.sideHeightMm === sideHeightMm) {
      lengths.add(opt.lengthMm);
    }
  }
  return Array.from(lengths).sort((a, b) => a - b);
}

export function selectBestDrawerSlide(params: {
  system: DrawerSystemKind;
  sideHeightMm: number;
  availableDepthMm: number;
  nominalLengthMm?: number;
  slideCode?: string;
  hardwareCatalog: HardwareItem[];
}): DrawerSlideOption | null {
  const { system, sideHeightMm, availableDepthMm, nominalLengthMm, slideCode, hardwareCatalog } =
    params;

  if (slideCode) {
    const allSlides = [
      ...listDrawerSlideOptions('strongbox', hardwareCatalog),
      ...listDrawerSlideOptions('strongroll', hardwareCatalog),
    ];
    const matched = allSlides.find((opt) => opt.code === slideCode);
    if (!matched) return null;
    if (matched.lengthMm + DRAWER_DEPTH_CLEARANCE_MM > availableDepthMm + EPS) {
      return null;
    }
    return matched;
  }

  const candidates = listDrawerSlideOptions(system, hardwareCatalog).filter(
    (opt) => opt.sideHeightMm === sideHeightMm,
  );

  if (nominalLengthMm !== undefined) {
    const exact = candidates.find((opt) => opt.lengthMm === nominalLengthMm);
    if (!exact) return null;
    if (exact.lengthMm + DRAWER_DEPTH_CLEARANCE_MM > availableDepthMm + EPS) {
      return null;
    }
    return exact;
  }

  // Auto-deepest: largest catalog NL with NL + 10 mm <= availableDepthMm
  const fitting = candidates
    .filter((opt) => opt.lengthMm + DRAWER_DEPTH_CLEARANCE_MM <= availableDepthMm + EPS)
    .sort((a, b) => b.lengthMm - a.lengthMm);

  return fitting[0] ?? null;
}

export function listHandleOptions(hardwareCatalog: HardwareItem[]): HardwareItem[] {
  return hardwareCatalog.filter((item) => item.category === 'Úchytky a madla');
}

export function listHingeOptions(hardwareCatalog: HardwareItem[]): HardwareItem[] {
  return hardwareCatalog.filter(
    (item) =>
      item.category === 'Panty' &&
      item.name.toLowerCase().startsWith('pant '),
  );
}

export function computeHingeCountForHeight(doorHeightMm: number): number {
  if (doorHeightMm <= 900 + EPS) return 2;
  if (doorHeightMm <= 1600 + EPS) return 3;
  if (doorHeightMm <= 2000 + EPS) return 4;
  return 5;
}

// ---------------------------------------------------------------------------
// Pure immutable zone-front mutation helpers (exported for UI & tests)
// ---------------------------------------------------------------------------

export function createDefaultFourSideOverlay(mode: DoorMountType = 'naložená'): FourSideOverlay {
  return {
    top: mode,
    bottom: mode,
    left: mode,
    right: mode,
  };
}

export function isSharedInteriorDividerPanelId(panelId: string | null): boolean {
  if (!panelId) return false;
  return /:pricka-\d+$/.test(panelId) || /:pevna-prepazka-\d+$/.test(panelId);
}

/**
 * Computes default 4-side overlays for a zone: outer carcass boundaries follow `cabinet.frontFraming`,
 * while shared interior dividers (`Příčka` / `Pevná přepážka`) default to `'polonaložená'`.
 */
export function createSmartZoneOverlaysForFraming(
  zone: CalculatedZone,
  framing?: Partial<OuterCarcassFrontFraming>,
): FourSideOverlay {
  const norm = normalizeOuterCarcassFrontFraming(framing);
  return {
    top: isSharedInteriorDividerPanelId(zone.topWallPanelId) ? 'polonaložená' : norm.top,
    bottom: isSharedInteriorDividerPanelId(zone.bottomWallPanelId) ? 'polonaložená' : norm.bottom,
    left: isSharedInteriorDividerPanelId(zone.leftWallPanelId) ? 'polonaložená' : norm.left,
    right: isSharedInteriorDividerPanelId(zone.rightWallPanelId) ? 'polonaložená' : norm.right,
  };
}

/**
 * Synchronizes the outer-wall edges of all existing zone fronts with the cabinet's outer carcass
 * `frontFraming`, while preserving existing overlay modes (e.g. `'polonaložená'`) on shared interior dividers.
 */
export function syncZoneOverlaysWithFraming(
  root: LayoutNode,
  zones: CalculatedZone[],
  framing: Partial<OuterCarcassFrontFraming>,
): LayoutNode {
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const norm = normalizeOuterCarcassFrontFraming(framing);

  const visit = (node: LayoutNode): LayoutNode => {
    if (node.kind === 'zone') {
      if (!node.front) return node;
      const calcZone = zoneById.get(node.id);
      if (!calcZone) return node;
      const current = node.front.overlays;
      const nextOverlays: FourSideOverlay = {
        top: isSharedInteriorDividerPanelId(calcZone.topWallPanelId) ? current.top : norm.top,
        bottom: isSharedInteriorDividerPanelId(calcZone.bottomWallPanelId)
          ? current.bottom
          : norm.bottom,
        left: isSharedInteriorDividerPanelId(calcZone.leftWallPanelId) ? current.left : norm.left,
        right: isSharedInteriorDividerPanelId(calcZone.rightWallPanelId)
          ? current.right
          : norm.right,
      };
      if (
        nextOverlays.top === current.top &&
        nextOverlays.bottom === current.bottom &&
        nextOverlays.left === current.left &&
        nextOverlays.right === current.right
      ) {
        return node;
      }
      return {
        ...node,
        front: {
          ...node.front,
          overlays: nextOverlays,
        },
      };
    }

    let changed = false;
    const nextChildren = node.children.map((child) => {
      const updated = visit(child);
      if (updated !== child) changed = true;
      return updated;
    });
    return changed ? { ...node, children: nextChildren } : node;
  };

  return visit(root);
}

/**
 * Computes available interior drawer box depth in mm for a zone, accounting for framed vs overlay Z plane
 * without double-subtracting recess depth when `cabinet.frontFraming` has already recessed interior zones.
 */
export function computeAvailableDrawerDepthMm(params: {
  cabinetDepthMm: number;
  zoneMinZ: number;
  frontThicknessMm: number;
  overlays: FourSideOverlay;
  frontFraming?: Partial<OuterCarcassFrontFraming>;
}): number {
  const { cabinetDepthMm, zoneMinZ, frontThicknessMm, overlays, frontFraming } = params;
  const anyFramed = hasAnyFramingWall(frontFraming);
  const isInset = overlays.left === 'vložená' && overlays.right === 'vložená';
  const useFramedPlane = anyFramed || isInset;
  const zOuterFace = useFramedPlane
    ? roundMm(cabinetDepthMm)
    : roundMm(cabinetDepthMm + DEFAULT_FRONT_BUFFER_Z_MM + frontThicknessMm);
  const zBoxFront = roundMm(zOuterFace - frontThicknessMm - DEFAULT_FRONT_BUFFER_Z_MM);
  return roundMm(zBoxFront - zoneMinZ);
}

export function createDefaultZoneDoorConfig(
  overrides: Partial<ZoneDoorConfig> = {},
): ZoneDoorConfig {
  return {
    kind: 'doors',
    openingSide: 'levá',
    overlays: createDefaultFourSideOverlay('naložená'),
    gapMm: DEFAULT_FRONT_GAP_MM,
    ...overrides,
  };
}

export function createDefaultZoneDrawersConfig(
  overrides: Partial<ZoneDrawersConfig> = {},
): ZoneDrawersConfig {
  return {
    kind: 'drawers',
    system: 'strongbox',
    overlays: createDefaultFourSideOverlay('naložená'),
    gapMm: DEFAULT_FRONT_GAP_MM,
    sizingMode: 'ratio',
    items: [
      { id: 'drawer-1', heightValue: 1, sideHeightMm: 140 },
      { id: 'drawer-2', heightValue: 1, sideHeightMm: 140 },
      { id: 'drawer-3', heightValue: 1, sideHeightMm: 86 },
    ],
    ...overrides,
  };
}

function mapZoneNode(
  node: LayoutNode,
  targetZoneId: string,
  updater: (zone: LayoutZoneNode) => LayoutZoneNode,
): LayoutNode {
  if (node.kind === 'zone') {
    return node.id === targetZoneId ? updater(node) : node;
  }
  let changed = false;
  const nextChildren = node.children.map((child) => {
    const next = mapZoneNode(child, targetZoneId, updater);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...node, children: nextChildren } : node;
}

export function setZoneFront(
  root: LayoutNode,
  targetZoneId: string,
  front: ZoneFrontConfig | undefined,
): LayoutNode {
  return mapZoneNode(root, targetZoneId, (zone) => {
    if (!front) {
      const rest = { ...zone };
      delete rest.front;
      return rest;
    }
    return {
      ...zone,
      front,
    };
  });
}

export function updateZoneDoorConfig(
  root: LayoutNode,
  targetZoneId: string,
  patch: Partial<ZoneDoorConfig>,
): LayoutNode {
  return mapZoneNode(root, targetZoneId, (zone) => {
    const base =
      zone.front && zone.front.kind === 'doors'
        ? zone.front
        : createDefaultZoneDoorConfig();
    return {
      ...zone,
      front: {
        ...base,
        ...patch,
        kind: 'doors',
        overlays: patch.overlays ? { ...base.overlays, ...patch.overlays } : base.overlays,
      },
    };
  });
}

export function updateZoneDrawersConfig(
  root: LayoutNode,
  targetZoneId: string,
  patch: Partial<ZoneDrawersConfig>,
): LayoutNode {
  return mapZoneNode(root, targetZoneId, (zone) => {
    const base =
      zone.front && zone.front.kind === 'drawers'
        ? zone.front
        : createDefaultZoneDrawersConfig();
    return {
      ...zone,
      front: {
        ...base,
        ...patch,
        kind: 'drawers',
        overlays: patch.overlays ? { ...base.overlays, ...patch.overlays } : base.overlays,
      },
    };
  });
}

export function addDrawerToZone(
  root: LayoutNode,
  targetZoneId: string,
  item?: Partial<ZoneDrawerItem>,
): LayoutNode {
  return mapZoneNode(root, targetZoneId, (zone) => {
    const base =
      zone.front && zone.front.kind === 'drawers'
        ? zone.front
        : createDefaultZoneDrawersConfig({ items: [] });
    const defaultSideH: DrawerSideHeightMm = base.system === 'strongbox' ? 140 : 118;
    const newItem: ZoneDrawerItem = {
      id: item?.id ?? `${targetZoneId}-drawer-${base.items.length + 1}`,
      heightValue: item?.heightValue ?? (base.sizingMode === 'fixed-mm' ? 200 : 1),
      sideHeightMm: item?.sideHeightMm ?? defaultSideH,
      ...(item?.nominalLengthMm !== undefined ? { nominalLengthMm: item.nominalLengthMm } : {}),
      ...(item?.slideCode ? { slideCode: item.slideCode } : {}),
      ...(item?.handle ? { handle: item.handle } : {}),
      ...(item?.label ? { label: item.label } : {}),
    };
    return {
      ...zone,
      front: {
        ...base,
        items: [...base.items, newItem],
      },
    };
  });
}

export function updateDrawerInZone(
  root: LayoutNode,
  targetZoneId: string,
  drawerId: string,
  patch: Partial<ZoneDrawerItem>,
): LayoutNode {
  return mapZoneNode(root, targetZoneId, (zone) => {
    if (!zone.front || zone.front.kind !== 'drawers') return zone;
    return {
      ...zone,
      front: {
        ...zone.front,
        items: zone.front.items.map((item) =>
          item.id === drawerId ? { ...item, ...patch } : item,
        ),
      },
    };
  });
}

export function removeDrawerFromZone(
  root: LayoutNode,
  targetZoneId: string,
  drawerId: string,
): LayoutNode {
  return mapZoneNode(root, targetZoneId, (zone) => {
    if (!zone.front || zone.front.kind !== 'drawers') return zone;
    return {
      ...zone,
      front: {
        ...zone.front,
        items: zone.front.items.filter((item) => item.id !== drawerId),
      },
    };
  });
}

// ---------------------------------------------------------------------------
// Internal panel instantiation & overlay geometry helpers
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

function resolveFrontPanelRotation(params: {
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

function resolveFrontPanelEdges(params: {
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

function lookupEdgeOverride(
  cabinet: CabinetConfig,
  panelKey: string,
  role: CabinetPartRole,
): PanelEdgeOverride | undefined {
  if (!cabinet.panelEdgeOverrides) return undefined;
  return cabinet.panelEdgeOverrides[panelKey] ?? cabinet.panelEdgeOverrides[role];
}

function instantiateFrontPanel(params: {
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

  const { grainOrientation, rotate90 } = resolveFrontPanelRotation({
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

  const override = lookupEdgeOverride(cabinet, panelKey, role);
  const edges = resolveFrontPanelEdges({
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

/**
 * Computes outward extension from a clear opening face for a single edge overlay mode:
 * - 'naložená': covers adjacent wall thickness minus `gapMm`
 * - 'polonaložená': covers half of shared wall/divider thickness minus `gapMm / 2`
 * - 'vložená': recessed inward into the opening by `gapMm` (negative extension)
 */
export function computeEdgeOverlayExtensionMm(
  mode: DoorMountType,
  adjacentWallThicknessMm: number,
  gapMm: number,
): number {
  switch (mode) {
    case 'naložená':
      return roundMm(adjacentWallThicknessMm - gapMm);
    case 'polonaložená':
      return roundMm(adjacentWallThicknessMm / 2 - gapMm / 2);
    case 'vložená':
      return roundMm(-gapMm);
  }
}

function collectZoneNodesById(root: LayoutNode | undefined): Map<string, LayoutZoneNode> {
  const map = new Map<string, LayoutZoneNode>();
  if (!root) return map;
  const visit = (node: LayoutNode): void => {
    if (node.kind === 'zone') {
      map.set(node.id, node);
      return;
    }
    for (const child of node.children) {
      visit(child);
    }
  };
  visit(root);
  return map;
}

function resolveHingeSelection(
  hingedOverlay: DoorMountType,
  doorConfig: ZoneDoorConfig,
  profile: HardwareProfile,
): {
  hingeCode: string;
  mountingPlateCode: string | null;
  includeCaps: boolean;
} {
  const entryCode = profile.hingeEntryCode || DEFAULT_HARDWARE_CODES.hingeEntry;
  if (doorConfig.hingeCode === entryCode) {
    return {
      hingeCode: entryCode,
      mountingPlateCode: doorConfig.mountingPlateCode ?? null,
      includeCaps: doorConfig.includeHingeCaps === true,
    };
  }

  let defaultHingeCode: string;
  let defaultPlateCode: string;
  if (hingedOverlay === 'polonaložená') {
    defaultHingeCode = profile.hingeHalfOverlayCode || DEFAULT_HARDWARE_CODES.hingeHalfOverlay;
    defaultPlateCode = profile.hingePlateH0Code || DEFAULT_HARDWARE_CODES.hingePlateH0;
  } else if (hingedOverlay === 'vložená') {
    defaultHingeCode = profile.hingeInsetCode || DEFAULT_HARDWARE_CODES.hingeInset;
    defaultPlateCode = profile.hingePlateH2Code || DEFAULT_HARDWARE_CODES.hingePlateH2;
  } else {
    defaultHingeCode = profile.hingeOverlayCode || DEFAULT_HARDWARE_CODES.hingeOverlay;
    defaultPlateCode = profile.hingePlateH0Code || DEFAULT_HARDWARE_CODES.hingePlateH0;
  }

  return {
    hingeCode: doorConfig.hingeCode ?? defaultHingeCode,
    mountingPlateCode: doorConfig.mountingPlateCode ?? defaultPlateCode,
    includeCaps: doorConfig.includeHingeCaps ?? profile.includeHingeCaps ?? false,
  };
}

function resolveMaterialOrFallback(
  overrideId: number | undefined,
  fallback: MaterialItem,
  catalog: MaterialItem[],
): MaterialItem {
  if (overrideId === undefined) return fallback;
  return catalog.find((m) => m.id === overrideId) ?? fallback;
}

function projectHandleHoles(params: {
  zoneId: string;
  panel: CalculatedPanel;
  handlePlacement: HandlePlacement | undefined;
  isDoor: boolean;
  doorHingedSide?: 'left' | 'right';
  hardwareByCode: Map<string, HardwareItem>;
  addHardwareCount: (code: string | null, qty: number) => void;
  cncOperations: CncOperation[];
  handleVisuals: FrontHandleVisual[];
}): void {
  const {
    zoneId,
    panel,
    handlePlacement,
    isDoor,
    doorHingedSide,
    hardwareByCode,
    addHardwareCount,
    cncOperations,
    handleVisuals,
  } = params;

  const handleCode = handlePlacement?.handleCode ?? null;
  if (!handleCode) return;

  const handleItem = hardwareByCode.get(handleCode);
  addHardwareCount(handleCode, 1);

  const spacing = handleItem?.specs.mountingSpacingMm ?? 0;
  const orientation: HandleOrientation =
    handlePlacement?.orientation ?? (isDoor ? 'svisle' : 'vodorovne');
  const position: HandlePositionPreset =
    handlePlacement?.position ?? (isDoor ? 'horni-roh' : 'stred');
  const edgeOffsetX = handlePlacement?.edgeOffsetXMm ?? DEFAULT_HANDLE_EDGE_OFFSET_X_MM;
  const edgeOffsetY = handlePlacement?.edgeOffsetYMm ?? DEFAULT_HANDLE_EDGE_OFFSET_Y_MM;

  const { minX, maxX, minY, maxY, minZ, maxZ } = panel.bounds3D;
  const halfSpanX = spacing > 0 && orientation === 'vodorovne' ? spacing / 2 : 0;
  const halfSpanY = spacing > 0 && orientation === 'svisle' ? spacing / 2 : 0;

  let centerX = roundMm((minX + maxX) / 2);
  let centerY = roundMm((minY + maxY) / 2);

  if (isDoor && position !== 'stred') {
    // Place handle near opening (non-hinged) edge
    const openingIsRight = doorHingedSide === 'left';
    centerX = openingIsRight
      ? roundMm(maxX - edgeOffsetX - halfSpanX)
      : roundMm(minX + edgeOffsetX + halfSpanX);

    if (position === 'horni-roh') {
      centerY = roundMm(maxY - edgeOffsetY - halfSpanY);
    } else if (position === 'dolni-roh') {
      centerY = roundMm(minY + edgeOffsetY + halfSpanY);
    } else {
      centerY = roundMm((minY + maxY) / 2);
    }
  } else if (!isDoor && position !== 'stred') {
    if (position === 'horni-roh') {
      centerY = roundMm(maxY - edgeOffsetY - halfSpanY);
    } else if (position === 'dolni-roh') {
      centerY = roundMm(minY + edgeOffsetY + halfSpanY);
    }
  }

  // Keep handle center safely inside panel when panel is wider/taller than spacing + margin
  const minSafeX = roundMm(minX + halfSpanX + 10);
  const maxSafeX = roundMm(maxX - halfSpanX - 10);
  if (minSafeX <= maxSafeX) {
    centerX = Math.max(minSafeX, Math.min(maxSafeX, centerX));
  }
  const minSafeY = roundMm(minY + halfSpanY + 10);
  const maxSafeY = roundMm(maxY - halfSpanY - 10);
  if (minSafeY <= maxSafeY) {
    centerY = Math.max(minSafeY, Math.min(maxSafeY, centerY));
  }

  const holePointsInner: Vec3[] =
    spacing > 0
      ? orientation === 'svisle'
        ? [
            vec3(centerX, roundMm(centerY - halfSpanY), minZ),
            vec3(centerX, roundMm(centerY + halfSpanY), minZ),
          ]
        : [
            vec3(roundMm(centerX - halfSpanX), centerY, minZ),
            vec3(roundMm(centerX + halfSpanX), centerY, minZ),
          ]
      : [vec3(centerX, centerY, minZ)];

  holePointsInner.forEach((pt, idx) => {
    const op = projectWorldFaceHole({
      id: `${panel.id}:handle-${idx + 1}`,
      partId: panel.id,
      frame: panel.cncFrame3D,
      widthMm: panel.cncWidthMm,
      thicknessMm: panel.thicknessMm,
      worldEntryPoint: pt,
      face: 'Horní',
      through: true,
      diameterMm: HANDLE_HOLE_DIAMETER_MM,
      note: `Otvor pro úchytku ${handleCode} Ø${HANDLE_HOLE_DIAMETER_MM} mm`,
    });
    panel.cncOperations.push(op);
    cncOperations.push(op);
  });

  handleVisuals.push({
    id: `${panel.id}:handle-visual`,
    zoneId,
    panelId: panel.id,
    handleCode,
    handleName: handleItem?.name ?? `Úchytka ${handleCode}`,
    orientation,
    centerWorld: vec3(centerX, centerY, maxZ),
    holePointsWorld: holePointsInner.map((pt) => vec3(pt.x, pt.y, maxZ)),
    mountingSpacingMm: spacing,
  });
}

// ---------------------------------------------------------------------------
// Shared-divider collision-safe carcass wall hole projection (hinges & rails)
// ---------------------------------------------------------------------------

interface PendingWallHole {
  id: string;
  wallPanel: CalculatedPanel;
  face: CncFace;
  worldPoint: Vec3;
  diameterMm: number;
  requestedDepthMm: number;
  note: string;
  onCreatedOpId?: (opId: string) => void;
}

function resolveAndProjectWallHoles(
  pendingWallHoles: PendingWallHole[],
  cncOperations: CncOperation[],
): void {
  const byWall = new Map<string, PendingWallHole[]>();
  for (const h of pendingWallHoles) {
    const list = byWall.get(h.wallPanel.id) ?? [];
    list.push(h);
    byWall.set(h.wallPanel.id, list);
  }

  for (const wallHoles of byWall.values()) {
    const wallPanel = wallHoles[0].wallPanel;
    const maxSingleDepth = roundMm(wallPanel.thicknessMm - 2);
    const maxOpposingBlindDepth = Math.floor((wallPanel.thicknessMm - 2) / 2);

    const enriched = wallHoles.map((hole) => {
      const local = worldToLocal(wallPanel.cncFrame3D, hole.worldPoint);
      return {
        hole,
        xHorni: roundMm(local.xHorni),
        yHorni: roundMm(local.yHorni),
        radius: hole.diameterMm / 2,
        effectiveDepth: Math.min(hole.requestedDepthMm, maxSingleDepth),
        makeThrough: false,
        skip: false,
      };
    });

    // 1. Resolve opposing-face and same-face conflicts among pending front holes on this wall
    for (let i = 0; i < enriched.length; i += 1) {
      const a = enriched[i];
      if (a.skip) continue;
      for (let j = i + 1; j < enriched.length; j += 1) {
        const b = enriched[j];
        if (b.skip) continue;

        const distXY = Math.hypot(a.xHorni - b.xHorni, a.yHorni - b.yHorni);
        if (distXY >= a.radius + b.radius + 0.5) continue;

        if (a.hole.face === b.hole.face) {
          // Same face duplicate (e.g., overlapping Ø5 mm hole): reuse first hole
          b.skip = true;
          b.hole.onCreatedOpId?.(a.hole.id);
        } else if (a.effectiveDepth + b.effectiveDepth > wallPanel.thicknessMm - EPS) {
          if (maxOpposingBlindDepth >= 5) {
            a.effectiveDepth = Math.min(a.effectiveDepth, maxOpposingBlindDepth);
            b.effectiveDepth = Math.min(b.effectiveDepth, maxOpposingBlindDepth);
          } else {
            // Very thin divider: merge into single Průchozí Ø5 hole
            a.makeThrough = true;
            b.skip = true;
            b.hole.onCreatedOpId?.(a.hole.id);
          }
        }
      }
    }

    // 2. Check against existing wall CNC operations (e.g. System 32 pins or interior joinery)
    for (const item of enriched) {
      if (item.skip) continue;
      for (const existing of wallPanel.cncOperations) {
        if (existing.Typ !== 'Průchozí' && existing.Typ !== 'Neprůchozí') continue;
        const otherR = (existing.Ø ?? 0) / 2;
        const otherHorni = faceCoordsToHorni(existing.Plocha, existing.X, existing.Y, wallPanel.cncWidthMm);
        const distXY = Math.hypot(item.xHorni - otherHorni.xHorni, item.yHorni - otherHorni.yHorni);
        if (distXY >= item.radius + otherR + 0.5) continue;

        const existingThrough = existing.Typ === 'Průchozí';
        if (item.hole.face === existing.Plocha || existingThrough || item.makeThrough) {
          // Existing Ø5 System 32 or through-hole at the exact same location can be reused
          if (Math.abs((existing.Ø ?? 0) - item.hole.diameterMm) <= 0.5) {
            item.skip = true;
            item.hole.onCreatedOpId?.(existing.id);
            break;
          }
        } else {
          // Opposing blind hole already on wallPanel
          const existingDepth = existing['d / hl'] ?? 0;
          if (existingDepth + item.effectiveDepth > wallPanel.thicknessMm - EPS) {
            const safeDepth = Math.floor(wallPanel.thicknessMm - existingDepth - 0.5);
            if (safeDepth >= 5) {
              item.effectiveDepth = Math.min(item.effectiveDepth, safeDepth);
            } else if (Math.abs((existing.Ø ?? 0) - item.hole.diameterMm) <= 0.5) {
              // Convert existing hole to Průchozí to avoid collision on thin wall
              existing.Typ = 'Průchozí';
              existing['d / hl'] = null;
              item.skip = true;
              item.hole.onCreatedOpId?.(existing.id);
              break;
            }
          }
        }
      }
    }

    // 3. Emit resolved CNC operations
    for (const item of enriched) {
      if (item.skip) continue;
      const op = projectWorldFaceHole({
        id: item.hole.id,
        partId: wallPanel.id,
        frame: wallPanel.cncFrame3D,
        widthMm: wallPanel.cncWidthMm,
        thicknessMm: wallPanel.thicknessMm,
        worldEntryPoint: item.hole.worldPoint,
        face: item.makeThrough ? 'Horní' : item.hole.face,
        through: item.makeThrough,
        diameterMm: item.hole.diameterMm,
        depthMm: item.makeThrough ? undefined : item.effectiveDepth,
        note:
          item.effectiveDepth < item.hole.requestedDepthMm
            ? `${item.hole.note} (sdílená příčka hl. ${item.effectiveDepth} mm)`
            : item.hole.note,
      });
      wallPanel.cncOperations.push(op);
      cncOperations.push(op);
      item.hole.onCreatedOpId?.(op.id);
    }
  }
}

// ---------------------------------------------------------------------------
// Drawer front height & rail Z-station distribution helpers
// ---------------------------------------------------------------------------

function distributeDrawerFrontHeights(
  totalAvailHeightMm: number,
  items: ZoneDrawerItem[],
  sizingMode: 'ratio' | 'fixed-mm',
): { heights: number[]; overflow: boolean } {
  const count = items.length;
  if (count === 0) return { heights: [], overflow: false };
  if (totalAvailHeightMm <= 0) return { heights: [], overflow: true };
  if (count === 1) return { heights: [roundMm(totalAvailHeightMm)], overflow: false };

  if (sizingMode === 'fixed-mm') {
    const heights: number[] = [];
    let consumed = 0;
    for (let i = 0; i < count - 1; i += 1) {
      const raw = items[i].heightValue;
      const h =
        typeof raw === 'number' && Number.isFinite(raw) && raw > 0
          ? roundMm(raw)
          : roundMm(totalAvailHeightMm / count);
      heights.push(h);
      consumed = roundMm(consumed + h);
    }
    const last = roundMm(totalAvailHeightMm - consumed);
    heights.push(last);
    return { heights, overflow: heights.some((h) => h <= 0) };
  }

  // 'ratio'
  const weights = items.map((item) =>
    typeof item.heightValue === 'number' && Number.isFinite(item.heightValue) && item.heightValue > 0
      ? item.heightValue
      : 1,
  );
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  const heights: number[] = [];
  let consumed = 0;
  for (let i = 0; i < count - 1; i += 1) {
    const h = roundMm(totalAvailHeightMm * (weights[i] / totalWeight));
    heights.push(h);
    consumed = roundMm(consumed + h);
  }
  const last = roundMm(totalAvailHeightMm - consumed);
  heights.push(last);
  return { heights, overflow: heights.some((h) => h <= 0) };
}

function computeDrawerRailHoleZs(params: {
  zBoxFront: number;
  zoneMinZ: number;
  railFrontSetbackMm: number;
  nominalLengthMm: number;
  pitchMm: number;
}): number[] {
  const { zBoxFront, zoneMinZ, railFrontSetbackMm, nominalLengthMm, pitchMm } = params;
  const zFront = roundMm(zBoxFront - railFrontSetbackMm);
  const minSafeZ = roundMm(zoneMinZ + 20);
  const maxReachFromFront = roundMm(nominalLengthMm - 32);

  const offsets: number[] = [0];
  // Second mounting hole at +128 mm (4 × 32 mm) or +32 mm if short slide
  const midOffset = 4 * pitchMm;
  if (midOffset <= maxReachFromFront && zFront - midOffset >= minSafeZ) {
    offsets.push(midOffset);
  } else if (pitchMm <= maxReachFromFront && zFront - pitchMm >= minSafeZ) {
    offsets.push(pitchMm);
  }

  // Rear mounting hole on exact 32 mm pitch within runner length & zone depth
  const maxStepsByRunner = Math.floor(maxReachFromFront / pitchMm);
  const maxStepsByZone = Math.floor((zFront - minSafeZ) / pitchMm);
  const rearStep = Math.min(maxStepsByRunner, maxStepsByZone);
  const rearOffset = rearStep * pitchMm;
  if (rearStep > 0 && !offsets.includes(rearOffset)) {
    offsets.push(rearOffset);
  }

  return offsets.map((off) => roundMm(zFront - off));
}

// ---------------------------------------------------------------------------
// Main Fronts Engine Entrypoint
// ---------------------------------------------------------------------------

/**
 * Pure TypeScript fronts engine decoupled from React:
 * - Processes per-zone `Dvířka` (single/double, independent 4-side `'naložená' | 'polonaložená' | 'vložená'`,
 *   automatic Strong/Entry hinge & plate selection, `Ø 35 × 12.5 mm` cups + `0.0 mm` Y-aligned `Ø 5 mm`
 *   carcass mounting-plate holes, optional `Ø 5 mm` `Průchozí` handle holes)
 * - Processes per-zone `Zásuvky` (Démos Trade `strongbox` 16 mm DTDL & `strongroll` metal-side formulas,
 *   auto-deepest `NL` selection for chosen side height `H`, stacked `Čelo zásuvky` fronts with 4-side
 *   perimeter overlays, `Dno zásuvky` & `Záda zásuvky` cut panels, and `32 mm`-pitch carcass rail holes)
 * - Prevents `OVERLAPPING_HOLES` on shared `18 mm` dividers via two-pass opposing wall-hole resolution
 * - Emits Czech validation diagnostics (`HINGE_SHELF_COLLISION`, `DRAWER_SLIDE_NO_FIT`,
 *   `DRAWER_HEIGHT_TOO_TALL`, `DRAWER_BOARD_NOT_16MM`) and hardware SKU quantities for BOM
 */
export function buildZoneFronts(params: BuildZoneFrontsParams): FrontsBuildResult {
  const {
    cabinet,
    zones,
    existingPanels,
    carcassMaterial,
    frontMaterial,
    drawerMaterial,
    materialsCatalog,
    hardwareCatalog,
    profile,
  } = params;

  const zoneNodesById = collectZoneNodesById(cabinet.interior);
  const configuredZones = zones
    .map((zone) => ({ zone, node: zoneNodesById.get(zone.id) }))
    .filter((entry): entry is { zone: CalculatedZone; node: LayoutZoneNode & { front: ZoneFrontConfig } } =>
      Boolean(entry.node?.front),
    );

  // Backward-compatible fast path when no zone has fronts configured
  if (configuredZones.length === 0) {
    return {
      panels: [],
      cncOperations: [],
      hardwareCountsByCode: {},
      issues: [],
      visuals: {
        hinges: [],
        handles: [],
        drawerSlides: [],
      },
    };
  }

  const panelById = new Map<string, CalculatedPanel>(existingPanels.map((p) => [p.id, p]));
  const hardwareByCode = new Map<string, HardwareItem>(hardwareCatalog.map((h) => [h.code, h]));

  const panels: CalculatedPanel[] = [];
  const cncOperations: CncOperation[] = [];
  const hardwareCountsByCode: Record<string, number> = {};
  const issues: ValidationIssue[] = [];
  const hingeVisuals: FrontHingeVisual[] = [];
  const handleVisuals: FrontHandleVisual[] = [];
  const drawerSlideVisuals: FrontDrawerSlideVisual[] = [];
  const pendingWallHoles: PendingWallHole[] = [];

  const addHardwareCount = (code: string | null | undefined, qty: number): void => {
    if (!code || qty <= 0) return;
    hardwareCountsByCode[code] = (hardwareCountsByCode[code] ?? 0) + qty;
  };

  const totalDoorZones = configuredZones.filter((e) => e.node.front.kind === 'doors').length;
  const totalDrawerItems = configuredZones.reduce(
    (sum, e) => sum + (e.node.front.kind === 'drawers' ? e.node.front.items.length : 0),
    0,
  );

  let doorZoneCounter = 0;
  let globalDrawerCounter = 0;

  const cupDiameterMm = profile.hingeCupDiameterMm || DEFAULT_HINGE_CUP_DIAMETER_MM;
  const cupDepthMm = profile.hingeCupDepthMm || DEFAULT_HINGE_CUP_DEPTH_MM;
  const cupEdgeDistMm = profile.hingeCupEdgeDistanceMm || DEFAULT_HINGE_CUP_EDGE_DISTANCE_MM;
  const basePlateSetbackMm = profile.hingePlateSetbackMm || DEFAULT_HINGE_PLATE_SETBACK_MM;
  const plateHoleDiaMm = profile.hingePlateHoleDiameterMm || DEFAULT_HINGE_PLATE_HOLE_DIAMETER_MM;
  const plateHoleDepthMm = profile.hingePlateHoleDepthMm || DEFAULT_HINGE_PLATE_HOLE_DEPTH_MM;
  const defaultHingeEdgeOffsetMm = profile.hingeEdgeOffsetMm || DEFAULT_HINGE_EDGE_OFFSET_MM;
  const sys32PitchMm = profile.system32PitchMm || 32;
  const anyFramingWall = hasAnyFramingWall(cabinet.frontFraming);

  for (const { zone, node } of configuredZones) {
    const front = node.front;
    const leftWall = zone.leftWallPanelId ? (panelById.get(zone.leftWallPanelId) ?? null) : null;
    const rightWall = zone.rightWallPanelId ? (panelById.get(zone.rightWallPanelId) ?? null) : null;
    const bottomWall = zone.bottomWallPanelId
      ? (panelById.get(zone.bottomWallPanelId) ?? null)
      : null;
    const topWall = zone.topWallPanelId ? (panelById.get(zone.topWallPanelId) ?? null) : null;

    const tLeft = leftWall?.thicknessMm ?? carcassMaterial.thicknessMm;
    const tRight = rightWall?.thicknessMm ?? carcassMaterial.thicknessMm;
    const tBottom = bottomWall?.thicknessMm ?? carcassMaterial.thicknessMm;
    const tTop = topWall?.thicknessMm ?? carcassMaterial.thicknessMm;

    const gapMm = Math.max(0, front.gapMm ?? DEFAULT_FRONT_GAP_MM);
    const extLeft = computeEdgeOverlayExtensionMm(front.overlays.left, tLeft, gapMm);
    const extRight = computeEdgeOverlayExtensionMm(front.overlays.right, tRight, gapMm);
    const extBottom = computeEdgeOverlayExtensionMm(front.overlays.bottom, tBottom, gapMm);
    const extTop = computeEdgeOverlayExtensionMm(front.overlays.top, tTop, gapMm);

    const outerMinX = roundMm(zone.bounds3D.minX - extLeft);
    const outerMaxX = roundMm(zone.bounds3D.maxX + extRight);
    const outerMinY = roundMm(zone.bounds3D.minY - extBottom);
    const outerMaxY = roundMm(zone.bounds3D.maxY + extTop);

    const totalFrontWidth = roundMm(outerMaxX - outerMinX);
    const totalFrontHeight = roundMm(outerMaxY - outerMinY);

    if (front.kind === 'doors') {
      doorZoneCounter += 1;
      const zoneDoorMat = resolveMaterialOrFallback(
        front.materialId,
        frontMaterial,
        materialsCatalog,
      );

      interface DoorLeafSpec {
        panelKey: string;
        name: string;
        leafMinX: number;
        leafMaxX: number;
        hingedSide: 'left' | 'right';
        hingedOverlay: DoorMountType;
        hingeWall: CalculatedPanel | null;
        wallFaceX: number;
      }

      const leafSpecs: DoorLeafSpec[] = [];
      const suffix = totalDoorZones > 1 ? ` ${doorZoneCounter}` : '';

      if (front.openingSide === 'dvoukřídlá') {
        const leftLeafWidth = roundMm((totalFrontWidth - gapMm) / 2);
        const leftMaxX = roundMm(outerMinX + leftLeafWidth);
        const rightMinX = roundMm(leftMaxX + gapMm);
        leafSpecs.push(
          {
            panelKey: `dvirka-${doorZoneCounter}-leva`,
            name: `Dvířka levá${suffix}`,
            leafMinX: outerMinX,
            leafMaxX: leftMaxX,
            hingedSide: 'left',
            hingedOverlay: front.overlays.left,
            hingeWall: leftWall,
            wallFaceX: zone.bounds3D.minX,
          },
          {
            panelKey: `dvirka-${doorZoneCounter}-prava`,
            name: `Dvířka pravá${suffix}`,
            leafMinX: rightMinX,
            leafMaxX: outerMaxX,
            hingedSide: 'right',
            hingedOverlay: front.overlays.right,
            hingeWall: rightWall,
            wallFaceX: zone.bounds3D.maxX,
          },
        );
      } else {
        const isLeft = front.openingSide === 'levá';
        leafSpecs.push({
          panelKey: `dvirka-${doorZoneCounter}`,
          name: `Dvířka${suffix}`,
          leafMinX: outerMinX,
          leafMaxX: outerMaxX,
          hingedSide: isLeft ? 'left' : 'right',
          hingedOverlay: isLeft ? front.overlays.left : front.overlays.right,
          hingeWall: isLeft ? leftWall : rightWall,
          wallFaceX: isLeft ? zone.bounds3D.minX : zone.bounds3D.maxX,
        });
      }

      const zoneShelfPanels = zone.shelfPanelIds
        .map((id) => panelById.get(id))
        .filter((p): p is CalculatedPanel => Boolean(p));

      for (const leaf of leafSpecs) {
        const leafMat = resolvePanelMaterialOverride(
          cabinet,
          leaf.panelKey,
          zoneDoorMat,
          materialsCatalog,
        );
        const tFront = leafMat.thicknessMm;
        const leafWidth = roundMm(leaf.leafMaxX - leaf.leafMinX);
        const isInset = leaf.hingedOverlay === 'vložená';
        const useFramedPlane = anyFramingWall || isInset;
        const zOuterFace = useFramedPlane
          ? roundMm(cabinet.depthMm)
          : roundMm(cabinet.depthMm + DEFAULT_FRONT_BUFFER_Z_MM + tFront);

        const doorPanel = instantiateFrontPanel({
          cabinet,
          panelKey: leaf.panelKey,
          role: 'dvirka',
          isVerticalCanonical: true,
          name: leaf.name,
          material: leafMat,
          baseOrigin: vec3(leaf.leafMinX, outerMinY, zOuterFace),
          axisU: WORLD_POS_Y,
          spanU: totalFrontHeight,
          axisV: WORLD_POS_X,
          spanV: leafWidth,
          exposure: {
            frontEdge: DEFAULT_FRONT_ABS_MM,
            rearEdge: DEFAULT_FRONT_ABS_MM,
            positiveSecondaryEdge: DEFAULT_FRONT_ABS_MM,
            negativeSecondaryEdge: DEFAULT_FRONT_ABS_MM,
            primaryFrontNormal: WORLD_POS_X,
            primaryRearNormal: WORLD_NEG_X,
            positiveSecondaryNormal: WORLD_POS_Y,
            negativeSecondaryNormal: WORLD_NEG_Y,
          },
        });
        panels.push(doorPanel);

        // Hinge selection, count, cup drilling & carcass mounting-plate pairs
        const hingeSelection = resolveHingeSelection(leaf.hingedOverlay, front, profile);
        const hingeCount =
          front.hingeCount && front.hingeCount >= 2
            ? Math.round(front.hingeCount)
            : computeHingeCountForHeight(totalFrontHeight);

        addHardwareCount(hingeSelection.hingeCode, hingeCount);
        addHardwareCount(hingeSelection.mountingPlateCode, hingeCount);
        if (hingeSelection.includeCaps) {
          addHardwareCount(
            profile.hingeCupCapCode || DEFAULT_HARDWARE_CODES.hingeCupCap,
            hingeCount,
          );
          addHardwareCount(
            profile.hingeArmCapCode || DEFAULT_HARDWARE_CODES.hingeArmCap,
            hingeCount,
          );
        }

        const effectiveEdgeOffset =
          totalFrontHeight < 2 * defaultHingeEdgeOffsetMm + 40
            ? Math.max(40, Math.min(defaultHingeEdgeOffsetMm, roundMm(totalFrontHeight / 4)))
            : defaultHingeEdgeOffsetMm;

        let yBottomHinge = roundMm(outerMinY + effectiveEdgeOffset);
        let yTopHinge = roundMm(outerMaxY - effectiveEdgeOffset);

        if (leaf.hingeWall) {
          const wallSafeMinY = roundMm(leaf.hingeWall.bounds3D.minY + 24);
          const wallSafeMaxY = roundMm(leaf.hingeWall.bounds3D.maxY - 24);
          if (wallSafeMinY <= wallSafeMaxY) {
            yBottomHinge = Math.max(yBottomHinge, wallSafeMinY);
            yTopHinge = Math.min(yTopHinge, wallSafeMaxY);
          }
        }

        const hingeYs: number[] = [];
        for (let i = 0; i < hingeCount; i += 1) {
          const t = hingeCount === 1 ? 0.5 : i / (hingeCount - 1);
          hingeYs.push(roundMm(yBottomHinge + t * (yTopHinge - yBottomHinge)));
        }

        const cupWorldX =
          leaf.hingedSide === 'left'
            ? roundMm(leaf.leafMinX + cupEdgeDistMm)
            : roundMm(leaf.leafMaxX - cupEdgeDistMm);
        const doorInnerZ = doorPanel.bounds3D.minZ;
        const zBoxFront = roundMm(doorInnerZ - DEFAULT_FRONT_BUFFER_Z_MM);
        const plateWorldZ = roundMm(zBoxFront - basePlateSetbackMm);

        hingeYs.forEach((hingeY, hIdx) => {
          const cupOpId = `${doorPanel.id}:hinge-cup-${hIdx + 1}`;
          const cupWorldPt = vec3(cupWorldX, hingeY, doorInnerZ);
          const cupOp = projectWorldFaceHole({
            id: cupOpId,
            partId: doorPanel.id,
            frame: doorPanel.cncFrame3D,
            widthMm: doorPanel.cncWidthMm,
            thicknessMm: doorPanel.thicknessMm,
            worldEntryPoint: cupWorldPt,
            face: 'Horní',
            through: false,
            diameterMm: cupDiameterMm,
            depthMm: cupDepthMm,
            note: `Miska pantu Ø${cupDiameterMm} mm (${hingeSelection.hingeCode})`,
          });
          doorPanel.cncOperations.push(cupOp);
          cncOperations.push(cupOp);

          const hingeVisual: FrontHingeVisual = {
            id: `${doorPanel.id}:hinge-${hIdx + 1}`,
            zoneId: zone.id,
            doorPanelId: doorPanel.id,
            wallPanelId: leaf.hingeWall?.id ?? null,
            hingeCode: hingeSelection.hingeCode,
            mountingPlateCode: hingeSelection.mountingPlateCode,
            mountType: leaf.hingedOverlay,
            side: leaf.hingedSide,
            cupCenterWorld: cupWorldPt,
            plateCenterWorld: vec3(leaf.wallFaceX, hingeY, plateWorldZ),
            cupDiameterMm,
            cupOperationId: cupOpId,
            plateOperationIds: [],
          };
          hingeVisuals.push(hingeVisual);

          // Queue carcass/divider mating plate Ø5 mm euroscrew pair (±16 mm vertical)
          if (leaf.hingeWall) {
            const wallFace = resolveMatingFaceOnPanel(
              leaf.hingeWall,
              vec3(leaf.wallFaceX, hingeY, plateWorldZ),
            );
            const halfPitch = HINGE_PLATE_VERTICAL_PITCH_MM / 2;
            const plateHoleYs = [roundMm(hingeY - halfPitch), roundMm(hingeY + halfPitch)];

            plateHoleYs.forEach((py, pIdx) => {
              const plateHoleId = `${leaf.hingeWall!.id}:hinge-plate-${leaf.panelKey}-${hIdx + 1}-${pIdx + 1}`;
              pendingWallHoles.push({
                id: plateHoleId,
                wallPanel: leaf.hingeWall!,
                face: wallFace,
                worldPoint: vec3(leaf.wallFaceX, py, plateWorldZ),
                diameterMm: plateHoleDiaMm,
                requestedDepthMm: plateHoleDepthMm,
                note: `Podložka pantu (${hingeSelection.mountingPlateCode ?? hingeSelection.hingeCode}) eurošroub Ø${plateHoleDiaMm} mm`,
                onCreatedOpId: (opId) => {
                  hingeVisual.plateOperationIds.push(opId);
                },
              });
            });
          }

          // Check hinge plate vs. shelf vertical collision inside this zone
          const plateMinY = roundMm(hingeY - HINGE_PLATE_COLLISION_HALF_BAND_MM);
          const plateMaxY = roundMm(hingeY + HINGE_PLATE_COLLISION_HALF_BAND_MM);
          for (const shelf of zoneShelfPanels) {
            const overlap =
              Math.min(plateMaxY, shelf.bounds3D.maxY) - Math.max(plateMinY, shelf.bounds3D.minY);
            if (overlap > EPS) {
              issues.push({
                code: 'HINGE_SHELF_COLLISION',
                severity: 'warning',
                cabinetId: cabinet.id,
                panelId: doorPanel.id,
                panelName: doorPanel.name,
                operationIds: [cupOpId],
                message: `Pant č. ${hIdx + 1} (Y=${hingeY} mm) na dílci „${doorPanel.name}“ koliduje s policí „${shelf.name}“ (Y=${shelf.bounds3D.minY}–${shelf.bounds3D.maxY} mm).`,
              });
            }
          }
        });

        // Optional handle Ø5 mm Průchozí (d / hl = null)
        projectHandleHoles({
          zoneId: zone.id,
          panel: doorPanel,
          handlePlacement: front.handle,
          isDoor: true,
          doorHingedSide: leaf.hingedSide,
          hardwareByCode,
          addHardwareCount,
          cncOperations,
          handleVisuals,
        });
      }
      continue;
    }

    // -----------------------------------------------------------------------
    // Drawers ('Zásuvky' — StrongBox 16 mm DTDL & StrongRoll metal side)
    // -----------------------------------------------------------------------
    const drawerFrontMat = resolveMaterialOrFallback(
      front.frontMaterialId,
      frontMaterial,
      materialsCatalog,
    );
    const drawerBoxMat = resolveMaterialOrFallback(
      front.drawerMaterialId,
      drawerMaterial,
      materialsCatalog,
    );
    const tDrawerZone = drawerBoxMat.thicknessMm;
    const zoneLabel = zone.label ?? zone.id;

    const zoneBoxWarnedNot16 = front.system === 'strongbox' && Math.abs(tDrawerZone - 16) > EPS;
    if (zoneBoxWarnedNot16) {
      issues.push({
        code: 'DRAWER_BOARD_NOT_16MM',
        severity: 'warning',
        cabinetId: cabinet.id,
        message: `Systém StrongBox v zóně „${zoneLabel}“ vyžaduje 16 mm materiál pro dno a záda zásuvky, ale zvolený materiál „${drawerBoxMat.name}“ má tloušťku ${tDrawerZone} mm.`,
      });
    }

    const drawerCount = front.items.length;
    if (drawerCount === 0) continue;

    const isInset = front.overlays.left === 'vložená' && front.overlays.right === 'vložená';
    const useFramedPlane = anyFramingWall || isInset;

    const totalVerticalGaps = (drawerCount - 1) * gapMm;
    const availFrontsHeight = roundMm(totalFrontHeight - totalVerticalGaps);
    const sizingMode = front.sizingMode ?? 'ratio';
    const { heights: frontHeights, overflow } = distributeDrawerFrontHeights(
      availFrontsHeight,
      front.items,
      sizingMode,
    );

    if (overflow) {
      issues.push({
        code: 'PANEL_INVALID_DIMENSIONS',
        severity: 'error',
        cabinetId: cabinet.id,
        message: `Výšky čel zásuvek v zóně „${zoneLabel}“ překračují dostupnou výšku zóny (${availFrontsHeight} mm).`,
      });
      continue;
    }

    const LW = zone.clearWidthMm;
    const xZoneCenter = roundMm((zone.bounds3D.minX + zone.bounds3D.maxX) / 2);

    // Distribute internal drawer slots across zone.clearHeightMm independently of top/bottom front overlays
    const slotWeights =
      sizingMode === 'ratio'
        ? front.items.map((item) =>
            typeof item.heightValue === 'number' &&
            Number.isFinite(item.heightValue) &&
            item.heightValue > 0
              ? item.heightValue
              : 1,
          )
        : frontHeights.map((h) => Math.max(1, h));
    const totalSlotWeight = slotWeights.reduce((acc, w) => acc + w, 0);
    const slotHeights: number[] = [];
    let slotConsumed = 0;
    for (let i = 0; i < drawerCount - 1; i += 1) {
      const sh = roundMm(zone.clearHeightMm * (slotWeights[i] / totalSlotWeight));
      slotHeights.push(sh);
      slotConsumed = roundMm(slotConsumed + sh);
    }
    slotHeights.push(roundMm(zone.clearHeightMm - slotConsumed));

    let cursorY = outerMinY;
    let slotCursorY = zone.bounds3D.minY;

    front.items.forEach((drawerItem, dIdx) => {
      globalDrawerCounter += 1;
      const frontH = frontHeights[dIdx];
      const frontMaxY = roundMm(cursorY + frontH);
      cursorY = roundMm(frontMaxY + gapMm);

      const slotMinY = slotCursorY;
      const slotMaxY =
        dIdx === drawerCount - 1
          ? zone.bounds3D.maxY
          : roundMm(slotCursorY + slotHeights[dIdx]);
      slotCursorY = slotMaxY;

      const drawerSuffix = totalDrawerItems > 1 ? ` ${globalDrawerCounter}` : '';

      // 1. Outer decorative drawer front ('Čelo zásuvky')
      const frontPanelKey = `celo-zasuvky-${globalDrawerCounter}`;
      const celoMat = resolvePanelMaterialOverride(
        cabinet,
        frontPanelKey,
        drawerFrontMat,
        materialsCatalog,
      );
      const celoZOuterFace = useFramedPlane
        ? roundMm(cabinet.depthMm)
        : roundMm(cabinet.depthMm + DEFAULT_FRONT_BUFFER_Z_MM + celoMat.thicknessMm);
      const zBoxFront = roundMm(celoZOuterFace - celoMat.thicknessMm - DEFAULT_FRONT_BUFFER_Z_MM);
      const availableDepthMm = roundMm(zBoxFront - zone.bounds3D.minZ);

      const celoPanel = instantiateFrontPanel({
        cabinet,
        panelKey: frontPanelKey,
        role: 'celo-zasuvky',
        isVerticalCanonical: false,
        name: `Čelo zásuvky${drawerSuffix}`,
        material: celoMat,
        baseOrigin: vec3(outerMinX, frontMaxY, celoZOuterFace),
        axisU: WORLD_POS_X,
        spanU: totalFrontWidth,
        axisV: WORLD_NEG_Y,
        spanV: frontH,
        exposure: {
          frontEdge: DEFAULT_FRONT_ABS_MM,
          rearEdge: DEFAULT_FRONT_ABS_MM,
          positiveSecondaryEdge: DEFAULT_FRONT_ABS_MM,
          negativeSecondaryEdge: DEFAULT_FRONT_ABS_MM,
          primaryFrontNormal: WORLD_POS_Y,
          primaryRearNormal: WORLD_NEG_Y,
          positiveSecondaryNormal: WORLD_NEG_X,
          negativeSecondaryNormal: WORLD_POS_X,
        },
      });
      panels.push(celoPanel);

      // Optional centered handle on Čelo zásuvky
      projectHandleHoles({
        zoneId: zone.id,
        panel: celoPanel,
        handlePlacement: drawerItem.handle ?? front.handle,
        isDoor: false,
        hardwareByCode,
        addHardwareCount,
        cncOperations,
        handleVisuals,
      });

      // 2. Internal slot clearance check vs drawer side height H
      const slotClearH = roundMm(slotMaxY - slotMinY);
      const requiredClearH = roundMm(drawerItem.sideHeightMm + DRAWER_TOP_BOTTOM_CLEARANCE_MM);

      if (requiredClearH > slotClearH + EPS) {
        issues.push({
          code: 'DRAWER_HEIGHT_TOO_TALL',
          severity: 'error',
          cabinetId: cabinet.id,
          panelId: celoPanel.id,
          panelName: celoPanel.name,
          message: `Výška bočnice zásuvky ${dIdx + 1} (${drawerItem.sideHeightMm} mm, min. světlý prostor ${requiredClearH} mm) přesahuje dostupnou výšku pozice (${slotClearH} mm) v zóně „${zoneLabel}“.`,
        });
      }

      // 3. Match catalog drawer slide SKU (auto-deepest NL or explicit override)
      const selectedSlide = selectBestDrawerSlide({
        system: front.system,
        sideHeightMm: drawerItem.sideHeightMm,
        availableDepthMm,
        nominalLengthMm: drawerItem.nominalLengthMm,
        slideCode: drawerItem.slideCode,
        hardwareCatalog,
      });

      if (!selectedSlide) {
        const systemLabel =
          front.system === 'strongbox' ? 'StrongBox' : 'Výsuv kolečkový Strong';
        issues.push({
          code: 'DRAWER_SLIDE_NO_FIT',
          severity: 'error',
          cabinetId: cabinet.id,
          panelId: celoPanel.id,
          panelName: celoPanel.name,
          message: `Pro zásuvku ${dIdx + 1} (${systemLabel}, výška bočnice ${drawerItem.sideHeightMm} mm${drawerItem.nominalLengthMm ? `, požadovaná délka ${drawerItem.nominalLengthMm} mm` : ''}${drawerItem.slideCode ? `, kód ${drawerItem.slideCode}` : ''}) v zóně „${zoneLabel}“ neexistuje vyhovující katalogový výsuv pro dostupnou hloubku ${availableDepthMm} mm (nutno NL + ${DRAWER_DEPTH_CLEARANCE_MM} mm).`,
        });
        return;
      }

      addHardwareCount(selectedSlide.code, 1);

      // 4. Démos Trade cutting formulas for Dno zásuvky & Záda zásuvky
      const NL = selectedSlide.lengthMm;
      const effectiveSystem = selectedSlide.system;
      const sideH = selectedSlide.sideHeightMm;

      let bottomLengthMm: number;
      let bottomWidthMm: number;
      let backWidthMm: number;
      let backHeightMm: number;

      if (effectiveSystem === 'strongbox') {
        bottomLengthMm = roundMm(NL - 7);
        bottomWidthMm = roundMm(LW - 75);
        backWidthMm = roundMm(LW - 89);
        const sbHeights = profile.strongBoxBackHeightsMm ?? DEFAULT_STRONGBOX_BACK_HEIGHTS_MM;
        backHeightMm =
          sbHeights[sideH as StrongBoxSideHeightMm] ?? roundMm(sideH - 16);
      } else {
        bottomLengthMm = roundMm(NL - 2);
        bottomWidthMm = roundMm(LW - 31);
        backWidthMm = roundMm(LW - 31);
        backHeightMm = roundMm(sideH - 15);
      }

      const bottomOffsetY = effectiveSystem === 'strongbox' ? 14 : 12;
      const yBottomMin = roundMm(slotMinY + bottomOffsetY);
      const zBoxRear = roundMm(zBoxFront - bottomLengthMm);

      // Dno zásuvky (0 mm ABS on all 4 hidden edges by default)
      const dnoPanelKey = `dno-zasuvky-${globalDrawerCounter}`;
      const dnoBoxMat = resolvePanelMaterialOverride(
        cabinet,
        dnoPanelKey,
        drawerBoxMat,
        materialsCatalog,
      );
      const dnoPanel = instantiateFrontPanel({
        cabinet,
        panelKey: dnoPanelKey,
        role: 'dno-zasuvky',
        isVerticalCanonical: false,
        name: `Dno zásuvky${drawerSuffix}`,
        material: dnoBoxMat,
        baseOrigin: vec3(roundMm(xZoneCenter - bottomWidthMm / 2), yBottomMin, zBoxRear),
        axisU: WORLD_POS_Z,
        spanU: bottomLengthMm,
        axisV: WORLD_POS_X,
        spanV: bottomWidthMm,
        exposure: {
          frontEdge: 0,
          rearEdge: 0,
          positiveSecondaryEdge: 0,
          negativeSecondaryEdge: 0,
          primaryFrontNormal: WORLD_POS_Z,
          primaryRearNormal: WORLD_NEG_Z,
          positiveSecondaryNormal: WORLD_POS_X,
          negativeSecondaryNormal: WORLD_NEG_X,
        },
      });
      panels.push(dnoPanel);

      // Záda zásuvky (0.45 mm ABS on exposed top edge by default)
      const zadaPanelKey = `zada-zasuvky-${globalDrawerCounter}`;
      const zadaBoxMat = resolvePanelMaterialOverride(
        cabinet,
        zadaPanelKey,
        drawerBoxMat,
        materialsCatalog,
      );
      const zadaPanel = instantiateFrontPanel({
        cabinet,
        panelKey: zadaPanelKey,
        role: 'zada-zasuvky',
        isVerticalCanonical: false,
        name: `Záda zásuvky${drawerSuffix}`,
        material: zadaBoxMat,
        baseOrigin: vec3(
          roundMm(xZoneCenter - backWidthMm / 2),
          roundMm(yBottomMin + dnoBoxMat.thicknessMm),
          zBoxRear,
        ),
        axisU: WORLD_POS_X,
        spanU: backWidthMm,
        axisV: WORLD_POS_Y,
        spanV: backHeightMm,
        exposure: {
          frontEdge: DEFAULT_DRAWER_BACK_TOP_ABS_MM,
          rearEdge: 0,
          positiveSecondaryEdge: 0,
          negativeSecondaryEdge: 0,
          primaryFrontNormal: WORLD_POS_Y,
          primaryRearNormal: WORLD_NEG_Y,
          positiveSecondaryNormal: WORLD_NEG_X,
          negativeSecondaryNormal: WORLD_POS_X,
        },
      });
      panels.push(zadaPanel);

      if (front.system === 'strongbox' && !zoneBoxWarnedNot16) {
        if (Math.abs(dnoBoxMat.thicknessMm - 16) > EPS) {
          issues.push({
            code: 'DRAWER_BOARD_NOT_16MM',
            severity: 'warning',
            cabinetId: cabinet.id,
            panelId: dnoPanel.id,
            panelName: dnoPanel.name,
            message: `Systém StrongBox vyžaduje 16 mm materiál pro „${dnoPanel.name}“, ale zvolený materiál „${dnoBoxMat.name}“ má tloušťku ${dnoBoxMat.thicknessMm} mm.`,
          });
        }
        if (Math.abs(zadaBoxMat.thicknessMm - 16) > EPS) {
          issues.push({
            code: 'DRAWER_BOARD_NOT_16MM',
            severity: 'warning',
            cabinetId: cabinet.id,
            panelId: zadaPanel.id,
            panelName: zadaPanel.name,
            message: `Systém StrongBox vyžaduje 16 mm materiál pro „${zadaPanel.name}“, ale zvolený materiál „${zadaBoxMat.name}“ má tloušťku ${zadaBoxMat.thicknessMm} mm.`,
          });
        }
      }

      // 5. Carcass rail mounting holes (Ø5 mm, 11 mm blind, 37 mm [+ inset], 32 mm pitch)
      const railY = roundMm(
        Math.min(Math.max(slotMinY + 37, slotMinY + 18), Math.max(slotMinY + 18, slotMaxY - 18)),
      );
      const railZs = computeDrawerRailHoleZs({
        zBoxFront,
        zoneMinZ: zone.bounds3D.minZ,
        railFrontSetbackMm: basePlateSetbackMm,
        nominalLengthMm: NL,
        pitchMm: sys32PitchMm,
      });

      const queueRailSide = (wall: CalculatedPanel | null, wallFaceX: number, sideTag: string): void => {
        if (!wall) return;
        const wallFace = resolveMatingFaceOnPanel(wall, vec3(wallFaceX, railY, railZs[0]));
        railZs.forEach((rz, rIdx) => {
          pendingWallHoles.push({
            id: `${wall.id}:drawer-rail-${zone.id}-${globalDrawerCounter}-${sideTag}-${rIdx + 1}`,
            wallPanel: wall,
            face: wallFace,
            worldPoint: vec3(wallFaceX, railY, rz),
            diameterMm: plateHoleDiaMm,
            requestedDepthMm: plateHoleDepthMm,
            note: `Výsuv zásuvky (${selectedSlide.code}) eurošroub Ø${plateHoleDiaMm} mm`,
          });
        });
      };

      queueRailSide(leftWall, zone.bounds3D.minX, 'L');
      queueRailSide(rightWall, zone.bounds3D.maxX, 'R');

      // 6. Visual metadata for metal drawer sides / rails
      const railThicknessX = effectiveSystem === 'strongbox' ? 37.5 : 15.5;
      drawerSlideVisuals.push({
        id: `${cabinet.id}:drawer-slide-${globalDrawerCounter}`,
        zoneId: zone.id,
        drawerIndex: dIdx,
        system: effectiveSystem,
        slideCode: selectedSlide.code,
        slideName: selectedSlide.name,
        nominalLengthMm: NL,
        sideHeightMm: sideH,
        leftRailWorld: {
          minX: zone.bounds3D.minX,
          maxX: roundMm(zone.bounds3D.minX + railThicknessX),
          minY: yBottomMin,
          maxY: roundMm(yBottomMin + sideH),
          minZ: roundMm(zBoxFront - NL),
          maxZ: zBoxFront,
        },
        rightRailWorld: {
          minX: roundMm(zone.bounds3D.maxX - railThicknessX),
          maxX: zone.bounds3D.maxX,
          minY: yBottomMin,
          maxY: roundMm(yBottomMin + sideH),
          minZ: roundMm(zBoxFront - NL),
          maxZ: zBoxFront,
        },
      });
    });
  }

  // Pass 2: Project all pending carcass/divider front holes with shared-divider collision prevention
  resolveAndProjectWallHoles(pendingWallHoles, cncOperations);

  return {
    panels,
    cncOperations,
    hardwareCountsByCode,
    issues,
    visuals: {
      hinges: hingeVisuals,
      handles: handleVisuals,
      drawerSlides: drawerSlideVisuals,
    },
  };
}

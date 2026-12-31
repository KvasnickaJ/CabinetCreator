import { PLINTH_LEG_HEIGHT_BY_CODE } from '../data/hardwareProfiles';
import materialsJson from '../data/materials.json';
import type {
  BottomMode,
  CabinetConfig,
  CabinetPartRole,
  CncEdgeName,
  CncOperation,
  EdgeBandingSpec,
  EdgeBandingThicknessMm,
  MaterialItem,
  OuterCarcassFrontFraming,
  OuterCarcassFrontMode,
  PanelCncEdges,
  PanelEdgeOverride,
  PanelGrainOrientation,
} from '../types/cabinet';
import {
  type Box3D,
  type CalculatedPanel,
  computePanelWorldBox3D,
  createCncMachineFrame,
  createPanelFrame3D,
  dotVec,
  getEdgeOutwardNormalWorld,
  projectWorldGroove,
  roundMm,
  shouldRotateForLibovolne,
  type Vec3,
  vec3,
} from './cnc';

export const DEFAULT_OUTER_CARCASS_FRAMING: OuterCarcassFrontFraming = {
  top: 'naložená',
  bottom: 'naložená',
  left: 'naložená',
  right: 'naložená',
};

function isValidOuterCarcassFrontMode(value: unknown): value is OuterCarcassFrontMode {
  return value === 'naložená' || value === 'vložená';
}

export function normalizeOuterCarcassFrontFraming(
  framing?: Partial<OuterCarcassFrontFraming>,
): OuterCarcassFrontFraming {
  return {
    top: isValidOuterCarcassFrontMode(framing?.top) ? framing.top : 'naložená',
    bottom: isValidOuterCarcassFrontMode(framing?.bottom) ? framing.bottom : 'naložená',
    left: isValidOuterCarcassFrontMode(framing?.left) ? framing.left : 'naložená',
    right: isValidOuterCarcassFrontMode(framing?.right) ? framing.right : 'naložená',
  };
}

export function hasAnyFramingWall(framing?: Partial<OuterCarcassFrontFraming>): boolean {
  const norm = normalizeOuterCarcassFrontFraming(framing);
  return (
    norm.top === 'vložená' ||
    norm.bottom === 'vložená' ||
    norm.left === 'vložená' ||
    norm.right === 'vložená'
  );
}

export interface CarcassGeometrySummary {
  outerWidthMm: number;
  outerHeightMm: number;
  outerDepthMm: number;
  tLeft: number;
  tRight: number;
  tBottom: number;
  tTop: number;
  innerMinX: number;
  innerMaxX: number;
  innerMinY: number;
  innerMaxY: number;
  plinthHeightMm: number;
  carcassRearZMm: number;
  bottomMode: BottomMode;
  topHasBackGroove: boolean;
  hasBackGrooveOrRabbet: boolean;
  backCutWidthZMm: number;
  backCutDepthMm: number;
  backCenterlineZMm: number;
  frontFraming: OuterCarcassFrontFraming;
  hasAnyFramingWall: boolean;
  frontRecessDepthMm: number;
  interiorFrontZMm: number;
}

export interface BuildCarcassOptions {
  /** Front recess depth (`tFront + buffer`) applied to covered outer walls & interior when any outer side is `'vložená'`. */
  frontRecessDepthMm?: number;
  /** Materials catalog used to resolve per-panel `cabinet.panelMaterialOverrides`. */
  materialsCatalog?: MaterialItem[];
}

const FALLBACK_MATERIALS_CATALOG = materialsJson as MaterialItem[];

/**
 * Resolves a single panel's effective `MaterialItem`, honoring `cabinet.panelMaterialOverrides[panelKey]`
 * when present and found in `materialsCatalog`, otherwise falling back to `fallbackMaterial`.
 */
export function resolvePanelMaterialOverride(
  cabinet: CabinetConfig,
  panelKey: string,
  fallbackMaterial: MaterialItem,
  materialsCatalog: MaterialItem[] = FALLBACK_MATERIALS_CATALOG,
): MaterialItem {
  const overrideId = cabinet.panelMaterialOverrides?.[panelKey];
  if (typeof overrideId !== 'number' || !Number.isFinite(overrideId)) {
    return fallbackMaterial;
  }
  return materialsCatalog.find((item) => item.id === overrideId) ?? fallbackMaterial;
}

export interface CarcassBuildResult {
  panels: CalculatedPanel[];
  cncOperations: CncOperation[];
  geometry: CarcassGeometrySummary;
}

const WORLD_POS_X = vec3(1, 0, 0);
const WORLD_NEG_X = vec3(-1, 0, 0);
const WORLD_POS_Y = vec3(0, 1, 0);
const WORLD_NEG_Y = vec3(0, -1, 0);
const WORLD_POS_Z = vec3(0, 0, 1);
const WORLD_NEG_Z = vec3(0, 0, -1);

function resolveEffectivePlinthHeightMm(cabinet: CabinetConfig): number {
  if (cabinet.baseMode === 'nozky') {
    return cabinet.plinth.heightMm > 0
      ? cabinet.plinth.heightMm
      : PLINTH_LEG_HEIGHT_BY_CODE[cabinet.plinth.legHardwareCode];
  }
  return Math.max(0, cabinet.plinth.heightMm);
}

/**
 * Resolves the effective grain orientation and whether to rotate the panel's canonical `(axisU, axisV)` frame 90°.
 * Canonical `axisU` is chosen as:
 * - vertical (`worldY`) for vertical panels (`bok-levy`, `bok-pravy`, `zada`)
 * - horizontal left-to-right (`worldX`) for horizontal panels (`dno`, `puda`, `trnoz`) and plinth strip (`sokl`)
 */
function resolvePanelRotation(params: {
  panelKey: string;
  role: CabinetPartRole;
  cabinet: CabinetConfig;
  material: MaterialItem;
  spanU: number;
  spanV: number;
}): { grainOrientation: PanelGrainOrientation; rotate90: boolean } {
  const { panelKey, role, cabinet, material, spanU, spanV } = params;
  const explicitOverride =
    cabinet.panelKeyGrainOverrides?.[panelKey] ?? cabinet.panelGrainOverrides[role];
  const isVerticalCanonical = role === 'bok-levy' || role === 'bok-pravy' || role === 'zada';

  let effectiveOrientation: PanelGrainOrientation;
  if (explicitOverride) {
    effectiveOrientation = explicitOverride;
  } else if (material.defaultGrainDirection === 'libovolne') {
    effectiveOrientation = 'libovolne';
  } else if (isVerticalCanonical) {
    effectiveOrientation = cabinet.grainOrientation;
  } else {
    // Horizontal panels (dno, puda, trnoz) and plinth rails run grain along cabinet width (+X)
    // unless explicitly overridden in panelGrainOverrides or set to 'libovolne'.
    effectiveOrientation = cabinet.grainOrientation === 'libovolne' ? 'libovolne' : 'vodorovne';
  }

  if (effectiveOrientation === 'libovolne') {
    return {
      grainOrientation: 'libovolne',
      rotate90: shouldRotateForLibovolne(spanU, spanV, material),
    };
  }

  if (isVerticalCanonical) {
    // Canonical axisU is vertical ('svisle'), so 'vodorovne' rotates 90°
    return {
      grainOrientation: effectiveOrientation,
      rotate90: effectiveOrientation === 'vodorovne',
    };
  }

  // Canonical axisU is horizontal ('vodorovne'), so explicit 'svisle' rotates 90°
  return {
    grainOrientation: effectiveOrientation,
    rotate90: effectiveOrientation === 'svisle',
  };
}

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

function resolveAutoEdgesForPanel(params: {
  panelId: string;
  role: CabinetPartRole;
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

function instantiatePanel(params: {
  cabinet: CabinetConfig;
  panelKey: string;
  role: CabinetPartRole;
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
    name,
    material,
    baseOrigin,
    axisU,
    spanU,
    axisV,
    spanV,
    exposure,
  } = params;

  const { grainOrientation, rotate90 } = resolvePanelRotation({
    panelKey,
    role,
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
  const edges = resolveAutoEdgesForPanel({
    panelId: panelKey,
    role,
    material,
    frame,
    exposure,
    override,
  });

  const cutLengthMm = roundMm(lengthMm - edges.hrana4Mm - edges.hrana2Mm);
  const cutWidthMm = roundMm(widthMm - edges.hrana1Mm - edges.hrana3Mm);
  const bounds3D: Box3D = computePanelWorldBox3D(frame, lengthMm, widthMm, material.thicknessMm);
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

function normalizeDefaultEdgeSpec(spec: EdgeBandingSpec): {
  frontMm: EdgeBandingThicknessMm;
  rearExposedMm: EdgeBandingThicknessMm;
  exposedSideTopLeftMm: EdgeBandingThicknessMm;
  exposedSideBottomRightMm: EdgeBandingThicknessMm;
} {
  return {
    frontMm: spec.frontMm,
    rearExposedMm: spec.backMm,
    exposedSideTopLeftMm: spec.topOrLeftMm,
    exposedSideBottomRightMm: spec.bottomOrRightMm,
  };
}

/**
 * Generates all finished carcass, plinth, and back panels plus any back `Řezání drážky`
 * (internal grooves and rear-edge rabbets / `polodrážka`) in cabinet 3D space `[0..W] × [0..H] × [0..D]`.
 */
export function buildCarcassPanels(
  cabinet: CabinetConfig,
  carcassMaterial: MaterialItem,
  backMaterial: MaterialItem,
  options?: BuildCarcassOptions,
): CarcassBuildResult {
  const W = cabinet.widthMm;
  const H = cabinet.heightMm;
  const D = cabinet.depthMm;
  const materialsCatalog = options?.materialsCatalog ?? FALLBACK_MATERIALS_CATALOG;

  const bokLevyMat = resolvePanelMaterialOverride(
    cabinet,
    'bok-levy',
    carcassMaterial,
    materialsCatalog,
  );
  const bokPravyMat = resolvePanelMaterialOverride(
    cabinet,
    'bok-pravy',
    carcassMaterial,
    materialsCatalog,
  );
  const dnoMat = resolvePanelMaterialOverride(
    cabinet,
    'dno',
    carcassMaterial,
    materialsCatalog,
  );
  const pudaMat = resolvePanelMaterialOverride(
    cabinet,
    'puda',
    carcassMaterial,
    materialsCatalog,
  );
  const trnozPredniMat = resolvePanelMaterialOverride(
    cabinet,
    'trnoz-predni',
    carcassMaterial,
    materialsCatalog,
  );
  const trnozZadniMat = resolvePanelMaterialOverride(
    cabinet,
    'trnoz-zadni',
    carcassMaterial,
    materialsCatalog,
  );
  const zadaMat = resolvePanelMaterialOverride(
    cabinet,
    'zada',
    backMaterial,
    materialsCatalog,
  );

  const tLeft = bokLevyMat.thicknessMm;
  const tRight = bokPravyMat.thicknessMm;
  const tBottom = dnoMat.thicknessMm;
  const tTop =
    cabinet.topMode === 'trnože'
      ? Math.max(trnozPredniMat.thicknessMm, trnozZadniMat.thicknessMm)
      : pudaMat.thicknessMm;
  const tB = zadaMat.thicknessMm;
  const bottomMode: BottomMode = cabinet.bottomMode ?? 'vložené';
  const hPlinth = resolveEffectivePlinthHeightMm(cabinet);
  const edgeDefaults = normalizeDefaultEdgeSpec(cabinet.defaultEdgeBanding);

  const frontFraming = normalizeOuterCarcassFrontFraming(cabinet.frontFraming);
  const anyFramingWall = hasAnyFramingWall(frontFraming);
  const requestedRecessMm = options?.frontRecessDepthMm ?? 0;
  const frontRecessDepthMm =
    anyFramingWall && requestedRecessMm > 0 ? roundMm(requestedRecessMm) : 0;
  const interiorFrontZMm = roundMm(D - frontRecessDepthMm);

  const leftMaxZ = frontFraming.left === 'vložená' ? D : interiorFrontZMm;
  const rightMaxZ = frontFraming.right === 'vložená' ? D : interiorFrontZMm;
  const bottomMaxZ = frontFraming.bottom === 'vložená' ? D : interiorFrontZMm;
  const topMaxZ = frontFraming.top === 'vložená' ? D : interiorFrontZMm;

  const isOverlayBack = cabinet.back.mode === 'naložená';
  const isEdgeRabbet = !isOverlayBack && cabinet.back.useEdgeRabbet;
  const isInternalGroove = cabinet.back.mode === 'v-drazce' && !cabinet.back.useEdgeRabbet;
  const hasBackGrooveOrRabbet = isEdgeRabbet || isInternalGroove;

  const zCarcassRear = isOverlayBack ? tB : 0;
  const leftDepth = roundMm(leftMaxZ - zCarcassRear);
  const rightDepth = roundMm(rightMaxZ - zCarcassRear);
  const bottomDepth = roundMm(bottomMaxZ - zCarcassRear);
  const topDepth = roundMm(topMaxZ - zCarcassRear);

  // Side vertical span
  const ySideBottom =
    bottomMode === 'naložené'
      ? roundMm(hPlinth + tBottom)
      : cabinet.baseMode === 'boky-na-zem'
        ? 0
        : hPlinth;
  const ySideTop = cabinet.topMode === 'naložená' ? roundMm(H - pudaMat.thicknessMm) : H;
  const sideHeight = roundMm(ySideTop - ySideBottom);

  // Back groove / rabbet parameters
  const backCutWidthZMm = isEdgeRabbet
    ? cabinet.back.rabbetWidthMm
    : isInternalGroove
      ? cabinet.back.grooveWidthMm
      : 0;
  const backCutDepthMm = isEdgeRabbet
    ? cabinet.back.rabbetDepthMm
    : isInternalGroove
      ? cabinet.back.grooveDepthMm
      : 0;
  const backCenterlineZMm = isEdgeRabbet
    ? roundMm(backCutWidthZMm / 2)
    : isInternalGroove
      ? roundMm(cabinet.back.backInsetMm + backCutWidthZMm / 2)
      : 0;

  const rearGrooveFrontZ = isEdgeRabbet
    ? backCutWidthZMm
    : isInternalGroove
      ? cabinet.back.backInsetMm + backCutWidthZMm
      : 0;

  const topHasBackGroove =
    hasBackGrooveOrRabbet &&
    (cabinet.topMode === 'vložená' ||
      cabinet.topMode === 'naložená' ||
      (cabinet.topMode === 'trnože' && cabinet.trnozWidthMm >= rearGrooveFrontZ + 4));

  const panels: CalculatedPanel[] = [];
  const cncOperations: CncOperation[] = [];

  // 1. Bok levý (x ∈ [0, tLeft], Horní at x = tLeft facing +X)
  const sideRearEdgeMm: EdgeBandingThicknessMm = isOverlayBack ? 0 : edgeDefaults.rearExposedMm;
  const sideTopEdgeMm: EdgeBandingThicknessMm =
    cabinet.topMode === 'naložená' ? 0 : edgeDefaults.exposedSideTopLeftMm;
  const sideBottomEdgeMm: EdgeBandingThicknessMm =
    bottomMode === 'naložené' ? 0 : edgeDefaults.exposedSideBottomRightMm;

  const bokLevy = instantiatePanel({
    cabinet,
    panelKey: 'bok-levy',
    role: 'bok-levy',
    name: 'Bok levý',
    material: bokLevyMat,
    baseOrigin: vec3(0, ySideBottom, zCarcassRear),
    axisU: WORLD_POS_Y,
    spanU: sideHeight,
    axisV: WORLD_POS_Z,
    spanV: leftDepth,
    exposure: {
      frontEdge: edgeDefaults.frontMm,
      rearEdge: sideRearEdgeMm,
      positiveSecondaryEdge: sideTopEdgeMm,
      negativeSecondaryEdge: sideBottomEdgeMm,
      primaryFrontNormal: WORLD_POS_Z,
      primaryRearNormal: WORLD_NEG_Z,
      positiveSecondaryNormal: WORLD_POS_Y,
      negativeSecondaryNormal: WORLD_NEG_Y,
    },
  });
  panels.push(bokLevy);

  // 2. Bok pravý (x ∈ [W - tRight, W], Horní at x = W - tRight facing -X)
  const bokPravy = instantiatePanel({
    cabinet,
    panelKey: 'bok-pravy',
    role: 'bok-pravy',
    name: 'Bok pravý',
    material: bokPravyMat,
    baseOrigin: vec3(W, ySideBottom, rightMaxZ),
    axisU: WORLD_POS_Y,
    spanU: sideHeight,
    axisV: WORLD_NEG_Z,
    spanV: rightDepth,
    exposure: {
      frontEdge: edgeDefaults.frontMm,
      rearEdge: sideRearEdgeMm,
      positiveSecondaryEdge: sideTopEdgeMm,
      negativeSecondaryEdge: sideBottomEdgeMm,
      primaryFrontNormal: WORLD_POS_Z,
      primaryRearNormal: WORLD_NEG_Z,
      positiveSecondaryNormal: WORLD_POS_Y,
      negativeSecondaryNormal: WORLD_NEG_Y,
    },
  });
  panels.push(bokPravy);

  // 3. Dno (y ∈ [hPlinth, hPlinth + tBottom], Horní at y = hPlinth + tBottom facing +Y)
  const xBottomMin = bottomMode === 'vložené' ? tLeft : 0;
  const xBottomMax = bottomMode === 'vložené' ? roundMm(W - tRight) : W;
  const bottomWidth = roundMm(xBottomMax - xBottomMin);
  const bottomSideLeftMm: EdgeBandingThicknessMm =
    bottomMode === 'vložené' ? 0 : edgeDefaults.exposedSideTopLeftMm || edgeDefaults.frontMm;
  const bottomSideRightMm: EdgeBandingThicknessMm =
    bottomMode === 'vložené' ? 0 : edgeDefaults.exposedSideBottomRightMm || edgeDefaults.frontMm;

  const dno = instantiatePanel({
    cabinet,
    panelKey: 'dno',
    role: 'dno',
    name: 'Dno',
    material: dnoMat,
    baseOrigin: vec3(xBottomMin, hPlinth, bottomMaxZ),
    axisU: WORLD_POS_X,
    spanU: bottomWidth,
    axisV: WORLD_NEG_Z,
    spanV: bottomDepth,
    exposure: {
      frontEdge: edgeDefaults.frontMm,
      rearEdge: isOverlayBack ? 0 : edgeDefaults.rearExposedMm,
      positiveSecondaryEdge: bottomSideLeftMm,
      negativeSecondaryEdge: bottomSideRightMm,
      primaryFrontNormal: WORLD_POS_Z,
      primaryRearNormal: WORLD_NEG_Z,
      positiveSecondaryNormal: WORLD_NEG_X,
      negativeSecondaryNormal: WORLD_POS_X,
    },
  });
  panels.push(dno);

  // 4. Top panel(s): Půda ('vložená' | 'naložená') or Trnože ('trnože')
  let pudaPanel: CalculatedPanel | null = null;
  let trnozZadniPanel: CalculatedPanel | null = null;

  if (cabinet.topMode === 'vložená' || cabinet.topMode === 'naložená') {
    const xTopMin = cabinet.topMode === 'vložená' ? tLeft : 0;
    const xTopMax = cabinet.topMode === 'vložená' ? roundMm(W - tRight) : W;
    const topWidth = roundMm(xTopMax - xTopMin);
    const topSideLeftMm: EdgeBandingThicknessMm =
      cabinet.topMode === 'vložená' ? 0 : edgeDefaults.exposedSideTopLeftMm || edgeDefaults.frontMm;
    const topSideRightMm: EdgeBandingThicknessMm =
      cabinet.topMode === 'vložená'
        ? 0
        : edgeDefaults.exposedSideBottomRightMm || edgeDefaults.frontMm;

    pudaPanel = instantiatePanel({
      cabinet,
      panelKey: 'puda',
      role: 'puda',
      name: 'Půda',
      material: pudaMat,
      baseOrigin: vec3(xTopMin, H, zCarcassRear),
      axisU: WORLD_POS_X,
      spanU: topWidth,
      axisV: WORLD_POS_Z,
      spanV: topDepth,
      exposure: {
        frontEdge: edgeDefaults.frontMm,
        rearEdge: isOverlayBack ? 0 : edgeDefaults.rearExposedMm,
        positiveSecondaryEdge: topSideLeftMm,
        negativeSecondaryEdge: topSideRightMm,
        primaryFrontNormal: WORLD_POS_Z,
        primaryRearNormal: WORLD_NEG_Z,
        positiveSecondaryNormal: WORLD_NEG_X,
        negativeSecondaryNormal: WORLD_POS_X,
      },
    });
    panels.push(pudaPanel);
  } else {
    // 'trnože': front & rear top stretchers inset between Bok levý and Bok pravý
    const stretcherSpanX = roundMm(W - tLeft - tRight);
    const stretcherDepth = roundMm(cabinet.trnozWidthMm);

    const trnozPredni = instantiatePanel({
      cabinet,
      panelKey: 'trnoz-predni',
      role: 'trnoz',
      name: 'Trnož přední',
      material: trnozPredniMat,
      baseOrigin: vec3(tLeft, H, roundMm(topMaxZ - stretcherDepth)),
      axisU: WORLD_POS_X,
      spanU: stretcherSpanX,
      axisV: WORLD_POS_Z,
      spanV: stretcherDepth,
      exposure: {
        frontEdge: edgeDefaults.frontMm,
        rearEdge: edgeDefaults.rearExposedMm,
        positiveSecondaryEdge: 0,
        negativeSecondaryEdge: 0,
        primaryFrontNormal: WORLD_POS_Z,
        primaryRearNormal: WORLD_NEG_Z,
        positiveSecondaryNormal: WORLD_NEG_X,
        negativeSecondaryNormal: WORLD_POS_X,
      },
    });
    panels.push(trnozPredni);

    const zRearStretcherStart =
      hasBackGrooveOrRabbet && !topHasBackGroove ? rearGrooveFrontZ : zCarcassRear;

    trnozZadniPanel = instantiatePanel({
      cabinet,
      panelKey: 'trnoz-zadni',
      role: 'trnoz',
      name: 'Trnož zadní',
      material: trnozZadniMat,
      baseOrigin: vec3(tLeft, H, zRearStretcherStart),
      axisU: WORLD_POS_X,
      spanU: stretcherSpanX,
      axisV: WORLD_POS_Z,
      spanV: stretcherDepth,
      exposure: {
        frontEdge: edgeDefaults.rearExposedMm,
        rearEdge: isOverlayBack ? 0 : edgeDefaults.rearExposedMm,
        positiveSecondaryEdge: 0,
        negativeSecondaryEdge: 0,
        primaryFrontNormal: WORLD_POS_Z,
        primaryRearNormal: WORLD_NEG_Z,
        positiveSecondaryNormal: WORLD_NEG_X,
        negativeSecondaryNormal: WORLD_POS_X,
      },
    });
    panels.push(trnozZadniPanel);
  }

  // 5. Záda (back panel) + back groove / rabbet CNC operations
  const leftGrooveDepth = Math.min(backCutDepthMm, Math.max(1, roundMm(tLeft - 2)));
  const rightGrooveDepth = Math.min(backCutDepthMm, Math.max(1, roundMm(tRight - 2)));
  const bottomGrooveDepth = Math.min(backCutDepthMm, Math.max(1, roundMm(tBottom - 2)));
  const groovedTopTarget = pudaPanel ?? (topHasBackGroove ? trnozZadniPanel : null);
  const tTopGroovePanel = groovedTopTarget ? groovedTopTarget.thicknessMm : tTop;
  const topGrooveDepth = Math.min(backCutDepthMm, Math.max(1, roundMm(tTopGroovePanel - 2)));

  let xBackMin: number;
  let xBackMax: number;
  let yBackMin: number;
  let yBackMax: number;
  let zBackMin: number;

  if (isOverlayBack) {
    xBackMin = 0;
    xBackMax = W;
    yBackMin = hPlinth;
    yBackMax = H;
    zBackMin = 0;
  } else if (hasBackGrooveOrRabbet) {
    xBackMin = roundMm(tLeft - leftGrooveDepth);
    xBackMax = roundMm(W - tRight + rightGrooveDepth);
    yBackMin = roundMm(hPlinth + tBottom - bottomGrooveDepth);
    yBackMax = topHasBackGroove ? roundMm(H - tTopGroovePanel + topGrooveDepth) : H;
    zBackMin = isEdgeRabbet ? Math.max(0, roundMm(backCutWidthZMm - tB)) : cabinet.back.backInsetMm;
  } else {
    // 'vložená' flush inset without rabbet
    xBackMin = tLeft;
    xBackMax = roundMm(W - tRight);
    yBackMin = roundMm(hPlinth + tBottom);
    yBackMax = roundMm(H - tTop);
    zBackMin = 0;
  }

  const backSpanX = roundMm(xBackMax - xBackMin);
  const backSpanY = roundMm(yBackMax - yBackMin);
  const backPerimeterEdge: EdgeBandingThicknessMm = isOverlayBack ? edgeDefaults.rearExposedMm : 0;

  const zada = instantiatePanel({
    cabinet,
    panelKey: 'zada',
    role: 'zada',
    name: 'Záda',
    material: zadaMat,
    baseOrigin: vec3(xBackMax, yBackMin, zBackMin),
    axisU: WORLD_POS_Y,
    spanU: backSpanY,
    axisV: WORLD_NEG_X,
    spanV: backSpanX,
    exposure: {
      frontEdge: backPerimeterEdge,
      rearEdge: backPerimeterEdge,
      positiveSecondaryEdge: backPerimeterEdge,
      negativeSecondaryEdge: backPerimeterEdge,
      primaryFrontNormal: WORLD_POS_Y,
      primaryRearNormal: WORLD_NEG_Y,
      positiveSecondaryNormal: WORLD_NEG_X,
      negativeSecondaryNormal: WORLD_POS_X,
    },
  });
  panels.push(zada);

  if (hasBackGrooveOrRabbet) {
    const grooveLabel = isEdgeRabbet ? 'Polodrážka pro záda' : 'Drážka pro záda';
    const ySideGrooveStart = Math.max(ySideBottom, yBackMin);
    const ySideGrooveEnd = Math.min(ySideTop, yBackMax);

    const leftGroove = projectWorldGroove({
      id: `${bokLevy.id}:back-groove`,
      partId: bokLevy.id,
      frame: bokLevy.cncFrame3D,
      widthMm: bokLevy.cncWidthMm,
      thicknessMm: bokLevy.thicknessMm,
      worldStartCenter: vec3(tLeft, ySideGrooveStart, backCenterlineZMm),
      worldEndCenter: vec3(tLeft, ySideGrooveEnd, backCenterlineZMm),
      grooveWidthMm: backCutWidthZMm,
      grooveDepthMm: leftGrooveDepth,
      face: 'Horní',
      note: grooveLabel,
    });
    bokLevy.cncOperations.push(leftGroove);
    cncOperations.push(leftGroove);

    const rightGroove = projectWorldGroove({
      id: `${bokPravy.id}:back-groove`,
      partId: bokPravy.id,
      frame: bokPravy.cncFrame3D,
      widthMm: bokPravy.cncWidthMm,
      thicknessMm: bokPravy.thicknessMm,
      worldStartCenter: vec3(roundMm(W - tRight), ySideGrooveStart, backCenterlineZMm),
      worldEndCenter: vec3(roundMm(W - tRight), ySideGrooveEnd, backCenterlineZMm),
      grooveWidthMm: backCutWidthZMm,
      grooveDepthMm: rightGrooveDepth,
      face: 'Horní',
      note: grooveLabel,
    });
    bokPravy.cncOperations.push(rightGroove);
    cncOperations.push(rightGroove);

    const xBottomGrooveStart = Math.max(xBottomMin, xBackMin);
    const xBottomGrooveEnd = Math.min(xBottomMax, xBackMax);
    const bottomGroove = projectWorldGroove({
      id: `${dno.id}:back-groove`,
      partId: dno.id,
      frame: dno.cncFrame3D,
      widthMm: dno.cncWidthMm,
      thicknessMm: dno.thicknessMm,
      worldStartCenter: vec3(xBottomGrooveStart, roundMm(hPlinth + tBottom), backCenterlineZMm),
      worldEndCenter: vec3(xBottomGrooveEnd, roundMm(hPlinth + tBottom), backCenterlineZMm),
      grooveWidthMm: backCutWidthZMm,
      grooveDepthMm: bottomGrooveDepth,
      face: 'Horní',
      note: grooveLabel,
    });
    dno.cncOperations.push(bottomGroove);
    cncOperations.push(bottomGroove);

    if (groovedTopTarget) {
      const xTopBoundMin = groovedTopTarget.bounds3D.minX;
      const xTopBoundMax = groovedTopTarget.bounds3D.maxX;
      const xTopGrooveStart = Math.max(xTopBoundMin, xBackMin);
      const xTopGrooveEnd = Math.min(xTopBoundMax, xBackMax);

      const topGroove = projectWorldGroove({
        id: `${groovedTopTarget.id}:back-groove`,
        partId: groovedTopTarget.id,
        frame: groovedTopTarget.cncFrame3D,
        widthMm: groovedTopTarget.cncWidthMm,
        thicknessMm: groovedTopTarget.thicknessMm,
        worldStartCenter: vec3(
          xTopGrooveStart,
          roundMm(H - groovedTopTarget.thicknessMm),
          backCenterlineZMm,
        ),
        worldEndCenter: vec3(
          xTopGrooveEnd,
          roundMm(H - groovedTopTarget.thicknessMm),
          backCenterlineZMm,
        ),
        grooveWidthMm: backCutWidthZMm,
        grooveDepthMm: topGrooveDepth,
        face: 'Horní',
        note: grooveLabel,
      });
      groovedTopTarget.cncOperations.push(topGroove);
      cncOperations.push(topGroove);
    }
  }

  // 6. Plinth boards / rails (Soklová lišta for 'nozky', optional plinth rails for 'boky-na-zem')
  if (hPlinth > 0 && cabinet.plinth.includeFrontPlinthBoard) {
    const isInsetBetweenSides = cabinet.baseMode === 'boky-na-zem' && bottomMode === 'vložené';
    const xSoklMin = isInsetBetweenSides ? tLeft : 0;
    const xSoklMax = isInsetBetweenSides ? roundMm(W - tRight) : W;
    const soklWidth = roundMm(xSoklMax - xSoklMin);
    const zFrontFace = roundMm(
      Math.min(D - Math.max(0, cabinet.plinth.frontRecessMm), bottomMaxZ),
    );
    const sideEndEdge: EdgeBandingThicknessMm = isInsetBetweenSides ? 0 : edgeDefaults.frontMm;
    const soklFrontKey = cabinet.baseMode === 'nozky' ? 'sokl' : 'sokl-predni';
    const soklFrontMat = resolvePanelMaterialOverride(
      cabinet,
      soklFrontKey,
      carcassMaterial,
      materialsCatalog,
    );

    const soklPredni = instantiatePanel({
      cabinet,
      panelKey: soklFrontKey,
      role: 'sokl',
      name: cabinet.baseMode === 'nozky' ? 'Soklová lišta' : 'Sokl přední',
      material: soklFrontMat,
      baseOrigin: vec3(xSoklMin, hPlinth, zFrontFace),
      axisU: WORLD_POS_X,
      spanU: soklWidth,
      axisV: WORLD_NEG_Y,
      spanV: hPlinth,
      exposure: {
        frontEdge: 0, // top edge butts underneath Dno
        rearEdge: edgeDefaults.rearExposedMm, // bottom edge facing floor
        positiveSecondaryEdge: sideEndEdge,
        negativeSecondaryEdge: sideEndEdge,
        primaryFrontNormal: WORLD_POS_Y,
        primaryRearNormal: WORLD_NEG_Y,
        positiveSecondaryNormal: WORLD_NEG_X,
        negativeSecondaryNormal: WORLD_POS_X,
      },
    });
    panels.push(soklPredni);
  }

  if (
    cabinet.baseMode === 'boky-na-zem' &&
    hPlinth > 0 &&
    cabinet.plinth.includeRearPlinthRail
  ) {
    const isInsetBetweenSides = bottomMode === 'vložené';
    const xSoklMin = isInsetBetweenSides ? tLeft : 0;
    const xSoklMax = isInsetBetweenSides ? roundMm(W - tRight) : W;
    const soklWidth = roundMm(xSoklMax - xSoklMin);
    const rearRecess = Math.max(0, cabinet.plinth.rearRecessMm ?? 50);
    const soklRearMat = resolvePanelMaterialOverride(
      cabinet,
      'sokl-zadni',
      carcassMaterial,
      materialsCatalog,
    );
    const zRearRailFront = roundMm(zCarcassRear + rearRecess + soklRearMat.thicknessMm);
    const sideEndEdge: EdgeBandingThicknessMm = isInsetBetweenSides ? 0 : edgeDefaults.rearExposedMm;

    const soklZadni = instantiatePanel({
      cabinet,
      panelKey: 'sokl-zadni',
      role: 'sokl',
      name: 'Sokl zadní',
      material: soklRearMat,
      baseOrigin: vec3(xSoklMin, hPlinth, zRearRailFront),
      axisU: WORLD_POS_X,
      spanU: soklWidth,
      axisV: WORLD_NEG_Y,
      spanV: hPlinth,
      exposure: {
        frontEdge: 0,
        rearEdge: edgeDefaults.rearExposedMm,
        positiveSecondaryEdge: sideEndEdge,
        negativeSecondaryEdge: sideEndEdge,
        primaryFrontNormal: WORLD_POS_Y,
        primaryRearNormal: WORLD_NEG_Y,
        positiveSecondaryNormal: WORLD_NEG_X,
        negativeSecondaryNormal: WORLD_POS_X,
      },
    });
    panels.push(soklZadni);
  }

  return {
    panels,
    cncOperations,
    geometry: {
      outerWidthMm: W,
      outerHeightMm: H,
      outerDepthMm: D,
      tLeft,
      tRight,
      tBottom,
      tTop,
      innerMinX: tLeft,
      innerMaxX: roundMm(W - tRight),
      innerMinY: roundMm(hPlinth + tBottom),
      innerMaxY: roundMm(H - tTop),
      plinthHeightMm: hPlinth,
      carcassRearZMm: zCarcassRear,
      bottomMode,
      topHasBackGroove,
      hasBackGrooveOrRabbet,
      backCutWidthZMm,
      backCutDepthMm,
      backCenterlineZMm,
      frontFraming,
      hasAnyFramingWall: anyFramingWall,
      frontRecessDepthMm,
      interiorFrontZMm,
    },
  };
}

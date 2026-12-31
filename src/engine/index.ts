import hardwareJson from '../data/hardware.json';
import {
  DEFAULT_HARDWARE_PROFILES,
  getHardwareProfileById,
} from '../data/hardwareProfiles';
import materialsJson from '../data/materials.json';
import type {
  CabinetConfig,
  CncOperation,
  HardwareItem,
  HardwareProfile,
  MaterialItem,
  Project,
} from '../types/cabinet';
import {
  type BomTotals,
  buildProjectBom,
  type CabinetBomContribution,
  computeCabinetLegAndClipCounts,
  CZECH_VAT_RATE,
  DEFAULT_SHEET_WASTE_FACTOR,
  EDGE_BANDING_TRIM_ALLOWANCE_PER_RUN_MM,
  type EdgeBandingBomLine,
  type HardwareBomLine,
  mergeCutList,
  type MergedCutListItem,
  type MaterialBomLine,
  type ProjectBomSummary,
} from './bom';
import {
  type BuildCarcassOptions,
  buildCarcassPanels,
  type CarcassBuildResult,
  type CarcassGeometrySummary,
  DEFAULT_OUTER_CARCASS_FRAMING,
  hasAnyFramingWall,
  normalizeOuterCarcassFrontFraming,
  resolvePanelMaterialOverride,
} from './carcass';
import {
  addVec,
  type Box3D,
  type CalculatedPanel,
  type CncMachineFrameResult,
  computePanelWorldBox3D,
  createCncMachineFrame,
  createGrooveOperation,
  createPanelFrame3D,
  crossVec,
  distVec,
  dotVec,
  faceCoordsToHorni,
  getEdgeInwardAxisWorld,
  getEdgeOutwardNormalWorld,
  getGrooveLocalBounds3D,
  horniCoordsToFace,
  horniToSpodni,
  localToWorld,
  normalizeVec,
  normVec,
  operationToWorld3D,
  type PanelFrame3D,
  pointToLineDistance3D,
  pointToSegmentDistance3D,
  projectWorldEdgeHole,
  projectWorldFaceHole,
  projectWorldGroove,
  resolveEdgeFromInwardDir,
  roundMm,
  scaleVec,
  shouldRotateForLibovolne,
  spodniToHorni,
  subVec,
  type Vec3,
  vec3,
  type WorldOperationGeometry,
  worldToLocal,
} from './cnc';
import {
  addDrawerToZone,
  buildZoneFronts,
  type BuildZoneFrontsParams,
  computeAvailableDrawerDepthMm,
  computeEdgeOverlayExtensionMm,
  computeHingeCountForHeight,
  createDefaultFourSideOverlay,
  createDefaultZoneDoorConfig,
  createDefaultZoneDrawersConfig,
  createSmartZoneOverlaysForFraming,
  DEFAULT_DRAWER_BACK_TOP_ABS_MM,
  DEFAULT_FRONT_ABS_MM,
  DEFAULT_FRONT_BUFFER_Z_MM,
  DEFAULT_FRONT_GAP_MM,
  DRAWER_DEPTH_CLEARANCE_MM,
  DRAWER_TOP_BOTTOM_CLEARANCE_MM,
  type DrawerSlideOption,
  type FrontDrawerSlideVisual,
  type FrontHandleVisual,
  type FrontHingeVisual,
  type FrontsBuildResult,
  type FrontVisualsSummary,
  getAvailableDrawerLengths,
  getAvailableDrawerSideHeights,
  isSharedInteriorDividerPanelId,
  listDrawerSlideOptions,
  listHandleOptions,
  listHingeOptions,
  removeDrawerFromZone,
  selectBestDrawerSlide,
  setZoneFront,
  syncZoneOverlaysWithFraming,
  updateDrawerInZone,
  updateZoneDoorConfig,
  updateZoneDrawersConfig,
} from './fronts';
import {
  addShelfToZone,
  buildInteriorLayout,
  type BuildInteriorParams,
  type CalculatedZone,
  createEmptyInteriorZone,
  findLayoutNodeById,
  type InteriorBuildResult,
  removeShelfFromZone,
  removeSplitNode,
  splitZoneNode,
  updateDividerJointOverride,
  updateShelfInZone,
  updateSplitSizes,
  updateZoneSystem32,
} from './interior';
import {
  buildCarcassJoinery,
  buildPlinthTopDowels,
  computeSeamStationsZ,
  createEmptyJoineryHardwareCounts,
  type JoineryBuildResult,
  type JoineryHardwareCounts,
  type JointStationZ,
  type MatingHolePair3D,
  mergeJoineryHardwareCounts,
  projectSeamJoinery,
  resolveMatingFaceOnPanel,
  type SeamJoinerySpec,
} from './joinery';
import {
  type ValidateCabinetInput,
  validateCabinet,
  type ValidationIssue,
  type ValidationIssueCode,
  type ValidationResult,
  type ValidationSeverity,
} from './validator';

export interface EngineCatalogContext {
  materials?: MaterialItem[];
  hardware?: HardwareItem[];
  profiles?: HardwareProfile[];
}

export interface CabinetCalculationResult {
  cabinet: CabinetConfig;
  quantity: number;
  carcassMaterial: MaterialItem;
  frontMaterial: MaterialItem;
  backMaterial: MaterialItem;
  drawerMaterial: MaterialItem;
  hardwareProfile: HardwareProfile;
  panels: CalculatedPanel[];
  cncOperations: CncOperation[];
  matingPairs: MatingHolePair3D[];
  hardwareCounts: JoineryHardwareCounts;
  shelfPinCountsByCode: Record<string, number>;
  frontHardwareCountsByCode: Record<string, number>;
  frontVisuals: FrontVisualsSummary;
  zones: CalculatedZone[];
  geometry: CarcassGeometrySummary;
  validation: ValidationResult;
  bom: ProjectBomSummary;
}

export interface ProjectCalculationResult {
  project: Project;
  cabinets: CabinetCalculationResult[];
  cutList: MergedCutListItem[];
  allPanels: CalculatedPanel[];
  allCncOperations: CncOperation[];
  validation: ValidationResult;
  bom: ProjectBomSummary;
}

const DEFAULT_MATERIALS_CATALOG = materialsJson as MaterialItem[];
const DEFAULT_HARDWARE_CATALOG = hardwareJson as HardwareItem[];

export function getDefaultMaterialsCatalog(): MaterialItem[] {
  return DEFAULT_MATERIALS_CATALOG;
}

export function getDefaultHardwareCatalog(): HardwareItem[] {
  return DEFAULT_HARDWARE_CATALOG;
}

export function resolveMaterialById(
  materialId: number,
  materials: MaterialItem[] = DEFAULT_MATERIALS_CATALOG,
): MaterialItem {
  const found = materials.find((item) => item.id === materialId);
  if (!found) {
    throw new Error(`Materiál s ID ${materialId} nebyl nalezen v katalogu.`);
  }
  return found;
}

export function resolveHardwareProfile(
  cabinet: CabinetConfig,
  profiles: HardwareProfile[] = DEFAULT_HARDWARE_PROFILES,
  projectDefaultProfileId?: string,
): HardwareProfile {
  const targetId =
    cabinet.joinery.hardwareProfileId ??
    cabinet.hardwareProfileId ??
    projectDefaultProfileId ??
    DEFAULT_HARDWARE_PROFILES[0].id;
  return (
    profiles.find((profile) => profile.id === targetId) ??
    getHardwareProfileById(targetId)
  );
}

/**
 * Pure TypeScript calculation entrypoint for a single cabinet configuration:
 * generates finished cut panels, ABS edge mapping, back grooves/rabbets, 3D-aligned joinery CNC
 * operations, Czech bounds/collision validation, and single-cabinet BOM summary.
 */
export function calculateCabinet(
  cabinet: CabinetConfig,
  catalog: EngineCatalogContext = {},
  projectDefaultProfileId?: string,
): CabinetCalculationResult {
  const materials = catalog.materials ?? DEFAULT_MATERIALS_CATALOG;
  const hardware = catalog.hardware ?? DEFAULT_HARDWARE_CATALOG;
  const profiles = catalog.profiles ?? DEFAULT_HARDWARE_PROFILES;

  const carcassMaterial = resolveMaterialById(cabinet.carcassMaterialId, materials);
  const frontMaterial =
    materials.find((item) => item.id === cabinet.frontMaterialId) ?? carcassMaterial;
  const effectiveBackMatId = cabinet.back.materialId || cabinet.backMaterialId;
  const backMaterial = resolveMaterialById(effectiveBackMatId, materials);
  const hardwareProfile = resolveHardwareProfile(cabinet, profiles, projectDefaultProfileId);
  const drawerMaterial =
    cabinet.drawerMaterialId !== undefined
      ? resolveMaterialById(cabinet.drawerMaterialId, materials)
      : (materials.find((item) => item.id === hardwareProfile.defaultDrawerMaterialId) ??
        materials.find((item) => item.thicknessMm === 16 && item.available) ??
        carcassMaterial);

  let maxFrontThicknessMm = frontMaterial.thicknessMm;
  if (cabinet.panelMaterialOverrides) {
    for (const [panelKey, matId] of Object.entries(cabinet.panelMaterialOverrides)) {
      if (
        typeof matId === 'number' &&
        (panelKey.startsWith('dvirka-') || panelKey.startsWith('celo-zasuvky-'))
      ) {
        const mat = materials.find((item) => item.id === matId);
        if (mat && mat.thicknessMm > maxFrontThicknessMm) {
          maxFrontThicknessMm = mat.thicknessMm;
        }
      }
    }
  }
  const frontRecessDepthMm = roundMm(maxFrontThicknessMm + DEFAULT_FRONT_BUFFER_Z_MM);
  const carcassResult = buildCarcassPanels(cabinet, carcassMaterial, backMaterial, {
    frontRecessDepthMm,
    materialsCatalog: materials,
  });
  const joineryResult = buildCarcassJoinery({
    cabinet,
    panels: carcassResult.panels,
    geometry: carcassResult.geometry,
    profile: hardwareProfile,
  });
  const interiorResult = buildInteriorLayout({
    cabinet,
    carcassPanels: carcassResult.panels,
    geometry: carcassResult.geometry,
    carcassMaterial,
    materialsCatalog: materials,
    profile: hardwareProfile,
  });

  const existingPanels = [...carcassResult.panels, ...interiorResult.panels];
  const plinthTopJoineryResult = buildPlinthTopDowels({
    cabinet,
    panels: existingPanels,
    geometry: carcassResult.geometry,
    profile: hardwareProfile,
  });
  const frontsResult = buildZoneFronts({
    cabinet,
    zones: interiorResult.zones,
    existingPanels,
    carcassMaterial,
    frontMaterial,
    drawerMaterial,
    materialsCatalog: materials,
    hardwareCatalog: hardware,
    profile: hardwareProfile,
  });

  const allPanels = [...existingPanels, ...frontsResult.panels];
  const allCncOperations = [
    ...carcassResult.cncOperations,
    ...joineryResult.operations,
    ...interiorResult.cncOperations,
    ...plinthTopJoineryResult.operations,
    ...frontsResult.cncOperations,
  ];
  const allMatingPairs = [
    ...joineryResult.matingPairs,
    ...interiorResult.matingPairs,
    ...plinthTopJoineryResult.matingPairs,
  ];
  const combinedHardwareCounts = mergeJoineryHardwareCounts(
    mergeJoineryHardwareCounts(joineryResult.hardwareCounts, interiorResult.hardwareCounts),
    plinthTopJoineryResult.hardwareCounts,
  );

  const resolvedBackPanel = carcassResult.panels.find((p) => p.role === 'zada');
  const validation = validateCabinet({
    cabinet,
    panels: allPanels,
    cncOperations: allCncOperations,
    backThicknessMm: resolvedBackPanel?.thicknessMm ?? backMaterial.thicknessMm,
    extraIssues: [...interiorResult.issues, ...frontsResult.issues],
  });

  const quantity = Math.max(1, cabinet.quantity);
  const contribution: CabinetBomContribution = {
    cabinet,
    quantity,
    panels: allPanels,
    profile: hardwareProfile,
    joineryCounts: combinedHardwareCounts,
    shelfPinCountsByCode: interiorResult.shelfPinCountsByCode,
    frontHardwareCountsByCode: frontsResult.hardwareCountsByCode,
  };
  const bom = buildProjectBom([contribution], materials, hardware);

  return {
    cabinet,
    quantity,
    carcassMaterial,
    frontMaterial,
    backMaterial,
    drawerMaterial,
    hardwareProfile,
    panels: allPanels,
    cncOperations: allCncOperations,
    matingPairs: allMatingPairs,
    hardwareCounts: combinedHardwareCounts,
    shelfPinCountsByCode: interiorResult.shelfPinCountsByCode,
    frontHardwareCountsByCode: frontsResult.hardwareCountsByCode,
    frontVisuals: frontsResult.visuals,
    zones: interiorResult.zones,
    geometry: carcassResult.geometry,
    validation,
    bom,
  };
}

/**
 * Pure TypeScript multi-cabinet project aggregator:
 * computes each cabinet, merges identical panels into a consolidated cut list, collects all CNC
 * operations and Czech validation diagnostics, and aggregates board `m²`, ABS edge `bm`, hardware
 * SKUs, and 21% Czech VAT totals.
 */
export function calculateProject(
  project: Project,
  catalog: EngineCatalogContext = {},
): ProjectCalculationResult {
  const materials = catalog.materials ?? DEFAULT_MATERIALS_CATALOG;
  const hardware = catalog.hardware ?? DEFAULT_HARDWARE_CATALOG;
  const profiles = catalog.profiles ?? DEFAULT_HARDWARE_PROFILES;

  const cabinets = project.cabinets.map((cabinet) =>
    calculateCabinet(cabinet, { materials, hardware, profiles }, project.defaultHardwareProfileId),
  );

  const contributions: CabinetBomContribution[] = cabinets.map((res) => ({
    cabinet: res.cabinet,
    quantity: res.quantity,
    panels: res.panels,
    profile: res.hardwareProfile,
    joineryCounts: res.hardwareCounts,
    shelfPinCountsByCode: res.shelfPinCountsByCode,
    frontHardwareCountsByCode: res.frontHardwareCountsByCode,
  }));

  const cutList = mergeCutList(contributions);
  const bom = buildProjectBom(contributions, materials, hardware);

  const allPanels = cabinets.flatMap((res) => res.panels);
  const allCncOperations = cabinets.flatMap((res) => res.cncOperations);
  const allIssues = cabinets.flatMap((res) => res.validation.issues);
  const errors = allIssues.filter((issue) => issue.severity === 'error');
  const warnings = allIssues.filter((issue) => issue.severity === 'warning');

  return {
    project,
    cabinets,
    cutList,
    allPanels,
    allCncOperations,
    validation: {
      valid: errors.length === 0,
      issues: allIssues,
      errors,
      warnings,
    },
    bom,
  };
}

export {
  addDrawerToZone,
  addShelfToZone,
  addVec,
  buildCarcassJoinery,
  buildCarcassPanels,
  buildInteriorLayout,
  buildPlinthTopDowels,
  buildProjectBom,
  buildZoneFronts,
  computeAvailableDrawerDepthMm,
  computeCabinetLegAndClipCounts,
  computeEdgeOverlayExtensionMm,
  computeHingeCountForHeight,
  computePanelWorldBox3D,
  computeSeamStationsZ,
  createCncMachineFrame,
  createDefaultFourSideOverlay,
  createDefaultZoneDoorConfig,
  createDefaultZoneDrawersConfig,
  createEmptyInteriorZone,
  createEmptyJoineryHardwareCounts,
  createGrooveOperation,
  createPanelFrame3D,
  createSmartZoneOverlaysForFraming,
  crossVec,
  CZECH_VAT_RATE,
  DEFAULT_DRAWER_BACK_TOP_ABS_MM,
  DEFAULT_FRONT_ABS_MM,
  DEFAULT_FRONT_BUFFER_Z_MM,
  DEFAULT_FRONT_GAP_MM,
  DEFAULT_OUTER_CARCASS_FRAMING,
  DEFAULT_SHEET_WASTE_FACTOR,
  distVec,
  dotVec,
  DRAWER_DEPTH_CLEARANCE_MM,
  DRAWER_TOP_BOTTOM_CLEARANCE_MM,
  EDGE_BANDING_TRIM_ALLOWANCE_PER_RUN_MM,
  faceCoordsToHorni,
  findLayoutNodeById,
  getAvailableDrawerLengths,
  getAvailableDrawerSideHeights,
  getEdgeInwardAxisWorld,
  getEdgeOutwardNormalWorld,
  getGrooveLocalBounds3D,
  hasAnyFramingWall,
  horniCoordsToFace,
  horniToSpodni,
  isSharedInteriorDividerPanelId,
  listDrawerSlideOptions,
  listHandleOptions,
  listHingeOptions,
  localToWorld,
  mergeCutList,
  mergeJoineryHardwareCounts,
  normalizeOuterCarcassFrontFraming,
  normalizeVec,
  normVec,
  operationToWorld3D,
  pointToLineDistance3D,
  pointToSegmentDistance3D,
  projectSeamJoinery,
  projectWorldEdgeHole,
  projectWorldFaceHole,
  projectWorldGroove,
  removeDrawerFromZone,
  removeShelfFromZone,
  removeSplitNode,
  resolveEdgeFromInwardDir,
  resolveMatingFaceOnPanel,
  resolvePanelMaterialOverride,
  roundMm,
  scaleVec,
  selectBestDrawerSlide,
  setZoneFront,
  shouldRotateForLibovolne,
  splitZoneNode,
  spodniToHorni,
  subVec,
  syncZoneOverlaysWithFraming,
  updateDividerJointOverride,
  updateDrawerInZone,
  updateShelfInZone,
  updateSplitSizes,
  updateZoneDoorConfig,
  updateZoneDrawersConfig,
  updateZoneSystem32,
  validateCabinet,
  vec3,
  worldToLocal,
};

export type {
  BomTotals,
  Box3D,
  BuildCarcassOptions,
  BuildInteriorParams,
  BuildZoneFrontsParams,
  CabinetBomContribution,
  CalculatedPanel,
  CalculatedZone,
  CarcassBuildResult,
  CarcassGeometrySummary,
  CncMachineFrameResult,
  DrawerSlideOption,
  EdgeBandingBomLine,
  FrontDrawerSlideVisual,
  FrontHandleVisual,
  FrontHingeVisual,
  FrontsBuildResult,
  FrontVisualsSummary,
  HardwareBomLine,
  InteriorBuildResult,
  JoineryBuildResult,
  JoineryHardwareCounts,
  JointStationZ,
  MaterialBomLine,
  MatingHolePair3D,
  MergedCutListItem,
  PanelFrame3D,
  ProjectBomSummary,
  SeamJoinerySpec,
  ValidateCabinetInput,
  ValidationIssue,
  ValidationIssueCode,
  ValidationResult,
  ValidationSeverity,
  Vec3,
  WorldOperationGeometry,
};

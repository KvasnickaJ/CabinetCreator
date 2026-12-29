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
  buildCarcassPanels,
  type CarcassBuildResult,
  type CarcassGeometrySummary,
} from './carcass';
import {
  addVec,
  type Box3D,
  type CalculatedPanel,
  computePanelWorldBox3D,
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
  backMaterial: MaterialItem;
  hardwareProfile: HardwareProfile;
  panels: CalculatedPanel[];
  cncOperations: CncOperation[];
  matingPairs: MatingHolePair3D[];
  hardwareCounts: JoineryHardwareCounts;
  shelfPinCountsByCode: Record<string, number>;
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
  const effectiveBackMatId = cabinet.back.materialId || cabinet.backMaterialId;
  const backMaterial = resolveMaterialById(effectiveBackMatId, materials);
  const hardwareProfile = resolveHardwareProfile(cabinet, profiles, projectDefaultProfileId);

  const carcassResult = buildCarcassPanels(cabinet, carcassMaterial, backMaterial);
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
    profile: hardwareProfile,
  });

  const allPanels = [...carcassResult.panels, ...interiorResult.panels];
  const allCncOperations = [
    ...carcassResult.cncOperations,
    ...joineryResult.operations,
    ...interiorResult.cncOperations,
  ];
  const allMatingPairs = [...joineryResult.matingPairs, ...interiorResult.matingPairs];
  const combinedHardwareCounts = mergeJoineryHardwareCounts(
    joineryResult.hardwareCounts,
    interiorResult.hardwareCounts,
  );

  const validation = validateCabinet({
    cabinet,
    panels: allPanels,
    cncOperations: allCncOperations,
    backThicknessMm: backMaterial.thicknessMm,
    extraIssues: interiorResult.issues,
  });

  const quantity = Math.max(1, cabinet.quantity);
  const contribution: CabinetBomContribution = {
    cabinet,
    quantity,
    panels: allPanels,
    profile: hardwareProfile,
    joineryCounts: combinedHardwareCounts,
    shelfPinCountsByCode: interiorResult.shelfPinCountsByCode,
  };
  const bom = buildProjectBom([contribution], materials, hardware);

  return {
    cabinet,
    quantity,
    carcassMaterial,
    backMaterial,
    hardwareProfile,
    panels: allPanels,
    cncOperations: allCncOperations,
    matingPairs: allMatingPairs,
    hardwareCounts: combinedHardwareCounts,
    shelfPinCountsByCode: interiorResult.shelfPinCountsByCode,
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
  addShelfToZone,
  addVec,
  buildCarcassJoinery,
  buildCarcassPanels,
  buildInteriorLayout,
  buildProjectBom,
  computeCabinetLegAndClipCounts,
  computePanelWorldBox3D,
  computeSeamStationsZ,
  createEmptyInteriorZone,
  createEmptyJoineryHardwareCounts,
  createGrooveOperation,
  createPanelFrame3D,
  crossVec,
  CZECH_VAT_RATE,
  DEFAULT_SHEET_WASTE_FACTOR,
  distVec,
  dotVec,
  EDGE_BANDING_TRIM_ALLOWANCE_PER_RUN_MM,
  faceCoordsToHorni,
  findLayoutNodeById,
  getEdgeInwardAxisWorld,
  getEdgeOutwardNormalWorld,
  getGrooveLocalBounds3D,
  horniCoordsToFace,
  horniToSpodni,
  localToWorld,
  mergeCutList,
  mergeJoineryHardwareCounts,
  normalizeVec,
  normVec,
  operationToWorld3D,
  pointToLineDistance3D,
  pointToSegmentDistance3D,
  projectSeamJoinery,
  projectWorldEdgeHole,
  projectWorldFaceHole,
  projectWorldGroove,
  removeShelfFromZone,
  removeSplitNode,
  resolveEdgeFromInwardDir,
  resolveMatingFaceOnPanel,
  roundMm,
  scaleVec,
  shouldRotateForLibovolne,
  splitZoneNode,
  spodniToHorni,
  subVec,
  updateDividerJointOverride,
  updateShelfInZone,
  updateSplitSizes,
  updateZoneSystem32,
  validateCabinet,
  vec3,
  worldToLocal,
};

export type {
  BomTotals,
  Box3D,
  BuildInteriorParams,
  CabinetBomContribution,
  CalculatedPanel,
  CalculatedZone,
  CarcassBuildResult,
  CarcassGeometrySummary,
  EdgeBandingBomLine,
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

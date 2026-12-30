import {
  createDefaultBackParams,
  createDefaultJoineryConfig,
  createDefaultPlinthConfig,
  DEFAULT_HARDWARE_CODES,
  DEFAULT_HARDWARE_PROFILES,
  getHardwareProfileById,
} from '../data/hardwareProfiles';
import {
  type CabinetCalculationResult,
  createEmptyInteriorZone,
  getDefaultMaterialsCatalog,
  type HardwareBomLine,
  type MergedCutListItem,
} from '../engine';
import type {
  CabinetConfig,
  CncFace,
  CncOperation,
  DoorMountType,
  DoorOpeningSide,
  DowelMode,
  DrawerSideHeightMm,
  DrawerSystemKind,
  FourSideOverlay,
  HandleOrientation,
  HandlePlacement,
  HandlePositionPreset,
  HardwareItem,
  HardwareProfile,
  InteriorJointOverride,
  JoineryMethod,
  JointVisibility,
  LayoutNode,
  LayoutSplitHorizontalNode,
  LayoutSplitVerticalNode,
  LayoutZoneNode,
  MaterialItem,
  OuterCarcassFrontFraming,
  OuterCarcassFrontMode,
  PanelGrainOrientation,
  Project,
  SharedDividerPinMode,
  ShelfPositionMode,
  SplitSizingMode,
  System32Config,
  System32RangeMode,
  ZoneDoorConfig,
  ZoneDrawerItem,
  ZoneDrawersConfig,
  ZoneFrontConfig,
  ZoneShelfItem,
} from '../types/cabinet';

export const WORKSPACE_STORAGE_KEY = 'cabinet-configurator:workspace:v2';
export const DEFAULT_CARCASS_MATERIAL_ID = 33; // DTDL 18 Egger W960 SM Bílá
export const DEFAULT_BACK_MATERIAL_ID = 463; // HDF 3 Kronospan LAK 101 PE Bílá
export const DEFAULT_DRAWER_MATERIAL_ID = 32; // DTDL 16 Egger W960 SM Bílá

export type CabinetRotationDeg = 0 | 90 | 180 | 270;

export interface CabinetPlacement {
  xMm: number;
  yMm: number;
  zMm: number;
  rotationDeg?: CabinetRotationDeg;
}

export interface CabinetWorldBox {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface SnapGuide {
  axis: 'x' | 'y' | 'z';
  valueMm: number;
  label: string;
}

export interface SnapPlacementResult {
  placement: CabinetPlacement;
  guides: SnapGuide[];
}

export interface OrderEntryProgress {
  enteredPanels: Record<string, boolean>;
  enteredCncOps: Record<string, boolean>;
  enteredHardware: Record<string, boolean>;
}

export interface OrderEntryProgressStats {
  enteredPanelsCount: number;
  totalPanelsCount: number;
  enteredCncOpsCount: number;
  totalCncOpsCount: number;
  enteredHardwareCount: number;
  totalHardwareCount: number;
}

export interface CutListCabinetSource {
  cabinetId: string;
  cabinetName: string;
  count: number;
}

export interface WorkspaceState {
  project: Project;
  hardwareProfiles: HardwareProfile[];
  selectedCabinetId: string;
  cabinetPlacements?: Record<string, CabinetPlacement>;
  orderEntryProgress?: OrderEntryProgress;
}

export function createEmptyOrderEntryProgress(): OrderEntryProgress {
  return {
    enteredPanels: {},
    enteredCncOps: {},
    enteredHardware: {},
  };
}

function normalizeBooleanRecord(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (key && val === true) {
      out[key] = true;
    }
  }
  return out;
}

export function normalizeOrderEntryProgress(raw: unknown): OrderEntryProgress {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyOrderEntryProgress();
  }
  const rec = raw as Record<string, unknown>;
  return {
    enteredPanels: normalizeBooleanRecord(rec.enteredPanels),
    enteredCncOps: normalizeBooleanRecord(rec.enteredCncOps),
    enteredHardware: normalizeBooleanRecord(rec.enteredHardware),
  };
}

export function buildStableCncOpKey(op: CncOperation): string {
  return [
    op.Plocha,
    op.Typ,
    op.Ø ?? '-',
    op.X,
    op.Y,
    op.Z ?? '-',
    op.Šířka ?? '-',
    op['d / hl'] ?? '-',
    op.Hrana ?? '-',
  ].join('|');
}

export function buildCncOpProgressKey(
  panelSignature: string,
  opIndex: number,
  op: CncOperation,
): string {
  return `${panelSignature}::${opIndex}::${buildStableCncOpKey(op)}`;
}

export function toggleProgressRecordKey(
  record: Record<string, boolean>,
  key: string,
  checked?: boolean,
): Record<string, boolean> {
  const nextChecked = checked ?? !record[key];
  if (nextChecked) {
    return { ...record, [key]: true };
  }
  if (!record[key]) {
    return record;
  }
  const copy = { ...record };
  delete copy[key];
  return copy;
}

export function countEnteredCncOpsForItem(
  item: Pick<MergedCutListItem, 'signature' | 'cncOperations'>,
  enteredCncOps?: Record<string, boolean>,
): number {
  if (!enteredCncOps) return 0;
  let count = 0;
  item.cncOperations.forEach((op, idx) => {
    if (enteredCncOps[buildCncOpProgressKey(item.signature, idx, op)]) {
      count += 1;
    }
  });
  return count;
}

export function computeOrderEntryProgressStats(
  cutList: ReadonlyArray<MergedCutListItem>,
  hardware: ReadonlyArray<HardwareBomLine>,
  progress?: OrderEntryProgress,
): OrderEntryProgressStats {
  const safe = progress ?? createEmptyOrderEntryProgress();
  let enteredPanelsCount = 0;
  let enteredCncOpsCount = 0;
  let totalCncOpsCount = 0;

  for (const item of cutList) {
    if (safe.enteredPanels[item.signature]) {
      enteredPanelsCount += 1;
    }
    totalCncOpsCount += item.cncOperations.length;
    enteredCncOpsCount += countEnteredCncOpsForItem(item, safe.enteredCncOps);
  }

  let enteredHardwareCount = 0;
  for (const line of hardware) {
    if (safe.enteredHardware[line.code]) {
      enteredHardwareCount += 1;
    }
  }

  return {
    enteredPanelsCount,
    totalPanelsCount: cutList.length,
    enteredCncOpsCount,
    totalCncOpsCount,
    enteredHardwareCount,
    totalHardwareCount: hardware.length,
  };
}

function buildPanelSignatureForSourceMatch(
  panel: CabinetCalculationResult['panels'][number],
): string {
  const edgeSig = `${panel.edges.hrana1Mm}/${panel.edges.hrana2Mm}/${panel.edges.hrana3Mm}/${panel.edges.hrana4Mm}`;
  const cncSig = panel.cncOperations.map(buildStableCncOpKey).sort().join(';');
  return `${panel.materialId}|${panel.thicknessMm}|${panel.lengthMm}x${panel.widthMm}|${panel.grainOrientation}|${edgeSig}|${cncSig}`;
}

export function getCutListCabinetBreakdown(
  item: Pick<MergedCutListItem, 'signature' | 'cabinetIds' | 'sourcePanelIds'>,
  cabinets: ReadonlyArray<CabinetCalculationResult>,
): CutListCabinetSource[] {
  const cabIdSet = new Set(item.cabinetIds);
  const sourcePanelIdSet = new Set(item.sourcePanelIds);
  const out: CutListCabinetSource[] = [];

  for (const cabCalc of cabinets) {
    if (!cabIdSet.has(cabCalc.cabinet.id)) continue;
    const cabQty = Math.max(1, cabCalc.quantity);
    let count = 0;
    for (const panel of cabCalc.panels) {
      if (
        sourcePanelIdSet.has(panel.id) &&
        buildPanelSignatureForSourceMatch(panel) === item.signature
      ) {
        count += panel.quantity * cabQty;
      }
    }
    if (count > 0) {
      out.push({
        cabinetId: cabCalc.cabinet.id,
        cabinetName: cabCalc.cabinet.name,
        count,
      });
    }
  }

  return out;
}

export function formatCutListCabinetBreakdown(
  sources: ReadonlyArray<CutListCabinetSource>,
): string {
  return sources.map((s) => `${s.cabinetName} (${s.count}×)`).join(', ');
}

export function normalizeCabinetRotation(deg?: number): CabinetRotationDeg {
  const norm = (((deg ?? 0) % 360) + 360) % 360;
  if (norm === 90 || norm === 180 || norm === 270) return norm;
  return 0;
}

export function getRotatedCabinetSize(
  cabinet: Pick<CabinetConfig, 'widthMm' | 'heightMm' | 'depthMm'>,
  rotationDeg?: number,
): { widthMm: number; heightMm: number; depthMm: number } {
  const rot = normalizeCabinetRotation(rotationDeg);
  return {
    widthMm: rot === 90 || rot === 270 ? cabinet.depthMm : cabinet.widthMm,
    heightMm: cabinet.heightMm,
    depthMm: rot === 90 || rot === 270 ? cabinet.widthMm : cabinet.depthMm,
  };
}

export function getCabinetWorldBox(
  cabinet: Pick<CabinetConfig, 'id' | 'name' | 'widthMm' | 'heightMm' | 'depthMm'>,
  placement: CabinetPlacement,
): CabinetWorldBox {
  const size = getRotatedCabinetSize(cabinet, placement.rotationDeg);
  return {
    id: cabinet.id,
    name: cabinet.name,
    minX: placement.xMm,
    maxX: placement.xMm + size.widthMm,
    minY: placement.yMm,
    maxY: placement.yMm + size.heightMm,
    minZ: placement.zMm,
    maxZ: placement.zMm + size.depthMm,
  };
}

export const MAX_VISUAL_SET_INSTANCES_PER_CABINET = 40;

export interface CabinetSetInstance {
  instanceId: string;
  cabinet: CabinetConfig;
  instanceIndex: number;
  label: string;
}

export function getCabinetInstanceId(cabinetId: string, instanceIndex: number): string {
  return instanceIndex === 0 ? cabinetId : `${cabinetId}#${instanceIndex + 1}`;
}

export function expandCabinetSetInstances(
  cabinets: ReadonlyArray<CabinetConfig>,
): CabinetSetInstance[] {
  const out: CabinetSetInstance[] = [];
  for (const cab of cabinets) {
    const qty = Math.min(
      MAX_VISUAL_SET_INSTANCES_PER_CABINET,
      Math.max(1, Math.floor(cab.quantity || 1)),
    );
    for (let i = 0; i < qty; i += 1) {
      out.push({
        instanceId: getCabinetInstanceId(cab.id, i),
        cabinet: cab,
        instanceIndex: i,
        label: qty > 1 ? `${cab.name} (${i + 1}/${qty})` : cab.name,
      });
    }
  }
  return out;
}

export function ensureCabinetPlacements(
  cabinets: ReadonlyArray<CabinetConfig>,
  existing?: Record<string, CabinetPlacement>,
): Record<string, CabinetPlacement> {
  const instances = expandCabinetSetInstances(cabinets);
  const next: Record<string, CabinetPlacement> = {};
  let cursorRightX = 0;

  for (const inst of instances) {
    const raw = existing?.[inst.instanceId];
    if (
      raw &&
      Number.isFinite(raw.xMm) &&
      Number.isFinite(raw.yMm) &&
      Number.isFinite(raw.zMm)
    ) {
      const rot = normalizeCabinetRotation(raw.rotationDeg);
      const clean: CabinetPlacement = {
        xMm: Math.round(raw.xMm),
        yMm: Math.max(0, Math.round(raw.yMm)),
        zMm: Math.max(0, Math.round(raw.zMm)),
        rotationDeg: rot,
      };
      next[inst.instanceId] = clean;
      const size = getRotatedCabinetSize(inst.cabinet, rot);
      cursorRightX = Math.max(cursorRightX, clean.xMm + size.widthMm);
    }
  }

  for (const inst of instances) {
    if (next[inst.instanceId]) continue;
    next[inst.instanceId] = {
      xMm: Math.round(cursorRightX),
      yMm: 0,
      zMm: 0,
      rotationDeg: 0,
    };
    cursorRightX += inst.cabinet.widthMm;
  }

  return next;
}

export function arrangeCabinetsInRow(
  cabinets: ReadonlyArray<CabinetConfig>,
  existing?: Record<string, CabinetPlacement>,
): Record<string, CabinetPlacement> {
  const instances = expandCabinetSetInstances(cabinets);
  const next: Record<string, CabinetPlacement> = {};
  let cursorX = 0;

  for (const inst of instances) {
    const rot = normalizeCabinetRotation(existing?.[inst.instanceId]?.rotationDeg);
    const size = getRotatedCabinetSize(inst.cabinet, rot);
    next[inst.instanceId] = {
      xMm: Math.round(cursorX),
      yMm: 0,
      zMm: 0,
      rotationDeg: rot,
    };
    cursorX += size.widthMm;
  }

  return next;
}

function intervalsOverlap(aMin: number, aMax: number, bMin: number, bMax: number, pad = 0): boolean {
  return aMin < bMax + pad && aMax > bMin - pad;
}

export function snapCabinetPlacement(params: {
  movingSize: { widthMm: number; heightMm: number; depthMm: number };
  raw: CabinetPlacement;
  others: ReadonlyArray<CabinetWorldBox>;
  axisMode: 'xz' | 'xy' | 'y';
  snapEnabled?: boolean;
  thresholdMm?: number;
  wallClamp?: boolean;
}): SnapPlacementResult {
  const {
    movingSize,
    raw,
    others,
    axisMode,
    snapEnabled = true,
    thresholdMm = 35,
    wallClamp = true,
  } = params;
  const W = movingSize.widthMm;
  const H = movingSize.heightMm;
  const D = movingSize.depthMm;
  const rot = normalizeCabinetRotation(raw.rotationDeg);

  const clampedRaw: CabinetPlacement = {
    xMm: Math.round(raw.xMm),
    yMm: Math.max(0, Math.round(raw.yMm)),
    zMm: wallClamp ? Math.max(0, Math.round(raw.zMm)) : Math.round(raw.zMm),
    rotationDeg: rot,
  };

  if (!snapEnabled) {
    return { placement: clampedRaw, guides: [] };
  }

  interface SnapCandidate {
    value: number;
    guideValue: number;
    dist: number;
    label: string;
  }

  let bestX: SnapCandidate | null = null;
  let bestY: SnapCandidate | null = null;
  let bestZ: SnapCandidate | null = null;

  const tryX = (candidateX: number, guideX: number, label: string, bias = 0) => {
    const dist = Math.abs(candidateX - raw.xMm) + bias;
    if (Math.abs(candidateX - raw.xMm) <= thresholdMm && (!bestX || dist < bestX.dist)) {
      bestX = { value: Math.round(candidateX), guideValue: guideX, dist, label };
    }
  };

  const tryY = (candidateY: number, guideY: number, label: string, bias = 0) => {
    if (candidateY < -0.01) return;
    const clampedY = Math.max(0, Math.round(candidateY));
    const dist = Math.abs(clampedY - clampedRaw.yMm) + bias;
    if (Math.abs(clampedY - clampedRaw.yMm) <= thresholdMm && (!bestY || dist < bestY.dist)) {
      bestY = { value: clampedY, guideValue: guideY, dist, label };
    }
  };

  const tryZ = (candidateZ: number, guideZ: number, label: string, bias = 0) => {
    if (wallClamp && candidateZ < -0.01) return;
    const clampedZ = wallClamp ? Math.max(0, Math.round(candidateZ)) : Math.round(candidateZ);
    const dist = Math.abs(clampedZ - clampedRaw.zMm) + bias;
    if (Math.abs(clampedZ - clampedRaw.zMm) <= thresholdMm && (!bestZ || dist < bestZ.dist)) {
      bestZ = { value: clampedZ, guideValue: guideZ, dist, label };
    }
  };

  if (axisMode === 'xz' || axisMode === 'xy') {
    for (const o of others) {
      const zOverlap = intervalsOverlap(raw.zMm, raw.zMm + D, o.minZ, o.maxZ, thresholdMm);
      const yOverlap = intervalsOverlap(
        clampedRaw.yMm,
        clampedRaw.yMm + H,
        o.minY,
        o.maxY,
        thresholdMm,
      );

      if (zOverlap && yOverlap) {
        tryX(o.maxX, o.maxX, `Vedle vpravo od „${o.name}“`);
        tryX(o.minX - W, o.minX, `Vedle vlevo od „${o.name}“`);
      }
      if (axisMode === 'xy') {
        const alignBias = zOverlap ? 0.5 : 2;
        tryX(o.minX, o.minX, `Zarovnáno vlevo s „${o.name}“`, alignBias);
        tryX(o.maxX - W, o.maxX, `Zarovnáno vpravo s „${o.name}“`, alignBias);
      } else {
        tryX(o.minX, o.minX, `Zarovnáno vlevo s „${o.name}“`, 2);
        tryX(o.maxX - W, o.maxX, `Zarovnáno vpravo s „${o.name}“`, 2);
      }
    }
  }

  const finalX = bestX !== null ? (bestX as SnapCandidate).value : clampedRaw.xMm;

  if (axisMode === 'xz') {
    tryZ(0, 0, 'Ke stěně (Z = 0 mm)', 0.5);
    for (const o of others) {
      const xOverlap = intervalsOverlap(finalX, finalX + W, o.minX, o.maxX, thresholdMm);
      tryZ(o.minZ, o.minZ, `Zarovnáno zezadu s „${o.name}“`, 0.5);
      tryZ(o.maxZ - D, o.maxZ, `Zarovnáno zepředu s „${o.name}“`, 0.5);
      if (xOverlap) {
        tryZ(o.maxZ, o.maxZ, `Před „${o.name}“`, 0);
        tryZ(o.minZ - D, o.minZ, `Za „${o.name}“`, 0);
      }
    }
  }

  const finalZ = bestZ !== null ? (bestZ as SnapCandidate).value : clampedRaw.zMm;

  if (axisMode === 'xy' || axisMode === 'y') {
    tryY(0, 0, 'Na podlaze (Y = 0 mm)', 1);
    for (const o of others) {
      const footprintOverlap =
        intervalsOverlap(finalX, finalX + W, o.minX, o.maxX, -1) &&
        intervalsOverlap(finalZ, finalZ + D, o.minZ, o.maxZ, -1);

      if (footprintOverlap) {
        tryY(o.maxY, o.maxY, `Na horní ploše „${o.name}“`, 0);
        if (o.minY >= H) {
          tryY(o.minY - H, o.minY, `Pod „${o.name}“`, 0);
        }
      }
      tryY(o.minY, o.minY, `Stejná spodní úroveň jako „${o.name}“`, 2);
      if (o.maxY >= H) {
        tryY(o.maxY - H, o.maxY, `Zarovnána horní hrana s „${o.name}“`, 2);
      }
    }
  }

  const finalY = bestY !== null ? (bestY as SnapCandidate).value : clampedRaw.yMm;
  const guides: SnapGuide[] = [];
  if (bestX !== null) {
    const picked = bestX as SnapCandidate;
    guides.push({ axis: 'x', valueMm: picked.guideValue, label: picked.label });
  }
  if (bestY !== null) {
    const picked = bestY as SnapCandidate;
    guides.push({ axis: 'y', valueMm: picked.guideValue, label: picked.label });
  }
  if (bestZ !== null) {
    const picked = bestZ as SnapCandidate;
    guides.push({ axis: 'z', valueMm: picked.guideValue, label: picked.label });
  }

  return {
    placement: {
      xMm: finalX,
      yMm: finalY,
      zMm: finalZ,
      rotationDeg: rot,
    },
    guides,
  };
}

export function resolveFloorWallDragPosition(params: {
  startPlacement: CabinetPlacement;
  grabOffset: { x: number; y: number; z: number };
  hitFloor: { x: number; z: number } | null;
  hitWall: { x: number; y: number } | null;
  wallClimbDeadzoneMm?: number;
}): {
  rawX: number;
  rawY: number;
  rawZ: number;
  effectiveAxis: 'xz' | 'xy';
  wallClimbed: boolean;
} {
  const {
    startPlacement,
    grabOffset,
    hitFloor,
    hitWall,
    wallClimbDeadzoneMm = 15,
  } = params;

  if (startPlacement.yMm > 0 && startPlacement.zMm <= 1 && hitWall) {
    const wallRawY = hitWall.y - grabOffset.y;
    if (wallRawY >= -10) {
      return {
        rawX: hitWall.x - grabOffset.x,
        rawY: Math.max(0, wallRawY),
        rawZ: 0,
        effectiveAxis: 'xy',
        wallClimbed: wallRawY > 0,
      };
    }
    if (hitFloor) {
      return {
        rawX: hitFloor.x - grabOffset.x,
        rawY: 0,
        rawZ: Math.max(0, hitFloor.z - grabOffset.z),
        effectiveAxis: 'xz',
        wallClimbed: false,
      };
    }
  }

  if (hitFloor) {
    const rawXFloor = hitFloor.x - grabOffset.x;
    const rawZFloor = hitFloor.z - grabOffset.z;

    if (rawZFloor >= 0) {
      return {
        rawX: rawXFloor,
        rawY: startPlacement.yMm,
        rawZ: rawZFloor,
        effectiveAxis: 'xz',
        wallClimbed: false,
      };
    }

    if (-rawZFloor <= wallClimbDeadzoneMm) {
      return {
        rawX: rawXFloor,
        rawY: startPlacement.yMm,
        rawZ: 0,
        effectiveAxis: 'xz',
        wallClimbed: false,
      };
    }

    const climbedY = hitWall
      ? Math.max(0, hitWall.y)
      : Math.max(0, -rawZFloor - wallClimbDeadzoneMm);
    const climbedX = hitWall ? hitWall.x - grabOffset.x : rawXFloor;

    return {
      rawX: climbedX,
      rawY: climbedY,
      rawZ: 0,
      effectiveAxis: 'xy',
      wallClimbed: true,
    };
  }

  if (hitWall) {
    return {
      rawX: hitWall.x - grabOffset.x,
      rawY: Math.max(0, hitWall.y - grabOffset.y),
      rawZ: 0,
      effectiveAxis: 'xy',
      wallClimbed: true,
    };
  }

  return {
    rawX: startPlacement.xMm,
    rawY: startPlacement.yMm,
    rawZ: Math.max(0, startPlacement.zMm),
    effectiveAxis: 'xz',
    wallClimbed: false,
  };
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function resolveDefaultMaterialId(
  preferredId: number,
  fallbackPredicate: (item: MaterialItem) => boolean,
  materials: MaterialItem[],
): number {
  const exact = materials.find((item) => item.id === preferredId);
  if (exact) return exact.id;
  const fallback = materials.find(fallbackPredicate) ?? materials[0];
  return fallback ? fallback.id : preferredId;
}

export function computeAutoRabbetDimensions(
  carcassThicknessMm: number,
  backThicknessMm: number,
): { rabbetWidthMm: number; rabbetDepthMm: number } {
  const rabbetWidthMm = Math.max(1, Number(backThicknessMm.toFixed(1)));
  const maxValidDepth = Math.max(1, Number((carcassThicknessMm - 2).toFixed(1)));
  const targetDepth = Math.max(4, Number((carcassThicknessMm - 6).toFixed(1)));
  return {
    rabbetWidthMm,
    rabbetDepthMm: Math.min(maxValidDepth, targetDepth),
  };
}

export function syncCabinetAutoBackParams(
  cabinet: CabinetConfig,
  materials: MaterialItem[] = getDefaultMaterialsCatalog(),
): CabinetConfig {
  const carcassMat = materials.find((m) => m.id === cabinet.carcassMaterialId);
  const resolvedBackId = cabinet.back?.materialId ?? cabinet.backMaterialId;
  const backMat = materials.find((m) => m.id === resolvedBackId);
  const carcassThicknessMm = carcassMat ? carcassMat.thicknessMm : 18;
  const backThicknessMm = backMat ? backMat.thicknessMm : 3;
  const { rabbetWidthMm, rabbetDepthMm } = computeAutoRabbetDimensions(
    carcassThicknessMm,
    backThicknessMm,
  );

  if (
    cabinet.back.grooveWidthMm === backThicknessMm &&
    cabinet.back.grooveDepthMm === 12 &&
    cabinet.back.rabbetWidthMm === rabbetWidthMm &&
    cabinet.back.rabbetDepthMm === rabbetDepthMm
  ) {
    return cabinet;
  }

  return {
    ...cabinet,
    back: {
      ...cabinet.back,
      grooveWidthMm: backThicknessMm,
      grooveDepthMm: 12,
      rabbetWidthMm,
      rabbetDepthMm,
    },
  };
}

export function mergeHardwareProfiles(customProfiles?: HardwareProfile[]): HardwareProfile[] {
  const byId = new Map<string, HardwareProfile>();
  for (const preset of DEFAULT_HARDWARE_PROFILES) {
    byId.set(preset.id, { ...preset });
  }
  if (customProfiles) {
    for (const profile of customProfiles) {
      if (profile && typeof profile.id === 'string' && profile.id.trim().length > 0) {
        const base = getHardwareProfileById(profile.id);
        const rawBackHeights = profile.strongBoxBackHeightsMm;
        const isLegacyStrongBoxDefaults =
          rawBackHeights !== undefined &&
          rawBackHeights[86] === 68 &&
          rawBackHeights[140] === 122 &&
          rawBackHeights[204] === 186;
        byId.set(profile.id, {
          ...base,
          ...profile,
          strongBoxBackHeightsMm: isLegacyStrongBoxDefaults
            ? { ...base.strongBoxBackHeightsMm }
            : {
                ...base.strongBoxBackHeightsMm,
                ...(rawBackHeights ?? {}),
              },
        });
      }
    }
  }
  return Array.from(byId.values());
}

function isValidGrainOrientation(value: unknown): value is PanelGrainOrientation {
  return value === 'svisle' || value === 'vodorovne' || value === 'libovolne';
}

function isValidSharedDividerPinMode(value: unknown): value is SharedDividerPinMode {
  return value === 'shallow-8mm' || value === 'through' || value === 'stagger-z';
}

function isValidSystem32RangeMode(value: unknown): value is System32RangeMode {
  return value === 'around-shelf' || value === 'full-zone';
}

function isValidSplitSizingMode(value: unknown): value is SplitSizingMode {
  return value === 'ratio' || value === 'fixed-mm';
}

function isValidShelfPositionMode(value: unknown): value is ShelfPositionMode {
  return value === 'auto-even' || value === 'from-bottom-mm' || value === 'ratio';
}

function isValidJointVisibility(value: unknown): value is JointVisibility {
  return value === 'Skrytá' || value === 'Viditelná';
}

function isValidJoineryMethod(value: unknown): value is JoineryMethod {
  return value === 'excentr-kolik' || value === 'kolik' || value === 'konfirmat';
}

function isValidDowelMode(value: unknown): value is DowelMode {
  return value === 'kolik-installed' || value === 'kolik-separate';
}

function isValidCamHousingFace(value: unknown): value is 'auto' | CncFace {
  return value === 'auto' || value === 'Horní' || value === 'Spodní';
}

function isValidDoorMountType(value: unknown): value is DoorMountType {
  return value === 'naložená' || value === 'polonaložená' || value === 'vložená';
}

function isValidOuterCarcassFrontMode(value: unknown): value is OuterCarcassFrontMode {
  return value === 'naložená' || value === 'vložená';
}

function normalizeOptionalFrontFraming(raw: unknown): OuterCarcassFrontFraming | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  return {
    top: isValidOuterCarcassFrontMode(rec.top) ? rec.top : 'naložená',
    bottom: isValidOuterCarcassFrontMode(rec.bottom) ? rec.bottom : 'naložená',
    left: isValidOuterCarcassFrontMode(rec.left) ? rec.left : 'naložená',
    right: isValidOuterCarcassFrontMode(rec.right) ? rec.right : 'naložená',
  };
}

function isValidDoorOpeningSide(value: unknown): value is DoorOpeningSide {
  return value === 'levá' || value === 'pravá' || value === 'dvoukřídlá';
}

function isValidHandleOrientation(value: unknown): value is HandleOrientation {
  return value === 'svisle' || value === 'vodorovne';
}

function isValidHandlePositionPreset(value: unknown): value is HandlePositionPreset {
  return (
    value === 'horni-roh' ||
    value === 'dolni-roh' ||
    value === 'stred-hrany' ||
    value === 'stred'
  );
}

function isValidDrawerSystemKind(value: unknown): value is DrawerSystemKind {
  return value === 'strongbox' || value === 'strongroll';
}

function isValidDrawerSideHeight(value: unknown): value is DrawerSideHeightMm {
  return (
    value === 54 ||
    value === 86 ||
    value === 118 ||
    value === 140 ||
    value === 150 ||
    value === 204
  );
}

function normalizeFourSideOverlay(raw: unknown): FourSideOverlay {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    top: isValidDoorMountType(rec.top) ? rec.top : 'naložená',
    bottom: isValidDoorMountType(rec.bottom) ? rec.bottom : 'naložená',
    left: isValidDoorMountType(rec.left) ? rec.left : 'naložená',
    right: isValidDoorMountType(rec.right) ? rec.right : 'naložená',
  };
}

function normalizeHandlePlacement(raw: unknown): HandlePlacement | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const handleCode =
    rec.handleCode === null
      ? null
      : typeof rec.handleCode === 'string' && rec.handleCode.trim().length > 0
        ? rec.handleCode
        : undefined;
  if (handleCode === undefined) return undefined;

  const out: HandlePlacement = { handleCode };
  if (isValidHandleOrientation(rec.orientation)) out.orientation = rec.orientation;
  if (isValidHandlePositionPreset(rec.position)) out.position = rec.position;
  if (
    typeof rec.edgeOffsetXMm === 'number' &&
    Number.isFinite(rec.edgeOffsetXMm) &&
    rec.edgeOffsetXMm >= 0
  ) {
    out.edgeOffsetXMm = rec.edgeOffsetXMm;
  }
  if (
    typeof rec.edgeOffsetYMm === 'number' &&
    Number.isFinite(rec.edgeOffsetYMm) &&
    rec.edgeOffsetYMm >= 0
  ) {
    out.edgeOffsetYMm = rec.edgeOffsetYMm;
  }
  return out;
}

function normalizeZoneDrawerItem(
  raw: unknown,
  idx: number,
  zoneId: string,
  system: DrawerSystemKind,
): ZoneDrawerItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const id =
    typeof rec.id === 'string' && rec.id.trim().length > 0
      ? rec.id
      : `${zoneId}-drawer-${idx + 1}`;
  const heightValue =
    typeof rec.heightValue === 'number' && Number.isFinite(rec.heightValue) && rec.heightValue > 0
      ? rec.heightValue
      : 1;
  const fallbackSideH: DrawerSideHeightMm = system === 'strongbox' ? 140 : 118;
  const sideHeightMm: DrawerSideHeightMm = isValidDrawerSideHeight(rec.sideHeightMm)
    ? rec.sideHeightMm
    : fallbackSideH;

  const item: ZoneDrawerItem = {
    id,
    heightValue,
    sideHeightMm,
  };
  if (
    typeof rec.nominalLengthMm === 'number' &&
    Number.isFinite(rec.nominalLengthMm) &&
    rec.nominalLengthMm > 0
  ) {
    item.nominalLengthMm = rec.nominalLengthMm;
  }
  if (typeof rec.slideCode === 'string' && rec.slideCode.trim().length > 0) {
    item.slideCode = rec.slideCode;
  }
  const handle = normalizeHandlePlacement(rec.handle);
  if (handle) item.handle = handle;
  if (typeof rec.label === 'string' && rec.label.trim().length > 0) {
    item.label = rec.label;
  }
  return item;
}

function normalizeZoneFrontConfig(raw: unknown, zoneId: string): ZoneFrontConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;

  if (rec.kind === 'doors') {
    const out: ZoneDoorConfig = {
      kind: 'doors',
      openingSide: isValidDoorOpeningSide(rec.openingSide) ? rec.openingSide : 'levá',
      overlays: normalizeFourSideOverlay(rec.overlays),
    };
    if (typeof rec.gapMm === 'number' && Number.isFinite(rec.gapMm) && rec.gapMm >= 0) {
      out.gapMm = rec.gapMm;
    }
    if (typeof rec.hingeCode === 'string' && rec.hingeCode.trim().length > 0) {
      out.hingeCode = rec.hingeCode;
    }
    if (typeof rec.mountingPlateCode === 'string' && rec.mountingPlateCode.trim().length > 0) {
      out.mountingPlateCode = rec.mountingPlateCode;
    }
    if (typeof rec.hingeCount === 'number' && Number.isFinite(rec.hingeCount) && rec.hingeCount >= 2) {
      out.hingeCount = Math.round(rec.hingeCount);
    }
    if (typeof rec.includeHingeCaps === 'boolean') {
      out.includeHingeCaps = rec.includeHingeCaps;
    }
    const handle = normalizeHandlePlacement(rec.handle);
    if (handle) out.handle = handle;
    if (typeof rec.materialId === 'number' && Number.isFinite(rec.materialId) && rec.materialId > 0) {
      out.materialId = rec.materialId;
    }
    return out;
  }

  if (rec.kind === 'drawers') {
    const system: DrawerSystemKind = isValidDrawerSystemKind(rec.system) ? rec.system : 'strongbox';
    const rawItems = Array.isArray(rec.items) ? rec.items : [];
    const items = rawItems
      .map((item, idx) => normalizeZoneDrawerItem(item, idx, zoneId, system))
      .filter((item): item is ZoneDrawerItem => item !== null);
    const out: ZoneDrawersConfig = {
      kind: 'drawers',
      system,
      overlays: normalizeFourSideOverlay(rec.overlays),
      items,
    };
    if (typeof rec.gapMm === 'number' && Number.isFinite(rec.gapMm) && rec.gapMm >= 0) {
      out.gapMm = rec.gapMm;
    }
    if (isValidSplitSizingMode(rec.sizingMode)) {
      out.sizingMode = rec.sizingMode;
    }
    const handle = normalizeHandlePlacement(rec.handle);
    if (handle) out.handle = handle;
    if (
      typeof rec.frontMaterialId === 'number' &&
      Number.isFinite(rec.frontMaterialId) &&
      rec.frontMaterialId > 0
    ) {
      out.frontMaterialId = rec.frontMaterialId;
    }
    if (
      typeof rec.drawerMaterialId === 'number' &&
      Number.isFinite(rec.drawerMaterialId) &&
      rec.drawerMaterialId > 0
    ) {
      out.drawerMaterialId = rec.drawerMaterialId;
    }
    return out;
  }

  return undefined;
}

function normalizePanelKeyGrainOverrides(
  raw: unknown,
): Partial<Record<string, PanelGrainOrientation>> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Partial<Record<string, PanelGrainOrientation>> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (key && isValidGrainOrientation(val)) {
      out[key] = val;
    }
  }
  return out;
}

function normalizePanelMaterialOverrides(
  raw: unknown,
  materials: MaterialItem[],
): Partial<Record<string, number>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const validIds = new Set(materials.map((m) => m.id));
  const out: Partial<Record<string, number>> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (key && typeof val === 'number' && Number.isFinite(val) && validIds.has(val)) {
      out[key] = val;
    }
  }
  return out;
}

function normalizeJointOverride(raw: unknown): InteriorJointOverride | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const out: InteriorJointOverride = {};
  if (isValidJointVisibility(rec.visibility)) out.visibility = rec.visibility;
  if (isValidJoineryMethod(rec.method)) out.method = rec.method;
  if (isValidDowelMode(rec.dowelMode)) out.dowelMode = rec.dowelMode;
  if (isValidCamHousingFace(rec.camHousingFace)) out.camHousingFace = rec.camHousingFace;
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeSystem32Config(raw: unknown): System32Config | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const out: System32Config = {};
  if (typeof rec.enabled === 'boolean') out.enabled = rec.enabled;
  if (typeof rec.pitchMm === 'number' && Number.isFinite(rec.pitchMm) && rec.pitchMm > 0) {
    out.pitchMm = rec.pitchMm;
  }
  if (
    typeof rec.frontOffsetMm === 'number' &&
    Number.isFinite(rec.frontOffsetMm) &&
    rec.frontOffsetMm >= 0
  ) {
    out.frontOffsetMm = rec.frontOffsetMm;
  }
  if (
    typeof rec.rearOffsetMm === 'number' &&
    Number.isFinite(rec.rearOffsetMm) &&
    rec.rearOffsetMm >= 0
  ) {
    out.rearOffsetMm = rec.rearOffsetMm;
  }
  if (
    typeof rec.holeDiameterMm === 'number' &&
    Number.isFinite(rec.holeDiameterMm) &&
    rec.holeDiameterMm > 0
  ) {
    out.holeDiameterMm = rec.holeDiameterMm;
  }
  if (
    typeof rec.holeDepthMm === 'number' &&
    Number.isFinite(rec.holeDepthMm) &&
    rec.holeDepthMm > 0
  ) {
    out.holeDepthMm = rec.holeDepthMm;
  }
  if (isValidSystem32RangeMode(rec.rangeMode)) out.rangeMode = rec.rangeMode;
  if (
    typeof rec.aroundShelfCount === 'number' &&
    Number.isFinite(rec.aroundShelfCount) &&
    rec.aroundShelfCount >= 0
  ) {
    out.aroundShelfCount = Math.round(rec.aroundShelfCount);
  }
  if (isValidSharedDividerPinMode(rec.sharedDividerPinMode)) {
    out.sharedDividerPinMode = rec.sharedDividerPinMode;
  }
  if (
    typeof rec.edgeClearanceMm === 'number' &&
    Number.isFinite(rec.edgeClearanceMm) &&
    rec.edgeClearanceMm >= 0
  ) {
    out.edgeClearanceMm = rec.edgeClearanceMm;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeZoneShelfItem(
  raw: unknown,
  idx: number,
  zoneId: string,
): ZoneShelfItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const kind = rec.kind === 'fixed' || rec.kind === 'adjustable' ? rec.kind : null;
  if (!kind) return null;

  const id =
    typeof rec.id === 'string' && rec.id.trim().length > 0
      ? rec.id
      : `${zoneId}-shelf-${idx + 1}`;
  const positionMode: ShelfPositionMode = isValidShelfPositionMode(rec.positionMode)
    ? rec.positionMode
    : 'auto-even';

  const shelf: ZoneShelfItem = {
    id,
    kind,
    positionMode,
  };

  if (typeof rec.positionMm === 'number' && Number.isFinite(rec.positionMm) && rec.positionMm >= 0) {
    shelf.positionMm = rec.positionMm;
  }
  if (typeof rec.ratio === 'number' && Number.isFinite(rec.ratio)) {
    shelf.ratio = Math.max(0.05, Math.min(0.95, rec.ratio));
  }
  if (
    typeof rec.sideClearanceMm === 'number' &&
    Number.isFinite(rec.sideClearanceMm) &&
    rec.sideClearanceMm >= 0
  ) {
    shelf.sideClearanceMm = rec.sideClearanceMm;
  }
  if (
    typeof rec.setbackFrontMm === 'number' &&
    Number.isFinite(rec.setbackFrontMm) &&
    rec.setbackFrontMm >= 0
  ) {
    shelf.setbackFrontMm = rec.setbackFrontMm;
  }
  if (typeof rec.shelfPinCode === 'string' && rec.shelfPinCode.trim().length > 0) {
    shelf.shelfPinCode = rec.shelfPinCode;
  }
  const jointOverride = normalizeJointOverride(rec.jointOverride);
  if (jointOverride) shelf.jointOverride = jointOverride;
  if (typeof rec.label === 'string' && rec.label.trim().length > 0) {
    shelf.label = rec.label;
  }

  return shelf;
}

function normalizeLayoutNode(raw: unknown, fallbackId = 'zone-root'): LayoutNode {
  if (!raw || typeof raw !== 'object') {
    return createEmptyInteriorZone(fallbackId);
  }
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === 'string' && rec.id.trim().length > 0 ? rec.id : fallbackId;
  const label = typeof rec.label === 'string' && rec.label.trim().length > 0 ? rec.label : undefined;

  if (rec.kind === 'split-vertical' || rec.kind === 'split-horizontal') {
    const rawChildren = Array.isArray(rec.children) ? rec.children : [];
    const children = rawChildren.map((child, idx) =>
      normalizeLayoutNode(child, `${id}-z${idx + 1}`),
    );
    if (children.length === 0) {
      return createEmptyInteriorZone(id, label);
    }
    if (children.length === 1) {
      return children[0];
    }

    const sizingMode: SplitSizingMode = isValidSplitSizingMode(rec.sizingMode)
      ? rec.sizingMode
      : 'ratio';
    const rawSizes = Array.isArray(rec.sizes) ? rec.sizes : [];
    const fallbackSize = sizingMode === 'ratio' ? 1 : 200;
    const sizes = children.map((_, idx) => {
      const val = rawSizes[idx];
      return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : fallbackSize;
    });

    const dividerJointOverrides: Record<number, InteriorJointOverride> = {};
    if (rec.dividerJointOverrides && typeof rec.dividerJointOverrides === 'object') {
      for (const [k, v] of Object.entries(rec.dividerJointOverrides as Record<string, unknown>)) {
        const idxNum = Number(k);
        if (Number.isInteger(idxNum) && idxNum >= 0) {
          const ov = normalizeJointOverride(v);
          if (ov) dividerJointOverrides[idxNum] = ov;
        }
      }
    }

    const baseSplit = {
      id,
      sizingMode,
      sizes,
      children,
      ...(Object.keys(dividerJointOverrides).length > 0 ? { dividerJointOverrides } : {}),
      ...(label ? { label } : {}),
    };

    if (rec.kind === 'split-vertical') {
      const split: LayoutSplitVerticalNode = { ...baseSplit, kind: 'split-vertical' };
      return split;
    }
    const split: LayoutSplitHorizontalNode = { ...baseSplit, kind: 'split-horizontal' };
    return split;
  }

  const rawShelves = Array.isArray(rec.shelves) ? rec.shelves : [];
  const shelves = rawShelves
    .map((item, idx) => normalizeZoneShelfItem(item, idx, id))
    .filter((item): item is ZoneShelfItem => item !== null);
  const system32 = normalizeSystem32Config(rec.system32);
  const front = normalizeZoneFrontConfig(rec.front, id);

  const zone: LayoutZoneNode = {
    id,
    kind: 'zone',
    shelves,
    ...(system32 ? { system32 } : {}),
    ...(front ? { front } : {}),
    ...(label ? { label } : {}),
  };
  return zone;
}

export type ResolvedInteriorPanelOwner =
  | {
      kind: 'divider';
      splitId: string;
      splitKind: 'split-vertical' | 'split-horizontal';
      dividerIndex: number;
      panelKey: string;
      override?: InteriorJointOverride;
    }
  | {
      kind: 'shelf';
      zoneId: string;
      shelf: ZoneShelfItem;
      panelKey: string;
    };

export function collectInteriorPanelKeyMap(
  root: LayoutNode | undefined,
): Map<string, ResolvedInteriorPanelOwner> {
  const map = new Map<string, ResolvedInteriorPanelOwner>();
  if (!root) return map;

  let verticalDividerCounter = 0;
  let horizontalDividerCounter = 0;
  let fixedShelfCounter = 0;
  let adjustableShelfCounter = 0;

  const walk = (node: LayoutNode): void => {
    if (node.kind === 'split-vertical') {
      for (let i = 0; i < node.children.length - 1; i += 1) {
        verticalDividerCounter += 1;
        const panelKey = `pricka-${verticalDividerCounter}`;
        map.set(panelKey, {
          kind: 'divider',
          splitId: node.id,
          splitKind: 'split-vertical',
          dividerIndex: i,
          panelKey,
          override: node.dividerJointOverrides?.[i],
        });
      }
      for (const child of node.children) {
        walk(child);
      }
      return;
    }

    if (node.kind === 'split-horizontal') {
      for (let i = 0; i < node.children.length - 1; i += 1) {
        horizontalDividerCounter += 1;
        const panelKey = `pevna-prepazka-${horizontalDividerCounter}`;
        map.set(panelKey, {
          kind: 'divider',
          splitId: node.id,
          splitKind: 'split-horizontal',
          dividerIndex: i,
          panelKey,
          override: node.dividerJointOverrides?.[i],
        });
      }
      for (const child of node.children) {
        walk(child);
      }
      return;
    }

    for (const shelf of node.shelves) {
      if (shelf.kind === 'fixed') {
        fixedShelfCounter += 1;
        const panelKey = `pevna-police-${fixedShelfCounter}`;
        map.set(panelKey, {
          kind: 'shelf',
          zoneId: node.id,
          shelf,
          panelKey,
        });
      } else {
        adjustableShelfCounter += 1;
        const panelKey = `prestavitelna-police-${adjustableShelfCounter}`;
        map.set(panelKey, {
          kind: 'shelf',
          zoneId: node.id,
          shelf,
          panelKey,
        });
      }
    }
  };

  walk(root);
  return map;
}

export function resolveInteriorPanelOwner(
  root: LayoutNode | undefined,
  panelKey: string,
): ResolvedInteriorPanelOwner | null {
  return collectInteriorPanelKeyMap(root).get(panelKey) ?? null;
}

export type ResolvedFrontPanelOwner =
  | {
      kind: 'doors';
      zoneId: string;
      panelKey: string;
      leafSide: 'left' | 'right';
      doorConfig: ZoneDoorConfig;
    }
  | {
      kind: 'drawer';
      zoneId: string;
      panelKey: string;
      partRole: 'celo-zasuvky' | 'dno-zasuvky' | 'zada-zasuvky';
      drawerIndex: number;
      drawerItem: ZoneDrawerItem;
      drawersConfig: ZoneDrawersConfig;
    };

export function collectFrontPanelKeyMap(
  root: LayoutNode | undefined,
): Map<string, ResolvedFrontPanelOwner> {
  const map = new Map<string, ResolvedFrontPanelOwner>();
  if (!root) return map;

  let doorZoneCounter = 0;
  let globalDrawerCounter = 0;

  const walk = (node: LayoutNode): void => {
    if (node.kind === 'zone') {
      if (!node.front) return;
      if (node.front.kind === 'doors') {
        doorZoneCounter += 1;
        if (node.front.openingSide === 'dvoukřídlá') {
          const leftKey = `dvirka-${doorZoneCounter}-leva`;
          const rightKey = `dvirka-${doorZoneCounter}-prava`;
          map.set(leftKey, {
            kind: 'doors',
            zoneId: node.id,
            panelKey: leftKey,
            leafSide: 'left',
            doorConfig: node.front,
          });
          map.set(rightKey, {
            kind: 'doors',
            zoneId: node.id,
            panelKey: rightKey,
            leafSide: 'right',
            doorConfig: node.front,
          });
        } else {
          const key = `dvirka-${doorZoneCounter}`;
          map.set(key, {
            kind: 'doors',
            zoneId: node.id,
            panelKey: key,
            leafSide: node.front.openingSide === 'pravá' ? 'right' : 'left',
            doorConfig: node.front,
          });
        }
        return;
      }

      node.front.items.forEach((item, dIdx) => {
        globalDrawerCounter += 1;
        const celoKey = `celo-zasuvky-${globalDrawerCounter}`;
        const dnoKey = `dno-zasuvky-${globalDrawerCounter}`;
        const zadaKey = `zada-zasuvky-${globalDrawerCounter}`;
        map.set(celoKey, {
          kind: 'drawer',
          zoneId: node.id,
          panelKey: celoKey,
          partRole: 'celo-zasuvky',
          drawerIndex: dIdx,
          drawerItem: item,
          drawersConfig: node.front as ZoneDrawersConfig,
        });
        map.set(dnoKey, {
          kind: 'drawer',
          zoneId: node.id,
          panelKey: dnoKey,
          partRole: 'dno-zasuvky',
          drawerIndex: dIdx,
          drawerItem: item,
          drawersConfig: node.front as ZoneDrawersConfig,
        });
        map.set(zadaKey, {
          kind: 'drawer',
          zoneId: node.id,
          panelKey: zadaKey,
          partRole: 'zada-zasuvky',
          drawerIndex: dIdx,
          drawerItem: item,
          drawersConfig: node.front as ZoneDrawersConfig,
        });
      });
      return;
    }

    for (const child of node.children) {
      walk(child);
    }
  };

  walk(root);
  return map;
}

export function resolveFrontPanelOwner(
  root: LayoutNode | undefined,
  panelKey: string,
): ResolvedFrontPanelOwner | null {
  return collectFrontPanelKeyMap(root).get(panelKey) ?? null;
}

export function getShelfPinOptions(hardwareCatalog: HardwareItem[]): HardwareItem[] {
  return hardwareCatalog.filter(
    (h) =>
      h.code === DEFAULT_HARDWARE_CODES.shelfPin ||
      h.code === DEFAULT_HARDWARE_CODES.shelfPinLocking ||
      h.name.toLowerCase().includes('podpěrka police'),
  );
}

export const SYSTEM32_RANGE_PRESETS = [
  { value: 'around-0', label: 'Pouze pro polici (bez dalších děr)' },
  { value: 'around-1', label: '1 díra nad a pod policí (±1)' },
  { value: 'around-2', label: '2 díry nad a pod policí (±2)' },
  { value: 'around-3', label: '3 díry nad a pod policí (±3)' },
  { value: 'full-zone', label: 'Systém 32 (po celé výšce zóny)' },
] as const;

export function getSystem32RangePresetValue(sys32?: System32Config): string {
  if (sys32?.rangeMode === 'full-zone') return 'full-zone';
  const count = sys32?.aroundShelfCount ?? 3;
  if (count === 0 || count === 1 || count === 2 || count === 3) {
    return `around-${count}`;
  }
  return 'around-custom';
}

export function patchFromSystem32RangePreset(
  value: string,
  currentAroundCount = 3,
): Partial<System32Config> {
  if (value === 'full-zone') {
    return { rangeMode: 'full-zone' };
  }
  if (value === 'around-custom') {
    const customCount = currentAroundCount >= 4 ? currentAroundCount : 4;
    return { rangeMode: 'around-shelf', aroundShelfCount: customCount };
  }
  const match = /^around-(\d+)$/.exec(value);
  if (match) {
    return {
      rangeMode: 'around-shelf',
      aroundShelfCount: Number(match[1]),
    };
  }
  return { rangeMode: 'around-shelf' };
}

export function cloneLayoutNode(node: LayoutNode): LayoutNode {
  return normalizeLayoutNode(node, node.id);
}

export function createDefaultCabinet(
  index = 1,
  profileId = DEFAULT_HARDWARE_PROFILES[0].id,
  materials: MaterialItem[] = getDefaultMaterialsCatalog(),
): CabinetConfig {
  const carcassMaterialId = resolveDefaultMaterialId(
    DEFAULT_CARCASS_MATERIAL_ID,
    (m) => m.available && m.category === 'DTDL' && m.thicknessMm === 18,
    materials,
  );
  const backMaterialId = resolveDefaultMaterialId(
    DEFAULT_BACK_MATERIAL_ID,
    (m) => m.available && m.thicknessMm <= 4,
    materials,
  );
  const drawerMaterialId = resolveDefaultMaterialId(
    DEFAULT_DRAWER_MATERIAL_ID,
    (m) => m.available && m.category === 'DTDL' && m.thicknessMm === 16,
    materials,
  );
  const profile = getHardwareProfileById(profileId);
  const joinery = createDefaultJoineryConfig(profile.id);
  const carcassMaterial = materials.find((m) => m.id === carcassMaterialId);
  const backMaterial = materials.find((m) => m.id === backMaterialId);
  const back = createDefaultBackParams(backMaterialId);
  const { rabbetWidthMm, rabbetDepthMm } = computeAutoRabbetDimensions(
    carcassMaterial ? carcassMaterial.thicknessMm : 18,
    backMaterial ? backMaterial.thicknessMm : 3,
  );
  back.mode = 'v-drazce';
  back.grooveWidthMm = backMaterial ? backMaterial.thicknessMm : 3;
  back.grooveDepthMm = 12;
  back.rabbetWidthMm = rabbetWidthMm;
  back.rabbetDepthMm = rabbetDepthMm;

  return {
    id: generateId('cab'),
    name: `Spodní skříňka ${index}`,
    quantity: 1,
    widthMm: 600,
    heightMm: 820,
    depthMm: 560,
    carcassMaterialId,
    frontMaterialId: carcassMaterialId,
    backMaterialId,
    drawerMaterialId,
    panelMaterialOverrides: {},
    baseMode: 'nozky',
    bottomMode: 'vložené',
    plinth: createDefaultPlinthConfig(profile.id),
    topMode: 'vložená',
    trnozWidthMm: 100,
    back,
    joinery,
    grainOrientation: 'svisle',
    panelGrainOverrides: {},
    panelKeyGrainOverrides: {},
    defaultEdgeBanding: {
      frontMm: 2,
      backMm: 0.45,
      topOrLeftMm: 2,
      bottomOrRightMm: 2,
    },
    panelEdgeOverrides: {},
    shelves: {
      id: 'shelf-1',
      count: 0,
      adjustable: true,
      setbackFrontMm: 20,
      shelfPinCode: 'M0100121',
    },
    interior: createEmptyInteriorZone(),
    doors: {
      enabled: false,
      mountType: 'naložená',
      openingSide: 'levá',
      hingeCode: 'M0900296',
      mountingPlateCode: 'M0900297',
      handleCode: null,
      gapMm: 3,
    },
    drawers: [],
    hardwareProfileId: profile.id,
  };
}

export function createDefaultProject(): Project {
  const now = new Date().toISOString();
  const profileId = DEFAULT_HARDWARE_PROFILES[0].id;
  const firstCabinet = createDefaultCabinet(1, profileId);

  return {
    id: generateId('proj'),
    name: 'Kuchyňská sestava 1',
    customerNote: '',
    createdAt: now,
    updatedAt: now,
    defaultHardwareProfileId: profileId,
    cabinets: [firstCabinet],
  };
}

export function createDefaultWorkspaceState(): WorkspaceState {
  const project = createDefaultProject();
  return {
    project,
    hardwareProfiles: mergeHardwareProfiles(),
    selectedCabinetId: project.cabinets[0].id,
    cabinetPlacements: ensureCabinetPlacements(project.cabinets),
    orderEntryProgress: createEmptyOrderEntryProgress(),
  };
}

export function duplicateCabinet(cabinet: CabinetConfig): CabinetConfig {
  return {
    ...cabinet,
    id: generateId('cab'),
    name: `${cabinet.name} (kopie)`,
    ...(cabinet.frontFraming ? { frontFraming: { ...cabinet.frontFraming } } : {}),
    plinth: { ...cabinet.plinth },
    back: { ...cabinet.back },
    joinery: {
      ...cabinet.joinery,
      jointVisibilityOverrides: cabinet.joinery.jointVisibilityOverrides
        ? { ...cabinet.joinery.jointVisibilityOverrides }
        : undefined,
    },
    panelGrainOverrides: { ...cabinet.panelGrainOverrides },
    panelKeyGrainOverrides: cabinet.panelKeyGrainOverrides
      ? { ...cabinet.panelKeyGrainOverrides }
      : {},
    panelMaterialOverrides: cabinet.panelMaterialOverrides
      ? { ...cabinet.panelMaterialOverrides }
      : {},
    defaultEdgeBanding: { ...cabinet.defaultEdgeBanding },
    panelEdgeOverrides: cabinet.panelEdgeOverrides
      ? Object.fromEntries(
          Object.entries(cabinet.panelEdgeOverrides).map(([k, v]) => [k, v ? { ...v } : v]),
        )
      : {},
    shelves: { ...cabinet.shelves },
    interior: cabinet.interior ? cloneLayoutNode(cabinet.interior) : createEmptyInteriorZone(),
    doors: { ...cabinet.doors },
    drawers: cabinet.drawers.map((d) => ({ ...d })),
  };
}

function normalizeCabinet(raw: Partial<CabinetConfig>, index: number): CabinetConfig {
  const fallback = createDefaultCabinet(index + 1, raw.hardwareProfileId);
  const materials = getDefaultMaterialsCatalog();
  const hasMaterial = (id: unknown): id is number =>
    typeof id === 'number' && materials.some((m) => m.id === id);

  const carcassMaterialId = hasMaterial(raw.carcassMaterialId)
    ? raw.carcassMaterialId
    : fallback.carcassMaterialId;
  const frontMaterialId = hasMaterial(raw.frontMaterialId)
    ? raw.frontMaterialId
    : carcassMaterialId;
  const rawBackId = raw.back?.materialId ?? raw.backMaterialId;
  const backMaterialId = hasMaterial(rawBackId) ? rawBackId : fallback.backMaterialId;
  const drawerMaterialId = hasMaterial(raw.drawerMaterialId)
    ? raw.drawerMaterialId
    : fallback.drawerMaterialId;

  const baseMode = raw.baseMode ?? fallback.baseMode;
  const bottomMode =
    baseMode === 'boky-na-zem' ? 'vložené' : (raw.bottomMode ?? fallback.bottomMode);
  const frontFraming = normalizeOptionalFrontFraming(raw.frontFraming);

  return syncCabinetAutoBackParams(
    {
      ...fallback,
      ...raw,
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : fallback.id,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : fallback.name,
      quantity:
        typeof raw.quantity === 'number' && raw.quantity >= 1 ? Math.floor(raw.quantity) : 1,
      widthMm:
        typeof raw.widthMm === 'number' && raw.widthMm > 0 ? raw.widthMm : fallback.widthMm,
      heightMm:
        typeof raw.heightMm === 'number' && raw.heightMm > 0 ? raw.heightMm : fallback.heightMm,
      depthMm:
        typeof raw.depthMm === 'number' && raw.depthMm > 0 ? raw.depthMm : fallback.depthMm,
      carcassMaterialId,
      frontMaterialId,
      backMaterialId,
      drawerMaterialId,
      panelMaterialOverrides: normalizePanelMaterialOverrides(
        raw.panelMaterialOverrides,
        materials,
      ),
      baseMode,
      bottomMode,
      frontFraming,
      plinth: { ...fallback.plinth, ...(raw.plinth ?? {}) },
      back: { ...fallback.back, ...(raw.back ?? {}), materialId: backMaterialId },
      joinery: { ...fallback.joinery, ...(raw.joinery ?? {}) },
      panelGrainOverrides: { ...(raw.panelGrainOverrides ?? {}) },
      panelKeyGrainOverrides: normalizePanelKeyGrainOverrides(raw.panelKeyGrainOverrides),
      defaultEdgeBanding: {
        ...fallback.defaultEdgeBanding,
        ...(raw.defaultEdgeBanding ?? {}),
      },
      panelEdgeOverrides: { ...(raw.panelEdgeOverrides ?? {}) },
      shelves: { ...fallback.shelves, ...(raw.shelves ?? {}) },
      interior: normalizeLayoutNode(raw.interior),
      doors: { ...fallback.doors, ...(raw.doors ?? {}) },
      drawers: Array.isArray(raw.drawers) ? raw.drawers.map((d) => ({ ...d })) : [],
    },
    materials,
  );
}

export function serializeProjectForExport(
  project: Project,
  hardwareProfiles?: HardwareProfile[],
  cabinetPlacements?: Record<string, CabinetPlacement>,
  orderEntryProgress?: OrderEntryProgress,
): string {
  const payload = {
    ...project,
    ...(hardwareProfiles ? { hardwareProfiles } : {}),
    ...(cabinetPlacements ? { cabinetPlacements } : {}),
    ...(orderEntryProgress ? { orderEntryProgress } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

function parseRawPlacements(
  raw: unknown,
): Record<string, CabinetPlacement> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, CabinetPlacement> = {};
  for (const [id, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const rec = val as Record<string, unknown>;
    if (
      typeof rec.xMm === 'number' &&
      Number.isFinite(rec.xMm) &&
      typeof rec.yMm === 'number' &&
      Number.isFinite(rec.yMm) &&
      typeof rec.zMm === 'number' &&
      Number.isFinite(rec.zMm)
    ) {
      out[id] = {
        xMm: Math.round(rec.xMm),
        yMm: Math.max(0, Math.round(rec.yMm)),
        zMm: Math.round(rec.zMm),
        rotationDeg: normalizeCabinetRotation(
          typeof rec.rotationDeg === 'number' ? rec.rotationDeg : 0,
        ),
      };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function parseImportedProjectJson(rawJson: string): {
  project: Project;
  hardwareProfiles: HardwareProfile[];
  cabinetPlacements: Record<string, CabinetPlacement>;
  orderEntryProgress: OrderEntryProgress;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Soubor neobsahuje platný formát JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Importovaný JSON musí obsahovat objekt projektu.');
  }

  const record = parsed as Record<string, unknown>;
  const projectCandidate =
    record.project && typeof record.project === 'object'
      ? (record.project as Record<string, unknown>)
      : record;

  if (!Array.isArray(projectCandidate.cabinets) || projectCandidate.cabinets.length === 0) {
    throw new Error('Projekt v JSON musí obsahovat alespoň jednu skříňku v poli „cabinets“.');
  }

  const rawProfiles = Array.isArray(record.hardwareProfiles)
    ? (record.hardwareProfiles as HardwareProfile[])
    : Array.isArray(projectCandidate.hardwareProfiles)
      ? (projectCandidate.hardwareProfiles as HardwareProfile[])
      : undefined;

  const now = new Date().toISOString();
  const normalizedCabinets = projectCandidate.cabinets.map((cab, idx) =>
    normalizeCabinet((cab ?? {}) as Partial<CabinetConfig>, idx),
  );

  const project: Project = {
    id:
      typeof projectCandidate.id === 'string' && projectCandidate.id.trim()
        ? projectCandidate.id
        : generateId('proj'),
    name:
      typeof projectCandidate.name === 'string' && projectCandidate.name.trim()
        ? projectCandidate.name
        : 'Importovaný projekt',
    customerNote:
      typeof projectCandidate.customerNote === 'string' ? projectCandidate.customerNote : '',
    createdAt:
      typeof projectCandidate.createdAt === 'string' && projectCandidate.createdAt.trim()
        ? projectCandidate.createdAt
        : now,
    updatedAt: now,
    defaultHardwareProfileId:
      typeof projectCandidate.defaultHardwareProfileId === 'string' &&
      projectCandidate.defaultHardwareProfileId.trim()
        ? projectCandidate.defaultHardwareProfileId
        : DEFAULT_HARDWARE_PROFILES[0].id,
    cabinets: normalizedCabinets,
  };

  const rawPlacements =
    parseRawPlacements(record.cabinetPlacements) ??
    parseRawPlacements(projectCandidate.cabinetPlacements);

  const rawProgress =
    record.orderEntryProgress ?? projectCandidate.orderEntryProgress;

  return {
    project,
    hardwareProfiles: mergeHardwareProfiles(rawProfiles),
    cabinetPlacements: ensureCabinetPlacements(normalizedCabinets, rawPlacements),
    orderEntryProgress: normalizeOrderEntryProgress(rawProgress),
  };
}

export function loadWorkspaceState(): WorkspaceState {
  const fallback = createDefaultWorkspaceState();
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }

  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as Partial<WorkspaceState> & {
      cabinets?: unknown;
    };

    if (parsed.project && Array.isArray(parsed.project.cabinets)) {
      const normalized = parseImportedProjectJson(JSON.stringify(parsed));
      const selectedExists = normalized.project.cabinets.some(
        (c) => c.id === parsed.selectedCabinetId,
      );
      return {
        project: normalized.project,
        hardwareProfiles: normalized.hardwareProfiles,
        selectedCabinetId: selectedExists
          ? (parsed.selectedCabinetId as string)
          : normalized.project.cabinets[0].id,
        cabinetPlacements: normalized.cabinetPlacements,
        orderEntryProgress: normalized.orderEntryProgress,
      };
    }

    if (Array.isArray(parsed.cabinets)) {
      const normalized = parseImportedProjectJson(raw);
      return {
        project: normalized.project,
        hardwareProfiles: normalized.hardwareProfiles,
        selectedCabinetId: normalized.project.cabinets[0].id,
        cabinetPlacements: normalized.cabinetPlacements,
        orderEntryProgress: normalized.orderEntryProgress,
      };
    }

    return fallback;
  } catch {
    return fallback;
  }
}

export function saveWorkspaceState(state: WorkspaceState): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / privacy-mode errors without breaking UI interaction
  }
}

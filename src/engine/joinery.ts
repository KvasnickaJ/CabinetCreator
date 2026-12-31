import {
  DEFAULT_DOWEL_EDGE_DEPTH_MM,
  DEFAULT_FACE_DOWEL_DEPTH_MM,
  DEFAULT_JOINT_EDGE_OFFSET_MM,
  DEFAULT_MIDDLE_JOINT_THRESHOLD_MM,
} from '../data/hardwareProfiles';
import type {
  CabinetConfig,
  CarcassJointId,
  CncFace,
  CncOperation,
  DowelMode,
  HardwareProfile,
  JointVisibility,
} from '../types/cabinet';
import type { CarcassGeometrySummary } from './carcass';
import {
  addVec,
  type CalculatedPanel,
  faceCoordsToHorni,
  getGrooveLocalBounds3D,
  projectWorldEdgeHole,
  projectWorldFaceHole,
  roundMm,
  scaleVec,
  type Vec3,
  vec3,
  worldToLocal,
} from './cnc';

export interface MatingHolePair3D {
  id: string;
  jointId: string;
  connectorKind: 'kolik' | 'konfirmat' | 'excentr';
  seamPointWorld: Vec3;
  inwardIntoEdgePanelWorld: Vec3;
  edgePanelId: string;
  edgeOperationId: string;
  facePanelId: string;
  faceOperationId: string;
  camHousingOperationId?: string;
}

export interface JoineryHardwareCounts {
  camBoltCount: number;
  camNutCount: number;
  confirmatCount: number;
  separateDowelCount: number;
  installedDowelCount: number;
}

export interface JoineryBuildResult {
  operations: CncOperation[];
  matingPairs: MatingHolePair3D[];
  hardwareCounts: JoineryHardwareCounts;
}

export interface JointStationZ {
  fastenerZ: number | null;
  dowelZ: number;
}

export interface SeamJoinerySpec {
  cabinetId: string;
  jointId: string;
  edgePanel: CalculatedPanel;
  facePanel: CalculatedPanel;
  /** Maps a 1D coordinate along the seam (typically cabinet Z) to the 3D point on the mating plane */
  seamPointAtZ: (z: number) => Vec3;
  /** Unit 3D vector pointing from the mating plane inward into edgePanel */
  inwardIntoEdgePanel: Vec3;
  stations: JointStationZ[];
  fastenerKind: 'excentr' | 'konfirmat' | 'none';
  dowelMode: DowelMode;
  dowelEdgeDepthMm: number;
  profile: HardwareProfile;
  camHousingFace: CncFace;
}

export function createEmptyJoineryHardwareCounts(): JoineryHardwareCounts {
  return {
    camBoltCount: 0,
    camNutCount: 0,
    confirmatCount: 0,
    separateDowelCount: 0,
    installedDowelCount: 0,
  };
}

export function mergeJoineryHardwareCounts(
  a: JoineryHardwareCounts,
  b: JoineryHardwareCounts,
): JoineryHardwareCounts {
  return {
    camBoltCount: a.camBoltCount + b.camBoltCount,
    camNutCount: a.camNutCount + b.camNutCount,
    confirmatCount: a.confirmatCount + b.confirmatCount,
    separateDowelCount: a.separateDowelCount + b.separateDowelCount,
    installedDowelCount: a.installedDowelCount + b.installedDowelCount,
  };
}

interface ResolvedJointMode {
  fastenerKind: 'excentr' | 'konfirmat' | 'none';
  visibility: JointVisibility | null;
}

function resolveJointMode(cabinet: CabinetConfig, jointId: CarcassJointId): ResolvedJointMode {
  const overrideVis = cabinet.joinery.jointVisibilityOverrides?.[jointId];
  if (overrideVis) {
    return {
      fastenerKind: overrideVis === 'Viditelná' ? 'excentr' : 'konfirmat',
      visibility: overrideVis,
    };
  }

  if (cabinet.joinery.method === 'kolik') {
    return { fastenerKind: 'none', visibility: null };
  }

  const globalVis: JointVisibility =
    cabinet.joinery.visibility ??
    (cabinet.joinery.method === 'konfirmat' ? 'Skrytá' : 'Viditelná');

  return {
    fastenerKind: globalVis === 'Viditelná' ? 'excentr' : 'konfirmat',
    visibility: globalVis,
  };
}

/**
 * Computes fastener + dowel stations along cabinet Z `[zMin, zMax]` for a carcass seam:
 * - Configurable edge offset (default `50 mm`) from front and rear seam ends
 * - Configurable `32 mm` center-to-center pitch between fastener and dowel
 * - Automatic middle joint pair when `cabinet.depthMm > middleJointThresholdMm` (default `500 mm`)
 *   and the seam has sufficient span without colliding with outer pairs
 * - Compact single centered pair for narrow stretchers (`Trnož`)
 */
export function computeSeamStationsZ(params: {
  zMin: number;
  zMax: number;
  cabinetDepthMm: number;
  edgeOffsetMm: number;
  spacingMm: number;
  middleJointThresholdMm: number;
  hasFastener: boolean;
}): JointStationZ[] {
  const {
    zMin,
    zMax,
    cabinetDepthMm,
    edgeOffsetMm,
    spacingMm,
    middleJointThresholdMm,
    hasFastener,
  } = params;
  const seamLength = zMax - zMin;

  if (!hasFastener) {
    if (seamLength < 2 * edgeOffsetMm + 16) {
      const zMid = roundMm((zMin + zMax) / 2);
      if (seamLength >= spacingMm + 20) {
        return [
          { fastenerZ: null, dowelZ: roundMm(zMid - spacingMm / 2) },
          { fastenerZ: null, dowelZ: roundMm(zMid + spacingMm / 2) },
        ];
      }
      return [{ fastenerZ: null, dowelZ: zMid }];
    }
    const stations: JointStationZ[] = [
      { fastenerZ: null, dowelZ: roundMm(zMin + edgeOffsetMm) },
      { fastenerZ: null, dowelZ: roundMm(zMax - edgeOffsetMm) },
    ];
    if (cabinetDepthMm > middleJointThresholdMm && seamLength >= 2 * edgeOffsetMm + 64) {
      stations.splice(1, 0, { fastenerZ: null, dowelZ: roundMm((zMin + zMax) / 2) });
    }
    return stations;
  }

  // Narrow stretcher (e.g. Trnož 100 mm): single centered pair separated by spacingMm (32 mm)
  const minTwoPairSpan = 2 * (edgeOffsetMm + spacingMm) + 20;
  if (seamLength < minTwoPairSpan) {
    const zMid = (zMin + zMax) / 2;
    const effectivePitch = Math.min(spacingMm, Math.max(16, seamLength - 24));
    return [
      {
        fastenerZ: roundMm(zMid - effectivePitch / 2),
        dowelZ: roundMm(zMid + effectivePitch / 2),
      },
    ];
  }

  const rearPair: JointStationZ = {
    fastenerZ: roundMm(zMin + edgeOffsetMm),
    dowelZ: roundMm(zMin + edgeOffsetMm + spacingMm),
  };
  const frontPair: JointStationZ = {
    fastenerZ: roundMm(zMax - edgeOffsetMm),
    dowelZ: roundMm(zMax - edgeOffsetMm - spacingMm),
  };

  const minThreePairSpan = 2 * (edgeOffsetMm + spacingMm) + spacingMm + 32;
  if (cabinetDepthMm > middleJointThresholdMm && seamLength >= minThreePairSpan) {
    const zMid = (zMin + zMax) / 2;
    const middlePair: JointStationZ = {
      fastenerZ: roundMm(zMid - spacingMm / 2),
      dowelZ: roundMm(zMid + spacingMm / 2),
    };
    return [rearPair, middlePair, frontPair];
  }

  return [rearPair, frontPair];
}

function chooseCamHousingFace(
  cabinet: CabinetConfig,
  edgePanel: CalculatedPanel,
  geometry: CarcassGeometrySummary,
): CncFace {
  const mode = cabinet.joinery.camHousingFaceMode ?? 'auto';
  if (mode === 'horni') return 'Horní';
  if (mode === 'spodni') return 'Spodní';

  // On a raised inset bottom panel (Dno vložené with plinthHeight > 0), place Excentr ø15
  // housings on the hidden underside (Spodní plocha); otherwise prefer single-face Horní.
  if (
    edgePanel.role === 'dno' &&
    geometry.bottomMode === 'vložené' &&
    geometry.plinthHeightMm > 0
  ) {
    return 'Spodní';
  }
  return 'Horní';
}

export function resolveMatingFaceOnPanel(facePanel: CalculatedPanel, seamPointWorld: Vec3): CncFace {
  const local = worldToLocal(facePanel.cncFrame3D, seamPointWorld);
  return Math.abs(local.zLocal - facePanel.thicknessMm) <= Math.abs(local.zLocal)
    ? 'Horní'
    : 'Spodní';
}

/**
 * Reusable single-seam 3D joinery projector for carcass joints, vertical/horizontal dividers,
 * and fixed shelves. Projects every dowel and fastener station into both `edgePanel` and
 * `facePanel` in world coordinates so mating alignment tolerance is `0.0 mm`.
 */
export function projectSeamJoinery(spec: SeamJoinerySpec): JoineryBuildResult {
  const {
    cabinetId,
    jointId,
    edgePanel,
    facePanel,
    seamPointAtZ,
    inwardIntoEdgePanel,
    stations,
    fastenerKind,
    dowelMode,
    dowelEdgeDepthMm,
    profile,
    camHousingFace,
  } = spec;

  const operations: CncOperation[] = [];
  const matingPairs: MatingHolePair3D[] = [];
  const hardwareCounts = createEmptyJoineryHardwareCounts();
  const isInstalledDowel = dowelMode === 'kolik-installed';

  stations.forEach((station, idx) => {
    // 1. Wood Dowel 8x35
    const dowelSeamWorld = seamPointAtZ(station.dowelZ);
    const dowelPairId = `${cabinetId}:${jointId}:dowel-${idx + 1}`;

    const dowelEdgeOp = projectWorldEdgeHole({
      id: `${dowelPairId}:edge`,
      partId: edgePanel.id,
      frame: edgePanel.cncFrame3D,
      worldEntryPoint: dowelSeamWorld,
      inwardDirWorld: inwardIntoEdgePanel,
      mode: isInstalledDowel ? 'Kolík 8x35' : 'Jen vrtání',
      diameterMm: profile.dowelDiameterMm,
      depthMm: isInstalledDowel ? null : dowelEdgeDepthMm,
      note: isInstalledDowel
        ? 'Strojně nalisovaný kolík 8x35'
        : `Otvor pro kolík 8x35 (kapsa ${dowelEdgeDepthMm} mm)`,
    });

    const matingFace = resolveMatingFaceOnPanel(facePanel, dowelSeamWorld);
    const dowelFaceOp = projectWorldFaceHole({
      id: `${dowelPairId}:face`,
      partId: facePanel.id,
      frame: facePanel.cncFrame3D,
      widthMm: facePanel.cncWidthMm,
      thicknessMm: facePanel.thicknessMm,
      worldEntryPoint: dowelSeamWorld,
      face: matingFace,
      through: false,
      diameterMm: profile.dowelDiameterMm,
      depthMm: DEFAULT_FACE_DOWEL_DEPTH_MM,
      note: 'Otvor do plochy pro kolík 8x35',
    });

    edgePanel.cncOperations.push(dowelEdgeOp);
    facePanel.cncOperations.push(dowelFaceOp);
    operations.push(dowelEdgeOp, dowelFaceOp);

    if (isInstalledDowel) {
      hardwareCounts.installedDowelCount += 1;
    } else {
      hardwareCounts.separateDowelCount += 1;
    }

    matingPairs.push({
      id: dowelPairId,
      jointId,
      connectorKind: 'kolik',
      seamPointWorld: dowelSeamWorld,
      inwardIntoEdgePanelWorld: inwardIntoEdgePanel,
      edgePanelId: edgePanel.id,
      edgeOperationId: dowelEdgeOp.id,
      facePanelId: facePanel.id,
      faceOperationId: dowelFaceOp.id,
    });

    // 2. Fastener (Viditelná -> Excentr M0901956 + M0900133; Skrytá -> Konfirmát M0100070)
    if (station.fastenerZ === null || fastenerKind === 'none') {
      return;
    }

    const fastSeamWorld = seamPointAtZ(station.fastenerZ);

    if (fastenerKind === 'konfirmat') {
      const confPairId = `${cabinetId}:${jointId}:konfirmat-${idx + 1}`;
      const edgePilotDepth = Math.max(
        25,
        roundMm(profile.confirmatLengthMm - facePanel.thicknessMm + 3),
      );

      const confEdgeOp = projectWorldEdgeHole({
        id: `${confPairId}:edge`,
        partId: edgePanel.id,
        frame: edgePanel.cncFrame3D,
        worldEntryPoint: fastSeamWorld,
        inwardDirWorld: inwardIntoEdgePanel,
        mode: 'Jen vrtání',
        diameterMm: 5,
        depthMm: edgePilotDepth,
        note: 'Vrtání do hrany pro konfirmát 7x50 (Skrytá)',
      });

      // Through-hole on facePanel machined from Horní plocha to preserve single-face machining
      const confFaceOp = projectWorldFaceHole({
        id: `${confPairId}:face`,
        partId: facePanel.id,
        frame: facePanel.cncFrame3D,
        widthMm: facePanel.cncWidthMm,
        thicknessMm: facePanel.thicknessMm,
        worldEntryPoint: fastSeamWorld,
        face: 'Horní',
        through: true,
        diameterMm: profile.confirmatDiameterMm,
        note: 'Průchozí vrtání pro konfirmát 7x50 (Skrytá)',
      });

      edgePanel.cncOperations.push(confEdgeOp);
      facePanel.cncOperations.push(confFaceOp);
      operations.push(confEdgeOp, confFaceOp);
      hardwareCounts.confirmatCount += 1;

      matingPairs.push({
        id: confPairId,
        jointId,
        connectorKind: 'konfirmat',
        seamPointWorld: fastSeamWorld,
        inwardIntoEdgePanelWorld: inwardIntoEdgePanel,
        edgePanelId: edgePanel.id,
        edgeOperationId: confEdgeOp.id,
        facePanelId: facePanel.id,
        faceOperationId: confFaceOp.id,
      });
    } else {
      // Excentr: cam bolt hole on facePanel + edge cross-hole & ø15 cam nut housing on edgePanel
      const excPairId = `${cabinetId}:${jointId}:excentr-${idx + 1}`;
      const boltFace = resolveMatingFaceOnPanel(facePanel, fastSeamWorld);
      const boltThreadDepth = 11;

      const boltFaceOp = projectWorldFaceHole({
        id: `${excPairId}:bolt-face`,
        partId: facePanel.id,
        frame: facePanel.cncFrame3D,
        widthMm: facePanel.cncWidthMm,
        thicknessMm: facePanel.thicknessMm,
        worldEntryPoint: fastSeamWorld,
        face: boltFace,
        through: false,
        diameterMm: profile.camBoltHoleDiameterMm,
        depthMm: boltThreadDepth,
        note: 'Vrtání pro táhlo excentru eurozávit (Viditelná)',
      });

      const crossHoleDepth = roundMm(
        profile.camBoltEdgeDistanceMm + profile.camHoleDiameterMm / 2 + 1,
      );
      const boltEdgeOp = projectWorldEdgeHole({
        id: `${excPairId}:bolt-edge`,
        partId: edgePanel.id,
        frame: edgePanel.cncFrame3D,
        worldEntryPoint: fastSeamWorld,
        inwardDirWorld: inwardIntoEdgePanel,
        mode: 'Jen vrtání',
        diameterMm: 8,
        depthMm: crossHoleDepth,
        note: 'Vrtání do hrany pro dřík táhla excentru (Viditelná)',
        jointPairId: excPairId,
      });

      const camMidWorld = addVec(
        fastSeamWorld,
        scaleVec(inwardIntoEdgePanel, profile.camBoltEdgeDistanceMm),
      );
      const zOffsetFromMid =
        camHousingFace === 'Horní'
          ? edgePanel.thicknessMm / 2
          : -edgePanel.thicknessMm / 2;
      const camFaceEntryWorld = addVec(
        camMidWorld,
        scaleVec(edgePanel.cncFrame3D.axisZ, zOffsetFromMid),
      );

      const camHousingOp = projectWorldFaceHole({
        id: `${excPairId}:cam-housing`,
        partId: edgePanel.id,
        frame: edgePanel.cncFrame3D,
        widthMm: edgePanel.cncWidthMm,
        thicknessMm: edgePanel.thicknessMm,
        worldEntryPoint: camFaceEntryWorld,
        face: camHousingFace,
        through: false,
        diameterMm: profile.camHoleDiameterMm,
        depthMm: profile.camHoleDepthMm,
        note: 'Lůžko pro matici excentru Ø15 (Viditelná)',
        jointPairId: excPairId,
      });

      facePanel.cncOperations.push(boltFaceOp);
      edgePanel.cncOperations.push(boltEdgeOp, camHousingOp);
      operations.push(boltFaceOp, boltEdgeOp, camHousingOp);
      hardwareCounts.camBoltCount += 1;
      hardwareCounts.camNutCount += 1;

      matingPairs.push({
        id: excPairId,
        jointId,
        connectorKind: 'excentr',
        seamPointWorld: fastSeamWorld,
        inwardIntoEdgePanelWorld: inwardIntoEdgePanel,
        edgePanelId: edgePanel.id,
        edgeOperationId: boltEdgeOp.id,
        facePanelId: facePanel.id,
        faceOperationId: boltFaceOp.id,
        camHousingOperationId: camHousingOp.id,
      });
    }
  });

  return {
    operations,
    matingPairs,
    hardwareCounts,
  };
}

interface CarcassCornerSeamSpec {
  jointId: CarcassJointId;
  edgePanel: CalculatedPanel;
  facePanel: CalculatedPanel;
  /** Given z (or y for vertical plinth seams), returns the 3D point on the mating plane at edgePanel mid-thickness */
  seamPointAtZ: (z: number) => Vec3;
  /** Unit 3D vector pointing from the mating plane into edgePanel */
  inwardIntoEdgePanel: Vec3;
  zMin: number;
  zMax: number;
  isVerticalPlinth?: boolean;
}

/**
 * Generates all carcass joinery CNC operations (`Viditelná` Excentr + Dowel, `Skrytá` Confirmat + Dowel,
 * or Dowel-only; `kolik-installed` vs `kolik-separate` at `29 mm` default pocket depth) by projecting
 * 3D joint seam points onto both mating panels so alignment tolerance is `0.0 mm`.
 */
export function buildCarcassJoinery(params: {
  cabinet: CabinetConfig;
  panels: CalculatedPanel[];
  geometry: CarcassGeometrySummary;
  profile: HardwareProfile;
}): JoineryBuildResult {
  const { cabinet, panels, geometry, profile } = params;

  const byKey = new Map<string, CalculatedPanel>();
  for (const p of panels) {
    const shortKey = p.id.slice(cabinet.id.length + 1);
    byKey.set(shortKey, p);
  }

  const bokLevy = byKey.get('bok-levy');
  const bokPravy = byKey.get('bok-pravy');
  const dno = byKey.get('dno');
  const puda = byKey.get('puda');
  const trnozPredni = byKey.get('trnoz-predni');
  const trnozZadni = byKey.get('trnoz-zadni');
  const soklPredni = byKey.get('sokl-predni');
  const soklZadni = byKey.get('sokl-zadni');

  if (!bokLevy || !bokPravy || !dno) {
    return {
      operations: [],
      matingPairs: [],
      hardwareCounts: {
        camBoltCount: 0,
        camNutCount: 0,
        confirmatCount: 0,
        separateDowelCount: 0,
        installedDowelCount: 0,
      },
    };
  }

  const W = cabinet.widthMm;
  const H = cabinet.heightMm;
  const tC = bokLevy.thicknessMm;
  const hPlinth = geometry.plinthHeightMm;

  const edgeOffsetMm = cabinet.joinery.edgeOffsetMm ?? DEFAULT_JOINT_EDGE_OFFSET_MM;
  const middleJointThresholdMm =
    cabinet.joinery.middleJointThresholdMm ?? DEFAULT_MIDDLE_JOINT_THRESHOLD_MM;
  const spacingMm = cabinet.joinery.fastenerDowelSpacingMm ?? profile.system32PitchMm;
  const dowelEdgeDepthMm =
    cabinet.joinery.dowelEdgeDepthMm > 0
      ? cabinet.joinery.dowelEdgeDepthMm
      : (profile.defaultDowelEdgeDepthMm || DEFAULT_DOWEL_EDGE_DEPTH_MM);

  const seams: CarcassCornerSeamSpec[] = [];

  // Bottom joints: dno-levy & dno-pravy (each over its own actual overlapping Z interval)
  const zBottomLeftMin = Math.max(dno.bounds3D.minZ, bokLevy.bounds3D.minZ);
  const zBottomLeftMax = Math.min(dno.bounds3D.maxZ, bokLevy.bounds3D.maxZ);
  const zBottomRightMin = Math.max(dno.bounds3D.minZ, bokPravy.bounds3D.minZ);
  const zBottomRightMax = Math.min(dno.bounds3D.maxZ, bokPravy.bounds3D.maxZ);

  if (geometry.bottomMode === 'vložené') {
    // Dno butts horizontally into Bok levý (x = tC) and Bok pravý (x = W - tC)
    const yMidDno = hPlinth + dno.thicknessMm / 2;
    seams.push(
      {
        jointId: 'dno-levy',
        edgePanel: dno,
        facePanel: bokLevy,
        seamPointAtZ: (z) => vec3(tC, yMidDno, z),
        inwardIntoEdgePanel: vec3(1, 0, 0),
        zMin: zBottomLeftMin,
        zMax: zBottomLeftMax,
      },
      {
        jointId: 'dno-pravy',
        edgePanel: dno,
        facePanel: bokPravy,
        seamPointAtZ: (z) => vec3(W - tC, yMidDno, z),
        inwardIntoEdgePanel: vec3(-1, 0, 0),
        zMin: zBottomRightMin,
        zMax: zBottomRightMax,
      },
    );
  } else {
    // Dno is naložené: Bok levý & Bok pravý sit vertically on Dno (y = hPlinth + dno.thicknessMm)
    const ySeam = hPlinth + dno.thicknessMm;
    seams.push(
      {
        jointId: 'dno-levy',
        edgePanel: bokLevy,
        facePanel: dno,
        seamPointAtZ: (z) => vec3(tC / 2, ySeam, z),
        inwardIntoEdgePanel: vec3(0, 1, 0),
        zMin: zBottomLeftMin,
        zMax: zBottomLeftMax,
      },
      {
        jointId: 'dno-pravy',
        edgePanel: bokPravy,
        facePanel: dno,
        seamPointAtZ: (z) => vec3(W - tC / 2, ySeam, z),
        inwardIntoEdgePanel: vec3(0, 1, 0),
        zMin: zBottomRightMin,
        zMax: zBottomRightMax,
      },
    );
  }

  // Top joints: puda or trnože (each over its own actual overlapping Z interval)
  if (puda) {
    const zTopLeftMin = Math.max(puda.bounds3D.minZ, bokLevy.bounds3D.minZ);
    const zTopLeftMax = Math.min(puda.bounds3D.maxZ, bokLevy.bounds3D.maxZ);
    const zTopRightMin = Math.max(puda.bounds3D.minZ, bokPravy.bounds3D.minZ);
    const zTopRightMax = Math.min(puda.bounds3D.maxZ, bokPravy.bounds3D.maxZ);

    if (cabinet.topMode === 'vložená') {
      const yMidPuda = H - puda.thicknessMm / 2;
      seams.push(
        {
          jointId: 'puda-levy',
          edgePanel: puda,
          facePanel: bokLevy,
          seamPointAtZ: (z) => vec3(tC, yMidPuda, z),
          inwardIntoEdgePanel: vec3(1, 0, 0),
          zMin: zTopLeftMin,
          zMax: zTopLeftMax,
        },
        {
          jointId: 'puda-pravy',
          edgePanel: puda,
          facePanel: bokPravy,
          seamPointAtZ: (z) => vec3(W - tC, yMidPuda, z),
          inwardIntoEdgePanel: vec3(-1, 0, 0),
          zMin: zTopRightMin,
          zMax: zTopRightMax,
        },
      );
    } else if (cabinet.topMode === 'naložená') {
      const ySeam = H - puda.thicknessMm;
      seams.push(
        {
          jointId: 'puda-levy',
          edgePanel: bokLevy,
          facePanel: puda,
          seamPointAtZ: (z) => vec3(tC / 2, ySeam, z),
          inwardIntoEdgePanel: vec3(0, -1, 0),
          zMin: zTopLeftMin,
          zMax: zTopLeftMax,
        },
        {
          jointId: 'puda-pravy',
          edgePanel: bokPravy,
          facePanel: puda,
          seamPointAtZ: (z) => vec3(W - tC / 2, ySeam, z),
          inwardIntoEdgePanel: vec3(0, -1, 0),
          zMin: zTopRightMin,
          zMax: zTopRightMax,
        },
      );
    }
  } else {
    if (trnozPredni) {
      const yMid = H - trnozPredni.thicknessMm / 2;
      seams.push(
        {
          jointId: 'trnoz-predni-levy',
          edgePanel: trnozPredni,
          facePanel: bokLevy,
          seamPointAtZ: (z) => vec3(tC, yMid, z),
          inwardIntoEdgePanel: vec3(1, 0, 0),
          zMin: Math.max(trnozPredni.bounds3D.minZ, bokLevy.bounds3D.minZ),
          zMax: Math.min(trnozPredni.bounds3D.maxZ, bokLevy.bounds3D.maxZ),
        },
        {
          jointId: 'trnoz-predni-pravy',
          edgePanel: trnozPredni,
          facePanel: bokPravy,
          seamPointAtZ: (z) => vec3(W - tC, yMid, z),
          inwardIntoEdgePanel: vec3(-1, 0, 0),
          zMin: Math.max(trnozPredni.bounds3D.minZ, bokPravy.bounds3D.minZ),
          zMax: Math.min(trnozPredni.bounds3D.maxZ, bokPravy.bounds3D.maxZ),
        },
      );
    }
    if (trnozZadni) {
      const yMid = H - trnozZadni.thicknessMm / 2;
      // Exclude rear groove/rabbet zone on Trnož zadní so stretcher joinery never hits the back groove
      const zSafeRearStart = geometry.topHasBackGroove
        ? Math.max(
            trnozZadni.bounds3D.minZ,
            geometry.backCenterlineZMm + geometry.backCutWidthZMm / 2 + 2,
          )
        : trnozZadni.bounds3D.minZ;
      seams.push(
        {
          jointId: 'trnoz-zadni-levy',
          edgePanel: trnozZadni,
          facePanel: bokLevy,
          seamPointAtZ: (z) => vec3(tC, yMid, z),
          inwardIntoEdgePanel: vec3(1, 0, 0),
          zMin: Math.max(zSafeRearStart, bokLevy.bounds3D.minZ),
          zMax: Math.min(trnozZadni.bounds3D.maxZ, bokLevy.bounds3D.maxZ),
        },
        {
          jointId: 'trnoz-zadni-pravy',
          edgePanel: trnozZadni,
          facePanel: bokPravy,
          seamPointAtZ: (z) => vec3(W - tC, yMid, z),
          inwardIntoEdgePanel: vec3(-1, 0, 0),
          zMin: Math.max(zSafeRearStart, bokPravy.bounds3D.minZ),
          zMax: Math.min(trnozZadni.bounds3D.maxZ, bokPravy.bounds3D.maxZ),
        },
      );
    }
  }

  const operations: CncOperation[] = [];
  const matingPairs: MatingHolePair3D[] = [];
  let hardwareCounts = createEmptyJoineryHardwareCounts();

  // Plinth joints when baseMode !== 'nozky' (Boky na zem: Sokl přední & Sokl zadní join to Bok levý & Bok pravý)
  if (cabinet.baseMode !== 'nozky' && hPlinth > 0) {
    const plinthRails: Array<{
      panel: CalculatedPanel | undefined;
      leftJointId: CarcassJointId;
      rightJointId: CarcassJointId;
    }> = [
      { panel: soklPredni, leftJointId: 'sokl-predni-levy', rightJointId: 'sokl-predni-pravy' },
      { panel: soklZadni, leftJointId: 'sokl-zadni-levy', rightJointId: 'sokl-zadni-pravy' },
    ];

    for (const rail of plinthRails) {
      const p = rail.panel;
      if (!p) continue;
      const zMid = roundMm((p.bounds3D.minZ + p.bounds3D.maxZ) / 2);

      if (
        Math.abs(p.bounds3D.minX - bokLevy.bounds3D.maxX) < 1 &&
        p.bounds3D.minZ >= bokLevy.bounds3D.minZ - 0.5 &&
        p.bounds3D.maxZ <= bokLevy.bounds3D.maxZ + 0.5
      ) {
        seams.push({
          jointId: rail.leftJointId,
          edgePanel: p,
          facePanel: bokLevy,
          seamPointAtZ: (y) => vec3(tC, y, zMid),
          inwardIntoEdgePanel: vec3(1, 0, 0),
          zMin: Math.max(p.bounds3D.minY, bokLevy.bounds3D.minY),
          zMax: Math.min(p.bounds3D.maxY, bokLevy.bounds3D.maxY),
          isVerticalPlinth: true,
        });
      }

      if (
        Math.abs(p.bounds3D.maxX - bokPravy.bounds3D.minX) < 1 &&
        p.bounds3D.minZ >= bokPravy.bounds3D.minZ - 0.5 &&
        p.bounds3D.maxZ <= bokPravy.bounds3D.maxZ + 0.5
      ) {
        seams.push({
          jointId: rail.rightJointId,
          edgePanel: p,
          facePanel: bokPravy,
          seamPointAtZ: (y) => vec3(W - tC, y, zMid),
          inwardIntoEdgePanel: vec3(-1, 0, 0),
          zMin: Math.max(p.bounds3D.minY, bokPravy.bounds3D.minY),
          zMax: Math.min(p.bounds3D.maxY, bokPravy.bounds3D.maxY),
          isVerticalPlinth: true,
        });
      }
    }
  }

  for (const seam of seams) {
    const seamSpan = seam.zMax - seam.zMin;
    if (seamSpan < 16) {
      continue;
    }
    const mode = resolveJointMode(cabinet, seam.jointId);
    const effectiveFastenerKind =
      seam.isVerticalPlinth && seamSpan < 36 ? 'none' : mode.fastenerKind;
    const stations = computeSeamStationsZ({
      zMin: seam.zMin,
      zMax: seam.zMax,
      cabinetDepthMm: seam.isVerticalPlinth ? roundMm(seamSpan) : cabinet.depthMm,
      edgeOffsetMm,
      spacingMm,
      middleJointThresholdMm,
      hasFastener: effectiveFastenerKind !== 'none',
    });

    const seamResult = projectSeamJoinery({
      cabinetId: cabinet.id,
      jointId: seam.jointId,
      edgePanel: seam.edgePanel,
      facePanel: seam.facePanel,
      seamPointAtZ: seam.seamPointAtZ,
      inwardIntoEdgePanel: seam.inwardIntoEdgePanel,
      stations,
      fastenerKind: effectiveFastenerKind,
      dowelMode: cabinet.joinery.dowelMode,
      dowelEdgeDepthMm,
      profile,
      camHousingFace: chooseCamHousingFace(cabinet, seam.edgePanel, geometry),
    });

    operations.push(...seamResult.operations);
    matingPairs.push(...seamResult.matingPairs);
    hardwareCounts = mergeJoineryHardwareCounts(hardwareCounts, seamResult.hardwareCounts);
  }

  return {
    operations,
    matingPairs,
    hardwareCounts,
  };
}

function isTopDowelSafeOnDno(
  dno: CalculatedPanel,
  worldX: number,
  worldY: number,
  worldZ: number,
  dowelDiameterMm: number,
  faceDepthMm: number,
): boolean {
  const local = worldToLocal(dno.cncFrame3D, vec3(worldX, worldY, worldZ));
  const xHorni = roundMm(local.xHorni);
  const yHorni = roundMm(local.yHorni);
  const r = dowelDiameterMm / 2;

  if (
    worldX - r < dno.bounds3D.minX + 45 ||
    worldX + r > dno.bounds3D.maxX - 45 ||
    xHorni - r < 2 ||
    xHorni + r > dno.cncLengthMm - 2 ||
    yHorni - r < 2 ||
    yHorni + r > dno.cncWidthMm - 2
  ) {
    return false;
  }

  const face = resolveMatingFaceOnPanel(dno, vec3(worldX, worldY, worldZ));
  const zMin = face === 'Horní' ? Math.max(0, dno.thicknessMm - faceDepthMm) : 0;
  const zMax = face === 'Horní' ? dno.thicknessMm : Math.min(dno.thicknessMm, faceDepthMm);

  for (const op of dno.cncOperations) {
    if (op.Typ === 'Průchozí' || op.Typ === 'Neprůchozí') {
      const otherR = (op.Ø ?? 0) / 2;
      const otherHorni = faceCoordsToHorni(op.Plocha, op.X, op.Y, dno.cncWidthMm);
      if (Math.hypot(xHorni - otherHorni.xHorni, yHorni - otherHorni.yHorni) >= r + otherR + 2) {
        continue;
      }
      const otherThrough = op.Typ === 'Průchozí';
      const otherDepth = otherThrough ? dno.thicknessMm : (op['d / hl'] ?? 0);
      if (face === op.Plocha || otherThrough || faceDepthMm + otherDepth > dno.thicknessMm - 0.5) {
        return false;
      }
    } else if (op.Typ === 'Řezání drážky') {
      const g = getGrooveLocalBounds3D(dno, op);
      if (Math.min(zMax, g.maxZ) - Math.max(zMin, g.minZ) <= 1e-4) continue;
      const cx = Math.max(g.minX, Math.min(xHorni, g.maxX));
      const cy = Math.max(g.minY, Math.min(yHorni, g.maxY));
      if (Math.hypot(xHorni - cx, yHorni - cy) < r + 2) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Adds anti-kick / anti-bow top-edge `Kolík 8x35` dowels connecting wide `Sokl přední` and
 * `Sokl zadní` panels (`width > middleJointThresholdMm`) up into the underside of `Dno`
 * when `baseMode !== 'nozky'`. Runs after interior layout so candidate X positions automatically
 * avoid vertical dividers (`Příčka`) and back grooves on `Dno`.
 */
export function buildPlinthTopDowels(params: {
  cabinet: CabinetConfig;
  panels: CalculatedPanel[];
  geometry: CarcassGeometrySummary;
  profile: HardwareProfile;
}): JoineryBuildResult {
  const { cabinet, panels, geometry, profile } = params;
  if (cabinet.baseMode === 'nozky' || geometry.plinthHeightMm < 32) {
    return {
      operations: [],
      matingPairs: [],
      hardwareCounts: createEmptyJoineryHardwareCounts(),
    };
  }

  const byKey = new Map<string, CalculatedPanel>();
  for (const p of panels) {
    if (p.cabinetId !== cabinet.id) continue;
    byKey.set(p.id.slice(cabinet.id.length + 1), p);
  }

  const dno = byKey.get('dno');
  if (!dno) {
    return {
      operations: [],
      matingPairs: [],
      hardwareCounts: createEmptyJoineryHardwareCounts(),
    };
  }

  const thresholdMm =
    cabinet.joinery.middleJointThresholdMm ?? DEFAULT_MIDDLE_JOINT_THRESHOLD_MM;
  const rawDowelDepth =
    cabinet.joinery.dowelEdgeDepthMm > 0
      ? cabinet.joinery.dowelEdgeDepthMm
      : (profile.defaultDowelEdgeDepthMm || DEFAULT_DOWEL_EDGE_DEPTH_MM);
  const dowelDia = profile.dowelDiameterMm;

  const operations: CncOperation[] = [];
  const matingPairs: MatingHolePair3D[] = [];
  let hardwareCounts = createEmptyJoineryHardwareCounts();

  const plinthRails: Array<{ key: 'sokl-predni' | 'sokl-zadni'; jointId: string }> = [
    { key: 'sokl-predni', jointId: 'sokl-predni-dno' },
    { key: 'sokl-zadni', jointId: 'sokl-zadni-dno' },
  ];

  for (const rail of plinthRails) {
    const sokl = byKey.get(rail.key);
    if (!sokl) continue;
    const spanX = roundMm(sokl.bounds3D.maxX - sokl.bounds3D.minX);
    if (spanX <= thresholdMm) continue;
    if (Math.abs(sokl.bounds3D.maxY - dno.bounds3D.minY) > 0.5) continue;

    const zMid = roundMm((sokl.bounds3D.minZ + sokl.bounds3D.maxZ) / 2);
    if (zMid < dno.bounds3D.minZ + 6 || zMid > dno.bounds3D.maxZ - 6) continue;

    const soklHeightMm = roundMm(sokl.bounds3D.maxY - sokl.bounds3D.minY);
    const effectiveEdgeDepth = Math.min(rawDowelDepth, roundMm(soklHeightMm - 4));
    if (effectiveEdgeDepth < 16) continue;

    const count = Math.max(1, Math.floor((spanX - 100) / 350));
    const minSafeX = roundMm(sokl.bounds3D.minX + 50);
    const maxSafeX = roundMm(sokl.bounds3D.maxX - 50);
    if (minSafeX > maxSafeX) continue;

    const validXs: number[] = [];
    for (let i = 1; i <= count; i += 1) {
      const targetX = roundMm(sokl.bounds3D.minX + (spanX * i) / (count + 1));
      let chosenX: number | null = null;
      for (const shift of [0, 32, -32, 48, -48, 64, -64]) {
        const candX = roundMm(targetX + shift);
        if (candX < minSafeX || candX > maxSafeX) continue;
        if (
          validXs.some((prevX) => Math.abs(prevX - candX) < 32) ||
          !isTopDowelSafeOnDno(
            dno,
            candX,
            dno.bounds3D.minY,
            zMid,
            dowelDia,
            DEFAULT_FACE_DOWEL_DEPTH_MM,
          )
        ) {
          continue;
        }
        chosenX = candX;
        break;
      }
      if (chosenX !== null) {
        validXs.push(chosenX);
      }
    }

    if (validXs.length === 0) continue;

    const seamResult = projectSeamJoinery({
      cabinetId: cabinet.id,
      jointId: rail.jointId,
      edgePanel: sokl,
      facePanel: dno,
      seamPointAtZ: (x) => vec3(x, sokl.bounds3D.maxY, zMid),
      inwardIntoEdgePanel: vec3(0, -1, 0),
      stations: validXs.map((x) => ({ fastenerZ: null, dowelZ: x })),
      fastenerKind: 'none',
      dowelMode: cabinet.joinery.dowelMode,
      dowelEdgeDepthMm: effectiveEdgeDepth,
      profile,
      camHousingFace: 'Horní',
    });

    operations.push(...seamResult.operations);
    matingPairs.push(...seamResult.matingPairs);
    hardwareCounts = mergeJoineryHardwareCounts(hardwareCounts, seamResult.hardwareCounts);
  }

  return {
    operations,
    matingPairs,
    hardwareCounts,
  };
}

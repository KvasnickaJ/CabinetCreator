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
  HardwareProfile,
  JointVisibility,
} from '../types/cabinet';
import type { CarcassGeometrySummary } from './carcass';
import {
  addVec,
  type CalculatedPanel,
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
  jointId: CarcassJointId;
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

interface JointStationZ {
  fastenerZ: number | null;
  dowelZ: number;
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

function resolveMatingFaceOnPanel(facePanel: CalculatedPanel, seamPointWorld: Vec3): CncFace {
  const local = worldToLocal(facePanel.frame3D, seamPointWorld);
  return Math.abs(local.zLocal - facePanel.thicknessMm) <= Math.abs(local.zLocal)
    ? 'Horní'
    : 'Spodní';
}

interface CarcassCornerSeamSpec {
  jointId: CarcassJointId;
  edgePanel: CalculatedPanel;
  facePanel: CalculatedPanel;
  /** Given z along cabinet depth, returns the 3D point on the mating plane at edgePanel mid-thickness */
  seamPointAtZ: (z: number) => Vec3;
  /** Unit 3D vector pointing from the mating plane into edgePanel */
  inwardIntoEdgePanel: Vec3;
  zMin: number;
  zMax: number;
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

  // Bottom joints: dno-levy & dno-pravy
  const zBottomMin = Math.max(dno.bounds3D.minZ, bokLevy.bounds3D.minZ);
  const zBottomMax = Math.min(dno.bounds3D.maxZ, bokLevy.bounds3D.maxZ);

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
        zMin: zBottomMin,
        zMax: zBottomMax,
      },
      {
        jointId: 'dno-pravy',
        edgePanel: dno,
        facePanel: bokPravy,
        seamPointAtZ: (z) => vec3(W - tC, yMidDno, z),
        inwardIntoEdgePanel: vec3(-1, 0, 0),
        zMin: zBottomMin,
        zMax: zBottomMax,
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
        zMin: zBottomMin,
        zMax: zBottomMax,
      },
      {
        jointId: 'dno-pravy',
        edgePanel: bokPravy,
        facePanel: dno,
        seamPointAtZ: (z) => vec3(W - tC / 2, ySeam, z),
        inwardIntoEdgePanel: vec3(0, 1, 0),
        zMin: zBottomMin,
        zMax: zBottomMax,
      },
    );
  }

  // Top joints: puda or trnože
  if (puda) {
    const zTopMin = Math.max(puda.bounds3D.minZ, bokLevy.bounds3D.minZ);
    const zTopMax = Math.min(puda.bounds3D.maxZ, bokLevy.bounds3D.maxZ);

    if (cabinet.topMode === 'vložená') {
      const yMidPuda = H - puda.thicknessMm / 2;
      seams.push(
        {
          jointId: 'puda-levy',
          edgePanel: puda,
          facePanel: bokLevy,
          seamPointAtZ: (z) => vec3(tC, yMidPuda, z),
          inwardIntoEdgePanel: vec3(1, 0, 0),
          zMin: zTopMin,
          zMax: zTopMax,
        },
        {
          jointId: 'puda-pravy',
          edgePanel: puda,
          facePanel: bokPravy,
          seamPointAtZ: (z) => vec3(W - tC, yMidPuda, z),
          inwardIntoEdgePanel: vec3(-1, 0, 0),
          zMin: zTopMin,
          zMax: zTopMax,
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
          zMin: zTopMin,
          zMax: zTopMax,
        },
        {
          jointId: 'puda-pravy',
          edgePanel: bokPravy,
          facePanel: puda,
          seamPointAtZ: (z) => vec3(W - tC / 2, ySeam, z),
          inwardIntoEdgePanel: vec3(0, -1, 0),
          zMin: zTopMin,
          zMax: zTopMax,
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
          zMin: trnozPredni.bounds3D.minZ,
          zMax: trnozPredni.bounds3D.maxZ,
        },
        {
          jointId: 'trnoz-predni-pravy',
          edgePanel: trnozPredni,
          facePanel: bokPravy,
          seamPointAtZ: (z) => vec3(W - tC, yMid, z),
          inwardIntoEdgePanel: vec3(-1, 0, 0),
          zMin: trnozPredni.bounds3D.minZ,
          zMax: trnozPredni.bounds3D.maxZ,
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
          zMin: zSafeRearStart,
          zMax: trnozZadni.bounds3D.maxZ,
        },
        {
          jointId: 'trnoz-zadni-pravy',
          edgePanel: trnozZadni,
          facePanel: bokPravy,
          seamPointAtZ: (z) => vec3(W - tC, yMid, z),
          inwardIntoEdgePanel: vec3(-1, 0, 0),
          zMin: zSafeRearStart,
          zMax: trnozZadni.bounds3D.maxZ,
        },
      );
    }
  }

  const operations: CncOperation[] = [];
  const matingPairs: MatingHolePair3D[] = [];
  const hardwareCounts: JoineryHardwareCounts = {
    camBoltCount: 0,
    camNutCount: 0,
    confirmatCount: 0,
    separateDowelCount: 0,
    installedDowelCount: 0,
  };

  for (const seam of seams) {
    const mode = resolveJointMode(cabinet, seam.jointId);
    const stations = computeSeamStationsZ({
      zMin: seam.zMin,
      zMax: seam.zMax,
      cabinetDepthMm: cabinet.depthMm,
      edgeOffsetMm,
      spacingMm,
      middleJointThresholdMm,
      hasFastener: mode.fastenerKind !== 'none',
    });

    stations.forEach((station, idx) => {
      // 1. Wood Dowel 8x35
      const dowelSeamWorld = seam.seamPointAtZ(station.dowelZ);
      const dowelPairId = `${cabinet.id}:${seam.jointId}:dowel-${idx + 1}`;
      const isInstalledDowel = cabinet.joinery.dowelMode === 'kolik-installed';

      const dowelEdgeOp = projectWorldEdgeHole({
        id: `${dowelPairId}:edge`,
        partId: seam.edgePanel.id,
        frame: seam.edgePanel.frame3D,
        worldEntryPoint: dowelSeamWorld,
        inwardDirWorld: seam.inwardIntoEdgePanel,
        mode: isInstalledDowel ? 'Kolík 8x35' : 'Jen vrtání',
        diameterMm: profile.dowelDiameterMm,
        depthMm: isInstalledDowel ? null : dowelEdgeDepthMm,
        note: isInstalledDowel
          ? 'Strojně nalisovaný kolík 8x35'
          : `Otvor pro kolík 8x35 (kapsa ${dowelEdgeDepthMm} mm)`,
      });

      const matingFace = resolveMatingFaceOnPanel(seam.facePanel, dowelSeamWorld);
      const dowelFaceOp = projectWorldFaceHole({
        id: `${dowelPairId}:face`,
        partId: seam.facePanel.id,
        frame: seam.facePanel.frame3D,
        widthMm: seam.facePanel.widthMm,
        thicknessMm: seam.facePanel.thicknessMm,
        worldEntryPoint: dowelSeamWorld,
        face: matingFace,
        through: false,
        diameterMm: profile.dowelDiameterMm,
        depthMm: DEFAULT_FACE_DOWEL_DEPTH_MM,
        note: 'Otvor do plochy pro kolík 8x35',
      });

      seam.edgePanel.cncOperations.push(dowelEdgeOp);
      seam.facePanel.cncOperations.push(dowelFaceOp);
      operations.push(dowelEdgeOp, dowelFaceOp);

      if (isInstalledDowel) {
        hardwareCounts.installedDowelCount += 1;
      } else {
        hardwareCounts.separateDowelCount += 1;
      }

      matingPairs.push({
        id: dowelPairId,
        jointId: seam.jointId,
        connectorKind: 'kolik',
        seamPointWorld: dowelSeamWorld,
        inwardIntoEdgePanelWorld: seam.inwardIntoEdgePanel,
        edgePanelId: seam.edgePanel.id,
        edgeOperationId: dowelEdgeOp.id,
        facePanelId: seam.facePanel.id,
        faceOperationId: dowelFaceOp.id,
      });

      // 2. Fastener (Viditelná -> Excentr M0901956 + M0900133; Skrytá -> Konfirmát M0100070)
      if (station.fastenerZ === null || mode.fastenerKind === 'none') {
        return;
      }

      const fastSeamWorld = seam.seamPointAtZ(station.fastenerZ);

      if (mode.fastenerKind === 'konfirmat') {
        const confPairId = `${cabinet.id}:${seam.jointId}:konfirmat-${idx + 1}`;
        const edgePilotDepth = Math.max(
          25,
          roundMm(profile.confirmatLengthMm - seam.facePanel.thicknessMm + 3),
        );

        const confEdgeOp = projectWorldEdgeHole({
          id: `${confPairId}:edge`,
          partId: seam.edgePanel.id,
          frame: seam.edgePanel.frame3D,
          worldEntryPoint: fastSeamWorld,
          inwardDirWorld: seam.inwardIntoEdgePanel,
          mode: 'Jen vrtání',
          diameterMm: 5,
          depthMm: edgePilotDepth,
          note: 'Vrtání do hrany pro konfirmát 7x50 (Skrytá)',
        });

        // Through-hole on facePanel machined from Horní plocha to preserve single-face machining
        const confFaceOp = projectWorldFaceHole({
          id: `${confPairId}:face`,
          partId: seam.facePanel.id,
          frame: seam.facePanel.frame3D,
          widthMm: seam.facePanel.widthMm,
          thicknessMm: seam.facePanel.thicknessMm,
          worldEntryPoint: fastSeamWorld,
          face: 'Horní',
          through: true,
          diameterMm: profile.confirmatDiameterMm,
          note: 'Průchozí vrtání pro konfirmát 7x50 (Skrytá)',
        });

        seam.edgePanel.cncOperations.push(confEdgeOp);
        seam.facePanel.cncOperations.push(confFaceOp);
        operations.push(confEdgeOp, confFaceOp);
        hardwareCounts.confirmatCount += 1;

        matingPairs.push({
          id: confPairId,
          jointId: seam.jointId,
          connectorKind: 'konfirmat',
          seamPointWorld: fastSeamWorld,
          inwardIntoEdgePanelWorld: seam.inwardIntoEdgePanel,
          edgePanelId: seam.edgePanel.id,
          edgeOperationId: confEdgeOp.id,
          facePanelId: seam.facePanel.id,
          faceOperationId: confFaceOp.id,
        });
      } else {
        // Excentr: cam bolt hole on facePanel + edge cross-hole & ø15 cam nut housing on edgePanel
        const excPairId = `${cabinet.id}:${seam.jointId}:excentr-${idx + 1}`;
        const boltFace = resolveMatingFaceOnPanel(seam.facePanel, fastSeamWorld);
        const boltThreadDepth = 11;

        const boltFaceOp = projectWorldFaceHole({
          id: `${excPairId}:bolt-face`,
          partId: seam.facePanel.id,
          frame: seam.facePanel.frame3D,
          widthMm: seam.facePanel.widthMm,
          thicknessMm: seam.facePanel.thicknessMm,
          worldEntryPoint: fastSeamWorld,
          face: boltFace,
          through: false,
          diameterMm: profile.camBoltHoleDiameterMm,
          depthMm: boltThreadDepth,
          note: 'Vrtání pro táhlo excentru eurozávit (Viditelná)',
        });

        const crossHoleDepth = roundMm(profile.camBoltEdgeDistanceMm + profile.camHoleDiameterMm / 2 + 1);
        const boltEdgeOp = projectWorldEdgeHole({
          id: `${excPairId}:bolt-edge`,
          partId: seam.edgePanel.id,
          frame: seam.edgePanel.frame3D,
          worldEntryPoint: fastSeamWorld,
          inwardDirWorld: seam.inwardIntoEdgePanel,
          mode: 'Jen vrtání',
          diameterMm: 8,
          depthMm: crossHoleDepth,
          note: 'Vrtání do hrany pro dřík táhla excentru (Viditelná)',
          jointPairId: excPairId,
        });

        const camHousingFace = chooseCamHousingFace(cabinet, seam.edgePanel, geometry);
        const camMidWorld = addVec(
          fastSeamWorld,
          scaleVec(seam.inwardIntoEdgePanel, profile.camBoltEdgeDistanceMm),
        );
        const zOffsetFromMid =
          camHousingFace === 'Horní'
            ? seam.edgePanel.thicknessMm / 2
            : -seam.edgePanel.thicknessMm / 2;
        const camFaceEntryWorld = addVec(
          camMidWorld,
          scaleVec(seam.edgePanel.frame3D.axisZ, zOffsetFromMid),
        );

        const camHousingOp = projectWorldFaceHole({
          id: `${excPairId}:cam-housing`,
          partId: seam.edgePanel.id,
          frame: seam.edgePanel.frame3D,
          widthMm: seam.edgePanel.widthMm,
          thicknessMm: seam.edgePanel.thicknessMm,
          worldEntryPoint: camFaceEntryWorld,
          face: camHousingFace,
          through: false,
          diameterMm: profile.camHoleDiameterMm,
          depthMm: profile.camHoleDepthMm,
          note: 'Lůžko pro matici excentru Ø15 (Viditelná)',
          jointPairId: excPairId,
        });

        seam.facePanel.cncOperations.push(boltFaceOp);
        seam.edgePanel.cncOperations.push(boltEdgeOp, camHousingOp);
        operations.push(boltFaceOp, boltEdgeOp, camHousingOp);
        hardwareCounts.camBoltCount += 1;
        hardwareCounts.camNutCount += 1;

        matingPairs.push({
          id: excPairId,
          jointId: seam.jointId,
          connectorKind: 'excentr',
          seamPointWorld: fastSeamWorld,
          inwardIntoEdgePanelWorld: seam.inwardIntoEdgePanel,
          edgePanelId: seam.edgePanel.id,
          edgeOperationId: boltEdgeOp.id,
          facePanelId: seam.facePanel.id,
          faceOperationId: boltFaceOp.id,
          camHousingOperationId: camHousingOp.id,
        });
      }
    });
  }

  return {
    operations,
    matingPairs,
    hardwareCounts,
  };
}

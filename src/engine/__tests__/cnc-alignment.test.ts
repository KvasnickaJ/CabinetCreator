import { describe, expect, it } from 'vitest';
import {
  createDefaultBackParams,
  createDefaultJoineryConfig,
  createDefaultPlinthConfig,
} from '../../data/hardwareProfiles';
import type { CabinetConfig, CncOperation, PanelGrainOrientation } from '../../types/cabinet';
import {
  addVec,
  calculateCabinet,
  type CalculatedPanel,
  distVec,
  dotVec,
  horniToSpodni,
  operationToWorld3D,
  pointToLineDistance3D,
  pointToSegmentDistance3D,
  scaleVec,
  spodniToHorni,
} from '../index';

const MAT_DTDL_18_6 = 201; // 18.6 mm
const MAT_HDF_3 = 463; // 3.0 mm

function createTestCabinet(overrides: Partial<CabinetConfig> = {}): CabinetConfig {
  return {
    id: 'align-cab',
    name: 'Testovací korpus',
    quantity: 1,
    widthMm: 750,
    heightMm: 760,
    depthMm: 560,
    carcassMaterialId: MAT_DTDL_18_6,
    frontMaterialId: MAT_DTDL_18_6,
    backMaterialId: MAT_HDF_3,
    baseMode: 'boky-na-zem',
    bottomMode: 'vložené',
    plinth: {
      ...createDefaultPlinthConfig('standard-100-screw'),
      heightMm: 100,
      includeFrontPlinthBoard: true,
    },
    topMode: 'vložená',
    trnozWidthMm: 100,
    back: {
      ...createDefaultBackParams(MAT_HDF_3),
      mode: 'v-drazce',
      grooveWidthMm: 4,
      grooveDepthMm: 8,
      backInsetMm: 16,
    },
    joinery: createDefaultJoineryConfig('standard-100-screw'),
    grainOrientation: 'svisle',
    panelGrainOverrides: {},
    defaultEdgeBanding: {
      frontMm: 2,
      backMm: 0.45,
      topOrLeftMm: 0.45,
      bottomOrRightMm: 0.45,
    },
    shelves: {
      id: 'sh',
      count: 0,
      adjustable: true,
      setbackFrontMm: 20,
      shelfPinCode: 'M0100121',
    },
    doors: {
      enabled: false,
      mountType: 'naložená',
      openingSide: 'levá',
      hingeCode: 'M0900296',
      mountingPlateCode: 'M0900297',
      handleCode: null,
      gapMm: 2,
    },
    drawers: [],
    hardwareProfileId: 'standard-100-screw',
    ...overrides,
  };
}

function assertZeroTolerance3DAlignment(cab: CabinetConfig): void {
  const res = calculateCabinet(cab);
  expect(res.validation.valid).toBe(true);
  expect(res.matingPairs.length).toBeGreaterThan(0);

  const panelById = new Map<string, CalculatedPanel>(res.panels.map((p) => [p.id, p]));
  const opById = new Map<string, CncOperation>(res.cncOperations.map((o) => [o.id, o]));

  for (const pair of res.matingPairs) {
    const edgePanel = panelById.get(pair.edgePanelId)!;
    const facePanel = panelById.get(pair.facePanelId)!;
    const edgeOp = opById.get(pair.edgeOperationId)!;
    const faceOp = opById.get(pair.faceOperationId)!;

    // Edge Z must sit at exact mid-thickness of edgePanel (e.g. 9.3 mm for 18.6 mm board)
    expect(edgeOp.Z).toBeCloseTo(edgePanel.thicknessMm / 2, 6);

    const edgeWorld = operationToWorld3D(edgePanel, edgeOp);
    const faceWorld = operationToWorld3D(facePanel, faceOp);

    // 1. Drill axes must be strictly coaxial (parallel or anti-parallel: |dot| === 1.0)
    expect(Math.abs(dotVec(edgeWorld.axisWorld, faceWorld.axisWorld))).toBeCloseTo(1, 6);

    if (faceOp.Typ === 'Neprůchozí') {
      // Blind face hole starts directly on the mating seam -> 0.0 mm 3D entry point distance!
      expect(distVec(edgeWorld.entryPointWorld, faceWorld.entryPointWorld)).toBeCloseTo(0, 6);
    } else {
      // Through face hole (Průchozí Confirmat) enters on outer/inner face and passes straight through edge entry point!
      expect(faceOp['d / hl']).toBeNull();
      expect(
        pointToSegmentDistance3D(
          edgeWorld.entryPointWorld,
          faceWorld.entryPointWorld,
          faceWorld.endPointWorld,
        ),
      ).toBeCloseTo(0, 6);
    }

    // For Excentr, also verify the ø15 cam housing center aligns at exact 24.0 mm offset along the edge cross-hole axis!
    if (pair.connectorKind === 'excentr' && pair.camHousingOperationId) {
      const camOp = opById.get(pair.camHousingOperationId)!;
      const camWorld = operationToWorld3D(edgePanel, camOp);
      const expectedCamMidWorld = addVec(
        edgeWorld.entryPointWorld,
        scaleVec(edgeWorld.axisWorld, res.hardwareProfile.camBoltEdgeDistanceMm),
      );
      expect(
        pointToLineDistance3D(expectedCamMidWorld, camWorld.entryPointWorld, camWorld.axisWorld),
      ).toBeCloseTo(0, 6);
    }
  }
}

describe('CNC Horní/Spodní coordinate math & 0.0 mm 3D mating-hole alignment', () => {
  it('converts coordinates reversibly between Horní [0,0] bottom-left and Spodní [0,0] top-left', () => {
    const widthMm = 560;
    const spodni = horniToSpodni(135.4, 48.2, widthMm);
    expect(spodni).toEqual({ X: 135.4, Y: 511.8 });

    const backToHorni = spodniToHorni(spodni.X, spodni.Y, widthMm);
    expect(backToHorni).toEqual({ X: 135.4, Y: 48.2 });
  });

  it('maintains 0.0 mm 3D mating alignment across Horní and Spodní faces and all grain orientations', () => {
    const orientations: PanelGrainOrientation[] = ['svisle', 'vodorovne', 'libovolne'];
    const camFaceModes = ['auto', 'horni', 'spodni'] as const;

    for (const globalGrain of orientations) {
      for (const camHousingFaceMode of camFaceModes) {
        // Test both uniform orientation and asymmetric per-panel grain overrides
        const cabUniform = createTestCabinet({
          grainOrientation: globalGrain,
          joinery: {
            ...createDefaultJoineryConfig('standard-100-screw'),
            visibility: 'Viditelná',
            camHousingFaceMode,
          },
        });
        assertZeroTolerance3DAlignment(cabUniform);

        const cabMixed = createTestCabinet({
          grainOrientation: globalGrain,
          bottomMode: 'naložené',
          topMode: 'naložená',
          panelGrainOverrides: {
            'bok-levy': 'vodorovne',
            'bok-pravy': 'svisle',
            dno: 'svisle',
            puda: 'vodorovne',
          },
          joinery: {
            ...createDefaultJoineryConfig('standard-100-screw'),
            visibility: 'Viditelná',
            jointVisibilityOverrides: {
              'dno-levy': 'Skrytá',
              'puda-pravy': 'Skrytá',
            },
            camHousingFaceMode,
          },
        });
        assertZeroTolerance3DAlignment(cabMixed);
      }
    }

    // Confirm Spodní face operations are actually exercised on raised inset Dno in 'auto' mode
    const autoRes = calculateCabinet(createTestCabinet());
    const dno = autoRes.panels.find((p) => p.role === 'dno')!;
    const spodniOpsOnDno = dno.cncOperations.filter((op) => op.Plocha === 'Spodní');
    const horniGrooveOnDno = dno.cncOperations.filter(
      (op) => op.Plocha === 'Horní' && op.Typ === 'Řezání drážky',
    );
    expect(spodniOpsOnDno.filter((op) => op.Ø === 15).length).toBe(6); // 6 ø15 cam housings on underside of Dno
    expect(spodniOpsOnDno.length).toBe(7); // 6 ø15 cam housings + 1 ø8 anti-kick plinth dowel on underside of Dno
    expect(horniGrooveOnDno.length).toBe(1); // back groove on upper interior face of Dno
  });

  it('maintains 0.0 mm 3D alignment for top stretchers (trnože) and Skrytá Confirmat joints', () => {
    const cab = createTestCabinet({
      baseMode: 'nozky',
      topMode: 'trnože',
      trnozWidthMm: 100,
      joinery: {
        ...createDefaultJoineryConfig('standard-100-screw'),
        method: 'konfirmat',
        visibility: 'Skrytá',
      },
    });
    assertZeroTolerance3DAlignment(cab);
  });

  it('handles kolik-installed (Kolík 8x35, null d/hl) vs kolik-separate (Jen vrtání, 29 mm default pocket & 12 mm face depth)', () => {
    const separateCab = createTestCabinet({
      depthMm: 480, // <= 500 mm -> 2 pairs per seam
      joinery: {
        ...createDefaultJoineryConfig('standard-100-screw'),
        dowelMode: 'kolik-separate',
        dowelEdgeDepthMm: 29,
      },
    });
    const separateRes = calculateCabinet(separateCab);
    assertZeroTolerance3DAlignment(separateCab);

    const separateEdgeDowels = separateRes.cncOperations.filter(
      (op) => op.Typ === 'Jen vrtání' && op.Ø === 8 && op['d / hl'] === 29,
    );
    const faceDowels = separateRes.cncOperations.filter(
      (op) => op.Typ === 'Neprůchozí' && op.Ø === 8 && op['d / hl'] === 12,
    );
    // 4 corner seams × 2 + 2 front plinth side seams × 1 + 1 anti-kick top dowel into Dno (width 750 > 500) = 11 dowel joints
    expect(separateEdgeDowels.length).toBe(11);
    expect(faceDowels.length).toBe(11);
    expect(separateRes.bom.hardware.find((h) => h.code === 'M1200015')?.quantity).toBe(11);

    // Factory-inserted kolik-installed omits d / hl (null) and omits separate M1200015 from BOM
    const installedCab = createTestCabinet({
      depthMm: 480,
      joinery: {
        ...createDefaultJoineryConfig('standard-100-screw'),
        dowelMode: 'kolik-installed',
      },
    });
    const installedRes = calculateCabinet(installedCab);
    assertZeroTolerance3DAlignment(installedCab);

    const installedEdgeDowels = installedRes.cncOperations.filter((op) => op.Typ === 'Kolík 8x35');
    expect(installedEdgeDowels.length).toBe(11);
    for (const op of installedEdgeDowels) {
      expect(op['d / hl']).toBeNull();
    }
    expect(installedRes.bom.hardware.find((h) => h.code === 'M1200015')).toBeUndefined();
  });

  it('enforces configurable 50 mm edge offset, 32 mm fastener-to-dowel spacing, and > 500 mm auto middle joint', () => {
    const shallowCab = createTestCabinet({
      depthMm: 500, // threshold is strictly > 500 mm -> 2 pairs per corner seam + 2 plinth pairs = 10 pairs total
      back: { ...createDefaultBackParams(MAT_HDF_3), mode: 'vložená', useEdgeRabbet: false },
      joinery: {
        ...createDefaultJoineryConfig('standard-100-screw'),
        edgeOffsetMm: 50,
        fastenerDowelSpacingMm: 32,
        middleJointThresholdMm: 500,
      },
    });
    const shallowRes = calculateCabinet(shallowCab);
    expect(shallowRes.hardwareCounts.camBoltCount).toBe(10);

    const deepCab = createTestCabinet({
      depthMm: 501, // > 500 mm -> auto middle joint activates -> 3 pairs per corner seam + 2 plinth pairs = 14 pairs total
      back: { ...createDefaultBackParams(MAT_HDF_3), mode: 'vložená', useEdgeRabbet: false },
      joinery: {
        ...createDefaultJoineryConfig('standard-100-screw'),
        edgeOffsetMm: 50,
        fastenerDowelSpacingMm: 32,
        middleJointThresholdMm: 500,
      },
    });
    const deepRes = calculateCabinet(deepCab);
    expect(deepRes.hardwareCounts.camBoltCount).toBe(14);

    // Check exact Z coordinates on dno-levy seam: rear (50, 82), middle (250.5 - 16 = 234.5, 266.5), front (451, 419)
    const dnoLevyPairs = deepRes.matingPairs.filter((p) => p.jointId === 'dno-levy');
    const zCoords = dnoLevyPairs.map((p) => p.seamPointWorld.z).sort((a, b) => a - b);
    expect(zCoords).toEqual([50, 82, 234.5, 266.5, 419, 451]);
  });
});

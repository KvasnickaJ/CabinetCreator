import { describe, expect, it } from 'vitest';
import {
  createDefaultBackParams,
  createDefaultJoineryConfig,
  createDefaultPlinthConfig,
} from '../../data/hardwareProfiles';
import type { CabinetConfig, CncOperation } from '../../types/cabinet';
import {
  calculateCabinet,
  type CalculatedPanel,
  createGrooveOperation,
  horniToSpodni,
  validateCabinet,
} from '../index';

const MAT_DTDL_18 = 196;
const MAT_HDF_3 = 463;

function makeStandardCabinet(overrides: Partial<CabinetConfig> = {}): CabinetConfig {
  return {
    id: 'val-cab',
    name: 'Validovaná skříňka',
    quantity: 1,
    widthMm: 800,
    heightMm: 720,
    depthMm: 560,
    carcassMaterialId: MAT_DTDL_18,
    frontMaterialId: MAT_DTDL_18,
    backMaterialId: MAT_HDF_3,
    baseMode: 'boky-na-zem',
    bottomMode: 'vložené',
    plinth: createDefaultPlinthConfig('standard-100-screw'),
    topMode: 'vložená',
    trnozWidthMm: 100,
    back: {
      ...createDefaultBackParams(MAT_HDF_3),
      mode: 'v-drazce',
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

function cloneFirstPanel(ops: CncOperation[], overrides: Partial<CalculatedPanel> = {}): CalculatedPanel {
  const base = calculateCabinet(makeStandardCabinet()).panels[0];
  const lengthMm = overrides.lengthMm ?? 600;
  const widthMm = overrides.widthMm ?? 400;
  return {
    ...base,
    id: 'test-panel',
    name: 'Testovací bok',
    lengthMm,
    widthMm,
    cncLengthMm: overrides.cncLengthMm ?? Math.max(lengthMm, widthMm),
    cncWidthMm: overrides.cncWidthMm ?? Math.min(lengthMm, widthMm),
    cncRotated90: overrides.cncRotated90 ?? lengthMm < widthMm,
    thicknessMm: 18,
    materialMaxX: 2800,
    materialMaxY: 2070,
    cncOperations: ops,
    ...overrides,
  };
}

describe('Collision and bounds validator (Czech diagnostics)', () => {
  it('passes valid generated cabinets with zero errors or warnings', () => {
    const res = calculateCabinet(makeStandardCabinet());
    expect(res.validation.valid).toBe(true);
    expect(res.validation.errors).toHaveLength(0);
    expect(res.validation.warnings).toHaveLength(0);
  });

  it('flags out-of-bounds face holes (Horní & Spodní) and out-of-bounds edge holes', () => {
    const outFaceOp: CncOperation = {
      id: 'oob-face',
      partId: 'test-panel',
      Plocha: 'Spodní',
      Typ: 'Neprůchozí',
      Ø: 15,
      X: 5, // 5 - 7.5 = -2.5 < 0 -> out of bounds!
      Y: 100,
      Z: null,
      Šířka: null,
      'd / hl': 13.8,
      Hrana: null,
    };

    const outEdgeZOp: CncOperation = {
      id: 'oob-edge-z',
      partId: 'test-panel',
      Plocha: 'Horní',
      Typ: 'Jen vrtání',
      Ø: 8,
      X: 200,
      Y: 0,
      Z: 15, // 15 + 4 = 19 > 18 mm thickness!
      Šířka: null,
      'd / hl': 29,
      Hrana: 'Hrana 1',
    };

    const panel = cloneFirstPanel([outFaceOp, outEdgeZOp]);
    const validation = validateCabinet({ panels: [panel] });

    expect(validation.valid).toBe(false);
    const oobErrors = validation.errors.filter((e) => e.code === 'HOLE_OUT_OF_BOUNDS');
    expect(oobErrors).toHaveLength(2);
    expect(oobErrors[0].message).toContain('Testovací bok');
  });

  it('flags blind holes deeper than thicknessMm - 2 while allowing exact thicknessMm - 2', () => {
    const safeOp: CncOperation = {
      id: 'safe-blind',
      partId: 'test-panel',
      Plocha: 'Horní',
      Typ: 'Neprůchozí',
      Ø: 8,
      X: 100,
      Y: 100,
      Z: null,
      Šířka: null,
      'd / hl': 16, // 18 - 2 = 16 -> allowed
      Hrana: null,
    };
    const deepOp: CncOperation = {
      id: 'too-deep-blind',
      partId: 'test-panel',
      Plocha: 'Horní',
      Typ: 'Neprůchozí',
      Ø: 8,
      X: 200,
      Y: 100,
      Z: null,
      Šířka: null,
      'd / hl': 16.5, // > 16 -> error!
      Hrana: null,
    };

    const validation = validateCabinet({ panels: [cloneFirstPanel([safeOp, deepOp])] });
    expect(validation.valid).toBe(false);
    const depthErrors = validation.errors.filter((e) => e.code === 'BLIND_HOLE_TOO_DEEP');
    expect(depthErrors).toHaveLength(1);
    expect(depthErrors[0].operationIds).toEqual(['too-deep-blind']);
    expect(depthErrors[0].message).toContain('16 mm');
  });

  it('flags same-face overlapping holes and opposing-face (Horní vs Spodní) holes exceeding thicknessMm', () => {
    // 1. Same-face overlap (distance 10 mm < radius 7.5 + 4 = 11.5 mm)
    const sameA: CncOperation = {
      id: 'same-a',
      partId: 'test-panel',
      Plocha: 'Horní',
      Typ: 'Neprůchozí',
      Ø: 15,
      X: 100,
      Y: 100,
      Z: null,
      Šířka: null,
      'd / hl': 13.8,
      Hrana: null,
    };
    const sameB: CncOperation = {
      id: 'same-b',
      partId: 'test-panel',
      Plocha: 'Horní',
      Typ: 'Neprůchozí',
      Ø: 8,
      X: 110,
      Y: 100,
      Z: null,
      Šířka: null,
      'd / hl': 12,
      Hrana: null,
    };

    // 2. Opposing faces at same physical XY (Horní (300, 120) === Spodní (300, 400 - 120 = 280)):
    // Depths 12 + 12 = 24 mm > 18 mm -> collision!
    const spodniCoordsCollide = horniToSpodni(300, 120, 400);
    const oppHorni: CncOperation = {
      id: 'opp-horni',
      partId: 'test-panel',
      Plocha: 'Horní',
      Typ: 'Neprůchozí',
      Ø: 8,
      X: 300,
      Y: 120,
      Z: null,
      Šířka: null,
      'd / hl': 12,
      Hrana: null,
    };
    const oppSpodni: CncOperation = {
      id: 'opp-spodni',
      partId: 'test-panel',
      Plocha: 'Spodní',
      Typ: 'Neprůchozí',
      Ø: 8,
      X: spodniCoordsCollide.X,
      Y: spodniCoordsCollide.Y,
      Z: null,
      Šířka: null,
      'd / hl': 12,
      Hrana: null,
    };

    // 3. Opposing faces at same XY whose depths sum to 8 + 8 = 16 <= 18 mm -> NO collision!
    const spodniCoordsSafe = horniToSpodni(450, 120, 400);
    const safeOppHorni: CncOperation = {
      id: 'safe-opp-horni',
      partId: 'test-panel',
      Plocha: 'Horní',
      Typ: 'Neprůchozí',
      Ø: 8,
      X: 450,
      Y: 120,
      Z: null,
      Šířka: null,
      'd / hl': 8,
      Hrana: null,
    };
    const safeOppSpodni: CncOperation = {
      id: 'safe-opp-spodni',
      partId: 'test-panel',
      Plocha: 'Spodní',
      Typ: 'Neprůchozí',
      Ø: 8,
      X: spodniCoordsSafe.X,
      Y: spodniCoordsSafe.Y,
      Z: null,
      Šířka: null,
      'd / hl': 8,
      Hrana: null,
    };

    const validation = validateCabinet({
      panels: [cloneFirstPanel([sameA, sameB, oppHorni, oppSpodni, safeOppHorni, safeOppSpodni])],
    });

    expect(validation.valid).toBe(false);
    const overlaps = validation.errors.filter((e) => e.code === 'OVERLAPPING_HOLES');
    expect(overlaps).toHaveLength(2);
    expect(overlaps.map((o) => o.operationIds)).toEqual([
      ['same-a', 'same-b'],
      ['opp-horni', 'opp-spodni'],
    ]);
  });

  it('flags face and edge holes colliding with back grooves or rear-edge rabbets', () => {
    // Groove along X+ at centerline Y = 18, width = 4 ([16..20]), depth Z = 8 ([10..18] on Horní)
    const groove = createGrooveOperation({
      id: 'back-groove',
      partId: 'test-panel',
      face: 'Horní',
      X: 0,
      Y: 18,
      grooveDepthMm: 8,
      grooveWidthMm: 4,
      lengthMm: 600,
      direction: 'X+',
    });

    const collidingFaceHole: CncOperation = {
      id: 'face-in-groove',
      partId: 'test-panel',
      Plocha: 'Horní',
      Typ: 'Neprůchozí',
      Ø: 8,
      X: 150,
      Y: 21, // Y = 21 with r = 4 reaches Y = 17 inside [16..20]!
      Z: null,
      Šířka: null,
      'd / hl': 12,
      Hrana: null,
    };

    const collidingEdgeHole: CncOperation = {
      id: 'edge-into-groove',
      partId: 'test-panel',
      Plocha: 'Horní',
      Typ: 'Jen vrtání',
      Ø: 8, // Z = 9 with r = 4 reaches Z = 13 > 10 (groove floor on Horní is 18 - 8 = 10)!
      X: 300,
      Y: 0,
      Z: 9,
      Šířka: null,
      'd / hl': 29, // drills from Y = 0 to Y = 29 right across groove [16..20]!
      Hrana: 'Hrana 1',
    };

    const validation = validateCabinet({
      panels: [cloneFirstPanel([groove, collidingFaceHole, collidingEdgeHole])],
    });

    expect(validation.valid).toBe(false);
    const grooveCollisions = validation.errors.filter((e) => e.code === 'GROOVE_HOLE_COLLISION');
    expect(grooveCollisions).toHaveLength(2);

    // Also verify end-to-end calculateCabinet catches groove collision when user configures small edgeOffsetMm
    const badCab = makeStandardCabinet({
      joinery: {
        ...createDefaultJoineryConfig('standard-100-screw'),
        edgeOffsetMm: 18, // lands directly on groove centerline 16 + 4/2 = 18 mm!
      },
    });
    const badRes = calculateCabinet(badCab);
    expect(badRes.validation.valid).toBe(false);
    expect(badRes.validation.errors.some((e) => e.code === 'GROOVE_HOLE_COLLISION')).toBe(true);
  });

  it('flags panels exceeding maxX × maxY and narrow ABS-edged panels (< 70 mm)', () => {
    // 1. Oversized cabinet height 2900 mm > 2800 mm maxX
    const oversizedCab = makeStandardCabinet({
      heightMm: 2900,
      widthMm: 800,
    });
    const oversizedRes = calculateCabinet(oversizedCab);
    expect(oversizedRes.validation.valid).toBe(false);
    expect(
      oversizedRes.validation.errors.some((e) => e.code === 'PANEL_EXCEEDS_MAX_DIMENSIONS'),
    ).toBe(true);

    // 2. Narrow 60 mm plinth strip with ABS edge -> NARROW_ABS_PANEL warning
    const narrowPlinthCab = makeStandardCabinet({
      plinth: {
        ...createDefaultPlinthConfig('standard-100-screw'),
        heightMm: 60,
        includeFrontPlinthBoard: true,
      },
    });
    const narrowRes = calculateCabinet(narrowPlinthCab);
    const narrowWarnings = narrowRes.validation.warnings.filter(
      (w) => w.code === 'NARROW_ABS_PANEL',
    );
    expect(narrowWarnings.length).toBeGreaterThan(0);
    expect(narrowWarnings[0].message).toContain('70 mm');

    // Without ABS edges on a 60 mm panel, no NARROW_ABS_PANEL warning is emitted
    const unedgedNarrow = cloneFirstPanel([], {
      lengthMm: 600,
      widthMm: 60,
      edges: { hrana1Mm: 0, hrana2Mm: 0, hrana3Mm: 0, hrana4Mm: 0 },
    });
    const unedgedVal = validateCabinet({ panels: [unedgedNarrow] });
    expect(unedgedVal.warnings.filter((w) => w.code === 'NARROW_ABS_PANEL')).toHaveLength(0);
  });
});

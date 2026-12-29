import { describe, expect, it } from 'vitest';
import {
  createDefaultBackParams,
  createDefaultJoineryConfig,
  createDefaultPlinthConfig,
} from '../../data/hardwareProfiles';
import type { CabinetConfig, LayoutNode, MaterialItem, Project } from '../../types/cabinet';
import {
  addShelfToZone,
  calculateCabinet,
  calculateProject,
  type CabinetCalculationResult,
  createEmptyInteriorZone,
  distVec,
  dotVec,
  findLayoutNodeById,
  getDefaultMaterialsCatalog,
  operationToWorld3D,
  pointToLineDistance3D,
  removeShelfFromZone,
  removeSplitNode,
  splitZoneNode,
  updateDividerJointOverride,
  updateShelfInZone,
  updateSplitSizes,
  updateZoneSystem32,
} from '../index';

const MATERIALS = getDefaultMaterialsCatalog();

const MAT_DTDL_18 = MATERIALS.find((m) => m.thicknessMm === 18 && m.category === 'DTDL')!;
const MAT_DTDL_16 = MATERIALS.find((m) => m.thicknessMm === 16 && m.category === 'DTDL')!;
const MAT_HDF_3 = MATERIALS.find((m) => m.thicknessMm === 3 && m.category === 'HDF')!;

const MAT_CUSTOM_18_6: MaterialItem = {
  ...MAT_DTDL_18,
  id: 999186,
  name: 'DTDL 18.6 Test Dekor Dub',
  thicknessMm: 18.6,
  defaultGrainDirection: 'po-delce',
};

function makeBaseCabinet(overrides: Partial<CabinetConfig> = {}): CabinetConfig {
  return {
    id: 'cab-int',
    name: 'Skříňka s vnitřkem',
    quantity: 1,
    widthMm: 800,
    heightMm: 720,
    depthMm: 500,
    carcassMaterialId: MAT_DTDL_18.id,
    frontMaterialId: MAT_DTDL_18.id,
    backMaterialId: MAT_HDF_3.id,
    baseMode: 'boky-na-zem',
    bottomMode: 'vložené',
    plinth: {
      ...createDefaultPlinthConfig('standard-100-screw'),
      heightMm: 0,
      includeFrontPlinthBoard: false,
    },
    topMode: 'vložená',
    trnozWidthMm: 100,
    back: {
      ...createDefaultBackParams(MAT_HDF_3.id),
      mode: 'v-drazce',
      grooveWidthMm: 4,
      grooveDepthMm: 8,
      backInsetMm: 16,
      useEdgeRabbet: false,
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
      id: 'legacy-shelves',
      count: 0,
      adjustable: true,
      setbackFrontMm: 2,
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

function assertAllMatingPairsAligned3D(result: CabinetCalculationResult): void {
  const panelById = new Map(result.panels.map((p) => [p.id, p]));
  const opById = new Map(result.cncOperations.map((op) => [op.id, op]));

  expect(result.matingPairs.length).toBeGreaterThan(0);

  for (const pair of result.matingPairs) {
    const edgePanel = panelById.get(pair.edgePanelId);
    const facePanel = panelById.get(pair.facePanelId);
    const edgeOp = opById.get(pair.edgeOperationId);
    const faceOp = opById.get(pair.faceOperationId);

    expect(edgePanel, `Missing edgePanel ${pair.edgePanelId}`).toBeDefined();
    expect(facePanel, `Missing facePanel ${pair.facePanelId}`).toBeDefined();
    expect(edgeOp, `Missing edgeOp ${pair.edgeOperationId}`).toBeDefined();
    expect(faceOp, `Missing faceOp ${pair.faceOperationId}`).toBeDefined();

    const edgeGeom = operationToWorld3D(edgePanel!, edgeOp!);
    const faceGeom = operationToWorld3D(facePanel!, faceOp!);

    // Edge hole entry must lie exactly at seamPointWorld (0.0 mm tolerance)
    expect(distVec(edgeGeom.entryPointWorld, pair.seamPointWorld)).toBeLessThan(1e-3);

    // Face hole entry must lie coaxially along the edge hole's 3D axis (0.0 mm tolerance)
    const radialErr = pointToLineDistance3D(
      faceGeom.entryPointWorld,
      edgeGeom.entryPointWorld,
      edgeGeom.axisWorld,
    );
    expect(radialErr).toBeLessThan(1e-3);

    // Axes must be collinear (dot product ±1)
    expect(Math.abs(dotVec(edgeGeom.axisWorld, faceGeom.axisWorld))).toBeCloseTo(1, 5);

    // For Excentr joints, verify ø15 cam housing centerline intersects edge bolt cross-hole at camBoltEdgeDistanceMm
    if (pair.connectorKind === 'excentr' && pair.camHousingOperationId) {
      const camOp = opById.get(pair.camHousingOperationId);
      expect(camOp).toBeDefined();
      const camGeom = operationToWorld3D(edgePanel!, camOp!);
      const expectedCamMid = {
        x:
          pair.seamPointWorld.x +
          pair.inwardIntoEdgePanelWorld.x * result.hardwareProfile.camBoltEdgeDistanceMm,
        y:
          pair.seamPointWorld.y +
          pair.inwardIntoEdgePanelWorld.y * result.hardwareProfile.camBoltEdgeDistanceMm,
        z:
          pair.seamPointWorld.z +
          pair.inwardIntoEdgePanelWorld.z * result.hardwareProfile.camBoltEdgeDistanceMm,
      };
      const camRadialErr = pointToLineDistance3D(
        expectedCamMid,
        camGeom.entryPointWorld,
        camGeom.axisWorld,
      );
      expect(camRadialErr).toBeLessThan(1e-3);
    }
  }
}

describe('Pure Interior Layout Engine (Part 04)', () => {
  it('stays 100% backward-compatible when cabinet.interior is omitted or empty while exposing root zone', () => {
    const cabUndefined = makeBaseCabinet({ interior: undefined });
    const cabEmpty = makeBaseCabinet({ interior: createEmptyInteriorZone() });

    const resUndefined = calculateCabinet(cabUndefined);
    const resEmpty = calculateCabinet(cabEmpty);

    expect(resUndefined.validation.valid).toBe(true);
    expect(resEmpty.validation.valid).toBe(true);
    expect(resEmpty.panels.length).toBe(resUndefined.panels.length);
    expect(resEmpty.cncOperations.length).toBe(resUndefined.cncOperations.length);
    expect(resEmpty.hardwareCounts).toEqual(resUndefined.hardwareCounts);
    expect(resEmpty.bom.totals).toEqual(resUndefined.bom.totals);
    expect(resEmpty.shelfPinCountsByCode).toEqual({});

    expect(resUndefined.zones).toHaveLength(1);
    expect(resEmpty.zones).toHaveLength(1);
    const zada = resUndefined.panels.find((p) => p.role === 'zada')!;
    const rootZone = resUndefined.zones[0];

    expect(rootZone.bounds3D.minX).toBe(18);
    expect(rootZone.bounds3D.maxX).toBe(782);
    expect(rootZone.bounds3D.minY).toBe(18);
    expect(rootZone.bounds3D.maxY).toBe(702);
    expect(rootZone.bounds3D.minZ).toBeGreaterThanOrEqual(zada.bounds3D.maxZ);
    // Back groove is at [16..20], so clear interior starts cleanly at Z = 20
    expect(rootZone.bounds3D.minZ).toBe(20);
    expect(rootZone.bounds3D.maxZ).toBe(500);
    expect(rootZone.leftWallPanelId).toBe('cab-int:bok-levy');
    expect(rootZone.rightWallPanelId).toBe('cab-int:bok-pravy');
    expect(rootZone.bottomWallPanelId).toBe('cab-int:dno');
    expect(rootZone.topWallPanelId).toBe('cab-int:puda');
  });

  it('computes recursive split-vertical and split-horizontal layouts with exact 18.6 mm board thickness and back-groove/rabbet clearance', () => {
    const interior: LayoutNode = {
      id: 'root',
      kind: 'split-vertical',
      sizingMode: 'fixed-mm',
      sizes: [300, 0],
      children: [
        { id: 'left-zone', kind: 'zone', shelves: [] },
        {
          id: 'right-split',
          kind: 'split-horizontal',
          sizingMode: 'ratio',
          sizes: [1, 2],
          children: [
            { id: 'right-bottom', kind: 'zone', shelves: [] },
            { id: 'right-top', kind: 'zone', shelves: [] },
          ],
        },
      ],
    };

    const cabinet = makeBaseCabinet({
      widthMm: 900,
      heightMm: 800,
      depthMm: 520,
      carcassMaterialId: MAT_CUSTOM_18_6.id,
      plinth: {
        ...createDefaultPlinthConfig('standard-100-screw'),
        heightMm: 100,
        includeFrontPlinthBoard: true,
      },
      baseMode: 'nozky',
      interior,
    });

    const result = calculateCabinet(cabinet, {
      materials: [...MATERIALS, MAT_CUSTOM_18_6],
    });

    expect(result.validation.valid).toBe(true);
    expect(result.validation.errors).toHaveLength(0);

    const prickas = result.panels.filter((p) => p.name.startsWith('Příčka'));
    const prepazkas = result.panels.filter((p) => p.name.startsWith('Pevná přepážka'));
    const zada = result.panels.find((p) => p.role === 'zada')!;

    expect(prickas).toHaveLength(1);
    expect(prepazkas).toHaveLength(1);
    expect(result.zones).toHaveLength(3);

    const tC = 18.6;
    const expectedClearW = 900 - 2 * tC; // 862.8
    const expectedRightW = Number((expectedClearW - 300 - tC).toFixed(4)); // 544.2
    const expectedClearH = 800 - 100 - 2 * tC; // 662.8

    const pr = prickas[0];
    expect(pr.id).toBe('cab-int:pricka-1');
    expect(pr.role).toBe('pricka');
    expect(pr.thicknessMm).toBe(18.6);
    expect(pr.bounds3D.minX).toBeCloseTo(tC + 300, 4);
    expect(pr.bounds3D.maxX).toBeCloseTo(tC + 300 + tC, 4);
    expect(pr.bounds3D.minY).toBeCloseTo(100 + tC, 4);
    expect(pr.bounds3D.maxY).toBeCloseTo(800 - tC, 4);
    expect(pr.bounds3D.minZ).toBe(20); // in front of 16..20 mm back groove
    expect(pr.bounds3D.minZ).toBeGreaterThanOrEqual(zada.bounds3D.maxZ);
    expect(pr.bounds3D.maxZ).toBe(520);
    expect(pr.lengthMm).toBeCloseTo(expectedClearH, 4);
    expect(pr.widthMm).toBe(500);

    const pp = prepazkas[0];
    expect(pp.id).toBe('cab-int:pevna-prepazka-1');
    expect(pp.bounds3D.minX).toBeCloseTo(pr.bounds3D.maxX, 4);
    expect(pp.bounds3D.maxX).toBeCloseTo(900 - tC, 4);
    expect(pp.lengthMm).toBeCloseTo(expectedRightW, 4);
    expect(pp.bounds3D.minZ).toBe(20);
    expect(pp.bounds3D.maxZ).toBe(520);

    // Verify zones carry exact bounding walls and parent divider IDs
    const [zLeft, zRightBottom, zRightTop] = result.zones;
    expect(zLeft.clearWidthMm).toBeCloseTo(300, 4);
    expect(zLeft.leftWallPanelId).toBe('cab-int:bok-levy');
    expect(zLeft.rightWallPanelId).toBe('cab-int:pricka-1');
    expect(zRightBottom.leftWallPanelId).toBe('cab-int:pricka-1');
    expect(zRightBottom.topWallPanelId).toBe('cab-int:pevna-prepazka-1');
    expect(zRightBottom.parentDividerPanelIds).toContain('cab-int:pricka-1');
    expect(zRightBottom.parentDividerPanelIds).toContain('cab-int:pevna-prepazka-1');
    expect(zRightTop.bottomWallPanelId).toBe('cab-int:pevna-prepazka-1');
    expect(zRightTop.clearHeightMm).toBeCloseTo(zRightBottom.clearHeightMm * 2, 1);

    // Also verify rear-edge rabbet (polodrážka) clearance & trnože top mode
    const rabbetCab = makeBaseCabinet({
      topMode: 'trnože',
      trnozWidthMm: 100,
      back: {
        ...createDefaultBackParams(MAT_HDF_3.id),
        mode: 'vložená',
        useEdgeRabbet: true,
        rabbetWidthMm: 10,
        rabbetDepthMm: 4,
      },
      interior,
    });
    const rabbetRes = calculateCabinet(rabbetCab);
    expect(rabbetRes.validation.valid).toBe(true);
    const rabbetPricka = rabbetRes.panels.find((p) => p.id === 'cab-int:pricka-1')!;
    expect(rabbetPricka.bounds3D.minZ).toBe(10); // cleanly in front of 0..10 mm rabbet
    assertAllMatingPairsAligned3D(rabbetRes);

    // Also verify overlay ('naložená') and flush-inset ('vložená' without rabbet) back clearance
    const overlayRes = calculateCabinet(
      makeBaseCabinet({
        back: { ...createDefaultBackParams(MAT_HDF_3.id), mode: 'naložená', useEdgeRabbet: false },
        interior,
      }),
    );
    expect(overlayRes.validation.valid).toBe(true);
    expect(overlayRes.panels.find((p) => p.id === 'cab-int:pricka-1')!.bounds3D.minZ).toBe(3);

    const flushInsetRes = calculateCabinet(
      makeBaseCabinet({
        back: { ...createDefaultBackParams(MAT_DTDL_18.id), mode: 'vložená', useEdgeRabbet: false },
        interior,
      }),
    );
    expect(flushInsetRes.validation.valid).toBe(true);
    expect(flushInsetRes.panels.find((p) => p.id === 'cab-int:pricka-1')!.bounds3D.minZ).toBe(18);
  });

  it('aligns all divider and fixed-shelf mating holes to 0.0 mm in 3D across Horní, Spodní, and rotated grain orientations', () => {
    const interior: LayoutNode = {
      id: 'root',
      kind: 'split-vertical',
      sizingMode: 'ratio',
      sizes: [1, 1],
      children: [
        {
          id: 'z-left',
          kind: 'zone',
          shelves: [
            {
              id: 'fixed-l1',
              kind: 'fixed',
              positionMode: 'from-bottom-mm',
              positionMm: 220,
            },
          ],
        },
        {
          id: 'z-right',
          kind: 'zone',
          shelves: [
            {
              id: 'fixed-r1',
              kind: 'fixed',
              positionMode: 'from-bottom-mm',
              positionMm: 420,
            },
          ],
        },
      ],
    };

    const configs: Array<{ label: string; patch: Partial<CabinetConfig> }> = [
      {
        label: 'default svisle + separate dowels',
        patch: {
          grainOrientation: 'svisle',
          joinery: { ...createDefaultJoineryConfig(), dowelMode: 'kolik-separate', camHousingFaceMode: 'auto' },
        },
      },
      {
        label: 'vodorovne (rotated vertical dividers) + Horní cam housings',
        patch: {
          grainOrientation: 'vodorovne',
          joinery: { ...createDefaultJoineryConfig(), dowelMode: 'kolik-installed', camHousingFaceMode: 'horni' },
        },
      },
      {
        label: 'svisle override on horizontal shelves (rotated 90°) + Spodní cam housings',
        patch: {
          grainOrientation: 'svisle',
          panelGrainOverrides: { police: 'svisle', pricka: 'vodorovne' },
          joinery: { ...createDefaultJoineryConfig(), dowelMode: 'kolik-separate', camHousingFaceMode: 'spodni' },
        },
      },
      {
        label: 'libovolne grain + konfirmat joinery',
        patch: {
          grainOrientation: 'libovolne',
          joinery: { ...createDefaultJoineryConfig(), method: 'konfirmat', visibility: 'Skrytá' },
        },
      },
    ];

    for (const cfg of configs) {
      const res = calculateCabinet(makeBaseCabinet({ interior, ...cfg.patch }));
      expect(res.validation.valid, `Failed validation for ${cfg.label}: ${res.validation.errors.map((e) => e.message).join('; ')}`).toBe(true);
      assertAllMatingPairsAligned3D(res);

      // Verify kolik-installed omits d / hl while kolik-separate uses 29 mm
      const edgeDowelOps = res.cncOperations.filter(
        (op) => op.Typ === 'Kolík 8x35' || (op.Typ === 'Jen vrtání' && op.note?.includes('kolík')),
      );
      expect(edgeDowelOps.length).toBeGreaterThan(0);
      if (cfg.patch.joinery?.dowelMode === 'kolik-installed') {
        expect(edgeDowelOps.every((op) => op.Typ === 'Kolík 8x35' && op['d / hl'] === null)).toBe(true);
      } else {
        expect(edgeDowelOps.every((op) => op.Typ === 'Jen vrtání' && op['d / hl'] === 29)).toBe(true);
      }
    }
  });

  it('prevents opposing-side joinery collisions on shared 18 mm dividers for opposing fixed shelves and opposing vertical dividers', () => {
    // Case 1: Two opposing fixed shelves at the exact same Y height meeting an 18 mm Příčka
    // even when global joinery is 'konfirmat' (must automatically force Excentr + stagger Z)
    const opposingShelvesInterior: LayoutNode = {
      id: 'root',
      kind: 'split-vertical',
      sizingMode: 'ratio',
      sizes: [1, 1],
      children: [
        {
          id: 'left',
          kind: 'zone',
          shelves: [
            { id: 'sh-l', kind: 'fixed', positionMode: 'from-bottom-mm', positionMm: 300 },
          ],
        },
        {
          id: 'right',
          kind: 'zone',
          shelves: [
            { id: 'sh-r', kind: 'fixed', positionMode: 'from-bottom-mm', positionMm: 300 },
          ],
        },
      ],
    };

    for (const depthMm of [300, 500, 620]) {
      for (const method of ['konfirmat', 'excentr-kolik', 'kolik'] as const) {
        const res = calculateCabinet(
          makeBaseCabinet({
            depthMm,
            joinery: {
              ...createDefaultJoineryConfig(),
              method,
              visibility: method === 'konfirmat' ? 'Skrytá' : 'Viditelná',
            },
            interior: opposingShelvesInterior,
          }),
        );

        expect(
          res.validation.valid,
          `depth=${depthMm}, method=${method} errors: ${res.validation.errors.map((e) => e.message).join('; ')}`,
        ).toBe(true);
        expect(res.validation.errors).toHaveLength(0);
        assertAllMatingPairsAligned3D(res);

        // Must never emit Průchozí confirmat holes on the shared Příčka when opposed
        const pricka = res.panels.find((p) => p.id === 'cab-int:pricka-1')!;
        const throughOnPricka = pricka.cncOperations.filter((op) => op.Typ === 'Průchozí');
        expect(throughOnPricka).toHaveLength(0);
      }
    }

    // Case 2: Two opposing vertical dividers (Příčka) at identical X meeting an 18 mm Pevná přepážka
    const opposingDividersInterior: LayoutNode = {
      id: 'root',
      kind: 'split-horizontal',
      sizingMode: 'ratio',
      sizes: [1, 1],
      children: [
        {
          id: 'bottom-split',
          kind: 'split-vertical',
          sizingMode: 'ratio',
          sizes: [1, 1],
          children: [
            { id: 'bl', kind: 'zone', shelves: [] },
            { id: 'br', kind: 'zone', shelves: [] },
          ],
        },
        {
          id: 'top-split',
          kind: 'split-vertical',
          sizingMode: 'ratio',
          sizes: [1, 1],
          children: [
            { id: 'tl', kind: 'zone', shelves: [] },
            { id: 'tr', kind: 'zone', shelves: [] },
          ],
        },
      ],
    };

    const resDividers = calculateCabinet(
      makeBaseCabinet({
        heightMm: 900,
        joinery: { ...createDefaultJoineryConfig(), method: 'konfirmat', visibility: 'Skrytá' },
        interior: opposingDividersInterior,
      }),
    );

    expect(resDividers.validation.valid).toBe(true);
    expect(resDividers.validation.errors).toHaveLength(0);
    assertAllMatingPairsAligned3D(resDividers);

    const prepazka = resDividers.panels.find((p) => p.id === 'cab-int:pevna-prepazka-1')!;
    expect(prepazka.cncOperations.filter((op) => op.Typ === 'Průchozí')).toHaveLength(0);

    // Case 3: Slightly offset opposing fixed shelves within ±16 mm (300 mm vs 310 mm)
    const offsetOpposingRes = calculateCabinet(
      makeBaseCabinet({
        joinery: { ...createDefaultJoineryConfig(), method: 'konfirmat', visibility: 'Skrytá' },
        interior: {
          id: 'root',
          kind: 'split-vertical',
          sizingMode: 'ratio',
          sizes: [1, 1],
          children: [
            {
              id: 'l',
              kind: 'zone',
              shelves: [{ id: 's-l', kind: 'fixed', positionMode: 'from-bottom-mm', positionMm: 300 }],
            },
            {
              id: 'r',
              kind: 'zone',
              shelves: [{ id: 's-r', kind: 'fixed', positionMode: 'from-bottom-mm', positionMm: 310 }],
            },
          ],
        },
      }),
    );
    expect(offsetOpposingRes.validation.valid).toBe(true);
    expect(offsetOpposingRes.validation.errors).toHaveLength(0);
    assertAllMatingPairsAligned3D(offsetOpposingRes);
  });

  it('generates adjustable shelves with clearances, System 32 pin rows, and 0 errors under all 3 sharedDividerPinMode modes', () => {
    const buildTwoZoneAdjustable = (
      sharedDividerPinMode: 'shallow-8mm' | 'through' | 'stagger-z',
      rangeMode: 'around-shelf' | 'full-zone' = 'around-shelf',
    ): CabinetCalculationResult => {
      const interior: LayoutNode = {
        id: 'root',
        kind: 'split-vertical',
        sizingMode: 'ratio',
        sizes: [1, 1],
        children: [
          {
            id: 'z-left',
            kind: 'zone',
            shelves: [
              { id: 'adj-l1', kind: 'adjustable', positionMode: 'auto-even' },
            ],
            system32: {
              rangeMode,
              aroundShelfCount: 3,
              sharedDividerPinMode,
            },
          },
          {
            id: 'z-right',
            kind: 'zone',
            shelves: [
              { id: 'adj-r1', kind: 'adjustable', positionMode: 'auto-even' },
            ],
            system32: {
              rangeMode,
              aroundShelfCount: 3,
              sharedDividerPinMode,
            },
          },
        ],
      };

      return calculateCabinet(makeBaseCabinet({ interior }));
    };

    // Mode 1: 'shallow-8mm' (default) -> 8 mm blind holes on both Horní & Spodní (8 + 8 = 16 <= 18)
    const resShallow = buildTwoZoneAdjustable('shallow-8mm', 'around-shelf');
    expect(resShallow.validation.valid).toBe(true);
    expect(resShallow.validation.errors).toHaveLength(0);

    const adjLeft = resShallow.panels.find((p) => p.id === 'cab-int:prestavitelna-police-1')!;
    const leftZone = resShallow.zones.find((z) => z.id === 'z-left')!;
    // Side clearance 1 mm/side (2 mm narrower) and front setback 2 mm
    expect(adjLeft.lengthMm).toBeCloseTo(leftZone.clearWidthMm - 2, 4);
    expect(adjLeft.widthMm).toBeCloseTo(leftZone.clearDepthMm - 2, 4);
    expect(adjLeft.bounds3D.minX).toBeCloseTo(leftZone.bounds3D.minX + 1, 4);
    expect(adjLeft.bounds3D.maxX).toBeCloseTo(leftZone.bounds3D.maxX - 1, 4);
    expect(adjLeft.bounds3D.maxZ).toBeCloseTo(leftZone.bounds3D.maxZ - 2, 4);

    const prickaShallow = resShallow.panels.find((p) => p.id === 'cab-int:pricka-1')!;
    const shallowPins = prickaShallow.cncOperations.filter((op) => op.note?.includes('Systém 32'));
    // ±3 around 1 shelf = 7 Y levels × 2 Z columns × 2 sides = 28 blind holes at depth 8 mm
    expect(shallowPins).toHaveLength(28);
    expect(shallowPins.every((op) => op.Typ === 'Neprůchozí' && op.Ø === 5 && op['d / hl'] === 8)).toBe(true);
    expect(shallowPins.filter((op) => op.Plocha === 'Spodní')).toHaveLength(14);
    expect(shallowPins.filter((op) => op.Plocha === 'Horní')).toHaveLength(14);

    // Outer carcass side gets full 10 mm blind pin depth
    const bokLevy = resShallow.panels.find((p) => p.id === 'cab-int:bok-levy')!;
    const outerPins = bokLevy.cncOperations.filter((op) => op.note?.includes('Systém 32'));
    expect(outerPins).toHaveLength(14);
    expect(outerPins.every((op) => op.Typ === 'Neprůchozí' && op.Ø === 5 && op['d / hl'] === 10)).toBe(true);

    // Mode 2: 'through' -> single merged Průchozí Ø5 mm holes with d / hl = null
    const resThrough = buildTwoZoneAdjustable('through', 'around-shelf');
    expect(resThrough.validation.valid).toBe(true);
    expect(resThrough.validation.errors).toHaveLength(0);
    const prickaThrough = resThrough.panels.find((p) => p.id === 'cab-int:pricka-1')!;
    const throughPins = prickaThrough.cncOperations.filter((op) => op.note?.includes('Systém 32'));
    // Merged coincident left + right pairs -> 14 single through holes instead of 28
    expect(throughPins).toHaveLength(14);
    expect(throughPins.every((op) => op.Typ === 'Průchozí' && op.Ø === 5 && op['d / hl'] === null)).toBe(true);

    // Mode 3: 'stagger-z' -> right side shifted +32 mm in Z with full 10 mm depth on both sides
    const resStagger = buildTwoZoneAdjustable('stagger-z', 'around-shelf');
    expect(resStagger.validation.valid).toBe(true);
    expect(resStagger.validation.errors).toHaveLength(0);
    const prickaStagger = resStagger.panels.find((p) => p.id === 'cab-int:pricka-1')!;
    const staggerPins = prickaStagger.cncOperations.filter((op) => op.note?.includes('Systém 32'));
    expect(staggerPins).toHaveLength(28);
    expect(staggerPins.every((op) => op.Typ === 'Neprůchozí' && op.Ø === 5 && op['d / hl'] === 10)).toBe(true);
    const horniStaggerZs = new Set(
      staggerPins
        .filter((op) => op.Plocha === 'Horní')
        .map((op) => operationToWorld3D(prickaStagger, op).entryPointWorld.z),
    );
    const spodniStaggerZs = new Set(
      staggerPins
        .filter((op) => op.Plocha === 'Spodní')
        .map((op) => operationToWorld3D(prickaStagger, op).entryPointWorld.z),
    );
    expect(Array.from(spodniStaggerZs).sort((a, b) => a - b)).toEqual([70, 450]);
    expect(Array.from(horniStaggerZs).sort((a, b) => a - b)).toEqual([102, 482]);

    // Full-zone System 32 mode spans the entire zone height at 32 mm pitch
    const resFullZone = buildTwoZoneAdjustable('shallow-8mm', 'full-zone');
    expect(resFullZone.validation.valid).toBe(true);
    const prickaFull = resFullZone.panels.find((p) => p.id === 'cab-int:pricka-1')!;
    const fullZonePins = prickaFull.cncOperations.filter((op) => op.note?.includes('Systém 32'));
    expect(fullZonePins.length).toBeGreaterThan(shallowPins.length);
  });

  it('supports 16 mm boards, mixed fixed/adjustable shelves on opposing sides, and per-panel overrides', () => {
    const interior: LayoutNode = {
      id: 'root',
      kind: 'split-vertical',
      sizingMode: 'ratio',
      sizes: [1, 1],
      children: [
        {
          id: 'left',
          kind: 'zone',
          shelves: [
            { id: 'fix-1', kind: 'fixed', positionMode: 'from-bottom-mm', positionMm: 300 },
          ],
        },
        {
          id: 'right',
          kind: 'zone',
          shelves: [
            { id: 'adj-1', kind: 'adjustable', positionMode: 'from-bottom-mm', positionMm: 300 },
          ],
          system32: { rangeMode: 'full-zone', sharedDividerPinMode: 'through' },
        },
      ],
    };

    const res = calculateCabinet(
      makeBaseCabinet({
        carcassMaterialId: MAT_DTDL_16.id,
        panelKeyGrainOverrides: { 'pricka-1': 'vodorovne' },
        panelEdgeOverrides: {
          'prestavitelna-police-1': { frontMm: 1, backMm: 0, topOrLeftMm: 0, bottomOrRightMm: 0 },
        },
        interior,
      }),
    );

    expect(res.validation.valid).toBe(true);
    expect(res.validation.errors).toHaveLength(0);

    const pricka = res.panels.find((p) => p.id === 'cab-int:pricka-1')!;
    expect(pricka.thicknessMm).toBe(16);
    expect(pricka.grainOrientation).toBe('vodorovne');
    expect(pricka.isRotated90).toBe(true);

    const adjShelf = res.panels.find((p) => p.id === 'cab-int:prestavitelna-police-1')!;
    const edgedSides = [
      adjShelf.edges.hrana1Mm,
      adjShelf.edges.hrana2Mm,
      adjShelf.edges.hrana3Mm,
      adjShelf.edges.hrana4Mm,
    ].filter((e) => e > 0);
    expect(edgedSides).toEqual([1]);
  });

  it('aggregates shelf pins (M0100121 / M0100203) and interior joinery fasteners in single-cabinet and project BOM', () => {
    const interior: LayoutNode = {
      id: 'root',
      kind: 'split-vertical',
      sizingMode: 'ratio',
      sizes: [1, 1],
      children: [
        {
          id: 'left',
          kind: 'zone',
          shelves: [
            { id: 'adj-1', kind: 'adjustable', positionMode: 'auto-even', shelfPinCode: 'M0100121' },
            { id: 'adj-2', kind: 'adjustable', positionMode: 'auto-even', shelfPinCode: 'M0100121' },
          ],
        },
        {
          id: 'right',
          kind: 'zone',
          shelves: [
            { id: 'fix-1', kind: 'fixed', positionMode: 'from-bottom-mm', positionMm: 220 },
            { id: 'adj-3', kind: 'adjustable', positionMode: 'from-bottom-mm', positionMm: 460, shelfPinCode: 'M0100203' },
          ],
        },
      ],
    };

    const cab = makeBaseCabinet({
      quantity: 3,
      joinery: { ...createDefaultJoineryConfig(), method: 'excentr-kolik', dowelMode: 'kolik-separate' },
      interior,
    });
    const baseNoInterior = makeBaseCabinet({
      quantity: 3,
      joinery: { ...createDefaultJoineryConfig(), method: 'excentr-kolik', dowelMode: 'kolik-separate' },
      interior: undefined,
    });

    const res = calculateCabinet(cab);
    const resBase = calculateCabinet(baseNoInterior);

    expect(res.validation.valid).toBe(true);
    expect(res.shelfPinCountsByCode).toEqual({ M0100121: 8, M0100203: 4 });

    const hwMap = new Map(res.bom.hardware.map((h) => [h.code, h.quantity]));
    const baseHwMap = new Map(resBase.bom.hardware.map((h) => [h.code, h.quantity]));

    // 4 pins per adjustable shelf × cabinet.quantity (3)
    expect(hwMap.get('M0100121')).toBe(24);
    expect(hwMap.get('M0100203')).toBe(12);

    // 1 Příčka (2 seams × 2 stations = 4) + 1 Pevná police (2 seams × 2 stations = 4) = +8 fasteners per cabinet × 3 = +24
    expect((hwMap.get('M0901956') ?? 0) - (baseHwMap.get('M0901956') ?? 0)).toBe(24);
    expect((hwMap.get('M0900133') ?? 0) - (baseHwMap.get('M0900133') ?? 0)).toBe(24);
    expect((hwMap.get('M1200015') ?? 0) - (baseHwMap.get('M1200015') ?? 0)).toBe(24);

    // Multi-cabinet project BOM aggregation
    const project: Project = {
      id: 'proj-1',
      name: 'Test projekt',
      createdAt: '2026-12-29T00:00:00Z',
      updatedAt: '2026-12-29T00:00:00Z',
      defaultHardwareProfileId: 'standard-100-screw',
      cabinets: [cab],
    };
    const projRes = calculateProject(project);
    const projHwMap = new Map(projRes.bom.hardware.map((h) => [h.code, h.quantity]));
    expect(projHwMap.get('M0100121')).toBe(24);
    expect(projHwMap.get('M0100203')).toBe(12);
    expect(projRes.validation.valid).toBe(true);
  });

  it('provides immutable tree helper factories and reports Czech errors on impossible fixed splits', () => {
    const root = createEmptyInteriorZone('z-root');
    const split1 = splitZoneNode(root, 'z-root', 'vertical', {
      count: 2,
      sizingMode: 'ratio',
      sizes: [1, 2],
      splitId: 'sv-1',
    });
    expect(root.kind).toBe('zone'); // immutable original
    expect(split1.kind).toBe('split-vertical');

    const withShelf = addShelfToZone(split1, 'sv-1-z1', {
      id: 'sh-1',
      kind: 'adjustable',
      positionMode: 'auto-even',
    });
    const updatedShelf = updateShelfInZone(withShelf, 'sv-1-z1', 'sh-1', {
      setbackFrontMm: 5,
    });
    const updatedSys32 = updateZoneSystem32(updatedShelf, 'sv-1-z1', {
      rangeMode: 'full-zone',
      sharedDividerPinMode: 'through',
    });
    const updatedSizes = updateSplitSizes(updatedSys32, 'sv-1', [250, 0], 'fixed-mm');
    const withJointOverride = updateDividerJointOverride(updatedSizes, 'sv-1', 0, {
      visibility: 'Viditelná',
    });

    const foundZone = findLayoutNodeById(withJointOverride, 'sv-1-z1');
    expect(foundZone?.kind).toBe('zone');
    if (foundZone?.kind === 'zone') {
      expect(foundZone.shelves).toHaveLength(1);
      expect(foundZone.shelves[0].setbackFrontMm).toBe(5);
      expect(foundZone.system32?.rangeMode).toBe('full-zone');
    }

    const removedShelf = removeShelfFromZone(withJointOverride, 'sv-1-z1', 'sh-1');
    const collapsed = removeSplitNode(removedShelf, 'sv-1', 0);
    expect(collapsed.kind).toBe('zone');

    // Overflow fixed-mm split must produce a clear Czech validation error
    const overflowCab = makeBaseCabinet({
      widthMm: 500,
      interior: {
        id: 'overflow-split',
        kind: 'split-vertical',
        sizingMode: 'fixed-mm',
        sizes: [480, 100],
        children: [
          { id: 'c1', kind: 'zone', shelves: [] },
          { id: 'c2', kind: 'zone', shelves: [] },
        ],
      },
    });
    const overflowRes = calculateCabinet(overflowCab);
    expect(overflowRes.validation.valid).toBe(false);
    expect(overflowRes.validation.errors.some((e) => e.message.includes('přesahuje'))).toBe(true);
  });
});

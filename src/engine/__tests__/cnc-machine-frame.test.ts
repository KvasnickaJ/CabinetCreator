import { describe, expect, it } from 'vitest';
import {
  createDefaultBackParams,
  createDefaultJoineryConfig,
  createDefaultPlinthConfig,
} from '../../data/hardwareProfiles';
import type { CabinetConfig, Project } from '../../types/cabinet';
import {
  addShelfToZone,
  addVec,
  calculateCabinet,
  calculateProject,
  createCncMachineFrame,
  createDefaultFourSideOverlay,
  createDefaultZoneDoorConfig,
  createEmptyInteriorZone,
  distVec,
  dotVec,
  operationToWorld3D,
  pointToLineDistance3D,
  pointToSegmentDistance3D,
  roundMm,
  scaleVec,
  setZoneFront,
  splitZoneNode,
  vec3,
} from '../index';

const MAT_WOOD_18 = 196; // DTDL 18 Egger H1145 ST10 Dub Bardolino přírod (po-delce)
const MAT_WHITE_18 = 33; // DTDL 18 Egger W960 SM Bílá (libovolne)
const MAT_GREY_18 = 411; // DTDL 18 Egger U708 ST9 Světle šedá (libovolne)
const MAT_HDF_3 = 463; // HDF 3 Kronospan LAK 101 PE Bílá (libovolne)

function makeCabinet(overrides: Partial<CabinetConfig> = {}): CabinetConfig {
  return {
    id: 'cab-cnc-frame',
    name: 'Testovací skříňka CNC',
    quantity: 1,
    widthMm: 800,
    heightMm: 720,
    depthMm: 560,
    carcassMaterialId: MAT_WOOD_18,
    frontMaterialId: MAT_WOOD_18,
    backMaterialId: MAT_HDF_3,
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
      ...createDefaultBackParams(MAT_HDF_3),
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
      id: 'sh',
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

describe('Exact truhlarske-prirezy.cz CNC Machine Frame (max × min) & Solid-Color Libovolně Default', () => {
  it('rotates wide short fixed-grain door (470.5 × 1908 mm) 90° CCW into 1908 × 470.5 mm CNC frame with hinge cups along 470.5 mm short edge', () => {
    // Full-overlay door with gap = 2 mm on 1912 × 474.5 mm cabinet -> exact 1908 mm wide × 470.5 mm tall door
    const leftHingedInterior = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'levá',
        overlays: createDefaultFourSideOverlay('naložená'),
        gapMm: 2,
        handle: {
          handleCode: 'M0901623',
          orientation: 'vodorovne',
          position: 'stred-hrany',
        },
      }),
    );

    const cab = makeCabinet({
      widthMm: 1912,
      heightMm: 474.5,
      depthMm: 360,
      carcassMaterialId: MAT_WOOD_18,
      frontMaterialId: MAT_WOOD_18,
      grainOrientation: 'svisle',
      panelEdgeOverrides: {
        // Asymmetric cut edges matching empirical portal test: H1=2, H2=1, H3=0.45, H4=0
        'dvirka-1': { hrana1Mm: 2, hrana2Mm: 1, hrana3Mm: 0.45, hrana4Mm: 0 },
      },
      interior: leftHingedInterior,
    });

    const res = calculateCabinet(cab);
    expect(res.validation.errors).toEqual([]);
    expect(res.validation.valid).toBe(true);

    const door = res.panels.find((p) => p.role === 'dvirka')!;
    const leftSide = res.panels.find((p) => p.role === 'bok-levy')!;

    // Cut-list dimensions stay faithful to fixed 'svisle' grain orientation
    expect(door.grainOrientation).toBe('svisle');
    expect(door.lengthMm).toBe(470.5);
    expect(door.widthMm).toBe(1908);
    expect(door.edges).toEqual({
      hrana1Mm: 2,
      hrana2Mm: 1,
      hrana3Mm: 0.45,
      hrana4Mm: 0,
    });

    // CNC machine frame uses truhlarske-prirezy.cz's mandatory max × min (90° CCW around +axisZ)
    expect(door.cncRotated90).toBe(true);
    expect(door.cncLengthMm).toBe(1908);
    expect(door.cncWidthMm).toBe(470.5);
    // Empirically verified edge mapping on cnc.php: Cut H4->H1, H1->H2, H2->H3, H3->H4
    expect(door.cncEdges).toEqual({
      hrana1Mm: 0,
      hrana2Mm: 2,
      hrana3Mm: 1,
      hrana4Mm: 0.45,
    });

    // Both Ø35 mm hinge cups lie along the 470.5 mm hinged short edge (21.5 mm from hinged end: X = 1908 - 21.5 = 1886.5, Y = 100 & 370.5)
    const cupOps = door.cncOperations
      .filter((op) => op.Ø === 35)
      .sort((a, b) => a.Y - b.Y);
    expect(cupOps).toHaveLength(2);
    expect(cupOps[0].Plocha).toBe('Horní');
    expect(cupOps[0].X).toBe(1886.5);
    expect(cupOps[0].Y).toBe(100);
    expect(cupOps[1].X).toBe(1886.5);
    expect(cupOps[1].Y).toBe(370.5);

    // 3D projection via operationToWorld3D aligns every hinge cup to its carcass plate to 0.0 mm
    for (const hv of res.frontVisuals.hinges) {
      const cupOp = door.cncOperations.find((op) => op.id === hv.cupOperationId)!;
      const cupWorld = operationToWorld3D(door, cupOp).entryPointWorld;
      expect(roundMm(cupWorld.x - door.bounds3D.minX)).toBe(21.5);

      const plateWorlds = hv.plateOperationIds.map((id) =>
        operationToWorld3D(leftSide, leftSide.cncOperations.find((o) => o.id === id)!)
          .entryPointWorld,
      );
      expect(Math.abs((plateWorlds[0].y + plateWorlds[1].y) / 2 - cupWorld.y)).toBeLessThan(1e-4);
    }

    // Handle holes also project back cleanly to 128 mm horizontal spacing in 3D world space
    const handleOps = door.cncOperations.filter((op) => op.Typ === 'Průchozí');
    expect(handleOps).toHaveLength(2);
    const hw0 = operationToWorld3D(door, handleOps[0]).entryPointWorld;
    const hw1 = operationToWorld3D(door, handleOps[1]).entryPointWorld;
    expect(roundMm(Math.abs(hw1.x - hw0.x))).toBe(128);
    expect(roundMm(Math.abs(hw1.y - hw0.y))).toBe(0);

    // Right-hinged door places both Ø35 mm cups at X = 21.5 (near CNC H4) with Y = 100 and 370.5
    const rightHingedRes = calculateCabinet(
      makeCabinet({
        widthMm: 1912,
        heightMm: 474.5,
        depthMm: 360,
        carcassMaterialId: MAT_WOOD_18,
        frontMaterialId: MAT_WOOD_18,
        grainOrientation: 'svisle',
        interior: setZoneFront(
          createEmptyInteriorZone('zone-root'),
          'zone-root',
          createDefaultZoneDoorConfig({
            openingSide: 'pravá',
            overlays: createDefaultFourSideOverlay('naložená'),
            gapMm: 2,
          }),
        ),
      }),
    );
    expect(rightHingedRes.validation.valid).toBe(true);
    const rightDoor = rightHingedRes.panels.find((p) => p.role === 'dvirka')!;
    const rightCups = rightDoor.cncOperations
      .filter((op) => op.Ø === 35)
      .sort((a, b) => a.Y - b.Y);
    expect(rightCups.map((c) => ({ X: c.X, Y: c.Y }))).toEqual([
      { X: 21.5, Y: 100 },
      { X: 21.5, Y: 370.5 },
    ]);

    // Merged cut list exposes both cut dimensions and rotated CNC machine frame metadata
    const project: Project = {
      id: 'proj-rot',
      name: 'Otočený dílec',
      createdAt: '2026-12-31T00:00:00Z',
      updatedAt: '2026-12-31T00:00:00Z',
      defaultHardwareProfileId: 'standard-100-screw',
      cabinets: [cab],
    };
    const projRes = calculateProject(project);
    const mergedDoor = projRes.cutList.find((item) => item.name === 'Dvířka')!;
    expect(mergedDoor.lengthMm).toBe(470.5);
    expect(mergedDoor.widthMm).toBe(1908);
    expect(mergedDoor.cncRotated90).toBe(true);
    expect(mergedDoor.cncLengthMm).toBe(1908);
    expect(mergedDoor.cncWidthMm).toBe(470.5);
    expect(mergedDoor.cncEdges).toEqual(door.cncEdges);
  });

  it('aligns carcass joinery, back grooves, dividers, cam locks, and System 32 to 0.0 mm on cncRotated90 carcass panels', () => {
    // Low deep cabinet (1200 × 420 × 560) with directional wood & svisle grain:
    // - Bok levý / Bok pravý: lengthMm = 420 < widthMm = 560 -> cncRotated90 = true (560 × 420)
    // - Příčka 1: lengthMm = 384 < widthMm = 540 -> cncRotated90 = true (540 × 384)
    // - Dno overridden to 'svisle': lengthMm = 560 < widthMm = 1164 -> cncRotated90 = true (1164 × 560)
    let interior = splitZoneNode(createEmptyInteriorZone('zone-root'), 'zone-root', 'vertical', {
      count: 2,
      sizingMode: 'ratio',
      sizes: [1, 1],
      splitId: 'sv-low',
    });
    interior = addShelfToZone(interior, 'sv-low-z1', {
      id: 'adj-low',
      kind: 'adjustable',
      positionMode: 'auto-even',
    });
    interior = addShelfToZone(interior, 'sv-low-z2', {
      id: 'fix-low',
      kind: 'fixed',
      positionMode: 'from-bottom-mm',
      positionMm: 180,
    });

    const cab = makeCabinet({
      widthMm: 1200,
      heightMm: 420,
      depthMm: 560,
      carcassMaterialId: MAT_WOOD_18,
      frontMaterialId: MAT_WOOD_18,
      grainOrientation: 'svisle',
      panelGrainOverrides: {
        dno: 'svisle',
      },
      joinery: {
        ...createDefaultJoineryConfig('standard-100-screw'),
        visibility: 'Viditelná',
        camHousingFaceMode: 'spodni',
      },
      interior,
    });

    const res = calculateCabinet(cab);
    expect(res.validation.errors).toEqual([]);
    expect(res.validation.valid).toBe(true);

    const bokL = res.panels.find((p) => p.role === 'bok-levy')!;
    const dno = res.panels.find((p) => p.role === 'dno')!;
    const pricka = res.panels.find((p) => p.role === 'pricka')!;

    expect(bokL.cncRotated90).toBe(true);
    expect(bokL.lengthMm).toBe(420);
    expect(bokL.widthMm).toBe(560);
    expect(bokL.cncLengthMm).toBe(560);
    expect(bokL.cncWidthMm).toBe(420);

    expect(dno.cncRotated90).toBe(true);
    expect(dno.lengthMm).toBe(560);
    expect(dno.widthMm).toBe(1164);
    expect(dno.cncLengthMm).toBe(1164);
    expect(dno.cncWidthMm).toBe(560);

    expect(pricka.cncRotated90).toBe(true);
    expect(pricka.cncLengthMm).toBe(540);
    expect(pricka.cncWidthMm).toBe(384);

    // Every single mating hole pair (dowels, Excentr bolts + ø15 housings) aligns to 0.0 mm in 3D!
    const panelById = new Map(res.panels.map((p) => [p.id, p]));
    const opById = new Map(res.cncOperations.map((o) => [o.id, o]));
    expect(res.matingPairs.length).toBeGreaterThan(0);

    for (const pair of res.matingPairs) {
      const edgePanel = panelById.get(pair.edgePanelId)!;
      const facePanel = panelById.get(pair.facePanelId)!;
      const edgeOp = opById.get(pair.edgeOperationId)!;
      const faceOp = opById.get(pair.faceOperationId)!;

      const edgeWorld = operationToWorld3D(edgePanel, edgeOp);
      const faceWorld = operationToWorld3D(facePanel, faceOp);

      expect(Math.abs(dotVec(edgeWorld.axisWorld, faceWorld.axisWorld))).toBeCloseTo(1, 6);
      if (faceOp.Typ === 'Neprůchozí') {
        expect(distVec(edgeWorld.entryPointWorld, faceWorld.entryPointWorld)).toBeCloseTo(0, 6);
      } else {
        expect(
          pointToSegmentDistance3D(
            edgeWorld.entryPointWorld,
            faceWorld.entryPointWorld,
            faceWorld.endPointWorld,
          ),
        ).toBeCloseTo(0, 6);
      }

      if (pair.connectorKind === 'excentr' && pair.camHousingOperationId) {
        const camOp = opById.get(pair.camHousingOperationId)!;
        const camWorld = operationToWorld3D(edgePanel, camOp);
        const expectedCamMid = addVec(
          edgeWorld.entryPointWorld,
          scaleVec(edgeWorld.axisWorld, res.hardwareProfile.camBoltEdgeDistanceMm),
        );
        expect(
          pointToLineDistance3D(expectedCamMid, camWorld.entryPointWorld, camWorld.axisWorld),
        ).toBeCloseTo(0, 6);
      }
    }

    // Back groove on rotated Bok levý still lands at Z = 18 mm in 3D world space!
    const bokGroove = bokL.cncOperations.find((op) => op.Typ === 'Řezání drážky')!;
    const grooveWorld = operationToWorld3D(bokL, bokGroove);
    expect(roundMm(grooveWorld.entryPointWorld.z)).toBe(18);
    expect(roundMm(grooveWorld.endPointWorld.z)).toBe(18);
  });

  it('preserves exact identity (zero regression) whenever lengthMm >= widthMm', () => {
    const frame3D = {
      origin: vec3(0, 0, 0),
      axisX: vec3(0, 1, 0),
      axisY: vec3(0, 0, 1),
      axisZ: vec3(1, 0, 0),
    };
    const edges = { hrana1Mm: 0.45 as const, hrana2Mm: 1 as const, hrana3Mm: 2 as const, hrana4Mm: 0 as const };

    const rectResult = createCncMachineFrame(frame3D, 720, 560, edges);
    expect(rectResult.cncRotated90).toBe(false);
    expect(rectResult.cncFrame3D).toBe(frame3D);
    expect(rectResult.cncEdges).toBe(edges);
    expect(rectResult.cncLengthMm).toBe(720);
    expect(rectResult.cncWidthMm).toBe(560);

    const squareResult = createCncMachineFrame(frame3D, 500, 500, edges);
    expect(squareResult.cncRotated90).toBe(false);
    expect(squareResult.cncFrame3D).toBe(frame3D);
    expect(squareResult.cncEdges).toBe(edges);

    const standardRes = calculateCabinet(
      makeCabinet({
        widthMm: 700,
        heightMm: 900,
        depthMm: 560,
        carcassMaterialId: MAT_WOOD_18,
        grainOrientation: 'svisle',
      }),
    );
    expect(standardRes.validation.valid).toBe(true);
    for (const panel of standardRes.panels) {
      expect(panel.lengthMm).toBeGreaterThanOrEqual(panel.widthMm);
      expect(panel.cncRotated90).toBe(false);
      expect(panel.cncFrame3D).toEqual(panel.frame3D);
      expect(panel.cncEdges).toEqual(panel.edges);
    }
  });

  it('defaults solid-color materials (defaultGrainDirection === libovolne) to libovolne while honoring explicit overrides and wood grain', () => {
    const interior = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'levá',
        overlays: createDefaultFourSideOverlay('naložená'),
      }),
    );

    // 1. Solid-color carcass (W960 Bílá) + solid-color front (U708 Světle šedá) + solid-color back (HDF 3 Bílá)
    //    even with cabinet.grainOrientation = 'svisle' -> ALL default to 'libovolne' (sheet nesting),
    //    while keeping canonical cut dimensions unchanged when fitting the sheet and using cncFrame3D (max × min) for CNC!
    const solidCab = makeCabinet({
      widthMm: 1200,
      heightMm: 420,
      depthMm: 560,
      carcassMaterialId: MAT_WHITE_18,
      frontMaterialId: MAT_GREY_18,
      backMaterialId: MAT_HDF_3,
      grainOrientation: 'svisle',
      interior,
    });
    const solidRes = calculateCabinet(solidCab);
    expect(solidRes.validation.valid).toBe(true);

    for (const panel of solidRes.panels) {
      expect(panel.grainOrientation).toBe('libovolne');
      expect(panel.cncLengthMm).toBe(Math.max(panel.lengthMm, panel.widthMm));
      expect(panel.cncWidthMm).toBe(Math.min(panel.lengthMm, panel.widthMm));
    }

    // 2. Explicit per-panel / per-role grain override on solid-color panel still takes precedence!
    const overrideSolidRes = calculateCabinet(
      makeCabinet({
        widthMm: 1200,
        heightMm: 420,
        depthMm: 560,
        carcassMaterialId: MAT_WHITE_18,
        frontMaterialId: MAT_GREY_18,
        backMaterialId: MAT_HDF_3,
        grainOrientation: 'svisle',
        panelKeyGrainOverrides: { 'dvirka-1': 'svisle' },
        panelGrainOverrides: { 'bok-levy': 'svisle' },
        interior,
      }),
    );
    expect(overrideSolidRes.validation.valid).toBe(true);
    const forcedDoor = overrideSolidRes.panels.find((p) => p.role === 'dvirka')!;
    const forcedBokL = overrideSolidRes.panels.find((p) => p.role === 'bok-levy')!;
    const defaultBokR = overrideSolidRes.panels.find((p) => p.role === 'bok-pravy')!;

    expect(forcedDoor.grainOrientation).toBe('svisle');
    expect(forcedDoor.lengthMm).toBe(416);
    expect(forcedDoor.widthMm).toBe(1196);
    expect(forcedDoor.cncRotated90).toBe(true);

    expect(forcedBokL.grainOrientation).toBe('svisle');
    expect(forcedBokL.lengthMm).toBe(420);
    expect(forcedBokL.widthMm).toBe(560);
    expect(forcedBokL.cncRotated90).toBe(true);

    expect(defaultBokR.grainOrientation).toBe('libovolne');
    expect(defaultBokR.lengthMm).toBe(420);
    expect(defaultBokR.widthMm).toBe(560);
    expect(defaultBokR.cncRotated90).toBe(true);
    expect(defaultBokR.cncLengthMm).toBe(560);
    expect(defaultBokR.cncWidthMm).toBe(420);

    // 3. Directional wood decor (H1145 Dub Bardolino, defaultGrainDirection === 'po-delce') obeys cabinet.grainOrientation
    const woodRes = calculateCabinet(
      makeCabinet({
        widthMm: 1200,
        heightMm: 420,
        depthMm: 560,
        carcassMaterialId: MAT_WOOD_18,
        frontMaterialId: MAT_WOOD_18,
        backMaterialId: MAT_HDF_3,
        grainOrientation: 'svisle',
        interior,
      }),
    );
    expect(woodRes.panels.find((p) => p.role === 'bok-levy')!.grainOrientation).toBe('svisle');
    expect(woodRes.panels.find((p) => p.role === 'dvirka')!.grainOrientation).toBe('svisle');
    expect(woodRes.panels.find((p) => p.role === 'dno')!.grainOrientation).toBe('vodorovne');
    expect(woodRes.panels.find((p) => p.role === 'zada')!.grainOrientation).toBe('libovolne');
  });
});

import { describe, expect, it } from 'vitest';
import {
  createDefaultBackParams,
  createDefaultJoineryConfig,
  createDefaultPlinthConfig,
} from '../../data/hardwareProfiles';
import type { CabinetConfig, LayoutNode, Project } from '../../types/cabinet';
import {
  addDrawerToZone,
  addShelfToZone,
  calculateCabinet,
  calculateProject,
  computeHingeCountForHeight,
  createDefaultFourSideOverlay,
  createDefaultZoneDoorConfig,
  createDefaultZoneDrawersConfig,
  createEmptyInteriorZone,
  CZECH_VAT_RATE,
  getAvailableDrawerLengths,
  getAvailableDrawerSideHeights,
  getDefaultHardwareCatalog,
  listHandleOptions,
  listHingeOptions,
  operationToWorld3D,
  removeDrawerFromZone,
  roundMm,
  selectBestDrawerSlide,
  setZoneFront,
  splitZoneNode,
  updateDrawerInZone,
  updateZoneDoorConfig,
  updateZoneDrawersConfig,
} from '../index';

const CARCASS_MAT_18_ID = 196; // DTDL 18 Egger H1145 ST10 Dub Bardolino přírod
const FRONT_MAT_18_ID = 411; // DTDL 18 Egger U708 ST9 Světle šedá
const BACK_MAT_3_ID = 463; // HDF 3 Kronospan LAK 101 PE Bílá
const DRAWER_MAT_16_ID = 32; // DTDL 16 Egger W960 SM Bílá

function makeBaseCabinet(overrides: Partial<CabinetConfig> = {}): CabinetConfig {
  return {
    id: 'cab-1',
    name: 'Spodní skříňka',
    quantity: 1,
    widthMm: 600,
    heightMm: 720,
    depthMm: 560,
    carcassMaterialId: CARCASS_MAT_18_ID,
    frontMaterialId: FRONT_MAT_18_ID,
    backMaterialId: BACK_MAT_3_ID,
    drawerMaterialId: DRAWER_MAT_16_ID,
    baseMode: 'boky-na-zem',
    bottomMode: 'vložené',
    plinth: {
      ...createDefaultPlinthConfig('standard-100-screw'),
      heightMm: 0,
      includeFrontPlinthBoard: false,
    },
    topMode: 'vložená',
    trnozWidthMm: 100,
    back: createDefaultBackParams(BACK_MAT_3_ID),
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

describe('Pure Fronts Engine (Doors & StrongBox/StrongRoll Drawers)', () => {
  it('computes mixed 4-side door overlays, double-door reveal, 2 mm ABS edges, and exact hinge SKUs', () => {
    // 1. Mixed 4-side single door: left='polonaložená', right='naložená', top='naložená', bottom='vložená'
    // Cabinet: 600 × 720 × 560, tC=18, clear opening: X=[18..582] (564), Y=[18..702] (684), gap=2
    // Expected extensions:
    //   left ('polonaložená'): 18/2 - 2/2 = +8 -> minX = 10
    //   right ('naložená'):    18 - 2     = +16 -> maxX = 598  => width = 588 mm
    //   top ('naložená'):      18 - 2     = +16 -> maxY = 718
    //   bottom ('vložená'):    -2               -> minY = 20   => height = 698 mm
    const mixedRoot = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'levá',
        overlays: {
          left: 'polonaložená',
          right: 'naložená',
          top: 'naložená',
          bottom: 'vložená',
        },
        gapMm: 2,
        includeHingeCaps: true,
      }),
    );

    const mixedRes = calculateCabinet(makeBaseCabinet({ interior: mixedRoot }));
    const door = mixedRes.panels.find((p) => p.role === 'dvirka');
    expect(door).toBeDefined();
    expect(door!.name).toBe('Dvířka');
    expect(door!.lengthMm).toBe(698);
    expect(door!.widthMm).toBe(588);
    expect(door!.thicknessMm).toBe(18);
    expect(door!.edges).toEqual({ hrana1Mm: 2, hrana2Mm: 2, hrana3Mm: 2, hrana4Mm: 2 });
    expect(door!.cutLengthMm).toBe(694);
    expect(door!.cutWidthMm).toBe(584);

    // Hinged left ('polonaložená') -> M0900136 + M0900297 + optional caps M0900298/M0900299 (2 hinges for 698 mm <= 900)
    expect(mixedRes.frontHardwareCountsByCode).toEqual({
      M0900136: 2,
      M0900297: 2,
      M0900298: 2,
      M0900299: 2,
    });
    expect(mixedRes.validation.valid).toBe(true);

    // 2. Double doors ('dvoukřídlá') with full 'naložená' perimeter (totalW = 596, gap = 2 => each leaf = 297)
    const doubleRoot = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'dvoukřídlá',
        overlays: createDefaultFourSideOverlay('naložená'),
        gapMm: 2,
      }),
    );

    const doubleRes = calculateCabinet(makeBaseCabinet({ interior: doubleRoot }));
    const leftDoor = doubleRes.panels.find((p) => p.name === 'Dvířka levá');
    const rightDoor = doubleRes.panels.find((p) => p.name === 'Dvířka pravá');
    expect(leftDoor).toBeDefined();
    expect(rightDoor).toBeDefined();
    expect(leftDoor!.lengthMm).toBe(716);
    expect(leftDoor!.widthMm).toBe(297);
    expect(rightDoor!.lengthMm).toBe(716);
    expect(rightDoor!.widthMm).toBe(297);
    expect(roundMm(rightDoor!.bounds3D.minX - leftDoor!.bounds3D.maxX)).toBe(2);
    expect(doubleRes.frontHardwareCountsByCode).toEqual({
      M0900296: 4,
      M0900297: 4,
    });
    expect(doubleRes.validation.valid).toBe(true);

    // 3. Entry slide-on hinge (M0900565) includes plate H0 -> no separate M0900297
    const entryRoot = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'pravá',
        hingeCode: 'M0900565',
      }),
    );
    const entryRes = calculateCabinet(makeBaseCabinet({ interior: entryRoot }));
    expect(entryRes.frontHardwareCountsByCode).toEqual({ M0900565: 2 });

    // 4. Height-based hinge counts
    expect(computeHingeCountForHeight(800)).toBe(2);
    expect(computeHingeCountForHeight(900)).toBe(2);
    expect(computeHingeCountForHeight(1200)).toBe(3);
    expect(computeHingeCountForHeight(1800)).toBe(4);
    expect(computeHingeCountForHeight(2200)).toBe(5);
  });

  it('aligns door Ø35 × 12.5 mm cups to carcass Ø5 × 11 mm hinge plates to 0.0 mm in 3D for overlay, inset, and rotated grain', () => {
    // Test 1: Overlay door with rotated grain ('vodorovne') and bar handle M0901623 (128 mm)
    const overlayRoot = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'levá',
        overlays: createDefaultFourSideOverlay('naložená'),
        handle: {
          handleCode: 'M0901623',
          orientation: 'svisle',
          position: 'horni-roh',
        },
      }),
    );

    const overlayRes = calculateCabinet(
      makeBaseCabinet({
        heightMm: 1400, // 3 hinges
        interior: overlayRoot,
        panelKeyGrainOverrides: { 'dvirka-1': 'vodorovne' },
      }),
    );

    const doorPanel = overlayRes.panels.find((p) => p.role === 'dvirka')!;
    const leftSide = overlayRes.panels.find((p) => p.role === 'bok-levy')!;
    expect(doorPanel.isRotated90).toBe(true);
    expect(overlayRes.frontVisuals.hinges).toHaveLength(3);

    for (const hv of overlayRes.frontVisuals.hinges) {
      const cupOp = doorPanel.cncOperations.find((op) => op.id === hv.cupOperationId)!;
      expect(cupOp.Plocha).toBe('Horní');
      expect(cupOp.Typ).toBe('Neprůchozí');
      expect(cupOp.Ø).toBe(35);
      expect(cupOp['d / hl']).toBe(12.5);

      const cupWorld = operationToWorld3D(doorPanel, cupOp).entryPointWorld;
      expect(roundMm(cupWorld.x - doorPanel.bounds3D.minX)).toBe(21.5);

      expect(hv.plateOperationIds).toHaveLength(2);
      const plateWorlds = hv.plateOperationIds.map((id) => {
        const op = leftSide.cncOperations.find((o) => o.id === id)!;
        expect(op.Typ).toBe('Neprůchozí');
        expect(op.Ø).toBe(5);
        expect(op['d / hl']).toBe(11);
        return operationToWorld3D(leftSide, op).entryPointWorld;
      });

      const plateMidY = (plateWorlds[0].y + plateWorlds[1].y) / 2;
      const plateSpacingY = Math.abs(plateWorlds[1].y - plateWorlds[0].y);
      expect(Math.abs(plateMidY - cupWorld.y)).toBeLessThan(1e-4); // 0.0 mm Y alignment
      expect(roundMm(plateSpacingY)).toBe(32);
      expect(roundMm(plateWorlds[0].z)).toBe(560 - 37); // 37 mm setback
      expect(roundMm(plateWorlds[1].z)).toBe(560 - 37);
    }

    // Handle holes: Ø5 mm Průchozí with d / hl === null and 128 mm vertical spacing
    const handleOps = doorPanel.cncOperations.filter((op) => op.Typ === 'Průchozí');
    expect(handleOps).toHaveLength(2);
    for (const hOp of handleOps) {
      expect(hOp.Ø).toBe(5);
      expect(hOp['d / hl']).toBeNull();
    }
    const hW0 = operationToWorld3D(doorPanel, handleOps[0]).entryPointWorld;
    const hW1 = operationToWorld3D(doorPanel, handleOps[1]).entryPointWorld;
    expect(roundMm(Math.abs(hW1.y - hW0.y))).toBe(128);
    expect(roundMm(Math.abs(hW1.x - hW0.x))).toBe(0);

    // Test 2: Inset ('vložená') door with single knob M0901413
    const insetRoot = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'pravá',
        overlays: createDefaultFourSideOverlay('vložená'),
        handle: { handleCode: 'M0901413' },
      }),
    );

    const insetRes = calculateCabinet(makeBaseCabinet({ interior: insetRoot }));
    const insetDoor = insetRes.panels.find((p) => p.role === 'dvirka')!;
    const rightSide = insetRes.panels.find((p) => p.role === 'bok-pravy')!;

    // Inset door flush with carcass front D = 560, clear opening 564 × 684 minus 2 mm gap per side
    expect(insetDoor.bounds3D.maxZ).toBe(560);
    expect(insetDoor.bounds3D.minZ).toBe(542);
    expect(insetDoor.widthMm).toBe(560);
    expect(insetDoor.lengthMm).toBe(680);
    expect(insetRes.frontHardwareCountsByCode).toEqual({
      M0900275: 2,
      M0900272: 2,
      M0901413: 1,
    });

    // Inset plate setback = 37 + 18 + 2 = 57 mm -> world Z = 560 - 57 = 503 mm
    for (const hv of insetRes.frontVisuals.hinges) {
      const cupOp = insetDoor.cncOperations.find((o) => o.id === hv.cupOperationId)!;
      const cupWorld = operationToWorld3D(insetDoor, cupOp).entryPointWorld;
      expect(roundMm(insetDoor.bounds3D.maxX - cupWorld.x)).toBe(21.5);

      const pWorlds = hv.plateOperationIds.map((id) =>
        operationToWorld3D(rightSide, rightSide.cncOperations.find((o) => o.id === id)!)
          .entryPointWorld,
      );
      expect(Math.abs((pWorlds[0].y + pWorlds[1].y) / 2 - cupWorld.y)).toBeLessThan(1e-4);
      expect(roundMm(pWorlds[0].z)).toBe(560 - (37 + 18 + 2));
    }

    // Single-hole knob: 1 Průchozí Ø5 hole with d / hl === null
    const knobOps = insetDoor.cncOperations.filter((o) => o.Typ === 'Průchozí');
    expect(knobOps).toHaveLength(1);
    expect(knobOps[0].Ø).toBe(5);
    expect(knobOps[0]['d / hl']).toBeNull();
    expect(insetRes.validation.valid).toBe(true);
  });

  it('applies exact StrongBox & StrongRoll formulas, auto-deepest NL catalog selection, and inset depth reduction', () => {
    const hardware = getDefaultHardwareCatalog();
    expect(getAvailableDrawerSideHeights('strongbox', hardware)).toEqual([86, 140, 204]);
    expect(getAvailableDrawerSideHeights('strongroll', hardware)).toEqual([54, 86, 118, 150]);
    expect(getAvailableDrawerLengths('strongbox', 140, hardware)).toEqual([
      350, 400, 450, 500, 550,
    ]);
    expect(listHandleOptions(hardware).length).toBeGreaterThan(5);
    expect(listHingeOptions(hardware).length).toBeGreaterThanOrEqual(4);

    // 1. StrongBox 3 drawers (H=204 bottom, H=140 middle, H=86 top) in 600 × 720 × 560 cabinet
    // Back is 3 mm vložená (z ∈ [0..3]) => clearDepth = 557 mm, LW = 564 mm
    // Auto-deepest catalog matches for availDepth = 557 (NL + 10 <= 557 => NL <= 547):
    //   H=204: catalog has [350, 450, 550] -> auto-deepest = 450 (M0900022)
    //   H=140: catalog has [350, 400, 450, 500, 550] -> auto-deepest = 500 (M0900833)
    //   H=86:  catalog has [300, 350, 400, 450, 550] -> auto-deepest = 450 (M0900149)
    const sbRoot = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDrawersConfig({
        system: 'strongbox',
        overlays: createDefaultFourSideOverlay('naložená'),
        gapMm: 2,
        sizingMode: 'ratio',
        items: [
          { id: 'dr-1', heightValue: 2, sideHeightMm: 204 },
          { id: 'dr-2', heightValue: 1.5, sideHeightMm: 140 },
          { id: 'dr-3', heightValue: 1, sideHeightMm: 86 },
        ],
        handle: { handleCode: 'M0900613' }, // 96 mm bar handle
      }),
    );

    const sbRes = calculateCabinet(makeBaseCabinet({ interior: sbRoot }));
    expect(sbRes.validation.valid).toBe(true);
    expect(sbRes.frontHardwareCountsByCode).toEqual({
      M0900022: 1,
      M0900833: 1,
      M0900149: 1,
      M0900613: 3,
    });

    const dnoPanels = sbRes.panels.filter((p) => p.role === 'dno-zasuvky');
    const zadaPanels = sbRes.panels.filter((p) => p.role === 'zada-zasuvky');
    const celoPanels = sbRes.panels.filter((p) => p.role === 'celo-zasuvky');
    expect(dnoPanels).toHaveLength(3);
    expect(zadaPanels).toHaveLength(3);
    expect(celoPanels).toHaveLength(3);

    // Verify StrongBox cutting formulas: Dno = (NL - 7) × (LW - 75), Záda = (LW - 89) × (188 | 124 | 70)
    expect(dnoPanels[0].grainOrientation).toBe('libovolne');
    expect(dnoPanels[0].lengthMm).toBe(450 - 7);
    expect(dnoPanels[0].widthMm).toBe(564 - 75);
    expect(dnoPanels[0].thicknessMm).toBe(16);
    expect(dnoPanels[0].edges).toEqual({ hrana1Mm: 0, hrana2Mm: 0, hrana3Mm: 0, hrana4Mm: 0 });

    expect(zadaPanels[0].grainOrientation).toBe('libovolne');
    expect(zadaPanels[0].lengthMm).toBe(564 - 89);
    expect(zadaPanels[0].widthMm).toBe(188);
    expect(zadaPanels[0].edges).toEqual({ hrana1Mm: 0, hrana2Mm: 0, hrana3Mm: 0.45, hrana4Mm: 0 });

    expect(dnoPanels[1].lengthMm).toBe(500 - 7);
    expect(dnoPanels[1].widthMm).toBe(564 - 75);
    expect(zadaPanels[1].lengthMm).toBe(564 - 89);
    expect(zadaPanels[1].widthMm).toBe(124);

    expect(dnoPanels[2].lengthMm).toBe(450 - 7);
    expect(dnoPanels[2].widthMm).toBe(564 - 75);
    expect(zadaPanels[2].lengthMm).toBe(564 - 89);
    expect(zadaPanels[2].widthMm).toBe(70);

    // Verify outer Čelo zásuvky ABS = 2 mm all 4 sides, vertical 2 mm gaps, and centered handle holes
    expect(celoPanels[0].lengthMm).toBe(596);
    expect(celoPanels[0].edges).toEqual({ hrana1Mm: 2, hrana2Mm: 2, hrana3Mm: 2, hrana4Mm: 2 });
    expect(roundMm(celoPanels[1].bounds3D.minY - celoPanels[0].bounds3D.maxY)).toBe(2);
    expect(roundMm(celoPanels[2].bounds3D.minY - celoPanels[1].bounds3D.maxY)).toBe(2);
    const frontHandleOps = celoPanels[0].cncOperations.filter((o) => o.Typ === 'Průchozí');
    expect(frontHandleOps).toHaveLength(2);
    expect(frontHandleOps[0]['d / hl']).toBeNull();

    // Verify rail mounting holes on Bok levý start at 37 mm setback and follow exact 32 mm pitch
    const leftSide = sbRes.panels.find((p) => p.role === 'bok-levy')!;
    const dr1LeftRails = leftSide.cncOperations
      .filter((o) => o.id.includes('drawer-rail-zone-root-1-L'))
      .map((o) => operationToWorld3D(leftSide, o).entryPointWorld.z)
      .sort((a, b) => b - a);
    expect(dr1LeftRails.length).toBeGreaterThanOrEqual(2);
    expect(roundMm(dr1LeftRails[0])).toBe(560 - 37);
    for (let i = 1; i < dr1LeftRails.length; i += 1) {
      expect(roundMm(dr1LeftRails[0] - dr1LeftRails[i]) % 32).toBe(0);
    }

    // 2. StrongRoll inset drawers (H=118 & H=150) on D = 520 mm (clearDepth = 517, inset reduces by 18 + 2 = 20 -> 497 mm)
    // For availDepth = 497 (NL <= 487), StrongRoll 118 drops from 500 -> 450 (M0900516), H=150 -> 450 (M0900768)
    const srRoot = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDrawersConfig({
        system: 'strongroll',
        overlays: createDefaultFourSideOverlay('vložená'),
        gapMm: 2,
        items: [
          { id: 'sr-1', heightValue: 1, sideHeightMm: 150 },
          { id: 'sr-2', heightValue: 1, sideHeightMm: 118 },
        ],
      }),
    );

    const srRes = calculateCabinet(makeBaseCabinet({ depthMm: 520, interior: srRoot }));
    expect(srRes.validation.valid).toBe(true);
    expect(srRes.frontHardwareCountsByCode).toEqual({
      M0900768: 1,
      M0900516: 1,
    });

    const srDno = srRes.panels.filter((p) => p.role === 'dno-zasuvky');
    const srZada = srRes.panels.filter((p) => p.role === 'zada-zasuvky');
    const srCelo = srRes.panels.filter((p) => p.role === 'celo-zasuvky');
    expect(srDno[0].lengthMm).toBe(450 - 2);
    expect(srDno[0].widthMm).toBe(564 - 31);
    expect(srZada[0].lengthMm).toBe(564 - 31);
    expect(srZada[0].widthMm).toBe(150 - 15);
    expect(srZada[1].widthMm).toBe(118 - 15);
    expect(srCelo[0].bounds3D.maxZ).toBe(520);

    // Inset rail setback = 37 + 18 + 2 = 57 mm -> world Z = 520 - 57 = 463 mm
    const srLeft = srRes.panels.find((p) => p.role === 'bok-levy')!;
    const srRailFrontZ = Math.max(
      ...srLeft.cncOperations
        .filter((o) => o.id.includes('drawer-rail-'))
        .map((o) => operationToWorld3D(srLeft, o).entryPointWorld.z),
    );
    expect(roundMm(srRailFrontZ)).toBe(520 - (37 + 18 + 2));

    // Also verify selectBestDrawerSlide explicit override
    const explicit = selectBestDrawerSlide({
      system: 'strongbox',
      sideHeightMm: 140,
      availableDepthMm: 550,
      nominalLengthMm: 400,
      hardwareCatalog: hardware,
    });
    expect(explicit?.code).toBe('M0900999');
  });

  it('prevents OVERLAPPING_HOLES when opposing doors or drawers mount on both sides of a shared 18 mm divider', () => {
    // 1. Two zones sharing Příčka (18 mm): Left zone hinged on Příčka ('pravá'), Right zone hinged on Příčka ('levá')
    let doorSplit: LayoutNode = splitZoneNode(createEmptyInteriorZone('zone-root'), 'zone-root', 'vertical', {
      count: 2,
      splitId: 'sv-1',
    });
    doorSplit = setZoneFront(
      doorSplit,
      'sv-1-z1',
      createDefaultZoneDoorConfig({
        openingSide: 'pravá',
        overlays: {
          top: 'naložená',
          bottom: 'naložená',
          left: 'naložená',
          right: 'polonaložená',
        },
      }),
    );
    doorSplit = setZoneFront(
      doorSplit,
      'sv-1-z2',
      createDefaultZoneDoorConfig({
        openingSide: 'levá',
        overlays: {
          top: 'naložená',
          bottom: 'naložená',
          left: 'polonaložená',
          right: 'naložená',
        },
      }),
    );

    const doorDivRes = calculateCabinet(makeBaseCabinet({ widthMm: 900, interior: doorSplit }));
    expect(doorDivRes.validation.valid).toBe(true);
    expect(doorDivRes.validation.errors.filter((e) => e.code === 'OVERLAPPING_HOLES')).toHaveLength(
      0,
    );

    const pricka = doorDivRes.panels.find((p) => p.role === 'pricka')!;
    const hingePlateOps = pricka.cncOperations.filter((o) => o.id.includes('hinge-plate'));
    expect(hingePlateOps).toHaveLength(8); // 2 hinges × 2 screws × 2 opposing doors
    for (const op of hingePlateOps) {
      expect(op['d / hl']).toBeLessThanOrEqual(8); // 8 + 8 = 16 <= 18 mm
    }

    // 2. Two zones sharing Příčka (18 mm) both containing identical 3-drawer StrongBox stacks
    let drawerSplit: LayoutNode = splitZoneNode(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      'vertical',
      { count: 2, splitId: 'sv-2' },
    );
    const sharedDrawerCfg = createDefaultZoneDrawersConfig({
      system: 'strongbox',
      overlays: {
        top: 'naložená',
        bottom: 'naložená',
        left: 'polonaložená',
        right: 'polonaložená',
      },
      items: [
        { id: 'd1', heightValue: 1, sideHeightMm: 140 },
        { id: 'd2', heightValue: 1, sideHeightMm: 140 },
        { id: 'd3', heightValue: 1, sideHeightMm: 86 },
      ],
    });
    drawerSplit = setZoneFront(drawerSplit, 'sv-2-z1', sharedDrawerCfg);
    drawerSplit = setZoneFront(drawerSplit, 'sv-2-z2', sharedDrawerCfg);

    const drawerDivRes = calculateCabinet(makeBaseCabinet({ widthMm: 1000, interior: drawerSplit }));
    expect(drawerDivRes.validation.valid).toBe(true);
    expect(
      drawerDivRes.validation.errors.filter((e) => e.code === 'OVERLAPPING_HOLES'),
    ).toHaveLength(0);

    const drawerPricka = drawerDivRes.panels.find((p) => p.role === 'pricka')!;
    const railOps = drawerPricka.cncOperations.filter((o) => o.id.includes('drawer-rail'));
    expect(railOps.length).toBeGreaterThanOrEqual(12);
    for (const op of railOps) {
      expect(op['d / hl']).toBeLessThanOrEqual(8);
    }
  });

  it('emits Czech validation diagnostics for HINGE_SHELF_COLLISION, DRAWER_SLIDE_NO_FIT, DRAWER_HEIGHT_TOO_TALL, and DRAWER_BOARD_NOT_16MM', () => {
    // 1. HINGE_SHELF_COLLISION: door height = 716 (outerMinY=2, bottom hinge at Y=102),
    //    place fixed shelf at positionMm = 80 above zone minY (18 + 80 = 98..116) -> intersects hinge band [78..126]
    let hingeShelfRoot: LayoutNode = addShelfToZone(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      {
        id: 'sh-collide',
        kind: 'fixed',
        positionMode: 'from-bottom-mm',
        positionMm: 80,
      },
    );
    hingeShelfRoot = setZoneFront(
      hingeShelfRoot,
      'zone-root',
      createDefaultZoneDoorConfig({ openingSide: 'levá' }),
    );
    const hingeShelfRes = calculateCabinet(makeBaseCabinet({ interior: hingeShelfRoot }));
    const collisionWarnings = hingeShelfRes.validation.warnings.filter(
      (w) => w.code === 'HINGE_SHELF_COLLISION',
    );
    expect(collisionWarnings.length).toBeGreaterThanOrEqual(1);
    expect(collisionWarnings[0].message).toContain('koliduje s policí');

    // 2. DRAWER_SLIDE_NO_FIT + DRAWER_HEIGHT_TOO_TALL + DRAWER_BOARD_NOT_16MM
    const badDrawerRoot = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDrawersConfig({
        system: 'strongbox',
        items: [
          { id: 'tall-1', heightValue: 1, sideHeightMm: 204 },
          { id: 'tall-2', heightValue: 1, sideHeightMm: 204 },
          { id: 'tall-3', heightValue: 1, sideHeightMm: 204 },
          { id: 'tall-4', heightValue: 1, sideHeightMm: 204 },
        ],
      }),
    );

    const badDrawerRes = calculateCabinet(
      makeBaseCabinet({
        depthMm: 260, // too shallow for minimum 300 mm slide (needs 310 mm)
        drawerMaterialId: CARCASS_MAT_18_ID, // 18 mm instead of 16 mm
        interior: badDrawerRoot,
      }),
    );

    expect(badDrawerRes.validation.valid).toBe(false);
    expect(badDrawerRes.validation.errors.some((e) => e.code === 'DRAWER_SLIDE_NO_FIT')).toBe(true);
    expect(badDrawerRes.validation.errors.some((e) => e.code === 'DRAWER_HEIGHT_TOO_TALL')).toBe(
      true,
    );
    expect(badDrawerRes.validation.warnings.some((w) => w.code === 'DRAWER_BOARD_NOT_16MM')).toBe(
      true,
    );
  });

  it('aggregates front hardware, frontMaterial, and drawerMaterial in project BOM with 21% VAT while keeping no-front cabinets backward compatible', () => {
    const doorRoot = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'dvoukřídlá',
        includeHingeCaps: true,
        handle: { handleCode: 'M0901623' },
      }),
    );
    const drawerRoot = setZoneFront(
      createEmptyInteriorZone('zone-root'),
      'zone-root',
      createDefaultZoneDrawersConfig({
        system: 'strongbox',
        items: [
          { id: 'd1', heightValue: 2, sideHeightMm: 204 },
          { id: 'd2', heightValue: 1, sideHeightMm: 86 },
        ],
        handle: { handleCode: 'M0901623' },
      }),
    );

    const cabDoors = makeBaseCabinet({ id: 'cab-doors', quantity: 2, interior: doorRoot });
    const cabDrawers = makeBaseCabinet({ id: 'cab-drawers', quantity: 1, interior: drawerRoot });
    const cabPlain = makeBaseCabinet({ id: 'cab-plain', quantity: 1 }); // no interior, no fronts

    const plainRes = calculateCabinet(cabPlain);
    expect(plainRes.panels.some((p) => p.role === 'dvirka' || p.role === 'celo-zasuvky')).toBe(
      false,
    );
    expect(plainRes.frontHardwareCountsByCode).toEqual({});
    expect(plainRes.frontVisuals.hinges).toHaveLength(0);
    expect(plainRes.frontVisuals.drawerSlides).toHaveLength(0);

    const project: Project = {
      id: 'proj-fronts',
      name: 'Test sestava',
      createdAt: '2026-12-29T00:00:00Z',
      updatedAt: '2026-12-29T00:00:00Z',
      defaultHardwareProfileId: 'standard-100-screw',
      cabinets: [cabDoors, cabDrawers, cabPlain],
    };

    const projRes = calculateProject(project);
    expect(projRes.validation.valid).toBe(true);

    const hwByCode = new Map(projRes.bom.hardware.map((h) => [h.code, h]));
    // cabDoors (qty 2): 4 hinges + 4 plates + 4 cup caps + 4 arm caps + 2 handles per cabinet => ×2
    expect(hwByCode.get('M0900296')?.quantity).toBe(8);
    expect(hwByCode.get('M0900297')?.quantity).toBe(8);
    expect(hwByCode.get('M0900298')?.quantity).toBe(8);
    expect(hwByCode.get('M0900299')?.quantity).toBe(8);
    // Handles: 2*2 (doors) + 2 (drawers) = 6
    expect(hwByCode.get('M0901623')?.quantity).toBe(6);
    // Drawer slides: 1 × M0900022 (450/204) + 1 × M0900149 (450/86)
    expect(hwByCode.get('M0900022')?.quantity).toBe(1);
    expect(hwByCode.get('M0900149')?.quantity).toBe(1);

    // Materials BOM includes carcass (196), front (411), back (463), and drawer 16 mm (32)
    const matIds = new Set(projRes.bom.materials.map((m) => m.materialId));
    expect(matIds.has(CARCASS_MAT_18_ID)).toBe(true);
    expect(matIds.has(FRONT_MAT_18_ID)).toBe(true);
    expect(matIds.has(BACK_MAT_3_ID)).toBe(true);
    expect(matIds.has(DRAWER_MAT_16_ID)).toBe(true);

    // VAT math (21%)
    expect(projRes.bom.totals.vatRate).toBe(CZECH_VAT_RATE);
    expect(projRes.bom.totals.totalInclVat).toBe(
      roundMm(projRes.bom.totals.totalExclVat * 1.21, 2),
    );

    // Pure immutable zone-front mutation helpers
    let tree: LayoutNode = createEmptyInteriorZone('z1');
    tree = updateZoneDoorConfig(tree, 'z1', { openingSide: 'pravá', gapMm: 3 });
    expect(tree.kind === 'zone' && tree.front?.kind === 'doors' && tree.front.openingSide).toBe(
      'pravá',
    );
    tree = updateZoneDrawersConfig(tree, 'z1', { system: 'strongroll', items: [] });
    tree = addDrawerToZone(tree, 'z1', { id: 'custom-dr', sideHeightMm: 118, heightValue: 1 });
    tree = updateDrawerInZone(tree, 'z1', 'custom-dr', { sideHeightMm: 150 });
    expect(
      tree.kind === 'zone' && tree.front?.kind === 'drawers' && tree.front.items[0].sideHeightMm,
    ).toBe(150);
    tree = removeDrawerFromZone(tree, 'z1', 'custom-dr');
    expect(tree.kind === 'zone' && tree.front?.kind === 'drawers' && tree.front.items).toHaveLength(
      0,
    );
  });
});

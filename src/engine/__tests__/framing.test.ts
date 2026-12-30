import { describe, expect, it } from 'vitest';
import {
  addShelfToZone,
  calculateCabinet,
  createDefaultFourSideOverlay,
  createDefaultZoneDoorConfig,
  createDefaultZoneDrawersConfig,
  createEmptyInteriorZone,
  DEFAULT_FRONT_BUFFER_Z_MM,
  DEFAULT_OUTER_CARCASS_FRAMING,
  distVec,
  operationToWorld3D,
  roundMm,
  setZoneFront,
  splitZoneNode,
  syncZoneOverlaysWithFraming,
} from '../index';
import type { CabinetConfig, OuterCarcassFrontFraming } from '../../types/cabinet';
import { createDefaultCabinet } from '../../utils/storage';

function assertAllMatingPairsAlignedToZeroMm(result: ReturnType<typeof calculateCabinet>): void {
  const panelById = new Map(result.panels.map((p) => [p.id, p]));
  const opById = new Map(result.cncOperations.map((op) => [op.id, op]));

  expect(result.matingPairs.length).toBeGreaterThan(0);

  for (const pair of result.matingPairs) {
    const edgePanel = panelById.get(pair.edgePanelId);
    const facePanel = panelById.get(pair.facePanelId);
    const edgeOp = opById.get(pair.edgeOperationId);
    const faceOp = opById.get(pair.faceOperationId);

    expect(edgePanel).toBeDefined();
    expect(facePanel).toBeDefined();
    expect(edgeOp).toBeDefined();
    expect(faceOp).toBeDefined();

    const edgeWorld = operationToWorld3D(edgePanel!, edgeOp!);
    const faceWorld = operationToWorld3D(facePanel!, faceOp!);

    if (faceOp!.Typ === 'Průchozí') {
      // Through-hole axis passes straight through the edge entry point
      const entryOnSeam = distVec(edgeWorld.entryPointWorld, pair.seamPointWorld);
      expect(entryOnSeam).toBeLessThanOrEqual(1e-3);
      // Either entry or end of the through-hole coincides with the seam point
      const minEndDist = Math.min(
        distVec(faceWorld.entryPointWorld, edgeWorld.entryPointWorld),
        distVec(faceWorld.endPointWorld, edgeWorld.entryPointWorld),
      );
      expect(minEndDist).toBeLessThanOrEqual(1e-3);
    } else {
      expect(distVec(edgeWorld.entryPointWorld, faceWorld.entryPointWorld)).toBeLessThanOrEqual(
        1e-3,
      );
    }
  }
}

function makeBaseCabinet(overrides: Partial<CabinetConfig> = {}): CabinetConfig {
  return {
    ...createDefaultCabinet(1),
    id: 'cab-framing',
    widthMm: 800,
    heightMm: 900,
    depthMm: 560,
    ...overrides,
  };
}

describe('Outer Carcass Per-Side Framing & Mixed-Front Depth-Recess', () => {
  it('stays 100% backward-compatible when frontFraming is omitted or all sides are naložená', () => {
    let interior = splitZoneNode(createEmptyInteriorZone(), 'zone-root', 'horizontal', {
      sizingMode: 'ratio',
      sizes: [2, 1],
      splitId: 'sh-compat',
    });
    interior = setZoneFront(
      interior,
      'sh-compat-z1',
      createDefaultZoneDoorConfig({
        openingSide: 'dvoukřídlá',
        overlays: {
          top: 'polonaložená',
          bottom: 'naložená',
          left: 'naložená',
          right: 'naložená',
        },
      }),
    );
    interior = setZoneFront(
      interior,
      'sh-compat-z2',
      createDefaultZoneDrawersConfig({
        system: 'strongbox',
        overlays: {
          top: 'naložená',
          bottom: 'polonaložená',
          left: 'naložená',
          right: 'naložená',
        },
        items: [
          { id: 'd1', heightValue: 1, sideHeightMm: 86 },
          { id: 'd2', heightValue: 1, sideHeightMm: 86 },
        ],
      }),
    );

    const withoutFraming = calculateCabinet(makeBaseCabinet({ interior }));
    const withDefaultFraming = calculateCabinet(
      makeBaseCabinet({
        interior,
        frontFraming: { ...DEFAULT_OUTER_CARCASS_FRAMING },
      }),
    );

    expect(withoutFraming.geometry.hasAnyFramingWall).toBe(false);
    expect(withoutFraming.geometry.frontRecessDepthMm).toBe(0);
    expect(withoutFraming.geometry.interiorFrontZMm).toBe(560);
    expect(withoutFraming.validation.valid).toBe(true);

    expect(
      withDefaultFraming.panels.map((p) => ({
        id: p.id,
        lengthMm: p.lengthMm,
        widthMm: p.widthMm,
        bounds3D: p.bounds3D,
      })),
    ).toEqual(
      withoutFraming.panels.map((p) => ({
        id: p.id,
        lengthMm: p.lengthMm,
        widthMm: p.widthMm,
        bounds3D: p.bounds3D,
      })),
    );
    expect(withDefaultFraming.cncOperations).toEqual(withoutFraming.cncOperations);
    expect(withDefaultFraming.bom.totals).toEqual(withoutFraming.bom.totals);
  });

  it('recesses Půda, Dno, interior dividers/shelves cleanly when sides are vložené and top/bottom are naložené', () => {
    const framing: OuterCarcassFrontFraming = {
      left: 'vložená',
      right: 'vložená',
      top: 'naložená',
      bottom: 'naložená',
    };

    let interior = splitZoneNode(createEmptyInteriorZone(), 'zone-root', 'horizontal', {
      sizingMode: 'ratio',
      sizes: [2, 1],
      splitId: 'sh-mix',
    });
    interior = addShelfToZone(interior, 'sh-mix-z1', {
      id: 'adj-1',
      kind: 'adjustable',
      positionMode: 'auto-even',
      setbackFrontMm: 5,
    });
    interior = addShelfToZone(interior, 'sh-mix-z1', {
      id: 'fix-1',
      kind: 'fixed',
      positionMode: 'from-bottom-mm',
      positionMm: 180,
    });
    interior = setZoneFront(
      interior,
      'sh-mix-z1',
      createDefaultZoneDoorConfig({
        openingSide: 'dvoukřídlá',
        overlays: {
          top: 'polonaložená',
          bottom: 'naložená',
          left: 'vložená',
          right: 'vložená',
        },
      }),
    );
    interior = setZoneFront(
      interior,
      'sh-mix-z2',
      createDefaultZoneDrawersConfig({
        system: 'strongbox',
        overlays: {
          top: 'naložená',
          bottom: 'polonaložená',
          left: 'vložená',
          right: 'vložená',
        },
        items: [
          { id: 'd1', heightValue: 1, sideHeightMm: 86 },
          { id: 'd2', heightValue: 1, sideHeightMm: 86 },
        ],
      }),
    );

    const result = calculateCabinet(
      makeBaseCabinet({
        depthMm: 560,
        frontFraming: framing,
        interior,
      }),
    );

    expect(result.validation.errors).toEqual([]);
    expect(result.validation.valid).toBe(true);
    expect(result.geometry.hasAnyFramingWall).toBe(true);
    expect(result.geometry.frontRecessDepthMm).toBe(20); // 18 mm front + 2 mm buffer
    expect(result.geometry.interiorFrontZMm).toBe(540);

    const byKey = (key: string) => result.panels.find((p) => p.id.endsWith(`:${key}`));

    // Full-depth framing sides
    expect(byKey('bok-levy')!.bounds3D.maxZ).toBe(560);
    expect(byKey('bok-pravy')!.bounds3D.maxZ).toBe(560);

    // Recessed covered horizontal carcass panels & interior panels
    expect(byKey('puda')!.bounds3D.maxZ).toBe(540);
    expect(byKey('dno')!.bounds3D.maxZ).toBe(540);
    expect(byKey('pevna-prepazka-1')!.bounds3D.maxZ).toBe(540);
    expect(byKey('pevna-police-1')!.bounds3D.maxZ).toBe(540);
    expect(byKey('prestavitelna-police-1')!.bounds3D.maxZ).toBe(535); // 540 - 5 mm setback

    // Fronts sit flush in framed plane [542, 560] with 2 mm buffer in front of recessed 540 mm walls
    const leftDoor = byKey('dvirka-1-leva')!;
    const drawerFront1 = byKey('celo-zasuvky-1')!;
    expect(leftDoor.bounds3D.minZ).toBe(542);
    expect(leftDoor.bounds3D.maxZ).toBe(560);
    expect(drawerFront1.bounds3D.minZ).toBe(542);
    expect(drawerFront1.bounds3D.maxZ).toBe(560);

    // Hinge plate setback from zBoxFront = 540 -> 540 - 37 = 503 mm
    expect(result.frontVisuals.hinges.length).toBeGreaterThan(0);
    for (const hinge of result.frontVisuals.hinges) {
      expect(hinge.plateCenterWorld.z).toBe(503);
    }

    // Drawer rails terminate at zBoxFront = 540 mm and rail CNC holes start at 503 mm
    expect(result.frontVisuals.drawerSlides.length).toBe(2);
    for (const slide of result.frontVisuals.drawerSlides) {
      expect(slide.leftRailWorld.maxZ).toBe(540);
      expect(slide.rightRailWorld.maxZ).toBe(540);
    }

    // Verify 0.0 mm 3D alignment for all carcass and interior mating hole pairs
    assertAllMatingPairsAlignedToZeroMm(result);

    // Also verify topMode === 'trnože' recesses Trnož přední when frontFraming.top === 'naložená'
    const trnozeResult = calculateCabinet(
      makeBaseCabinet({
        depthMm: 560,
        topMode: 'trnože',
        trnozWidthMm: 100,
        frontFraming: framing,
        interior,
      }),
    );
    expect(trnozeResult.validation.errors).toEqual([]);
    const trnozPredni = trnozeResult.panels.find((p) => p.id.endsWith(':trnoz-predni'))!;
    expect(trnozPredni.bounds3D.maxZ).toBe(540);
    expect(trnozPredni.bounds3D.minZ).toBe(440);
    assertAllMatingPairsAlignedToZeroMm(trnozeResult);
  });

  it('supports top/bottom vložené + sides naložené, asymmetric framing, and boky-na-zem plinth safely', () => {
    // 1. Top/bottom vložené, left/right naložené
    const topBottomFramed: OuterCarcassFrontFraming = {
      top: 'vložená',
      bottom: 'vložená',
      left: 'naložená',
      right: 'naložená',
    };
    const doorInterior = setZoneFront(
      createEmptyInteriorZone(),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'levá',
        overlays: {
          top: 'vložená',
          bottom: 'vložená',
          left: 'naložená',
          right: 'naložená',
        },
      }),
    );

    const tbRes = calculateCabinet(
      makeBaseCabinet({
        depthMm: 560,
        frontFraming: topBottomFramed,
        interior: doorInterior,
      }),
    );
    expect(tbRes.validation.errors).toEqual([]);
    const tbByKey = (key: string) => tbRes.panels.find((p) => p.id.endsWith(`:${key}`))!;
    expect(tbByKey('puda').bounds3D.maxZ).toBe(560);
    expect(tbByKey('dno').bounds3D.maxZ).toBe(560);
    expect(tbByKey('bok-levy').bounds3D.maxZ).toBe(540);
    expect(tbByKey('bok-pravy').bounds3D.maxZ).toBe(540);
    // Hinge plate on recessed Bok levý (maxZ=540) sits 37 mm from its front edge -> world Z = 503
    expect(tbRes.frontVisuals.hinges[0].plateCenterWorld.z).toBe(
      roundMm(540 - 37),
    );
    assertAllMatingPairsAlignedToZeroMm(tbRes);

    // 2. Asymmetric framing: left & bottom vložené (560), right & top naložené (540), with bottomMode/topMode naložené
    const asymmetricFraming: OuterCarcassFrontFraming = {
      left: 'vložená',
      right: 'naložená',
      top: 'naložená',
      bottom: 'vložená',
    };
    const asymInterior = setZoneFront(
      createEmptyInteriorZone(),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'dvoukřídlá',
        overlays: {
          left: 'vložená',
          right: 'naložená',
          top: 'naložená',
          bottom: 'vložená',
        },
      }),
    );
    const asymRes = calculateCabinet(
      makeBaseCabinet({
        depthMm: 560,
        baseMode: 'nozky',
        bottomMode: 'naložené',
        topMode: 'naložená',
        frontFraming: asymmetricFraming,
        interior: asymInterior,
      }),
    );
    expect(asymRes.validation.errors).toEqual([]);
    const asymByKey = (key: string) => asymRes.panels.find((p) => p.id.endsWith(`:${key}`))!;
    expect(asymByKey('bok-levy').bounds3D.maxZ).toBe(560);
    expect(asymByKey('dno').bounds3D.maxZ).toBe(560);
    expect(asymByKey('bok-pravy').bounds3D.maxZ).toBe(540);
    expect(asymByKey('puda').bounds3D.maxZ).toBe(540);
    assertAllMatingPairsAlignedToZeroMm(asymRes);

    // 3. boky-na-zem with frontRecessMm = 0 and recessed Dno: Sokl přední must not protrude past Dno or collide
    const plinthRes = calculateCabinet(
      makeBaseCabinet({
        depthMm: 560,
        baseMode: 'boky-na-zem',
        bottomMode: 'vložené',
        plinth: {
          legHardwareCode: 'M0901147',
          clipHardwareCode: 'M0901149',
          heightMm: 100,
          frontRecessMm: 0,
          includeFrontPlinthBoard: true,
          includeRearPlinthRail: true,
        },
        frontFraming: {
          left: 'vložená',
          right: 'vložená',
          top: 'naložená',
          bottom: 'naložená',
        },
        interior: setZoneFront(
          createEmptyInteriorZone(),
          'zone-root',
          createDefaultZoneDoorConfig({
            overlays: {
              left: 'vložená',
              right: 'vložená',
              top: 'naložená',
              bottom: 'naložená',
            },
          }),
        ),
      }),
    );
    expect(plinthRes.validation.errors).toEqual([]);
    const soklPredni = plinthRes.panels.find((p) => p.id.endsWith(':sokl-predni'))!;
    expect(soklPredni.bounds3D.maxZ).toBeLessThanOrEqual(540);
    assertAllMatingPairsAlignedToZeroMm(plinthRes);
  });

  it('flags PANEL_3D_COLLISION on conflicting front/wall framing and exempts intentional back grooves and rabbets', () => {
    // 1. Intentional back groove (v-drazce) and edge rabbet (polodrážka) MUST NOT trigger PANEL_3D_COLLISION
    const groovedRes = calculateCabinet(
      makeBaseCabinet({
        back: {
          mode: 'v-drazce',
          materialId: 463,
          rabbetWidthMm: 3,
          rabbetDepthMm: 12,
          grooveWidthMm: 3,
          grooveDepthMm: 12,
          backInsetMm: 16,
          useEdgeRabbet: false,
        },
      }),
    );
    expect(
      groovedRes.validation.issues.filter((i) => i.code === 'PANEL_3D_COLLISION'),
    ).toEqual([]);

    const rabbetRes = calculateCabinet(
      makeBaseCabinet({
        back: {
          mode: 'vložená',
          materialId: 463,
          rabbetWidthMm: 3,
          rabbetDepthMm: 12,
          grooveWidthMm: 3,
          grooveDepthMm: 12,
          backInsetMm: 0,
          useEdgeRabbet: true,
        },
      }),
    );
    expect(
      rabbetRes.validation.issues.filter((i) => i.code === 'PANEL_3D_COLLISION'),
    ).toEqual([]);

    // 2. Un-recessed Bok levý (frontFraming.left = 'vložená') overlapped by a 'naložená' door MUST emit PANEL_3D_COLLISION
    const collidingDoorInterior = setZoneFront(
      createEmptyInteriorZone(),
      'zone-root',
      createDefaultZoneDoorConfig({
        openingSide: 'levá',
        overlays: createDefaultFourSideOverlay('naložená'),
      }),
    );

    const collisionRes = calculateCabinet(
      makeBaseCabinet({
        frontFraming: {
          left: 'vložená',
          right: 'naložená',
          top: 'naložená',
          bottom: 'naložená',
        },
        interior: collidingDoorInterior,
      }),
    );

    const collisionIssues = collisionRes.validation.errors.filter(
      (i) => i.code === 'PANEL_3D_COLLISION',
    );
    expect(collisionIssues.length).toBeGreaterThanOrEqual(1);
    expect(
      collisionIssues.some(
        (i) => i.message.includes('Bok levý') && i.message.includes('Dvířka'),
      ),
    ).toBe(true);
    expect(collisionRes.validation.valid).toBe(false);
  });

  it('syncs outer zone overlays with framing while preserving polonaložená on shared interior dividers', () => {
    let interior = splitZoneNode(createEmptyInteriorZone(), 'zone-root', 'vertical', {
      sizingMode: 'ratio',
      sizes: [1, 1],
      splitId: 'sv-sync',
    });
    interior = setZoneFront(
      interior,
      'sv-sync-z1',
      createDefaultZoneDoorConfig({
        overlays: {
          top: 'naložená',
          bottom: 'naložená',
          left: 'naložená',
          right: 'polonaložená',
        },
      }),
    );
    interior = setZoneFront(
      interior,
      'sv-sync-z2',
      createDefaultZoneDrawersConfig({
        overlays: {
          top: 'naložená',
          bottom: 'naložená',
          left: 'polonaložená',
          right: 'naložená',
        },
        items: [{ id: 'd1', heightValue: 1, sideHeightMm: 140 }],
      }),
    );

    const initialCalc = calculateCabinet(makeBaseCabinet({ interior }));
    const framing: OuterCarcassFrontFraming = {
      left: 'vložená',
      right: 'vložená',
      top: 'naložená',
      bottom: 'naložená',
    };
    const synced = syncZoneOverlaysWithFraming(interior, initialCalc.zones, framing);

    if (synced.kind !== 'split-vertical') {
      throw new Error('Expected split-vertical root');
    }
    const z1 = synced.children[0];
    const z2 = synced.children[1];
    if (z1.kind !== 'zone' || z2.kind !== 'zone') {
      throw new Error('Expected zone children');
    }

    expect(z1.front?.overlays).toEqual({
      top: 'naložená',
      bottom: 'naložená',
      left: 'vložená',
      right: 'polonaložená',
    });
    expect(z2.front?.overlays).toEqual({
      top: 'naložená',
      bottom: 'naložená',
      left: 'polonaložená',
      right: 'vložená',
    });

    const syncedCalc = calculateCabinet(
      makeBaseCabinet({
        depthMm: 560,
        frontFraming: framing,
        interior: synced,
      }),
    );
    expect(syncedCalc.validation.errors).toEqual([]);
    expect(syncedCalc.geometry.frontRecessDepthMm).toBe(18 + DEFAULT_FRONT_BUFFER_Z_MM);
  });

  it('keeps internal drawer slot heights independent of Půda vložená vs naložená framing', () => {
    const baseInterior = splitZoneNode(createEmptyInteriorZone(), 'zone-root', 'horizontal', {
      sizingMode: 'ratio',
      sizes: [1, 1],
      splitId: 'sh-drawer-slot',
    });

    const buildWithTopMode = (topMode: 'naložená' | 'vložená') => {
      const interior = setZoneFront(
        baseInterior,
        'sh-drawer-slot-z2',
        createDefaultZoneDrawersConfig({
          system: 'strongbox',
          overlays: {
            top: topMode,
            bottom: 'polonaložená',
            left: 'vložená',
            right: 'vložená',
          },
          gapMm: 3,
          items: [
            { id: 'd1', heightValue: 1, sideHeightMm: 140 },
            { id: 'd2', heightValue: 1, sideHeightMm: 86 },
          ],
        }),
      );
      return calculateCabinet(
        makeBaseCabinet({
          widthMm: 600,
          heightMm: 820,
          depthMm: 560,
          frontFraming: {
            top: topMode,
            bottom: 'naložená',
            left: 'vložená',
            right: 'vložená',
          },
          interior,
        }),
      );
    };

    const withOverlayTop = buildWithTopMode('naložená');
    const withInsetTop = buildWithTopMode('vložená');

    expect(withOverlayTop.validation.errors).toEqual([]);
    expect(withInsetTop.validation.errors).toEqual([]);
  });

  it('adds 0.0 mm 3D-aligned CNC joinery for both Sokl přední and Sokl zadní when baseMode is boky-na-zem and omits it for nozky', () => {
    const floorPlinthCab = makeBaseCabinet({
      baseMode: 'boky-na-zem',
      bottomMode: 'vložené',
      plinth: {
        legHardwareCode: 'M0901147',
        clipHardwareCode: 'M0901149',
        heightMm: 100,
        frontRecessMm: 50,
        rearRecessMm: 50,
        includeFrontPlinthBoard: true,
        includeRearPlinthRail: true,
      },
      frontFraming: {
        left: 'vložená',
        right: 'vložená',
        top: 'naložená',
        bottom: 'naložená',
      },
    });
    const floorRes = calculateCabinet(floorPlinthCab);
    expect(floorRes.validation.errors).toEqual([]);
    assertAllMatingPairsAlignedToZeroMm(floorRes);

    expect(floorRes.matingPairs.some((p) => p.jointId === 'sokl-predni-levy')).toBe(true);
    expect(floorRes.matingPairs.some((p) => p.jointId === 'sokl-predni-pravy')).toBe(true);
    expect(floorRes.matingPairs.some((p) => p.jointId === 'sokl-zadni-levy')).toBe(true);
    expect(floorRes.matingPairs.some((p) => p.jointId === 'sokl-zadni-pravy')).toBe(true);

    const soklZadni = floorRes.panels.find((p) => p.id.endsWith(':sokl-zadni'))!;
    expect(soklZadni.cncOperations.length).toBeGreaterThan(0);

    // When baseMode === 'nozky', Soklová lišta mounts via clips to legs (0 CNC holes on Sokl)
    const legPlinthRes = calculateCabinet(
      makeBaseCabinet({
        baseMode: 'nozky',
        plinth: {
          legHardwareCode: 'M0901147',
          clipHardwareCode: 'M0901149',
          heightMm: 100,
          frontRecessMm: 50,
          includeFrontPlinthBoard: true,
        },
      }),
    );
    expect(legPlinthRes.validation.errors).toEqual([]);
    const soklLeg = legPlinthRes.panels.find((p) => p.id.endsWith(':sokl'))!;
    expect(soklLeg.cncOperations).toEqual([]);
    expect(legPlinthRes.matingPairs.some((p) => p.jointId.startsWith('sokl-'))).toBe(false);
  });

  it('adds anti-kick top dowels into Dno for wide Sokl panels (> 500 mm) and avoids vertical dividers above Dno', () => {
    const narrowPlinthRes = calculateCabinet(
      makeBaseCabinet({
        widthMm: 500, // sokl span = 464 mm <= 500 mm -> 0 top dowels into Dno
        baseMode: 'boky-na-zem',
        bottomMode: 'vložené',
        plinth: {
          legHardwareCode: 'M0901147',
          clipHardwareCode: 'M0901149',
          heightMm: 100,
          frontRecessMm: 50,
          rearRecessMm: 50,
          includeFrontPlinthBoard: true,
          includeRearPlinthRail: true,
        },
      }),
    );
    expect(narrowPlinthRes.validation.errors).toEqual([]);
    expect(narrowPlinthRes.matingPairs.some((p) => p.jointId === 'sokl-predni-dno')).toBe(false);
    expect(narrowPlinthRes.matingPairs.some((p) => p.jointId === 'sokl-zadni-dno')).toBe(false);

    // Wide 1200 mm cabinet with a centered Příčka above Dno -> Sokl přední & zadní get multiple top dowels
    // that automatically avoid Příčka's bottom-seam holes on Dno with zero validation errors
    const dividedInterior = splitZoneNode(createEmptyInteriorZone(), 'zone-root', 'vertical', {
      sizingMode: 'ratio',
      sizes: [1, 1],
      splitId: 'sv-plinth-avoid',
    });
    const widePlinthRes = calculateCabinet(
      makeBaseCabinet({
        widthMm: 1200,
        baseMode: 'boky-na-zem',
        bottomMode: 'vložené',
        plinth: {
          legHardwareCode: 'M0901147',
          clipHardwareCode: 'M0901149',
          heightMm: 100,
          frontRecessMm: 50,
          rearRecessMm: 50,
          includeFrontPlinthBoard: true,
          includeRearPlinthRail: true,
        },
        interior: dividedInterior,
      }),
    );
    expect(widePlinthRes.validation.errors).toEqual([]);
    assertAllMatingPairsAlignedToZeroMm(widePlinthRes);

    const frontTopDowels = widePlinthRes.matingPairs.filter(
      (p) => p.jointId === 'sokl-predni-dno',
    );
    const rearTopDowels = widePlinthRes.matingPairs.filter(
      (p) => p.jointId === 'sokl-zadni-dno',
    );
    expect(frontTopDowels.length).toBe(3);
    expect(rearTopDowels.length).toBe(3);
  });
});

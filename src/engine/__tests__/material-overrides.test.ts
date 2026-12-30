import { describe, expect, it } from 'vitest';
import {
  addShelfToZone,
  calculateCabinet,
  calculateProject,
  createDefaultFourSideOverlay,
  createDefaultZoneDoorConfig,
  createDefaultZoneDrawersConfig,
  createEmptyInteriorZone,
  distVec,
  getDefaultMaterialsCatalog,
  operationToWorld3D,
  pointToSegmentDistance3D,
  resolvePanelMaterialOverride,
  setZoneFront,
  splitZoneNode,
} from '../index';
import {
  createDefaultCabinet,
  createDefaultProject,
  duplicateCabinet,
  parseImportedProjectJson,
  serializeProjectForExport,
} from '../../utils/storage';

const MAT_WHITE_18 = 33; // DTDL 18 Egger W960 SM Bílá
const MAT_OAK_18 = 196; // DTDL 18 Egger H1145 ST10 Dub Bardolino přírod
const MAT_GREY_18 = 411; // DTDL 18 Egger U708 ST9 Světle šedá
const MAT_OAK_25 = 197; // DTDL 25 Egger H1145 ST10 Dub Bardolino přírod
const MAT_WHITE_16 = 32; // DTDL 16 Egger W960 SM Bílá
const MAT_GREY_16 = 410; // DTDL 16 Egger U708 ST9 Světle šedá

function assertZeroMmMatingAlignment(result: ReturnType<typeof calculateCabinet>): void {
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

    expect(edgeWorld.kind).toBe('edge-hole');
    expect(faceWorld.kind).toBe('face-hole');
    if (edgeWorld.kind !== 'edge-hole' || faceWorld.kind !== 'face-hole') continue;

    // Edge entry point coincides with seam point and face hole segment meets seam at 0.0 mm
    expect(distVec(edgeWorld.entryPointWorld, pair.seamPointWorld)).toBeLessThan(0.01);
    expect(
      pointToSegmentDistance3D(
        pair.seamPointWorld,
        faceWorld.entryPointWorld,
        faceWorld.endPointWorld,
      ),
    ).toBeLessThan(0.01);
    expect(
      pointToSegmentDistance3D(
        edgeWorld.entryPointWorld,
        faceWorld.entryPointWorld,
        faceWorld.endPointWorld,
      ),
    ).toBeLessThan(0.01);
  }
}

describe('Per-panel material overrides & carcass/front material isolation', () => {
  const materials = getDefaultMaterialsCatalog();

  it('resolves overrides via resolvePanelMaterialOverride and preserves 100% identical output when omitted', () => {
    const cabOmitted = createDefaultCabinet(1);
    delete cabOmitted.panelMaterialOverrides;

    const cabEmpty = { ...cabOmitted, panelMaterialOverrides: {} };
    const whiteMat = materials.find((m) => m.id === MAT_WHITE_18)!;
    const oakMat = materials.find((m) => m.id === MAT_OAK_18)!;

    expect(resolvePanelMaterialOverride(cabOmitted, 'bok-pravy', whiteMat, materials)).toEqual(
      whiteMat,
    );
    expect(
      resolvePanelMaterialOverride(
        { ...cabOmitted, panelMaterialOverrides: { 'bok-pravy': MAT_OAK_18 } },
        'bok-pravy',
        whiteMat,
        materials,
      ),
    ).toEqual(oakMat);
    expect(
      resolvePanelMaterialOverride(
        { ...cabOmitted, panelMaterialOverrides: { 'bok-pravy': 999999 } },
        'bok-pravy',
        whiteMat,
        materials,
      ),
    ).toEqual(whiteMat);

    const resOmitted = calculateCabinet(cabOmitted);
    const resEmpty = calculateCabinet(cabEmpty);
    expect(resOmitted.panels.map((p) => [p.id, p.materialId, p.lengthMm, p.widthMm, p.thicknessMm])).toEqual(
      resEmpty.panels.map((p) => [p.id, p.materialId, p.lengthMm, p.widthMm, p.thicknessMm]),
    );
    expect(resOmitted.cncOperations).toEqual(resEmpty.cncOperations);
  });

  it('isolates a single carcass panel decor override (Bok pravý) with BOM split and distinct cut-list signature', () => {
    const baseProj = createDefaultProject();
    baseProj.cabinets[0].carcassMaterialId = MAT_WHITE_18;
    baseProj.cabinets[0].frontMaterialId = MAT_WHITE_18;

    const overriddenProj = createDefaultProject();
    overriddenProj.cabinets[0] = {
      ...baseProj.cabinets[0],
      panelMaterialOverrides: { 'bok-pravy': MAT_OAK_18 },
    };

    const baseCalc = calculateProject(baseProj);
    const overriddenCalc = calculateProject(overriddenProj);

    const cabRes = overriddenCalc.cabinets[0];
    expect(cabRes.validation.valid).toBe(true);
    expect(cabRes.validation.errors).toHaveLength(0);
    assertZeroMmMatingAlignment(cabRes);

    const bokLevy = cabRes.panels.find((p) => p.id.endsWith(':bok-levy'))!;
    const bokPravy = cabRes.panels.find((p) => p.id.endsWith(':bok-pravy'))!;
    const dno = cabRes.panels.find((p) => p.id.endsWith(':dno'))!;
    const puda = cabRes.panels.find((p) => p.id.endsWith(':puda'))!;

    expect(bokLevy.materialId).toBe(MAT_WHITE_18);
    expect(bokPravy.materialId).toBe(MAT_OAK_18);
    expect(dno.materialId).toBe(MAT_WHITE_18);
    expect(puda.materialId).toBe(MAT_WHITE_18);

    // BOM groups overridden panel under Dub Bardolino separately from Bílá
    const oakBom = overriddenCalc.bom.materials.find((m) => m.materialId === MAT_OAK_18);
    const whiteBom = overriddenCalc.bom.materials.find((m) => m.materialId === MAT_WHITE_18);
    expect(oakBom?.panelCount).toBe(1);
    expect(whiteBom?.panelCount).toBe(4); // Bok levý, Dno, Půda, Soklová lišta

    // Cut-list signature for Bok pravý changes while Bok levý signature stays identical
    const baseLeftSig = baseCalc.cutList.find((item) =>
      item.sourcePanelIds.some((id) => id.endsWith(':bok-levy')),
    )!.signature;
    const baseRightSig = baseCalc.cutList.find((item) =>
      item.sourcePanelIds.some((id) => id.endsWith(':bok-pravy')),
    )!.signature;
    const nextLeftSig = overriddenCalc.cutList.find((item) =>
      item.sourcePanelIds.some((id) => id.endsWith(':bok-levy')),
    )!.signature;
    const nextRightSig = overriddenCalc.cutList.find((item) =>
      item.sourcePanelIds.some((id) => id.endsWith(':bok-pravy')),
    )!.signature;

    expect(nextLeftSig).toBe(baseLeftSig);
    expect(nextRightSig).not.toBe(baseRightSig);
  });

  it('maintains 0.0 mm 3D joinery alignment, accurate inner bounds, Z=thickness/2, and zero collisions for 25 mm Půda on 18 mm sides', () => {
    for (const topMode of ['vložená', 'naložená'] as const) {
      const baseCab = createDefaultCabinet(1);
      baseCab.carcassMaterialId = MAT_WHITE_18;
      baseCab.topMode = topMode;

      const thickTopCab = {
        ...baseCab,
        panelMaterialOverrides: { puda: MAT_OAK_25 },
      };

      const baseProjRes = calculateProject({
        ...createDefaultProject(),
        cabinets: [baseCab],
      });
      const thickProjRes = calculateProject({
        ...createDefaultProject(),
        cabinets: [thickTopCab],
      });

      const res = thickProjRes.cabinets[0];
      expect(res.validation.errors).toEqual([]);
      expect(res.validation.valid).toBe(true);
      expect(res.validation.issues.some((i) => i.code === 'PANEL_3D_COLLISION')).toBe(false);

      // Geometry summary tracks per-side thicknesses and accurate inner bounds
      expect(res.geometry.tLeft).toBe(18);
      expect(res.geometry.tRight).toBe(18);
      expect(res.geometry.tBottom).toBe(18);
      expect(res.geometry.tTop).toBe(25);
      expect(res.geometry.innerMinX).toBe(18);
      expect(res.geometry.innerMaxX).toBe(baseCab.widthMm - 18);
      expect(res.geometry.innerMinY).toBe(res.geometry.plinthHeightMm + 18);
      expect(res.geometry.innerMaxY).toBe(baseCab.heightMm - 25);

      const puda = res.panels.find((p) => p.id.endsWith(':puda'))!;
      expect(puda.materialId).toBe(MAT_OAK_25);
      expect(puda.thicknessMm).toBe(25);
      expect(puda.bounds3D.minY).toBe(baseCab.heightMm - 25);
      expect(puda.bounds3D.maxY).toBe(baseCab.heightMm);

      // Clear interior zone matches H - 25
      expect(res.zones[0].bounds3D.maxY).toBe(baseCab.heightMm - 25);

      // In vložená mode, Půda receives edge borings at Z = 25 / 2 = 12.5 mm
      if (topMode === 'vložená') {
        const edgeOps = puda.cncOperations.filter(
          (op) => op.Typ === 'Jen vrtání' || op.Typ === 'Kolík 8x35',
        );
        expect(edgeOps.length).toBeGreaterThan(0);
        for (const op of edgeOps) {
          expect(op.Z).toBe(12.5);
        }
      } else {
        // In naložená mode, sides shorten to stop cleanly under the 25 mm Půda
        const bokLevy = res.panels.find((p) => p.id.endsWith(':bok-levy'))!;
        expect(bokLevy.bounds3D.maxY).toBe(baseCab.heightMm - 25);
      }

      // 0.0 mm mating-hole alignment across all joints
      assertZeroMmMatingAlignment(res);

      // Distinct MergedCutListItem.signature
      const basePudaSig = baseProjRes.cutList.find((i) =>
        i.sourcePanelIds.some((id) => id.endsWith(':puda')),
      )!.signature;
      const thickPudaSig = thickProjRes.cutList.find((i) =>
        i.sourcePanelIds.some((id) => id.endsWith(':puda')),
      )!.signature;
      expect(thickPudaSig).not.toBe(basePudaSig);
    }
  });

  it('maintains 0.0 mm 3D joinery alignment and zero collisions for 25 mm Dno (vložené & naložené)', () => {
    for (const bottomMode of ['vložené', 'naložené'] as const) {
      const cab = createDefaultCabinet(1);
      cab.carcassMaterialId = MAT_WHITE_18;
      cab.baseMode = 'nozky';
      cab.bottomMode = bottomMode;
      cab.panelMaterialOverrides = { dno: MAT_OAK_25 };

      const res = calculateCabinet(cab);
      expect(res.validation.errors).toEqual([]);
      expect(res.geometry.tBottom).toBe(25);
      expect(res.geometry.innerMinY).toBe(res.geometry.plinthHeightMm + 25);
      expect(res.zones[0].bounds3D.minY).toBe(res.geometry.plinthHeightMm + 25);
      assertZeroMmMatingAlignment(res);
    }
  });

  it('resolves per-panel overrides on interior dividers and shelves with accurate adjacent zone bounds and joinery', () => {
    const cab = createDefaultCabinet(1);
    cab.widthMm = 800;
    cab.carcassMaterialId = MAT_WHITE_18;

    let tree = splitZoneNode(createEmptyInteriorZone(), 'zone-root', 'vertical', {
      sizingMode: 'ratio',
      sizes: [1, 1],
      splitId: 'sv-1',
    });
    tree = addShelfToZone(tree, 'sv-1-z1', {
      id: 'fix-1',
      kind: 'fixed',
      positionMode: 'auto-even',
    });
    tree = addShelfToZone(tree, 'sv-1-z2', {
      id: 'adj-1',
      kind: 'adjustable',
      positionMode: 'auto-even',
    });

    cab.interior = tree;
    cab.panelMaterialOverrides = {
      'pricka-1': MAT_OAK_25,
      'pevna-police-1': MAT_OAK_18,
      'prestavitelna-police-1': MAT_GREY_18,
    };

    const res = calculateCabinet(cab);
    expect(res.validation.errors).toEqual([]);
    expect(res.validation.valid).toBe(true);
    assertZeroMmMatingAlignment(res);

    const pricka = res.panels.find((p) => p.id.endsWith(':pricka-1'))!;
    const fixedShelf = res.panels.find((p) => p.id.endsWith(':pevna-police-1'))!;
    const adjShelf = res.panels.find((p) => p.id.endsWith(':prestavitelna-police-1'))!;

    expect(pricka.materialId).toBe(MAT_OAK_25);
    expect(pricka.thicknessMm).toBe(25);
    expect(fixedShelf.materialId).toBe(MAT_OAK_18);
    expect(adjShelf.materialId).toBe(MAT_GREY_18);

    // Adjacent zone clear widths sum plus 25 mm divider equals inner carcass width (800 - 36 = 764)
    const [z1, z2] = res.zones;
    expect(z1.clearWidthMm + z2.clearWidthMm + 25).toBe(764);
    expect(z1.bounds3D.maxX).toBe(pricka.bounds3D.minX);
    expect(z2.bounds3D.minX).toBe(pricka.bounds3D.maxX);

    // Edge borings on 25 mm Příčka sit at Z = 12.5 mm
    const dividerEdgeOps = pricka.cncOperations.filter(
      (op) => op.Typ === 'Jen vrtání' || op.Typ === 'Kolík 8x35',
    );
    expect(dividerEdgeOps.length).toBeGreaterThan(0);
    for (const op of dividerEdgeOps) {
      expect(op.Z).toBe(12.5);
    }
  });

  it('gives panelMaterialOverrides highest precedence over zone and cabinet defaults for doors and drawers', () => {
    const cab = createDefaultCabinet(1);
    cab.widthMm = 900;
    cab.carcassMaterialId = MAT_WHITE_18;
    cab.frontMaterialId = MAT_WHITE_18;
    cab.drawerMaterialId = MAT_WHITE_16;

    let tree = splitZoneNode(createEmptyInteriorZone(), 'zone-root', 'vertical', {
      sizingMode: 'ratio',
      sizes: [1, 1],
      splitId: 'sv-front',
    });
    tree = setZoneFront(
      tree,
      'sv-front-z1',
      createDefaultZoneDoorConfig({
        openingSide: 'dvoukřídlá',
        overlays: {
          ...createDefaultFourSideOverlay('naložená'),
          right: 'polonaložená',
        },
        materialId: MAT_GREY_18, // zone-level override
        handle: { handleCode: 'M0901623', orientation: 'svisle', position: 'horni-roh' },
      }),
    );
    tree = setZoneFront(
      tree,
      'sv-front-z2',
      createDefaultZoneDrawersConfig({
        system: 'strongbox',
        overlays: {
          ...createDefaultFourSideOverlay('naložená'),
          left: 'polonaložená',
        },
        items: [
          { id: 'd1', heightValue: 1, sideHeightMm: 140 },
          { id: 'd2', heightValue: 1, sideHeightMm: 140 },
        ],
        handle: { handleCode: 'M0900613', orientation: 'vodorovne', position: 'stred' },
      }),
    );

    cab.interior = tree;
    cab.panelMaterialOverrides = {
      'dvirka-1-leva': MAT_OAK_25, // overrides zone's MAT_GREY_18 with 25 mm oak
      'celo-zasuvky-1': MAT_OAK_18, // overrides cabinet front MAT_WHITE_18 only on drawer 1
      'dno-zasuvky-1': MAT_GREY_16, // overrides drawer box MAT_WHITE_16 only on drawer 1 bottom
    };

    const res = calculateCabinet(cab);
    expect(res.validation.errors).toEqual([]);
    expect(res.validation.issues.some((i) => i.code === 'PANEL_3D_COLLISION')).toBe(false);

    const leftDoor = res.panels.find((p) => p.id.endsWith(':dvirka-1-leva'))!;
    const rightDoor = res.panels.find((p) => p.id.endsWith(':dvirka-1-prava'))!;
    const celo1 = res.panels.find((p) => p.id.endsWith(':celo-zasuvky-1'))!;
    const celo2 = res.panels.find((p) => p.id.endsWith(':celo-zasuvky-2'))!;
    const dnoZ1 = res.panels.find((p) => p.id.endsWith(':dno-zasuvky-1'))!;
    const zadaZ1 = res.panels.find((p) => p.id.endsWith(':zada-zasuvky-1'))!;

    // Per-panel override beats zone-level materialId on left leaf; right leaf keeps zone material
    expect(leftDoor.materialId).toBe(MAT_OAK_25);
    expect(leftDoor.thicknessMm).toBe(25);
    expect(rightDoor.materialId).toBe(MAT_GREY_18);
    expect(rightDoor.thicknessMm).toBe(18);

    // Drawer 1 front overridden; Drawer 2 front inherits cabinet frontMaterialId
    expect(celo1.materialId).toBe(MAT_OAK_18);
    expect(celo2.materialId).toBe(MAT_WHITE_18);

    // Drawer 1 bottom overridden; Drawer 1 back inherits cabinet drawerMaterialId
    expect(dnoZ1.materialId).toBe(MAT_GREY_16);
    expect(zadaZ1.materialId).toBe(MAT_WHITE_16);

    // Handle holes & hinge cups exist cleanly on overridden 25 mm door
    expect(leftDoor.cncOperations.some((op) => op.id.includes(':hinge-cup-'))).toBe(true);
    expect(leftDoor.cncOperations.some((op) => op.id.includes(':handle-'))).toBe(true);
  });

  it('round-trips panelMaterialOverrides and independent carcass/front materials via JSON and duplicateCabinet', () => {
    const project = createDefaultProject();
    project.cabinets[0].carcassMaterialId = MAT_WHITE_18;
    project.cabinets[0].frontMaterialId = MAT_OAK_18;
    project.cabinets[0].panelMaterialOverrides = {
      'bok-pravy': MAT_GREY_18,
      puda: MAT_OAK_25,
    };

    const dup = duplicateCabinet(project.cabinets[0]);
    expect(dup.panelMaterialOverrides).toEqual({
      'bok-pravy': MAT_GREY_18,
      puda: MAT_OAK_25,
    });
    expect(dup.panelMaterialOverrides).not.toBe(project.cabinets[0].panelMaterialOverrides);

    const exported = serializeProjectForExport(project, undefined, undefined, {
      enteredPanels: { 'sig-1': true },
      enteredCncOps: {},
      enteredHardware: { M0901956: true },
    });
    const parsed = parseImportedProjectJson(exported);
    expect(parsed.project.cabinets[0].carcassMaterialId).toBe(MAT_WHITE_18);
    expect(parsed.project.cabinets[0].frontMaterialId).toBe(MAT_OAK_18);
    expect(parsed.project.cabinets[0].panelMaterialOverrides).toEqual({
      'bok-pravy': MAT_GREY_18,
      puda: MAT_OAK_25,
    });
    expect(parsed.orderEntryProgress.enteredPanels['sig-1']).toBe(true);
    expect(parsed.orderEntryProgress.enteredHardware.M0901956).toBe(true);

    // Legacy JSON without panelMaterialOverrides imports cleanly
    const legacyRaw = JSON.parse(exported) as Record<string, unknown>;
    const legacyCabs = legacyRaw.cabinets as Array<Record<string, unknown>>;
    delete legacyCabs[0].panelMaterialOverrides;
    const legacyParsed = parseImportedProjectJson(JSON.stringify(legacyRaw));
    expect(legacyParsed.project.cabinets[0].panelMaterialOverrides).toEqual({});
  });
});

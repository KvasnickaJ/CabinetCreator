import { describe, expect, it } from 'vitest';
import {
  calculateProject,
  createDefaultZoneDoorConfig,
  createDefaultZoneDrawersConfig,
  setZoneFront,
  splitZoneNode,
  createEmptyInteriorZone,
} from '../../engine';
import type { CncOperation } from '../../types/cabinet';
import { createDefaultCabinet, createDefaultProject } from '../storage';
import {
  buildDilecAddFormParams,
  buildPortalOrderPayload,
  comparePortalOrderWithProject,
  mapCncOperationToPortal,
  normalizeGrooveForPortal,
  parsePortalCncListHtml,
  parsePortalDilceListHtml,
  parsePortalFittingsCartHtml,
  parsePortalFittingsListHtml,
  parsePortalHranyHtml,
  resolvePortalEdgeId,
  type PortalActualOrderState,
  type PortalParsedCncOp,
  type PortalParsedPanel,
} from '../portalSync';

function buildMultiCabinetFixture() {
  const project = createDefaultProject();
  project.name = 'Kuchyňská linka test';

  // Cabinet 1: directional wood decor (H1145 Dub Bardolino, 'po-delce') split vertically
  // with doors + StrongBox drawers + back in groove + factory dowels
  const cab1 = project.cabinets[0];
  cab1.widthMm = 900;
  cab1.heightMm = 820;
  cab1.depthMm = 560;
  cab1.carcassMaterialId = 196;
  cab1.frontMaterialId = 196;
  cab1.back.mode = 'v-drazce';
  cab1.joinery.dowelMode = 'kolik-installed';
  let tree = splitZoneNode(createEmptyInteriorZone(), 'zone-root', 'vertical', {
    sizingMode: 'ratio',
    sizes: [1, 1],
    splitId: 'sv-1',
  });
  tree = setZoneFront(tree, 'sv-1-z1', createDefaultZoneDoorConfig({ openingSide: 'levá' }));
  tree = setZoneFront(
    tree,
    'sv-1-z2',
    createDefaultZoneDrawersConfig({
      system: 'strongbox',
      items: [
        { id: 'drw-1', heightValue: 1, sideHeightMm: 140 },
        { id: 'drw-2', heightValue: 1, sideHeightMm: 140 },
      ],
    }),
  );
  cab1.interior = tree;

  // Cabinet 2: libovolne grain orientation + separate dowels
  const cab2 = createDefaultCabinet(2, project.defaultHardwareProfileId);
  cab2.grainOrientation = 'libovolne';
  cab2.joinery.dowelMode = 'kolik-separate';
  project.cabinets.push(cab2);

  const calculation = calculateProject(project);
  return { project, calculation };
}

describe('portalSync payload builder, normalization, HTML parsers, and 1:1 verifier', () => {
  it('maps multi-cabinet project with doors, drawers, grooves, factory dowels, and hardware accurately', () => {
    const { project, calculation } = buildMultiCabinetFixture();
    const payload = buildPortalOrderPayload(project, calculation);

    expect(payload.orderName).toBe('Kuchyňská linka test');
    expect(payload.panels.length).toBe(calculation.cutList.length);
    expect(payload.hardware.length).toBe(calculation.bom.hardware.length);
    expect(payload.summary.panelGroups).toBe(calculation.cutList.length);
    expect(payload.summary.hardwareSkus).toBe(calculation.bom.hardware.length);

    // Verify lengthMm -> sirka, widthMm -> vyska, and grainOrientation -> letaDekoru
    for (let i = 0; i < calculation.cutList.length; i += 1) {
      const cut = calculation.cutList[i];
      const portalPanel = payload.panels[i];
      expect(portalPanel.sirka).toBe(cut.lengthMm);
      expect(portalPanel.vyska).toBe(cut.widthMm);
      expect(portalPanel.pocet).toBe(cut.quantity);
      expect(portalPanel.letaDekoru).toBe(cut.grainOrientation === 'libovolne' ? '2' : '1');
      expect(portalPanel.edges).toEqual(cut.edges);
    }

    // Verify both grain modes ('1' and '2') are represented in multi-cabinet fixture
    expect(payload.panels.some((p) => p.letaDekoru === '1')).toBe(true);
    expect(payload.panels.some((p) => p.letaDekoru === '2')).toBe(true);

    // Verify Kolík 8x35 maps to Vrtání + kolík with exact portal direct action + UI form params
    const allOps = payload.panels.flatMap((p) => p.cncOperations);
    const factoryDowelOps = allOps.filter((op) => op.originalTyp === 'Kolík 8x35');
    expect(factoryDowelOps.length).toBeGreaterThan(0);
    for (const op of factoryDowelOps) {
      expect(op.operation).toBe('boringEdge');
      expect(op.portalType).toBe('Vrtání + kolík');
      expect(op.directActionParams).toMatchObject({
        action: 'add',
        side: '1',
        operation: 'boringEdge',
        type: 'Vrtání + kolík',
        prumer: '0',
        delka: '0',
      });
      expect(op.uiFormParams?.typVrtani).toBe('Vrtání + kolík');
      expect(['1', '2', '3', '4']).toContain(op.hrana);
    }

    // Verify all grooves are normalized strictly to X+ or Y+ (portal stores direction in `type` and `hrana: '0'`)
    const grooveOps = allOps.filter((op) => op.originalTyp === 'Řezání drážky');
    expect(grooveOps.length).toBeGreaterThan(0);
    for (const op of grooveOps) {
      expect(op.operation).toBe('grooving');
      expect(op.portalType).toBe('Řezání drážky');
      expect(['X+', 'Y+']).toContain(op.hrana);
      expect(['X+', 'Y+']).toContain(op.uiFormParams?.smerDrazky);
      expect(op.directActionParams).toMatchObject({
        action: 'add',
        operation: 'grooving',
        type: op.hrana,
        hrana: '0',
      });
    }

    // Verify hardware SKUs carry positive quantities and catalog fitting IDs
    expect(payload.hardware.some((h) => h.code === 'M0901956' && h.catalogFittingId !== null)).toBe(
      true,
    );

    // Verify dilec-add.php form mapping
    const firstPanel = payload.panels[0];
    const formParams = buildDilecAddFormParams({
      panel: firstPanel,
      orderName: payload.orderName,
      idZakazka: '9988',
      hranaSpodniId: '101',
      hranaPravaId: '102',
      hranaHorniId: '103',
      hranaLevaId: '0',
    });
    expect(formParams['hlavni-material']).toBe(String(firstPanel.materialId));
    expect(formParams.sirka).toBe(String(firstPanel.sirka));
    expect(formParams.vyska).toBe(String(firstPanel.vyska));
    expect(formParams.letaDekoru).toBe(firstPanel.letaDekoru);
    expect(formParams['hrana-spodni']).toBe('101');
    expect(formParams['hrana-prava']).toBe('102');
    expect(formParams['hrana-horni']).toBe('103');
    expect(formParams['hrana-leva']).toBe('0');
    expect(formParams.idZakazka).toBe('9988');
  });

  it('normalizes X- and Y- grooves to geometrically identical X+ and Y+ coordinates and formats direct CNC ops', () => {
    expect(
      normalizeGrooveForPortal({ xMm: 720, yMm: 18, lengthMm: 720, direction: 'X-' }),
    ).toEqual({ xMm: 0, yMm: 18, lengthMm: 720, direction: 'X+' });

    expect(
      normalizeGrooveForPortal({ xMm: 21.5, yMm: 560, lengthMm: 540, direction: 'Y-' }),
    ).toEqual({ xMm: 21.5, yMm: 20, lengthMm: 540, direction: 'Y+' });

    const yNegOp: CncOperation = {
      id: 'g-1',
      partId: 'p-1',
      Plocha: 'Spodní',
      Typ: 'Řezání drážky',
      Ø: null,
      X: 21.5,
      Y: 560,
      Z: 12,
      Šířka: 3,
      'd / hl': 560,
      Hrana: 'Y-',
    };
    const mappedGroove = mapCncOperationToPortal('sig-1', 0, yNegOp);
    expect(mappedGroove.side).toBe('2');
    expect(mappedGroove.hrana).toBe('Y+');
    expect(mappedGroove.xMm).toBe(21.5);
    expect(mappedGroove.yMm).toBe(0);
    expect(mappedGroove.delkaMm).toBe(560);
    expect(mappedGroove.uiFormParams).toEqual({
      smerDrazky: 'Y+',
      sirkaDrazky: 3,
      hloubkaDrazky: 12,
      startX: 21.5,
      startY: 0,
      delkaDrazky: 560,
    });

    const edgeHole: CncOperation = {
      id: 'e-1',
      partId: 'p-1',
      Plocha: 'Horní',
      Typ: 'Jen vrtání',
      Ø: 8,
      X: 0,
      Y: 82,
      Z: 9,
      Šířka: null,
      'd / hl': 29,
      Hrana: 'Hrana 4',
    };
    const mappedEdge = mapCncOperationToPortal('sig-1', 1, edgeHole);
    expect(mappedEdge.directActionParams).toEqual({
      action: 'add',
      side: '1',
      operation: 'boringEdge',
      type: 'Jen vrtání',
      prumer: '8 mm',
      x: '0',
      y: '82.0 mm',
      z: '9.0 mm',
      hrana: '4',
      sirka: '0',
      delka: '29.0 mm',
    });
  });

  it('parses Hranipex ABS edge HTML and resolves thicknesses with graceful warning fallback', () => {
    const hranyHtml = `
      <div class="item" data-hrana-id="201" data-hrana-thck="0.45" data-hrana-name="ABS 0.45x22 Bílá W960"></div>
      <div class="item" data-hrana-id="202" data-hrana-thck="1.00" data-hrana-name="ABS 1x22 Bílá W960"></div>
      <div class="item" data-hrana-id="203" data-hrana-thck="2.00" data-hrana-name="ABS 2x42 Bílá W960"></div>
      <div class="item" data-hrana-id="204" data-hrana-thck="2.00" data-hrana-name="ABS 2x22 Bílá W960"></div>
    `;
    const options = parsePortalHranyHtml(hranyHtml);
    expect(options).toHaveLength(4);
    expect(resolvePortalEdgeId(0, options, 18).hranaId).toBe('0');
    expect(resolvePortalEdgeId(0.4, options, 18).hranaId).toBe('201');
    expect(resolvePortalEdgeId(0.45, options, 18).hranaId).toBe('201');
    expect(resolvePortalEdgeId(1, options, 18).hranaId).toBe('202');
    // For 18 mm board prefers 22 mm tape (204) over 42 mm tape (203)
    expect(resolvePortalEdgeId(2, options, 18).hranaId).toBe('204');

    // Missing thickness warns clearly and falls back to '0'
    const onlyThin = options.slice(0, 1);
    const missing = resolvePortalEdgeId(2, onlyThin, 18);
    expect(missing.hranaId).toBe('0');
    expect(missing.warning).toMatch(/nemá v katalogu portálu/i);
  });

  it('parses portal dilce-list, cnc-operation-list, fittings-list, and fittings-cart HTML', () => {
    const dilceHtml = `
      <form id="dilec-121459">
        <input type="hidden" name="idDilec" value="121459" />
        <input type="hidden" name="hlavni-material" value="33" />
        <input type="text" name="nazevDilce" value="Bok levý" />
        <input type="text" name="sirka" value="720" />
        <input type="text" name="vyska" value="540" />
        <input type="text" name="pocet" value="2" />
        <select name="letaDekoru">
          <option value="1" selected="selected">Po délce</option>
          <option value="2">Libovolně</option>
        </select>
        <input type="hidden" name="hrana-spodni" value="201" />
        <input type="hidden" name="hrana-prava" value="204" />
        <input type="hidden" name="hrana-horni" value="204" />
        <input type="hidden" name="hrana-leva" value="0" />
        <div class="rowHrana-201 spodni">ABS 0.45x22 Bílá</div>
        <div class="rowHrana-204 prava">ABS 2x22 Bílá</div>
        <div class="rowHrana-204 horni">ABS 2x22 Bílá</div>
        <a class="cncEditor">CNC (3)</a>
      </form>
    `;

    const parsedPanels = parsePortalDilceListHtml(dilceHtml);
    expect(parsedPanels).toHaveLength(1);
    expect(parsedPanels[0]).toMatchObject({
      idDilec: '121459',
      materialId: 33,
      name: 'Bok levý',
      sirka: 720,
      vyska: 540,
      pocet: 2,
      letaDekoru: '1',
      edges: { hrana1Mm: 0.45, hrana2Mm: 2, hrana3Mm: 2, hrana4Mm: 0 },
      cncCount: 3,
    });

    const cncHtml = `
      <div class="prgItem">
        <div class="side">Horní</div>
        <div class="type">Neprůchozí</div>
        <div class="prumer">15 mm</div>
        <div class="x">50.0 mm</div>
        <div class="y">34.0 mm</div>
        <div class="z">0</div>
        <div class="sirka">0</div>
        <div class="delka">12.5 mm</div>
        <div class="hrana">0</div>
      </div>
      <div class="prgItem">
        <div class="operation"><a href="javascript:void(0)" rel="169479" class="imageBox grooving"></a></div>
        <div class="side">Horní</div>
        <div class="type">X+</div>
        <div class="prumer"></div>
        <div class="x">0.0 mm</div>
        <div class="y">20.0 mm</div>
        <div class="z">12.0 mm</div>
        <div class="sirka">3.0 mm</div>
        <div class="delka">720.0 mm</div>
        <div class="hrana"></div>
      </div>
      <div class="prgItem">
        <div class="side">Spodní</div>
        <div class="type">Vrtání + kolík</div>
        <div class="prumer">8 mm</div>
        <div class="x">0</div>
        <div class="y">82.0 mm</div>
        <div class="z">9.0 mm</div>
        <div class="sirka">0</div>
        <div class="delka">0</div>
        <div class="hrana">Hrana 4</div>
      </div>
    `;
    const parsedCnc = parsePortalCncListHtml(cncHtml);
    expect(parsedCnc).toHaveLength(3);
    expect(parsedCnc[0]).toMatchObject({
      plocha: 'Horní',
      portalType: 'Neprůchozí',
      prumerMm: 15,
      xMm: 50,
      yMm: 34,
      delkaMm: 12.5,
    });
    expect(parsedCnc[1]).toMatchObject({
      plocha: 'Horní',
      portalType: 'Řezání drážky',
      xMm: 0,
      yMm: 20,
      zMm: 12,
      sirkaMm: 3,
      delkaMm: 720,
      hrana: 'X+',
    });
    expect(parsedCnc[2]).toMatchObject({
      plocha: 'Spodní',
      portalType: 'Vrtání + kolík',
      prumerMm: 8,
      yMm: 82,
      zMm: 9,
      hrana: '4',
    });

    const fittingsListHtml = `
      <div class="fittingItem" rel="812">
        <span class="code">M0901956</span>
        <span class="name">Excentr Strong</span>
      </div>
    `;
    expect(parsePortalFittingsListHtml(fittingsListHtml)).toEqual([
      { fittingId: '812', code: 'M0901956', name: 'Excentr Strong' },
    ]);

    const cartHtml = `
      <div class="cartItem">
        <span class="code">M0901956</span>
        <span class="name">Excentr Strong</span>
        <span class="ammount">16 ks</span>
      </div>
      <div class="cartItem">
        <span class="code">M0900133</span>
        <span class="name">Čep excentru</span>
        <span class="ammount"><input type="text" value="16" /></span>
      </div>
    `;
    expect(parsePortalFittingsCartHtml(cartHtml)).toEqual([
      { code: 'M0901956', name: 'Excentr Strong', quantity: 16 },
      { code: 'M0900133', name: 'Čep excentru', quantity: 16 },
    ]);
  });

  it('verifies exact 1:1 matches within ±0.1 mm and detects every discrepancy class with Czech messages', () => {
    const { project, calculation } = buildMultiCabinetFixture();
    const expected = buildPortalOrderPayload(project, calculation);

    // Build an exact portal state (with +0.05 mm noise within ±0.1 mm tolerance)
    const buildExactActual = (): PortalActualOrderState => {
      const panels: PortalParsedPanel[] = expected.panels.map((p, idx) => ({
        idDilec: String(5000 + idx),
        materialId: p.materialId,
        name: p.name,
        sirka: Number((p.sirka + 0.05).toFixed(2)),
        vyska: p.vyska,
        pocet: p.pocet,
        letaDekoru: p.letaDekoru,
        hranaIds: { spodni: '1', prava: '2', horni: '3', leva: '4' },
        edges: { ...p.edges },
        cncCount: p.cncOperations.length,
      }));
      const cncByPanelId: Record<string, PortalParsedCncOp[]> = {};
      expected.panels.forEach((p, idx) => {
        cncByPanelId[String(5000 + idx)] = p.cncOperations.map((op) => ({
          plocha: op.plocha,
          portalType: op.portalType,
          prumerMm: op.prumerMm,
          xMm: Number((op.xMm + 0.05).toFixed(2)),
          yMm: op.yMm,
          zMm: op.zMm,
          sirkaMm: op.sirkaMm,
          delkaMm: op.portalType === 'Vrtání + kolík' ? null : op.delkaMm,
          hrana: op.hrana,
        }));
      });
      const hardware = expected.hardware.map((h) => ({
        code: h.code,
        name: h.name,
        quantity: h.quantity,
      }));
      return { idZakazka: '42001', orderName: expected.orderName, panels, cncByPanelId, hardware };
    };

    const exactResult = comparePortalOrderWithProject(expected, buildExactActual());
    expect(exactResult.isExactMatch).toBe(true);
    expect(exactResult.discrepancies).toHaveLength(0);
    expect(exactResult.summary.matchedPanels).toBe(expected.panels.length);
    expect(exactResult.summary.matchedCncOps).toBe(expected.summary.totalCncOps);
    expect(exactResult.summary.matchedHardware).toBe(expected.hardware.length);
    expect(Object.keys(exactResult.verifiedProgress.enteredPanels)).toHaveLength(
      expected.panels.length,
    );
    expect(Object.keys(exactResult.verifiedProgress.enteredCncOps)).toHaveLength(
      expected.summary.totalCncOps,
    );
    expect(Object.keys(exactResult.verifiedProgress.enteredHardware)).toHaveLength(
      expected.hardware.length,
    );

    // Mutate portal state to inject missing panel, dimension/edge/grain mismatch, CNC mismatch/missing, and hardware qty diff
    const mutated = buildExactActual();
    // 1. Remove last panel -> missing panel
    const removedPanel = mutated.panels.pop()!;
    delete mutated.cncByPanelId[removedPanel.idDilec];
    // 2. Corrupt panel 0 dimensions, grain, and H1 edge
    mutated.panels[0].sirka += 5;
    mutated.panels[0].letaDekoru = mutated.panels[0].letaDekoru === '1' ? '2' : '1';
    mutated.panels[0].edges.hrana1Mm = mutated.panels[0].edges.hrana1Mm === 2 ? 0 : 2;
    // 3. Corrupt 1 CNC op & drop 1 CNC op on panel 1 (find a panel with >= 2 CNC ops)
    const panelWithCncIdx = mutated.panels.findIndex(
      (p) => (mutated.cncByPanelId[p.idDilec]?.length ?? 0) >= 2,
    );
    expect(panelWithCncIdx).toBeGreaterThanOrEqual(0);
    const targetCncId = mutated.panels[panelWithCncIdx].idDilec;
    mutated.cncByPanelId[targetCncId][0].xMm =
      (mutated.cncByPanelId[targetCncId][0].xMm ?? 0) + 3.5;
    mutated.cncByPanelId[targetCncId].pop();
    // 4. Alter hardware quantity on first SKU
    mutated.hardware[0].quantity += 4;

    const diffResult = comparePortalOrderWithProject(expected, mutated);
    expect(diffResult.isExactMatch).toBe(false);
    expect(diffResult.discrepancies.some((d) => d.category === 'panel-missing')).toBe(true);
    expect(
      diffResult.discrepancies.some(
        (d) => d.category === 'panel-mismatch' && d.message.includes('Délka (X / sirka)'),
      ),
    ).toBe(true);
    expect(
      diffResult.discrepancies.some(
        (d) => d.category === 'panel-mismatch' && d.message.includes('Orientace vláken'),
      ),
    ).toBe(true);
    expect(
      diffResult.discrepancies.some(
        (d) => d.category === 'panel-mismatch' && d.message.includes('ABS hrana H1'),
      ),
    ).toBe(true);
    expect(diffResult.discrepancies.some((d) => d.category === 'cnc-mismatch')).toBe(true);
    expect(diffResult.discrepancies.some((d) => d.category === 'cnc-missing')).toBe(true);
    expect(diffResult.discrepancies.some((d) => d.category === 'hardware-mismatch')).toBe(true);

    // Mismatched panel 0 and mismatched hardware 0 must NOT be marked verified
    expect(diffResult.verifiedProgress.enteredPanels[expected.panels[0].signature]).toBeUndefined();
    expect(diffResult.verifiedProgress.enteredHardware[expected.hardware[0].code]).toBeUndefined();
    // Uncorrupted hardware items ARE still marked verified
    if (expected.hardware.length > 1) {
      expect(diffResult.verifiedProgress.enteredHardware[expected.hardware[1].code]).toBe(true);
    }
  });
});

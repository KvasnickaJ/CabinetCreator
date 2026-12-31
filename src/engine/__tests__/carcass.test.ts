import { describe, expect, it } from 'vitest';
import {
  createDefaultBackParams,
  createDefaultJoineryConfig,
  createDefaultPlinthConfig,
} from '../../data/hardwareProfiles';
import type { CabinetConfig, Project } from '../../types/cabinet';
import {
  type Box3D,
  calculateCabinet,
  calculateProject,
  CZECH_VAT_RATE,
  getDefaultMaterialsCatalog,
  getGrooveLocalBounds3D,
  roundMm,
} from '../index';

const MAT_DTDL_18 = 196; // thicknessMm: 18
const MAT_DTDL_18_6 = 201; // thicknessMm: 18.6 (Halifax)
const MAT_DTDL_16 = 32; // thicknessMm: 16
const MAT_DTDL_12 = 31; // thicknessMm: 12
const MAT_HDF_3 = 463; // thicknessMm: 3

function makeBaseCabinet(overrides: Partial<CabinetConfig> = {}): CabinetConfig {
  return {
    id: 'cab-1',
    name: 'Spodní skříňka',
    quantity: 1,
    widthMm: 800,
    heightMm: 720,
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
    back: createDefaultBackParams(MAT_HDF_3),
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
      id: 'sh-1',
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

function computeOuterEnvelope(boxes: Box3D[]): Box3D {
  return {
    minX: roundMm(Math.min(...boxes.map((b) => b.minX))),
    maxX: roundMm(Math.max(...boxes.map((b) => b.maxX))),
    minY: roundMm(Math.min(...boxes.map((b) => b.minY))),
    maxY: roundMm(Math.max(...boxes.map((b) => b.maxY))),
    minZ: roundMm(Math.min(...boxes.map((b) => b.minZ))),
    maxZ: roundMm(Math.max(...boxes.map((b) => b.maxZ))),
  };
}

function intersectionVolume3D(a: Box3D, b: Box3D): number {
  const dx = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
  const dy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  const dz = Math.max(0, Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ));
  return dx * dy * dz;
}

describe('Carcass geometry, cut list dimensions, back grooves/rabbets, edging & BOM', () => {
  it(' preserves exact decimal material thicknesses (18.6 mm) and outer W × H × D across carcass modes', () => {
    const baseModes = ['boky-na-zem', 'nozky'] as const;
    const bottomModes = ['vložené', 'naložené'] as const;
    const topModes = ['vložená', 'naložená', 'trnože'] as const;
    const backVariants = [
      { mode: 'naložená' as const, useEdgeRabbet: false, matId: MAT_HDF_3 },
      { mode: 'vložená' as const, useEdgeRabbet: false, matId: MAT_DTDL_12 },
      { mode: 'v-drazce' as const, useEdgeRabbet: false, matId: MAT_HDF_3 },
      { mode: 'v-drazce' as const, useEdgeRabbet: true, matId: MAT_DTDL_12 },
    ];

    for (const baseMode of baseModes) {
      for (const bottomMode of bottomModes) {
        for (const topMode of topModes) {
          for (const backVar of backVariants) {
            const cab = makeBaseCabinet({
              widthMm: 800,
              heightMm: 780,
              depthMm: 560,
              carcassMaterialId: MAT_DTDL_18_6,
              backMaterialId: backVar.matId,
              baseMode,
              bottomMode,
              topMode,
              back: {
                ...createDefaultBackParams(backVar.matId),
                mode: backVar.mode,
                useEdgeRabbet: backVar.useEdgeRabbet,
                rabbetWidthMm: 12,
                rabbetDepthMm: 10,
                grooveWidthMm: 4,
                grooveDepthMm: 8,
                backInsetMm: 16,
              },
            });

            const res = calculateCabinet(cab);
            expect(res.validation.valid).toBe(true);

            const env = computeOuterEnvelope(res.panels.map((p) => p.bounds3D));
            expect(env.minX).toBe(0);
            expect(env.maxX).toBe(800);
            expect(env.minY).toBe(0);
            expect(env.maxY).toBe(780);
            expect(env.minZ).toBe(0);
            expect(env.maxZ).toBe(560);

            // Verify zero unintended 3D panel overlaps (only grooved/rabbeted Záda intentionally seats into grooves)
            for (let i = 0; i < res.panels.length; i += 1) {
              for (let j = i + 1; j < res.panels.length; j += 1) {
                const pA = res.panels[i];
                const pB = res.panels[j];
                const isGroovedBackSeat =
                  (backVar.mode === 'v-drazce' || backVar.useEdgeRabbet) &&
                  (pA.role === 'zada' || pB.role === 'zada');
                if (!isGroovedBackSeat) {
                  expect(intersectionVolume3D(pA.bounds3D, pB.bounds3D)).toBeLessThan(1e-6);
                }
              }
            }
          }
        }
      }
    }
  });

  it('computes exact cut dimensions for 18.6 mm carcass with internal groove vs 12 mm rear-edge rabbet (polodrážka)', () => {
    // 1. Internal groove (3 mm HDF, 4 mm groove width, 8 mm groove depth, 16 mm inset)
    const groovedCab = makeBaseCabinet({
      widthMm: 800,
      heightMm: 720,
      depthMm: 560,
      carcassMaterialId: MAT_DTDL_18_6,
      backMaterialId: MAT_HDF_3,
      baseMode: 'boky-na-zem',
      bottomMode: 'vložené',
      topMode: 'vložená',
      back: {
        ...createDefaultBackParams(MAT_HDF_3),
        mode: 'v-drazce',
        useEdgeRabbet: false,
        grooveWidthMm: 4,
        grooveDepthMm: 8,
        backInsetMm: 16,
      },
    });

    const groovedRes = calculateCabinet(groovedCab);
    const bokL = groovedRes.panels.find((p) => p.role === 'bok-levy')!;
    const dno = groovedRes.panels.find((p) => p.role === 'dno')!;
    const puda = groovedRes.panels.find((p) => p.role === 'puda')!;
    const zada = groovedRes.panels.find((p) => p.role === 'zada')!;

    expect(bokL.lengthMm).toBe(720);
    expect(bokL.widthMm).toBe(560);
    expect(bokL.thicknessMm).toBe(18.6);

    // Inset width: 800 - 2 * 18.6 = 762.8 mm
    expect(dno.lengthMm).toBe(762.8);
    expect(dno.widthMm).toBe(560);
    expect(puda.lengthMm).toBe(762.8);
    expect(puda.widthMm).toBe(560);

    // Grooved Záda: width = 762.8 + 2 * 8 = 778.8 mm; height = (720 - 100 - 2 * 18.6) + 2 * 8 = 598.8 mm
    expect(zada.grainOrientation).toBe('libovolne');
    expect(zada.widthMm).toBe(778.8);
    expect(zada.lengthMm).toBe(598.8);
    expect(zada.thicknessMm).toBe(3);

    // Stopped groove on Bok levý (stops at plinth/bottom and inset top, not full 720 mm!)
    const sideGroove = bokL.cncOperations.find((op) => op.Typ === 'Řezání drážky')!;
    expect(sideGroove.Plocha).toBe('Horní');
    expect(sideGroove.Šířka).toBe(4);
    expect(sideGroove.Z).toBe(8);
    expect(sideGroove.Y).toBe(18); // centerline = 16 + 4 / 2 = 18 mm from rear edge
    expect(sideGroove['d / hl']).toBe(598.8); // stopped partial length < 720 mm!
    expect(sideGroove.Hrana).toBe('X+');

    // 2. Rear-edge rabbet (polodrážka: 12 mm DTDL back with 10 mm overlap for screws/nails)
    const rabbetCab = makeBaseCabinet({
      widthMm: 800,
      heightMm: 720,
      depthMm: 560,
      carcassMaterialId: MAT_DTDL_18_6,
      backMaterialId: MAT_DTDL_12,
      baseMode: 'nozky',
      bottomMode: 'naložené',
      topMode: 'naložená',
      back: {
        ...createDefaultBackParams(MAT_DTDL_12),
        mode: 'v-drazce',
        useEdgeRabbet: true,
        rabbetWidthMm: 12,
        rabbetDepthMm: 10,
      },
    });

    const rabbetRes = calculateCabinet(rabbetCab);
    expect(rabbetRes.validation.valid).toBe(true);

    const rBokL = rabbetRes.panels.find((p) => p.role === 'bok-levy')!;
    const rDno = rabbetRes.panels.find((p) => p.role === 'dno')!;
    const rZada = rabbetRes.panels.find((p) => p.role === 'zada')!;

    // Overlay Dno & Půda span full 800 mm; sides span 720 - 100 - 2 * 18.6 = 582.8 mm
    expect(rDno.lengthMm).toBe(800);
    expect(rBokL.lengthMm).toBe(582.8);
    // Rabbeted Záda: width = (800 - 2 * 18.6) + 2 * 10 = 782.8 mm; height = 582.8 + 2 * 10 = 602.8 mm
    expect(rZada.grainOrientation).toBe('libovolne');
    expect(rZada.widthMm).toBe(782.8);
    expect(rZada.lengthMm).toBe(602.8);
    expect(rZada.thicknessMm).toBe(12);

    // Through rabbet on Bok levý (since Dno & Půda are naložené) with centerline 6 mm from rear edge
    const sideRabbet = rBokL.cncOperations.find((op) => op.Typ === 'Řezání drážky')!;
    expect(sideRabbet.Šířka).toBe(12);
    expect(sideRabbet.Z).toBe(10);
    expect(sideRabbet.Y).toBe(6); // centerline 12 / 2 = 6 mm -> cuts [0, 12] flush with rear edge!
    expect(sideRabbet['d / hl']).toBe(582.8); // full through rabbet on side panel
    const rabbetBounds = getGrooveLocalBounds3D(rBokL, sideRabbet);
    expect(rabbetBounds.minY).toBe(0);
    expect(rabbetBounds.maxY).toBe(12);

    // Stopped rabbet on overlay Dno (stops 18.6 - 10 = 8.6 mm from outer left/right visible edges!)
    const bottomRabbet = rDno.cncOperations.find((op) => op.Typ === 'Řezání drážky')!;
    expect(bottomRabbet['d / hl']).toBe(782.8);
    expect(bottomRabbet.X).toBe(8.6);
  });

  it('applies auto-edging (2 mm front, switchable 0/0.45/1 rear, 0 mm mating) and per-panel grain/edge overrides', () => {
    const cab = makeBaseCabinet({
      carcassMaterialId: MAT_DTDL_18,
      defaultEdgeBanding: {
        frontMm: 2,
        backMm: 1,
        topOrLeftMm: 0.45,
        bottomOrRightMm: 0.45,
      },
      panelGrainOverrides: {
        dno: 'svisle', // rotates Dno 90° so grain runs front-to-back
      },
      panelEdgeOverrides: {
        'bok-levy': { hrana4Mm: 2 },
      },
    });

    const res = calculateCabinet(cab);
    const bokL = res.panels.find((p) => p.role === 'bok-levy')!;
    const bokR = res.panels.find((p) => p.role === 'bok-pravy')!;
    const dno = res.panels.find((p) => p.role === 'dno')!;
    const zada = res.panels.find((p) => p.role === 'zada')!;

    // Bok levý ('svisle'): Hrana 3 = front (2 mm), Hrana 1 = rear exposed (1 mm), Hrana 2 = top (0.45 mm), Hrana 4 overridden to 2 mm
    expect(bokL.edges).toEqual({
      hrana1Mm: 1,
      hrana2Mm: 0.45,
      hrana3Mm: 2,
      hrana4Mm: 2,
    });
    expect(bokL.cutLengthMm).toBe(roundMm(bokL.lengthMm - 2 - 0.45));
    expect(bokL.cutWidthMm).toBe(roundMm(bokL.widthMm - 1 - 2));

    // Bok pravý ('svisle', mirrored so Horní faces interior): Hrana 1 = front (2 mm), Hrana 3 = rear (1 mm)
    expect(bokR.edges.hrana1Mm).toBe(2);
    expect(bokR.edges.hrana3Mm).toBe(1);

    // Dno rotated 90° ('svisle'): Délka = depth (560), Šířka = width (764)
    expect(dno.isRotated90).toBe(true);
    expect(dno.lengthMm).toBe(560);
    expect(dno.widthMm).toBe(764);
    // Mating left/right edges are now Hrana 1 & Hrana 3 (0 mm); front/rear are Hrana 4 (2 mm) & Hrana 2 (1 mm)
    expect(dno.edges.hrana1Mm).toBe(0);
    expect(dno.edges.hrana3Mm).toBe(0);
    expect(dno.edges.hrana4Mm).toBe(2);
    expect(dno.edges.hrana2Mm).toBe(1);

    // Thin 3 mm HDF back receives 0 mm on all edges even when overlay
    expect(zada.edges).toEqual({
      hrana1Mm: 0,
      hrana2Mm: 0,
      hrana3Mm: 0,
      hrana4Mm: 0,
    });
  });

  it('auto-rotates libovolne panels when one axis exceeds maxY (2070 mm) but fits maxX (2800 mm)', () => {
    const materials = getDefaultMaterialsCatalog();
    const whiteMat = materials.find((m) => m.id === MAT_DTDL_16)!;
    expect(whiteMat.maxX).toBe(2800);
    expect(whiteMat.maxY).toBe(2070);

    // Wide 2400 mm cabinet with vertical grain on Záda would put 2400 mm along Šířka (> 2070 maxY),
    // so 'libovolne' automatically rotates Záda to 2400 × 2000 (<= 2800 × 2070)!
    const cab = makeBaseCabinet({
      widthMm: 2400,
      heightMm: 2100,
      depthMm: 560,
      carcassMaterialId: MAT_DTDL_16,
      backMaterialId: MAT_HDF_3,
      grainOrientation: 'libovolne',
      back: {
        ...createDefaultBackParams(MAT_HDF_3),
        mode: 'naložená',
      },
    });

    const res = calculateCabinet(cab);
    expect(res.validation.valid).toBe(true);
    const zada = res.panels.find((p) => p.role === 'zada')!;
    expect(zada.lengthMm).toBe(2400);
    expect(zada.widthMm).toBe(2000);
  });

  it('aggregates multi-cabinet projects, cut lists, hardware SKUs, m²/bm estimates, and 21% Czech VAT', () => {
    // Cabinet 1: qty 2, adjustable legs 120 mm (M0901757 + M0901150), Viditelná Excentr + separate dowels, depth 560 (> 500 -> 3 pairs/seam = 12 sets/cab)
    const cab1 = makeBaseCabinet({
      id: 'cab-legs',
      name: 'Skříňka na nožkách',
      quantity: 2,
      widthMm: 600,
      heightMm: 820,
      depthMm: 560,
      carcassMaterialId: MAT_DTDL_18,
      baseMode: 'nozky',
      hardwareProfileId: 'standard-120-slide',
      plinth: createDefaultPlinthConfig('standard-120-slide'),
      joinery: {
        ...createDefaultJoineryConfig('standard-120-slide'),
        dowelMode: 'kolik-separate',
        visibility: 'Viditelná',
      },
    });

    // Cabinet 2: qty 1, boky-na-zem with front & rear plinth rails, trnože top, Skrytá Confirmat + factory-installed dowels, depth 450 (<= 500)
    const cab2 = makeBaseCabinet({
      id: 'cab-floor',
      name: 'Skříňka boky na zem',
      quantity: 1,
      widthMm: 1200,
      heightMm: 720,
      depthMm: 450,
      carcassMaterialId: MAT_DTDL_18,
      baseMode: 'boky-na-zem',
      topMode: 'trnože',
      plinth: {
        ...createDefaultPlinthConfig('standard-100-screw'),
        heightMm: 100,
        includeFrontPlinthBoard: true,
        includeRearPlinthRail: true,
      },
      joinery: {
        ...createDefaultJoineryConfig('standard-100-screw'),
        dowelMode: 'kolik-installed',
        visibility: 'Skrytá',
      },
    });

    const project: Project = {
      id: 'proj-1',
      name: 'Kuchyňská sestava',
      createdAt: '2026-12-29T12:00:00Z',
      updatedAt: '2026-12-29T12:00:00Z',
      defaultHardwareProfileId: 'standard-100-screw',
      cabinets: [cab1, cab2],
    };

    const result = calculateProject(project);
    expect(result.validation.valid).toBe(true);

    const hwMap = new Map(result.bom.hardware.map((h) => [h.code, h.quantity]));

    // cab1 (qty 2): 4 seams × 3 pairs = 12 Excentr + 12 separate dowels per cab -> 24 × M0901956, 24 × M0900133, 24 × M1200015
    // cab2 (qty 1): kolik-installed adds 0 separate M1200015; bottom has 2 seams × 2 pairs = 4 Confirmats + 4 stretcher seams × 1 pair = 4 Confirmats + 4 plinth seams (front & rear) × 1 pair = 4 Confirmats -> 12 × M0100070
    expect(hwMap.get('M0901956')).toBe(24);
    expect(hwMap.get('M0900133')).toBe(24);
    expect(hwMap.get('M1200015')).toBe(24);
    expect(hwMap.get('M0100070')).toBe(12);

    // Legs for cab1 (width 600 <= 1000 -> 4 legs + 2 clips per cab × 2 cabs = 8 × M0901757, 4 × M0901150)
    // cab2 is boky-na-zem -> 0 legs
    expect(hwMap.get('M0901757')).toBe(8);
    expect(hwMap.get('M0901150')).toBe(4);
    expect(hwMap.has('M0901147')).toBe(false);

    // Merged cut list merges cab1's panels across quantity = 2
    const mergedSidesCab1 = result.cutList.filter((item) =>
      item.cabinetIds.includes('cab-legs') && item.name.includes('Bok'),
    );
    expect(mergedSidesCab1.reduce((acc, item) => acc + item.quantity, 0)).toBe(4);

    // BOM m², bm, and 21% VAT totals consistency
    expect(result.bom.totals.vatRate).toBe(CZECH_VAT_RATE);
    expect(result.bom.totals.totalNetAreaM2).toBeGreaterThan(3);
    expect(result.bom.totals.totalNetEdgeLengthBm).toBeGreaterThan(10);
    expect(result.bom.totals.totalEstimatedEdgeLengthBm).toBeGreaterThan(
      result.bom.totals.totalNetEdgeLengthBm,
    );
    expect(result.bom.totals.totalExclVat).toBe(
      roundMm(result.bom.totals.materialsExclVat + result.bom.totals.hardwareExclVat, 2),
    );
    expect(result.bom.totals.totalInclVat).toBe(
      roundMm(result.bom.totals.totalExclVat * (1 + CZECH_VAT_RATE), 2),
    );
  });
});

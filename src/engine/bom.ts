import type {
  CabinetConfig,
  CncOperation,
  EdgeBandingThicknessMm,
  HardwareItem,
  HardwareProfile,
  MaterialCategory,
  MaterialItem,
  MaterialUnit,
  PanelCncEdges,
  PanelGrainOrientation,
} from '../types/cabinet';
import { type CalculatedPanel, roundMm } from './cnc';
import type { JoineryHardwareCounts } from './joinery';

export const CZECH_VAT_RATE = 0.21;
export const DEFAULT_SHEET_WASTE_FACTOR = 1.15;
export const EDGE_BANDING_TRIM_ALLOWANCE_PER_RUN_MM = 40;

export interface MaterialBomLine {
  materialId: number;
  name: string;
  category: MaterialCategory;
  thicknessMm: number;
  unit: MaterialUnit;
  panelCount: number;
  /** Exact net finished area in m² (or linear meters when material.unit === 'bm') */
  netAreaM2: number;
  /** Estimated gross sheet area in m² including cutting waste factor (15%) */
  estimatedGrossAreaM2: number;
  /** Single full sheet area in m² (`maxX * maxY / 1e6`) */
  sheetAreaM2: number;
  /** Estimated whole sheet count based on gross area */
  estimatedSheetsCount: number;
  unitPriceExclVat: number;
  totalPriceExclVat: number;
  totalPriceInclVat: number;
  description: string;
}

export interface EdgeBandingBomLine {
  materialId: number;
  materialName: string;
  boardThicknessMm: number;
  edgeThicknessMm: EdgeBandingThicknessMm;
  edgedSidesCount: number;
  /** Exact finished edge length in linear meters (bm) */
  netLengthBm: number;
  /** Estimated edge tape consumption in bm including 40 mm trim allowance per edged side */
  estimatedLengthBm: number;
  description: string;
}

export interface HardwareBomLine {
  code: string;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  unitPriceExclVat: number;
  totalPriceExclVat: number;
  totalPriceInclVat: number;
  description: string;
}

export interface MergedCutListItem {
  signature: string;
  name: string;
  names: string[];
  cabinetIds: string[];
  sourcePanelIds: string[];
  materialId: number;
  materialName: string;
  lengthMm: number;
  widthMm: number;
  thicknessMm: number;
  cutLengthMm: number;
  cutWidthMm: number;
  grainOrientation: PanelGrainOrientation;
  edges: PanelCncEdges;
  /** CNC machine X dimension in mm (`Math.max(lengthMm, widthMm)`) */
  cncLengthMm: number;
  /** CNC machine Y dimension in mm (`Math.min(lengthMm, widthMm)`) */
  cncWidthMm: number;
  /** True when `lengthMm < widthMm` and CNC coordinates are rotated 90° CCW to max × min */
  cncRotated90: boolean;
  /** ABS edge thicknesses mapped to CNC machine Hrana 1..4 */
  cncEdges: PanelCncEdges;
  quantity: number;
  /** Template CNC operations for a single panel of this merged group */
  cncOperations: CncOperation[];
}

export interface BomTotals {
  vatRate: number;
  totalNetAreaM2: number;
  totalEstimatedGrossAreaM2: number;
  totalNetEdgeLengthBm: number;
  totalEstimatedEdgeLengthBm: number;
  materialsExclVat: number;
  materialsInclVat: number;
  hardwareExclVat: number;
  hardwareInclVat: number;
  totalExclVat: number;
  totalInclVat: number;
}

export interface ProjectBomSummary {
  materials: MaterialBomLine[];
  edges: EdgeBandingBomLine[];
  hardware: HardwareBomLine[];
  totals: BomTotals;
}

export interface CabinetBomContribution {
  cabinet: CabinetConfig;
  quantity: number;
  panels: CalculatedPanel[];
  profile: HardwareProfile;
  joineryCounts: JoineryHardwareCounts;
  /** Optional shelf-pin SKU quantities for a single cabinet instance (e.g. { M0100121: 8 }). */
  shelfPinCountsByCode?: Record<string, number>;
  /** Optional front hardware SKU quantities for a single cabinet instance (hinges, plates, caps, slides, handles). */
  frontHardwareCountsByCode?: Record<string, number>;
}

function roundCurrency(value: number): number {
  return roundMm(value, 2);
}

function withVat(exclVat: number): number {
  return roundCurrency(exclVat * (1 + CZECH_VAT_RATE));
}

export function computeCabinetLegAndClipCounts(cabinet: CabinetConfig): {
  legCode: string | null;
  legCount: number;
  clipCode: string | null;
  clipCount: number;
} {
  if (cabinet.baseMode !== 'nozky') {
    return { legCode: null, legCount: 0, clipCode: null, clipCount: 0 };
  }

  const autoPairs = Math.floor(Math.max(0, cabinet.widthMm - 1) / 1000) + 2;
  const defaultLegCount = autoPairs * 2;
  const legCount =
    cabinet.plinth.legCount && cabinet.plinth.legCount > 0
      ? cabinet.plinth.legCount
      : defaultLegCount;

  const clipCount = cabinet.plinth.includeFrontPlinthBoard ? Math.ceil(legCount / 2) : 0;

  return {
    legCode: cabinet.plinth.legHardwareCode,
    legCount,
    clipCode: clipCount > 0 ? cabinet.plinth.clipHardwareCode : null,
    clipCount,
  };
}

function buildCncSignature(ops: CncOperation[]): string {
  const normalized = ops
    .map(
      (op) =>
        `${op.Plocha}|${op.Typ}|${op.Ø ?? '-'}|${op.X}|${op.Y}|${op.Z ?? '-'}|${op.Šířka ?? '-'}|${op['d / hl'] ?? '-'}|${op.Hrana ?? '-'}`,
    )
    .sort();
  return normalized.join(';');
}

export function mergeCutList(contributions: CabinetBomContribution[]): MergedCutListItem[] {
  const groups = new Map<string, MergedCutListItem>();

  for (const contrib of contributions) {
    const cabQty = Math.max(1, contrib.quantity);

    for (const panel of contrib.panels) {
      const panelQty = panel.quantity * cabQty;
      const edgeSig = `${panel.edges.hrana1Mm}/${panel.edges.hrana2Mm}/${panel.edges.hrana3Mm}/${panel.edges.hrana4Mm}`;
      const cncSig = buildCncSignature(panel.cncOperations);
      const sig = `${panel.materialId}|${panel.thicknessMm}|${panel.lengthMm}x${panel.widthMm}|${panel.grainOrientation}|${edgeSig}|${cncSig}`;

      const existing = groups.get(sig);
      if (existing) {
        existing.quantity += panelQty;
        if (!existing.names.includes(panel.name)) {
          existing.names.push(panel.name);
          existing.name = existing.names.join(' / ');
        }
        if (!existing.cabinetIds.includes(panel.cabinetId)) {
          existing.cabinetIds.push(panel.cabinetId);
        }
        existing.sourcePanelIds.push(panel.id);
      } else {
        groups.set(sig, {
          signature: sig,
          name: panel.name,
          names: [panel.name],
          cabinetIds: [panel.cabinetId],
          sourcePanelIds: [panel.id],
          materialId: panel.materialId,
          materialName: panel.materialName,
          lengthMm: panel.lengthMm,
          widthMm: panel.widthMm,
          thicknessMm: panel.thicknessMm,
          cutLengthMm: panel.cutLengthMm,
          cutWidthMm: panel.cutWidthMm,
          grainOrientation: panel.grainOrientation,
          edges: { ...panel.edges },
          cncLengthMm: panel.cncLengthMm,
          cncWidthMm: panel.cncWidthMm,
          cncRotated90: panel.cncRotated90,
          cncEdges: { ...panel.cncEdges },
          quantity: panelQty,
          cncOperations: panel.cncOperations.map((op) => ({ ...op })),
        });
      }
    }
  }

  return Array.from(groups.values());
}

/**
 * Aggregates board materials (`m²`), ABS edge banding (`bm`), and hardware SKUs across one or more cabinets
 * with excl. and incl. 21% Czech VAT totals.
 */
export function buildProjectBom(
  contributions: CabinetBomContribution[],
  materialsCatalog: MaterialItem[],
  hardwareCatalog: HardwareItem[],
): ProjectBomSummary {
  const matById = new Map<number, MaterialItem>(materialsCatalog.map((m) => [m.id, m]));
  const hwByCode = new Map<string, HardwareItem>(hardwareCatalog.map((h) => [h.code, h]));

  const matAcc = new Map<
    number,
    { material: MaterialItem; panelCount: number; netAreaM2: number; netLinearBm: number }
  >();
  const edgeAcc = new Map<
    string,
    {
      materialId: number;
      materialName: string;
      boardThicknessMm: number;
      edgeThicknessMm: EdgeBandingThicknessMm;
      edgedSidesCount: number;
      netLengthMm: number;
    }
  >();
  const hwQtyByCode = new Map<string, number>();

  const addHardwareQty = (code: string | null, qty: number): void => {
    if (!code || qty <= 0) return;
    hwQtyByCode.set(code, (hwQtyByCode.get(code) ?? 0) + qty);
  };

  for (const contrib of contributions) {
    const cabQty = Math.max(1, contrib.quantity);
    const { profile, joineryCounts, cabinet } = contrib;

    // Hardware from joinery
    addHardwareQty(profile.camBoltCode, joineryCounts.camBoltCount * cabQty);
    addHardwareQty(profile.camNutCode, joineryCounts.camNutCount * cabQty);
    addHardwareQty(profile.confirmatCode, joineryCounts.confirmatCount * cabQty);
    if (cabinet.joinery.dowelMode === 'kolik-separate') {
      addHardwareQty(profile.dowelCode, joineryCounts.separateDowelCount * cabQty);
    }

    // Hardware from adjustable legs & plinth clips
    const legs = computeCabinetLegAndClipCounts(cabinet);
    addHardwareQty(legs.legCode, legs.legCount * cabQty);
    addHardwareQty(legs.clipCode, legs.clipCount * cabQty);

    // Hardware from adjustable shelf pins (M0100121 / M0100203)
    if (contrib.shelfPinCountsByCode) {
      for (const [pinCode, pinQty] of Object.entries(contrib.shelfPinCountsByCode)) {
        addHardwareQty(pinCode, pinQty * cabQty);
      }
    }

    // Hardware from doors & drawers (hinges, mounting plates, optional caps, drawer slides, handles)
    if (contrib.frontHardwareCountsByCode) {
      for (const [frontHwCode, frontHwQty] of Object.entries(contrib.frontHardwareCountsByCode)) {
        addHardwareQty(frontHwCode, frontHwQty * cabQty);
      }
    }

    // Panels & ABS edges
    for (const panel of contrib.panels) {
      const totalPanelQty = panel.quantity * cabQty;
      const mat = matById.get(panel.materialId);
      if (mat) {
        const prev = matAcc.get(mat.id) ?? {
          material: mat,
          panelCount: 0,
          netAreaM2: 0,
          netLinearBm: 0,
        };
        prev.panelCount += totalPanelQty;
        prev.netAreaM2 += ((panel.lengthMm * panel.widthMm) / 1_000_000) * totalPanelQty;
        prev.netLinearBm += (panel.lengthMm / 1_000) * totalPanelQty;
        matAcc.set(mat.id, prev);
      }

      const panelEdges: Array<{ thickness: EdgeBandingThicknessMm; spanMm: number }> = [
        { thickness: panel.edges.hrana1Mm, spanMm: panel.lengthMm },
        { thickness: panel.edges.hrana2Mm, spanMm: panel.widthMm },
        { thickness: panel.edges.hrana3Mm, spanMm: panel.lengthMm },
        { thickness: panel.edges.hrana4Mm, spanMm: panel.widthMm },
      ];

      for (const edgeRun of panelEdges) {
        if (edgeRun.thickness <= 0) continue;
        const key = `${panel.materialId}|${panel.thicknessMm}|${edgeRun.thickness}`;
        const prevEdge = edgeAcc.get(key) ?? {
          materialId: panel.materialId,
          materialName: panel.materialName,
          boardThicknessMm: panel.thicknessMm,
          edgeThicknessMm: edgeRun.thickness,
          edgedSidesCount: 0,
          netLengthMm: 0,
        };
        prevEdge.edgedSidesCount += totalPanelQty;
        prevEdge.netLengthMm += edgeRun.spanMm * totalPanelQty;
        edgeAcc.set(key, prevEdge);
      }
    }
  }

  const materials: MaterialBomLine[] = [];
  let totalNetAreaM2 = 0;
  let totalEstimatedGrossAreaM2 = 0;
  let materialsExclVat = 0;

  for (const entry of matAcc.values()) {
    const { material, panelCount } = entry;
    const netArea = roundMm(entry.netAreaM2, 4);
    const grossArea = roundMm(entry.netAreaM2 * DEFAULT_SHEET_WASTE_FACTOR, 4);
    const sheetArea = roundMm((material.maxX * material.maxY) / 1_000_000, 4);
    const estimatedSheetsCount = sheetArea > 0 ? Math.max(1, Math.ceil(grossArea / sheetArea)) : 1;

    const billableQty = material.unit === 'bm' ? roundMm(entry.netLinearBm, 4) : netArea;
    const lineExcl = roundCurrency(billableQty * material.priceExclVat);
    const lineIncl = withVat(lineExcl);

    totalNetAreaM2 += entry.netAreaM2;
    totalEstimatedGrossAreaM2 += entry.netAreaM2 * DEFAULT_SHEET_WASTE_FACTOR;
    materialsExclVat += lineExcl;

    materials.push({
      materialId: material.id,
      name: material.name,
      category: material.category,
      thicknessMm: material.thicknessMm,
      unit: material.unit,
      panelCount,
      netAreaM2: netArea,
      estimatedGrossAreaM2: grossArea,
      sheetAreaM2: sheetArea,
      estimatedSheetsCount,
      unitPriceExclVat: material.priceExclVat,
      totalPriceExclVat: lineExcl,
      totalPriceInclVat: lineIncl,
      description: `${material.name} (${panelCount} ks přířezů, čistá plocha ${netArea.toFixed(2)} m²)`,
    });
  }

  const edges: EdgeBandingBomLine[] = [];
  let totalNetEdgeLengthBm = 0;
  let totalEstimatedEdgeLengthBm = 0;

  for (const edgeEntry of edgeAcc.values()) {
    const netBm = roundMm(edgeEntry.netLengthMm / 1_000, 3);
    const estMm =
      edgeEntry.netLengthMm +
      edgeEntry.edgedSidesCount * EDGE_BANDING_TRIM_ALLOWANCE_PER_RUN_MM;
    const estBm = roundMm(estMm / 1_000, 3);
    const nominalTapeWidthMm = Math.ceil(edgeEntry.boardThicknessMm) + 4;

    totalNetEdgeLengthBm += edgeEntry.netLengthMm / 1_000;
    totalEstimatedEdgeLengthBm += estMm / 1_000;

    edges.push({
      materialId: edgeEntry.materialId,
      materialName: edgeEntry.materialName,
      boardThicknessMm: edgeEntry.boardThicknessMm,
      edgeThicknessMm: edgeEntry.edgeThicknessMm,
      edgedSidesCount: edgeEntry.edgedSidesCount,
      netLengthBm: netBm,
      estimatedLengthBm: estBm,
      description: `ABS hrana ${edgeEntry.edgeThicknessMm} × ${nominalTapeWidthMm} mm pro ${edgeEntry.materialName} (${edgeEntry.edgedSidesCount} hran, ${netBm.toFixed(2)} bm)`,
    });
  }

  const hardware: HardwareBomLine[] = [];
  let hardwareExclVat = 0;

  for (const [code, quantity] of hwQtyByCode.entries()) {
    const item = hwByCode.get(code);
    const name = item?.name ?? `Kování ${code}`;
    const category = item?.category ?? 'Spojovací kování a materiál';
    const unit = item?.unit ?? 'ks';
    const unitPrice = item?.priceExclVat ?? 0;
    const lineExcl = roundCurrency(quantity * unitPrice);
    const lineIncl = withVat(lineExcl);
    hardwareExclVat += lineExcl;

    hardware.push({
      code,
      name,
      category,
      unit,
      quantity,
      unitPriceExclVat: unitPrice,
      totalPriceExclVat: lineExcl,
      totalPriceInclVat: lineIncl,
      description: `${name} (${code}) — ${quantity} ${unit}`,
    });
  }

  const roundedMatExcl = roundCurrency(materialsExclVat);
  const roundedMatIncl = withVat(roundedMatExcl);
  const roundedHwExcl = roundCurrency(hardwareExclVat);
  const roundedHwIncl = withVat(roundedHwExcl);
  const totalExclVat = roundCurrency(roundedMatExcl + roundedHwExcl);
  const totalInclVat = withVat(totalExclVat);

  return {
    materials,
    edges,
    hardware,
    totals: {
      vatRate: CZECH_VAT_RATE,
      totalNetAreaM2: roundMm(totalNetAreaM2, 4),
      totalEstimatedGrossAreaM2: roundMm(totalEstimatedGrossAreaM2, 4),
      totalNetEdgeLengthBm: roundMm(totalNetEdgeLengthBm, 3),
      totalEstimatedEdgeLengthBm: roundMm(totalEstimatedEdgeLengthBm, 3),
      materialsExclVat: roundedMatExcl,
      materialsInclVat: roundedMatIncl,
      hardwareExclVat: roundedHwExcl,
      hardwareInclVat: roundedHwIncl,
      totalExclVat,
      totalInclVat,
    },
  };
}

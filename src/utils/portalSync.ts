import {
  getDefaultHardwareCatalog,
  getDefaultMaterialsCatalog,
  type MergedCutListItem,
  type ProjectCalculationResult,
} from '../engine';
import type {
  CncFace,
  CncOperation,
  CncOperationType,
  EdgeBandingThicknessMm,
  HardwareItem,
  MaterialItem,
  PanelCncEdges,
  PanelGrainOrientation,
  Project,
} from '../types/cabinet';
import {
  buildCncOpProgressKey,
  createEmptyOrderEntryProgress,
  type OrderEntryProgress,
} from './storage';

export const PORTAL_BASE_URL = 'https://www.truhlarske-prirezy.cz';
export const PORTAL_DEFAULT_TOLERANCE_MM = 0.1;

export type PortalCncOperationKind = 'boring' | 'boringEdge' | 'grooving';

export type PortalCncType =
  | 'Průchozí'
  | 'Neprůchozí'
  | 'Jen vrtání'
  | 'Vrtání + kolík'
  | 'Řezání drážky';

export type PortalHranaValue = '1' | '2' | '3' | '4' | 'X+' | 'Y+';

export interface PortalCncOperationPayload {
  opKey: string;
  opIndex: number;
  originalTyp: CncOperationType;
  plocha: CncFace;
  side: '1' | '2';
  operation: PortalCncOperationKind;
  portalType: PortalCncType;
  prumerMm: number | null;
  xMm: number;
  yMm: number;
  zMm: number | null;
  sirkaMm: number | null;
  delkaMm: number | null;
  hrana: PortalHranaValue | null;
  /** Exact URL-encoded form parameters for `cnc-operation-actions.php` (boring & boringEdge Jen vrtání). */
  directActionParams: Record<string, string> | null;
  /** Normalized fields for `cnc.php` UI forms (`grooving` and `Vrtání + kolík`). */
  uiFormParams: {
    smerDrazky?: 'X+' | 'Y+';
    sirkaDrazky?: number;
    hloubkaDrazky?: number;
    startX?: number;
    startY?: number;
    delkaDrazky?: number;
    typVrtani?: 'Vrtání + kolík' | 'Jen vrtání';
    prumerVrtani?: number;
    hrana?: '1' | '2' | '3' | '4';
    poziceXy?: number;
    poziceZ?: number;
    hloubkaVrtani?: number;
  } | null;
}

export interface PortalPanelPayload {
  signature: string;
  name: string;
  materialId: number;
  materialName: string;
  thicknessMm: number;
  sizeX: number;
  sizeY: number;
  /** Portal field `sirka` maps to cabinet panel `lengthMm` (Délka X). */
  sirka: number;
  /** Portal field `vyska` maps to cabinet panel `widthMm` (Šířka Y). */
  vyska: number;
  pocet: number;
  grainOrientation: PanelGrainOrientation;
  /** Portal field `letaDekoru`: `'1'` = Po délce, `'2'` = Libovolně. */
  letaDekoru: '1' | '2';
  edges: PanelCncEdges;
  cncOperations: PortalCncOperationPayload[];
}

export interface PortalHardwarePayload {
  code: string;
  name: string;
  quantity: number;
  unit: string;
  catalogFittingId: number | null;
}

export interface PortalOrderPayload {
  schemaVersion: 1;
  portalUrl: string;
  projectId: string;
  orderName: string;
  generatedAt: string;
  panels: PortalPanelPayload[];
  hardware: PortalHardwarePayload[];
  summary: {
    panelGroups: number;
    totalPieces: number;
    totalCncOps: number;
    hardwareSkus: number;
  };
}

export interface PortalHranaOption {
  id: string;
  thicknessMm: number;
  name: string;
}

export interface ResolvedPortalEdge {
  hranaId: string;
  matchedOption?: PortalHranaOption;
  warning?: string;
}

export interface PortalParsedPanel {
  idDilec: string;
  materialId: number;
  name: string;
  sirka: number;
  vyska: number;
  pocet: number;
  letaDekoru: '1' | '2';
  hranaIds: {
    spodni: string;
    prava: string;
    horni: string;
    leva: string;
  };
  edges: PanelCncEdges;
  cncCount: number;
}

export interface PortalParsedCncOp {
  plocha: CncFace;
  portalType: string;
  prumerMm: number | null;
  xMm: number | null;
  yMm: number | null;
  zMm: number | null;
  sirkaMm: number | null;
  delkaMm: number | null;
  hrana: string | null;
}

export interface PortalParsedFittingSearchItem {
  fittingId: string;
  code: string;
  name: string;
}

export interface PortalParsedHardwareItem {
  code: string;
  name: string;
  quantity: number;
}

export interface PortalActualOrderState {
  idZakazka?: string;
  orderName?: string;
  panels: PortalParsedPanel[];
  cncByPanelId: Record<string, PortalParsedCncOp[]>;
  hardware: PortalParsedHardwareItem[];
}

export type PortalDiscrepancyCategory =
  | 'panel-missing'
  | 'panel-extra'
  | 'panel-mismatch'
  | 'cnc-missing'
  | 'cnc-extra'
  | 'cnc-mismatch'
  | 'hardware-missing'
  | 'hardware-extra'
  | 'hardware-mismatch';

export interface PortalDiscrepancy {
  category: PortalDiscrepancyCategory;
  panelName?: string;
  panelSignature?: string;
  hardwareCode?: string;
  message: string;
}

export interface PortalVerificationResult {
  isExactMatch: boolean;
  idZakazka?: string;
  orderName?: string;
  toleranceMm: number;
  checkedAt: string;
  summary: {
    matchedPanels: number;
    expectedPanels: number;
    portalPanels: number;
    matchedCncOps: number;
    expectedCncOps: number;
    portalCncOps: number;
    matchedHardware: number;
    expectedHardware: number;
    portalHardware: number;
  };
  discrepancies: PortalDiscrepancy[];
  verifiedProgress: OrderEntryProgress;
}

function round1(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 10) / 10;
  return Math.abs(rounded) < 1e-9 ? 0 : rounded;
}

function formatMm1(value: number): string {
  return `${round1(value).toFixed(1)} mm`;
}

function formatDiameterMm(value: number): string {
  const rounded = round1(value);
  return `${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)} mm`;
}

function parseHranaEdgeIndex(hrana: CncOperation['Hrana']): '1' | '2' | '3' | '4' | null {
  if (!hrana) return null;
  const match = String(hrana).match(/([1-4])/);
  if (!match) return null;
  return match[1] as '1' | '2' | '3' | '4';
}

/**
 * Normalizes a groove operation into `X+` or `Y+` direction required by `truhlarske-prirezy.cz`.
 * - `X-` at `(startX, startY)` with `length` -> `X+` at `(startX - length, startY)`
 * - `Y-` at `(startX, startY)` with `length` -> `Y+` at `(startX, startY - length)`
 */
export function normalizeGrooveForPortal(params: {
  xMm: number;
  yMm: number;
  lengthMm: number;
  direction: 'X+' | 'X-' | 'Y+' | 'Y-' | string | null | undefined;
}): {
  xMm: number;
  yMm: number;
  lengthMm: number;
  direction: 'X+' | 'Y+';
} {
  const dir = String(params.direction ?? 'X+').trim().toUpperCase();
  const len = round1(Math.abs(params.lengthMm));
  if (dir === 'X-') {
    return {
      xMm: round1(params.xMm - len),
      yMm: round1(params.yMm),
      lengthMm: len,
      direction: 'X+',
    };
  }
  if (dir === 'Y-') {
    return {
      xMm: round1(params.xMm),
      yMm: round1(params.yMm - len),
      lengthMm: len,
      direction: 'Y+',
    };
  }
  return {
    xMm: round1(params.xMm),
    yMm: round1(params.yMm),
    lengthMm: len,
    direction: dir === 'Y+' ? 'Y+' : 'X+',
  };
}

/**
 * Maps a single engine `CncOperation` into the exact `truhlarske-prirezy.cz` payload contract.
 */
export function mapCncOperationToPortal(
  panelSignature: string,
  opIndex: number,
  op: CncOperation,
): PortalCncOperationPayload {
  const opKey = buildCncOpProgressKey(panelSignature, opIndex, op);
  const side: '1' | '2' = op.Plocha === 'Spodní' ? '2' : '1';

  if (op.Typ === 'Průchozí') {
    const prumerMm = round1(op.Ø ?? 5);
    const xMm = round1(op.X);
    const yMm = round1(op.Y);
    return {
      opKey,
      opIndex,
      originalTyp: op.Typ,
      plocha: op.Plocha,
      side,
      operation: 'boring',
      portalType: 'Průchozí',
      prumerMm,
      xMm,
      yMm,
      zMm: null,
      sirkaMm: null,
      delkaMm: null,
      hrana: null,
      directActionParams: {
        action: 'add',
        side,
        operation: 'boring',
        type: 'Průchozí',
        prumer: formatDiameterMm(prumerMm),
        x: formatMm1(xMm),
        y: formatMm1(yMm),
        z: '0',
        hrana: '0',
        sirka: '0',
        delka: '0',
      },
      uiFormParams: null,
    };
  }

  if (op.Typ === 'Neprůchozí') {
    const prumerMm = round1(op.Ø ?? 5);
    const xMm = round1(op.X);
    const yMm = round1(op.Y);
    const delkaMm = round1(op['d / hl'] ?? 10);
    return {
      opKey,
      opIndex,
      originalTyp: op.Typ,
      plocha: op.Plocha,
      side,
      operation: 'boring',
      portalType: 'Neprůchozí',
      prumerMm,
      xMm,
      yMm,
      zMm: null,
      sirkaMm: null,
      delkaMm,
      hrana: null,
      directActionParams: {
        action: 'add',
        side,
        operation: 'boring',
        type: 'Neprůchozí',
        prumer: formatDiameterMm(prumerMm),
        x: formatMm1(xMm),
        y: formatMm1(yMm),
        z: '0',
        hrana: '0',
        sirka: '0',
        delka: formatMm1(delkaMm),
      },
      uiFormParams: null,
    };
  }

  if (op.Typ === 'Jen vrtání') {
    const edgeIdx = parseHranaEdgeIndex(op.Hrana) ?? '1';
    const isHorizontalEdge = edgeIdx === '1' || edgeIdx === '3';
    const prumerMm = round1(op.Ø ?? 8);
    const xMm = isHorizontalEdge ? round1(op.X) : 0;
    const yMm = isHorizontalEdge ? 0 : round1(op.Y);
    const zMm = round1(op.Z ?? 9);
    const delkaMm = round1(op['d / hl'] ?? 29);
    return {
      opKey,
      opIndex,
      originalTyp: op.Typ,
      plocha: op.Plocha,
      side,
      operation: 'boringEdge',
      portalType: 'Jen vrtání',
      prumerMm,
      xMm,
      yMm,
      zMm,
      sirkaMm: null,
      delkaMm,
      hrana: edgeIdx,
      directActionParams: {
        action: 'add',
        side,
        operation: 'boringEdge',
        type: 'Jen vrtání',
        prumer: formatDiameterMm(prumerMm),
        x: isHorizontalEdge ? formatMm1(xMm) : '0',
        y: isHorizontalEdge ? '0' : formatMm1(yMm),
        z: formatMm1(zMm),
        hrana: edgeIdx,
        sirka: '0',
        delka: formatMm1(delkaMm),
      },
      uiFormParams: {
        typVrtani: 'Jen vrtání',
        prumerVrtani: prumerMm,
        hrana: edgeIdx,
        poziceXy: isHorizontalEdge ? xMm : yMm,
        poziceZ: zMm,
        hloubkaVrtani: delkaMm,
      },
    };
  }

  if (op.Typ === 'Kolík 8x35') {
    const edgeIdx = parseHranaEdgeIndex(op.Hrana) ?? '1';
    const isHorizontalEdge = edgeIdx === '1' || edgeIdx === '3';
    const prumerMm = round1(op.Ø ?? 8);
    const xMm = isHorizontalEdge ? round1(op.X) : 0;
    const yMm = isHorizontalEdge ? 0 : round1(op.Y);
    const zMm = round1(op.Z ?? 9);
    const delkaMm = op['d / hl'] !== null ? round1(op['d / hl']) : 29;
    return {
      opKey,
      opIndex,
      originalTyp: op.Typ,
      plocha: op.Plocha,
      side,
      operation: 'boringEdge',
      portalType: 'Vrtání + kolík',
      prumerMm,
      xMm,
      yMm,
      zMm,
      sirkaMm: null,
      delkaMm,
      hrana: edgeIdx,
      directActionParams: {
        action: 'add',
        side: '1',
        operation: 'boringEdge',
        type: 'Vrtání + kolík',
        prumer: '0',
        x: isHorizontalEdge ? formatMm1(xMm) : '0',
        y: isHorizontalEdge ? '0' : formatMm1(yMm),
        z: formatMm1(zMm),
        hrana: edgeIdx,
        sirka: '0',
        delka: '0',
      },
      uiFormParams: {
        typVrtani: 'Vrtání + kolík',
        prumerVrtani: prumerMm,
        hrana: edgeIdx,
        poziceXy: isHorizontalEdge ? xMm : yMm,
        poziceZ: zMm,
        hloubkaVrtani: delkaMm,
      },
    };
  }

  // 'Řezání drážky'
  const normalized = normalizeGrooveForPortal({
    xMm: op.X,
    yMm: op.Y,
    lengthMm: op['d / hl'] ?? 0,
    direction: op.Hrana,
  });
  const sirkaMm = round1(op.Šířka ?? 3);
  const zMm = round1(op.Z ?? 12);
  return {
    opKey,
    opIndex,
    originalTyp: op.Typ,
    plocha: op.Plocha,
    side,
    operation: 'grooving',
    portalType: 'Řezání drážky',
    prumerMm: null,
    xMm: normalized.xMm,
    yMm: normalized.yMm,
    zMm,
    sirkaMm,
    delkaMm: normalized.lengthMm,
    hrana: normalized.direction,
    directActionParams: {
      action: 'add',
      side,
      operation: 'grooving',
      type: normalized.direction,
      prumer: '0',
      x: formatMm1(normalized.xMm),
      y: formatMm1(normalized.yMm),
      z: formatMm1(zMm),
      hrana: '0',
      sirka: formatMm1(sirkaMm),
      delka: formatMm1(normalized.lengthMm),
    },
    uiFormParams: {
      smerDrazky: normalized.direction,
      sirkaDrazky: sirkaMm,
      hloubkaDrazky: zMm,
      startX: normalized.xMm,
      startY: normalized.yMm,
      delkaDrazky: normalized.lengthMm,
    },
  };
}

/**
 * Builds the complete, credential-free `truhlarske-prirezy.cz` upload & verification payload
 * from the active project and calculated cut list + hardware BOM.
 */
export function buildPortalOrderPayload(
  project: Project,
  calculation: ProjectCalculationResult,
  catalogs?: {
    materials?: MaterialItem[];
    hardware?: HardwareItem[];
  },
): PortalOrderPayload {
  const materials = catalogs?.materials ?? getDefaultMaterialsCatalog();
  const hardwareCatalog = catalogs?.hardware ?? getDefaultHardwareCatalog();
  const materialById = new Map<number, MaterialItem>(materials.map((m) => [m.id, m]));
  const hardwareByCode = new Map<string, HardwareItem>(
    hardwareCatalog.map((h) => [h.code.toUpperCase(), h]),
  );

  const panels: PortalPanelPayload[] = calculation.cutList.map((item: MergedCutListItem) => {
    const mat = materialById.get(item.materialId);
    const cncOperations = item.cncOperations.map((op, opIndex) =>
      mapCncOperationToPortal(item.signature, opIndex, op),
    );
    return {
      signature: item.signature,
      name: item.name,
      materialId: item.materialId,
      materialName: item.materialName,
      thicknessMm: item.thicknessMm,
      sizeX: mat?.maxX ?? 2800,
      sizeY: mat?.maxY ?? 2070,
      sirka: round1(item.lengthMm),
      vyska: round1(item.widthMm),
      pocet: item.quantity,
      grainOrientation: item.grainOrientation,
      letaDekoru: item.grainOrientation === 'libovolne' ? '2' : '1',
      edges: { ...item.edges },
      cncOperations,
    };
  });

  const hardware: PortalHardwarePayload[] = calculation.bom.hardware.map((line) => {
    const catalogItem = hardwareByCode.get(line.code.toUpperCase());
    return {
      code: line.code,
      name: line.name,
      quantity: line.quantity,
      unit: line.unit,
      catalogFittingId: catalogItem ? catalogItem.id : null,
    };
  });

  const totalPieces = panels.reduce((sum, p) => sum + p.pocet, 0);
  const totalCncOps = panels.reduce((sum, p) => sum + p.cncOperations.length, 0);

  return {
    schemaVersion: 1,
    portalUrl: PORTAL_BASE_URL,
    projectId: project.id,
    orderName: project.name.trim() || 'Zakázka skříněk',
    generatedAt: new Date().toISOString(),
    panels,
    hardware,
    summary: {
      panelGroups: panels.length,
      totalPieces,
      totalCncOps,
      hardwareSkus: hardware.length,
    },
  };
}

/**
 * Builds the exact URL-encoded payload for `POST /jquery/scripts/zakazka/dilec-add.php`.
 */
export function buildDilecAddFormParams(params: {
  panel: PortalPanelPayload;
  orderName: string;
  idZakazka: string;
  hranaSpodniId: string;
  hranaPravaId: string;
  hranaHorniId: string;
  hranaLevaId: string;
}): Record<string, string> {
  const { panel } = params;
  return {
    'material-add-search': '',
    'hlavni-material': String(panel.materialId),
    sizeX: String(panel.sizeX),
    sizeY: String(panel.sizeY),
    nazevDilce: panel.name,
    sirka: String(panel.sirka),
    vyska: String(panel.vyska),
    pocet: String(panel.pocet),
    letaDekoru: panel.letaDekoru,
    'hrana-add-search': '',
    'hrana-spodni': params.hranaSpodniId,
    'hrana-prava': params.hranaPravaId,
    'hrana-horni': params.hranaHorniId,
    'hrana-leva': params.hranaLevaId,
    nameZakazka: params.orderName,
    idZakazka: params.idZakazka,
  };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function stripHtmlTags(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAttributes(tagSource: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tagSource)) !== null) {
    const key = match[1].toLowerCase();
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlEntities(rawVal);
  }
  return attrs;
}

function hasCssClass(classAttr: string | undefined, targetClass: string): boolean {
  if (!classAttr) return false;
  return classAttr
    .split(/\s+/)
    .some((token) => token.trim() === targetClass);
}

/**
 * Extracts numeric value from portal cell strings such as `"37.0 mm"`, `"0,45"`, `"8 mm"`, or `"16 ks"`.
 * Returns `null` for empty strings, `"-"`, or `"—"`.
 */
export function parsePortalNumber(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const cleaned = raw.trim();
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === '–') {
    return null;
  }
  const match = cleaned.match(/-?\d+(?:[.,]\d+)?/);
  if (!match) return null;
  const num = Number(match[0].replace(',', '.'));
  return Number.isFinite(num) ? num : null;
}

function normalizeEdgeThicknessValue(raw: number | null): EdgeBandingThicknessMm {
  if (raw === null || raw <= 0.05) return 0;
  if (Math.abs(raw - 0.45) <= 0.1 || Math.abs(raw - 0.4) <= 0.1) return 0.45;
  if (Math.abs(raw - 1) <= 0.15) return 1;
  if (Math.abs(raw - 2) <= 0.25) return 2;
  return 0;
}

function extractEdgeThicknessFromText(text: string): EdgeBandingThicknessMm {
  const cleaned = text.trim();
  if (!cleaned || cleaned === '0' || /^bez hrany$/i.test(cleaned)) return 0;
  const absMatch = cleaned.match(/(?:ABS\s*)?(\d+(?:[.,]\d+)?)\s*(?:x|×|\/|\s*mm)/i);
  if (absMatch) {
    return normalizeEdgeThicknessValue(parsePortalNumber(absMatch[1]));
  }
  return normalizeEdgeThicknessValue(parsePortalNumber(cleaned));
}

/**
 * Parses `hrany-for-search.php` response HTML into selectable Hranipex ABS edge options.
 */
export function parsePortalHranyHtml(html: string): PortalHranaOption[] {
  const options: PortalHranaOption[] = [];
  const divRegex = /<div\b([^>]*)>/gi;
  let match: RegExpExecArray | null;
  while ((match = divRegex.exec(html)) !== null) {
    const attrs = parseAttributes(match[1]);
    if (!hasCssClass(attrs.class, 'item')) continue;
    const id = attrs['data-hrana-id']?.trim();
    if (!id) continue;
    const thck = parsePortalNumber(attrs['data-hrana-thck']);
    if (thck === null) continue;
    const name = attrs['data-hrana-name']?.trim() ?? '';
    options.push({
      id,
      thicknessMm: thck,
      name,
    });
  }
  return options;
}

/**
 * Resolves the portal Hranipex `data-hrana-id` for a requested ABS thickness (`0`, `0.4`/`0.45`, `1`, `2`).
 * Warns and falls back gracefully to `'0'` if the material has no matching edge thickness.
 */
export function resolvePortalEdgeId(
  thicknessMm: EdgeBandingThicknessMm,
  options: ReadonlyArray<PortalHranaOption>,
  boardThicknessMm?: number,
): ResolvedPortalEdge {
  if (thicknessMm === 0) {
    return { hranaId: '0' };
  }
  const target = thicknessMm === 0.4 ? 0.45 : thicknessMm;
  const candidates = options.filter((opt) => Math.abs(opt.thicknessMm - target) <= 0.1);
  if (candidates.length === 0) {
    return {
      hranaId: '0',
      warning: `Materiál nemá v katalogu portálu odpovídající ABS hranu tl. ${thicknessMm} mm — použito 0 (bez hrany).`,
    };
  }
  if (candidates.length === 1 || !boardThicknessMm) {
    return {
      hranaId: candidates[0].id,
      matchedOption: candidates[0],
    };
  }

  // Prefer tape width closest to boardThicknessMm + 4 mm (e.g. 22 mm for 18 mm board)
  const idealWidth = boardThicknessMm + 4;
  let best = candidates[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const cand of candidates) {
    const widthMatch = cand.name.match(/\d+(?:[.,]\d+)?\s*(?:x|×|\/)\s*(\d+(?:[.,]\d+)?)/i);
    if (widthMatch) {
      const tapeWidth = parsePortalNumber(widthMatch[1]);
      if (tapeWidth !== null) {
        const dist = Math.abs(tapeWidth - idealWidth);
        if (dist < bestDist) {
          bestDist = dist;
          best = cand;
        }
      }
    }
  }
  return {
    hranaId: best.id,
    matchedOption: best,
  };
}

/**
 * Extracts balanced HTML element blocks whose opening tag matches a predicate.
 */
function extractTagBlocks(
  html: string,
  tagName: string,
  predicate: (attrs: Record<string, string>) => boolean,
): Array<{ attrs: Record<string, string>; innerHtml: string; outerHtml: string }> {
  const results: Array<{ attrs: Record<string, string>; innerHtml: string; outerHtml: string }> = [];
  const tokenRegex = new RegExp(`<(\\/?)${tagName}\\b([^>]*)>`, 'gi');

  let match: RegExpExecArray | null;
  let active: {
    attrs: Record<string, string>;
    startIndex: number;
    innerStart: number;
    depth: number;
  } | null = null;

  while ((match = tokenRegex.exec(html)) !== null) {
    const isClosing = match[1] === '/';
    const rawAttrs = match[2] ?? '';
    const isSelfClosing = !isClosing && /\/\s*$/.test(rawAttrs);

    if (!active) {
      if (isClosing) continue;
      const attrs = parseAttributes(rawAttrs);
      if (!predicate(attrs)) continue;
      if (isSelfClosing) {
        results.push({
          attrs,
          innerHtml: '',
          outerHtml: match[0],
        });
      } else {
        active = {
          attrs,
          startIndex: match.index,
          innerStart: match.index + match[0].length,
          depth: 1,
        };
      }
    } else {
      if (isClosing) {
        active.depth -= 1;
        if (active.depth === 0) {
          const innerHtml = html.slice(active.innerStart, match.index);
          const outerHtml = html.slice(active.startIndex, match.index + match[0].length);
          results.push({
            attrs: active.attrs,
            innerHtml,
            outerHtml,
          });
          active = null;
        }
      } else if (!isSelfClosing) {
        active.depth += 1;
      }
    }
  }

  return results;
}

function findFirstClassText(html: string, className: string): string | null {
  const anyTagRegex = /<([a-zA-Z0-9]+)\b([^>]*)>/g;
  let match: RegExpExecArray | null;
  while ((match = anyTagRegex.exec(html)) !== null) {
    const tag = match[1];
    const attrs = parseAttributes(match[2]);
    if (!hasCssClass(attrs.class, className)) continue;

    // Extract this element's balanced inner HTML starting from match.index
    const sub = html.slice(match.index);
    const blocks = extractTagBlocks(sub, tag, (a) => a.class === attrs.class);
    if (blocks.length > 0) {
      // Check if an <input value="..."> lives inside (e.g. cart quantity input)
      const inputMatch = blocks[0].innerHtml.match(/<input\b[^>]*\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const text = stripHtmlTags(blocks[0].innerHtml);
      if (text) return text;
      if (inputMatch) return decodeHtmlEntities(inputMatch[1] ?? inputMatch[2] ?? '').trim();
      return '';
    }
  }
  return null;
}

function extractEdgeThicknessFromForm(
  formHtml: string,
  sideClass: 'spodni' | 'prava' | 'horni' | 'leva',
  hranaId: string,
  hranaThicknessById?: Record<string, number>,
): EdgeBandingThicknessMm {
  if (!hranaId || hranaId === '0') return 0;

  if (hranaThicknessById && hranaThicknessById[hranaId] !== undefined) {
    return normalizeEdgeThicknessValue(hranaThicknessById[hranaId]);
  }

  // Look for an element matching `.rowHrana-<id>` + `.spodni`/`.prava`/`.horni`/`.leva`, or `.spodni` etc.
  const anyTagRegex = /<([a-zA-Z0-9]+)\b([^>]*)>/g;
  let match: RegExpExecArray | null;
  while ((match = anyTagRegex.exec(formHtml)) !== null) {
    const tag = match[1];
    const attrs = parseAttributes(match[2]);
    if (!hasCssClass(attrs.class, sideClass)) continue;
    if (attrs['data-hrana-thck']) {
      return normalizeEdgeThicknessValue(parsePortalNumber(attrs['data-hrana-thck']));
    }
    if (attrs['data-hrana-name']) {
      const fromName = extractEdgeThicknessFromText(attrs['data-hrana-name']);
      if (fromName > 0) return fromName;
    }
    const sub = formHtml.slice(match.index);
    const blocks = extractTagBlocks(sub, tag, (a) => a.class === attrs.class);
    if (blocks.length > 0) {
      const text = stripHtmlTags(blocks[0].innerHtml);
      const fromText = extractEdgeThicknessFromText(text);
      if (fromText > 0) return fromText;
    }
  }

  return 0;
}

/**
 * Parses `POST /jquery/scripts/zakazka/dilce-list.php` HTML into structured panel entries.
 */
export function parsePortalDilceListHtml(
  html: string,
  hranaThicknessById?: Record<string, number>,
): PortalParsedPanel[] {
  const forms = extractTagBlocks(html, 'form', (attrs) =>
    Boolean(attrs.id && /^dilec-\d+/i.test(attrs.id)),
  );

  // Fallback: if forms don't have id="dilec-..." wrap all <form> elements containing input[name="idDilec"]
  const candidateForms =
    forms.length > 0
      ? forms
      : extractTagBlocks(html, 'form', () => true).filter((f) =>
          /name\s*=\s*["']idDilec["']/i.test(f.innerHtml),
        );

  const panels: PortalParsedPanel[] = [];

  for (const form of candidateForms) {
    const inputs: Record<string, string> = {};
    const inputRegex = /<input\b([^>]*)>/gi;
    let inMatch: RegExpExecArray | null;
    while ((inMatch = inputRegex.exec(form.innerHtml)) !== null) {
      const attrs = parseAttributes(inMatch[1]);
      if (attrs.name) {
        inputs[attrs.name] = attrs.value ?? '';
      }
    }

    // Parse <select name="letaDekoru">
    let letaDekoru: '1' | '2' = inputs.letaDekoru === '2' ? '2' : '1';
    const selects = extractTagBlocks(form.innerHtml, 'select', (attrs) =>
      attrs.name === 'letaDekoru',
    );
    if (selects.length > 0) {
      const optionRegex = /<option\b([^>]*)>/gi;
      let optMatch: RegExpExecArray | null;
      let firstVal: string | null = null;
      while ((optMatch = optionRegex.exec(selects[0].innerHtml)) !== null) {
        const rawOpt = optMatch[1];
        const optAttrs = parseAttributes(rawOpt);
        const val = optAttrs.value ?? '';
        if (firstVal === null) firstVal = val;
        if (/\bselected\b/i.test(rawOpt)) {
          letaDekoru = val === '2' ? '2' : '1';
          break;
        }
      }
      if (!/\bselected\b/i.test(selects[0].innerHtml) && firstVal === '2') {
        letaDekoru = '2';
      }
    }

    const idFromFormAttr = form.attrs.id?.replace(/^dilec-/i, '') ?? '';
    const idDilec = (inputs.idDilec || idFromFormAttr).trim();
    if (!idDilec) continue;

    const hranaSpodniId = (inputs['hrana-spodni'] ?? '0').trim() || '0';
    const hranaPravaId = (inputs['hrana-prava'] ?? '0').trim() || '0';
    const hranaHorniId = (inputs['hrana-horni'] ?? '0').trim() || '0';
    const hranaLevaId = (inputs['hrana-leva'] ?? '0').trim() || '0';

    const cncEditorText = findFirstClassText(form.innerHtml, 'cncEditor');
    const cncCount = parsePortalNumber(cncEditorText) ?? 0;

    panels.push({
      idDilec,
      materialId: Math.round(parsePortalNumber(inputs['hlavni-material']) ?? 0),
      name: (inputs.nazevDilce ?? '').trim(),
      sirka: round1(parsePortalNumber(inputs.sirka) ?? 0),
      vyska: round1(parsePortalNumber(inputs.vyska) ?? 0),
      pocet: Math.round(parsePortalNumber(inputs.pocet) ?? 1),
      letaDekoru,
      hranaIds: {
        spodni: hranaSpodniId,
        prava: hranaPravaId,
        horni: hranaHorniId,
        leva: hranaLevaId,
      },
      edges: {
        hrana1Mm: extractEdgeThicknessFromForm(
          form.innerHtml,
          'spodni',
          hranaSpodniId,
          hranaThicknessById,
        ),
        hrana2Mm: extractEdgeThicknessFromForm(
          form.innerHtml,
          'prava',
          hranaPravaId,
          hranaThicknessById,
        ),
        hrana3Mm: extractEdgeThicknessFromForm(
          form.innerHtml,
          'horni',
          hranaHorniId,
          hranaThicknessById,
        ),
        hrana4Mm: extractEdgeThicknessFromForm(
          form.innerHtml,
          'leva',
          hranaLevaId,
          hranaThicknessById,
        ),
      },
      cncCount,
    });
  }

  return panels;
}

function normalizeParsedFace(raw: string | null): CncFace {
  const val = (raw ?? '').trim().toLowerCase();
  if (val === '2' || val.includes('spodn')) {
    return 'Spodní';
  }
  return 'Horní';
}

function normalizeParsedCncType(raw: string | null): string {
  const val = (raw ?? '').trim();
  const lower = val.toLowerCase();
  if (lower.includes('kolík') || lower.includes('kolik')) return 'Vrtání + kolík';
  if (lower.includes('drážk') || lower.includes('drazk') || lower.includes('groov')) {
    return 'Řezání drážky';
  }
  if (lower.includes('jen vrt')) return 'Jen vrtání';
  if (lower.includes('neprůchoz') || lower.includes('nepruchoz')) return 'Neprůchozí';
  if (lower.includes('průchoz') || lower.includes('pruchoz')) return 'Průchozí';
  return val;
}

function normalizeParsedHrana(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '0' || trimmed === '-' || trimmed === '—') {
    return null;
  }
  const upper = trimmed.toUpperCase();
  if (upper === 'X+' || upper === 'X-' || upper === 'Y+' || upper === 'Y-') {
    return upper;
  }
  const edgeMatch = trimmed.match(/(?:hrana\s*|h)?([1-4])\b/i);
  if (edgeMatch) {
    return edgeMatch[1];
  }
  return trimmed;
}

/**
 * Parses `POST /jquery/scripts/zakazka/cnc-operation-list.php` HTML (`<div class="prgItem">...`).
 */
export function parsePortalCncListHtml(html: string): PortalParsedCncOp[] {
  const items = extractTagBlocks(html, 'div', (attrs) => hasCssClass(attrs.class, 'prgItem'));
  const ops: PortalParsedCncOp[] = [];

  for (const item of items) {
    const sideText = findFirstClassText(item.innerHtml, 'side');
    const typeText = findFirstClassText(item.innerHtml, 'type');
    const prumerText = findFirstClassText(item.innerHtml, 'prumer');
    const xText = findFirstClassText(item.innerHtml, 'x');
    const yText = findFirstClassText(item.innerHtml, 'y');
    const zText = findFirstClassText(item.innerHtml, 'z');
    const sirkaText = findFirstClassText(item.innerHtml, 'sirka');
    const delkaText = findFirstClassText(item.innerHtml, 'delka');
    const hranaText = findFirstClassText(item.innerHtml, 'hrana');

    if (!typeText && !sideText) continue;

    const hasGroovingClass = /\bclass\s*=\s*["'][^"']*\bgrooving\b[^"']*["']/i.test(item.innerHtml);
    const rawTypeUpper = (typeText ?? '').trim().toUpperCase();
    const typeIsGrooveDir =
      rawTypeUpper === 'X+' ||
      rawTypeUpper === 'X-' ||
      rawTypeUpper === 'Y+' ||
      rawTypeUpper === 'Y-';

    let portalType = normalizeParsedCncType(typeText);
    let hrana = normalizeParsedHrana(hranaText);
    if (hasGroovingClass || typeIsGrooveDir) {
      portalType = 'Řezání drážky';
      if (!hrana && typeIsGrooveDir) {
        hrana = rawTypeUpper;
      }
    }

    const prumerNum = parsePortalNumber(prumerText);
    const xNum = parsePortalNumber(xText);
    const yNum = parsePortalNumber(yText);
    const zNum = parsePortalNumber(zText);
    const sirkaNum = parsePortalNumber(sirkaText);
    const delkaNum = parsePortalNumber(delkaText);

    const parsedOp: PortalParsedCncOp = {
      plocha: normalizeParsedFace(sideText),
      portalType,
      prumerMm: prumerNum !== null && prumerNum > 0 ? round1(prumerNum) : null,
      xMm: xNum !== null ? round1(xNum) : null,
      yMm: yNum !== null ? round1(yNum) : null,
      zMm: zNum !== null && (zNum > 0 || portalType === 'Řezání drážky' || portalType === 'Jen vrtání' || portalType === 'Vrtání + kolík') ? round1(zNum) : null,
      sirkaMm: sirkaNum !== null && sirkaNum > 0 ? round1(sirkaNum) : null,
      delkaMm: delkaNum !== null && delkaNum > 0 ? round1(delkaNum) : null,
      hrana,
    };

    if (
      parsedOp.portalType === 'Řezání drážky' &&
      (parsedOp.hrana === 'X-' || parsedOp.hrana === 'Y-') &&
      parsedOp.xMm !== null &&
      parsedOp.yMm !== null &&
      parsedOp.delkaMm !== null
    ) {
      const norm = normalizeGrooveForPortal({
        xMm: parsedOp.xMm,
        yMm: parsedOp.yMm,
        lengthMm: parsedOp.delkaMm,
        direction: parsedOp.hrana,
      });
      parsedOp.xMm = norm.xMm;
      parsedOp.yMm = norm.yMm;
      parsedOp.hrana = norm.direction;
    }

    ops.push(parsedOp);
  }

  return ops;
}

/**
 * Parses `POST /jquery/scripts/zakazka/fittings-list.php` HTML (`.fittingItem[rel="<id>"]`).
 */
export function parsePortalFittingsListHtml(html: string): PortalParsedFittingSearchItem[] {
  const items = extractTagBlocks(html, 'div', (attrs) => hasCssClass(attrs.class, 'fittingItem'));
  const results: PortalParsedFittingSearchItem[] = [];

  for (const item of items) {
    const fittingId = (item.attrs.rel ?? item.attrs['data-fitting-id'] ?? '').trim();
    if (!fittingId) continue;
    const code = (findFirstClassText(item.innerHtml, 'code') ?? '').trim();
    const name = (findFirstClassText(item.innerHtml, 'name') ?? '').trim();
    results.push({ fittingId, code, name });
  }

  return results;
}

/**
 * Parses `POST /jquery/scripts/zakazka/fittings-cart.php` HTML (`.cartItem` rows).
 */
export function parsePortalFittingsCartHtml(html: string): PortalParsedHardwareItem[] {
  const items = extractTagBlocks(html, 'div', (attrs) => hasCssClass(attrs.class, 'cartItem'));
  const fallbackRows =
    items.length > 0
      ? items
      : extractTagBlocks(html, 'tr', (attrs) => hasCssClass(attrs.class, 'cartItem'));

  const out: PortalParsedHardwareItem[] = [];

  for (const row of fallbackRows) {
    const code = (findFirstClassText(row.innerHtml, 'code') ?? '').trim();
    if (!code) continue;
    const name = (findFirstClassText(row.innerHtml, 'name') ?? '').trim();
    const amountRaw =
      findFirstClassText(row.innerHtml, 'ammount') ??
      findFirstClassText(row.innerHtml, 'amount');
    const qty = parsePortalNumber(amountRaw);
    if (qty === null) continue;
    out.push({
      code,
      name,
      quantity: Math.round(qty),
    });
  }

  return out;
}

function approxEq(a: number | null | undefined, b: number | null | undefined, tol: number): boolean {
  if (a === null || a === undefined || b === null || b === undefined) {
    return (a ?? null) === (b ?? null);
  }
  return Math.abs(a - b) <= tol + 1e-9;
}

function edgesEqual(a: EdgeBandingThicknessMm, b: EdgeBandingThicknessMm, tol: number): boolean {
  const normA = a === 0.4 ? 0.45 : a;
  const normB = b === 0.4 ? 0.45 : b;
  if (normA === 0 && normB === 0) return true;
  if (normA === 0 || normB === 0) return false;
  return Math.abs(normA - normB) <= tol + 1e-9;
}

function formatGrainLabel(leta: '1' | '2'): string {
  return leta === '2' ? 'Libovolně (2)' : 'Po délce (1)';
}

function describeExpectedCnc(op: PortalCncOperationPayload): string {
  if (op.portalType === 'Řezání drážky') {
    return `${op.plocha} · ${op.portalType} (${op.hrana ?? 'X+'}, X=${op.xMm}, Y=${op.yMm}, hl=${op.zMm ?? 0}, š=${op.sirkaMm ?? 0}, d=${op.delkaMm ?? 0} mm)`;
  }
  if (op.operation === 'boringEdge') {
    return `${op.plocha} · ${op.portalType} (H${op.hrana ?? '?'}, Ø${op.prumerMm ?? '?'}, X=${op.xMm}, Y=${op.yMm}, Z=${op.zMm ?? 0} mm)`;
  }
  const depthPart = op.delkaMm !== null ? `, hl=${op.delkaMm}` : '';
  return `${op.plocha} · ${op.portalType} (Ø${op.prumerMm ?? '?'}, X=${op.xMm}, Y=${op.yMm}${depthPart} mm)`;
}

function describeActualCnc(op: PortalParsedCncOp): string {
  if (op.portalType === 'Řezání drážky') {
    return `${op.plocha} · ${op.portalType} (${op.hrana ?? '?'}, X=${op.xMm ?? '?'}, Y=${op.yMm ?? '?'}, hl=${op.zMm ?? '?'}, š=${op.sirkaMm ?? '?'}, d=${op.delkaMm ?? '?'} mm)`;
  }
  if (op.portalType === 'Jen vrtání' || op.portalType === 'Vrtání + kolík') {
    return `${op.plocha} · ${op.portalType} (H${op.hrana ?? '?'}, Ø${op.prumerMm ?? '?'}, X=${op.xMm ?? 0}, Y=${op.yMm ?? 0}, Z=${op.zMm ?? '?'} mm)`;
  }
  const depthPart = op.delkaMm !== null ? `, hl=${op.delkaMm}` : '';
  return `${op.plocha} · ${op.portalType} (Ø${op.prumerMm ?? '?'}, X=${op.xMm ?? '?'}, Y=${op.yMm ?? '?'}${depthPart} mm)`;
}

function getCncOpMismatchReasons(
  expected: PortalCncOperationPayload,
  actual: PortalParsedCncOp,
  tol: number,
): string[] {
  const reasons: string[] = [];
  if (expected.plocha !== actual.plocha) {
    reasons.push(`plocha ${expected.plocha} ≠ ${actual.plocha}`);
  }
  if (expected.portalType !== actual.portalType) {
    reasons.push(`typ ${expected.portalType} ≠ ${actual.portalType}`);
  }
  if (reasons.length > 0) return reasons;

  if (expected.portalType === 'Průchozí') {
    if (!approxEq(expected.prumerMm, actual.prumerMm, tol)) {
      reasons.push(`Ø ${expected.prumerMm} ≠ ${actual.prumerMm ?? '—'} mm`);
    }
    if (!approxEq(expected.xMm, actual.xMm, tol)) {
      reasons.push(`X ${expected.xMm} ≠ ${actual.xMm ?? '—'} mm`);
    }
    if (!approxEq(expected.yMm, actual.yMm, tol)) {
      reasons.push(`Y ${expected.yMm} ≠ ${actual.yMm ?? '—'} mm`);
    }
    return reasons;
  }

  if (expected.portalType === 'Neprůchozí') {
    if (!approxEq(expected.prumerMm, actual.prumerMm, tol)) {
      reasons.push(`Ø ${expected.prumerMm} ≠ ${actual.prumerMm ?? '—'} mm`);
    }
    if (!approxEq(expected.xMm, actual.xMm, tol)) {
      reasons.push(`X ${expected.xMm} ≠ ${actual.xMm ?? '—'} mm`);
    }
    if (!approxEq(expected.yMm, actual.yMm, tol)) {
      reasons.push(`Y ${expected.yMm} ≠ ${actual.yMm ?? '—'} mm`);
    }
    if (!approxEq(expected.delkaMm, actual.delkaMm, tol)) {
      reasons.push(`hloubka ${expected.delkaMm} ≠ ${actual.delkaMm ?? '—'} mm`);
    }
    return reasons;
  }

  if (expected.portalType === 'Jen vrtání' || expected.portalType === 'Vrtání + kolík') {
    if (expected.hrana !== actual.hrana) {
      reasons.push(`hrana H${expected.hrana ?? '?'} ≠ H${actual.hrana ?? '?'}`);
    }
    if (
      expected.prumerMm !== null &&
      (expected.portalType === 'Jen vrtání' || actual.prumerMm !== null) &&
      !approxEq(expected.prumerMm, actual.prumerMm, tol)
    ) {
      reasons.push(`Ø ${expected.prumerMm} ≠ ${actual.prumerMm ?? '—'} mm`);
    }
    const isHorizontalEdge = expected.hrana === '1' || expected.hrana === '3';
    if (isHorizontalEdge) {
      if (!approxEq(expected.xMm, actual.xMm ?? 0, tol)) {
        reasons.push(`X ${expected.xMm} ≠ ${actual.xMm ?? '—'} mm`);
      }
    } else if (!approxEq(expected.yMm, actual.yMm ?? 0, tol)) {
      reasons.push(`Y ${expected.yMm} ≠ ${actual.yMm ?? '—'} mm`);
    }
    if (!approxEq(expected.zMm, actual.zMm, tol)) {
      reasons.push(`Z ${expected.zMm} ≠ ${actual.zMm ?? '—'} mm`);
    }
    if (expected.portalType === 'Jen vrtání' && !approxEq(expected.delkaMm, actual.delkaMm, tol)) {
      reasons.push(`hloubka ${expected.delkaMm} ≠ ${actual.delkaMm ?? '—'} mm`);
    }
    return reasons;
  }

  // 'Řezání drážky'
  if (expected.hrana !== actual.hrana) {
    reasons.push(`směr drážky ${expected.hrana ?? '?'} ≠ ${actual.hrana ?? '?'}`);
  }
  if (!approxEq(expected.xMm, actual.xMm, tol)) {
    reasons.push(`X ${expected.xMm} ≠ ${actual.xMm ?? '—'} mm`);
  }
  if (!approxEq(expected.yMm, actual.yMm, tol)) {
    reasons.push(`Y ${expected.yMm} ≠ ${actual.yMm ?? '—'} mm`);
  }
  if (!approxEq(expected.zMm, actual.zMm, tol)) {
    reasons.push(`hloubka ${expected.zMm} ≠ ${actual.zMm ?? '—'} mm`);
  }
  if (!approxEq(expected.sirkaMm, actual.sirkaMm, tol)) {
    reasons.push(`šířka ${expected.sirkaMm} ≠ ${actual.sirkaMm ?? '—'} mm`);
  }
  if (!approxEq(expected.delkaMm, actual.delkaMm, tol)) {
    reasons.push(`délka ${expected.delkaMm} ≠ ${actual.delkaMm ?? '—'} mm`);
  }
  return reasons;
}

function getPanelFieldDiscrepancies(
  expected: PortalPanelPayload,
  actual: PortalParsedPanel,
  tol: number,
): string[] {
  const diffs: string[] = [];
  if (expected.materialId !== actual.materialId) {
    diffs.push(
      `Materiál ID: očekáváno ${expected.materialId}, na portálu ${actual.materialId}`,
    );
  }
  if (!approxEq(expected.sirka, actual.sirka, tol)) {
    diffs.push(`Délka (X / sirka): očekáváno ${expected.sirka} mm, na portálu ${actual.sirka} mm`);
  }
  if (!approxEq(expected.vyska, actual.vyska, tol)) {
    diffs.push(`Šířka (Y / vyska): očekáváno ${expected.vyska} mm, na portálu ${actual.vyska} mm`);
  }
  if (expected.pocet !== actual.pocet) {
    diffs.push(`Počet kusů: očekáváno ${expected.pocet} ks, na portálu ${actual.pocet} ks`);
  }
  if (expected.letaDekoru !== actual.letaDekoru) {
    diffs.push(
      `Orientace vláken: očekáváno ${formatGrainLabel(expected.letaDekoru)}, na portálu ${formatGrainLabel(actual.letaDekoru)}`,
    );
  }

  const edgeChecks: Array<{
    label: string;
    exp: EdgeBandingThicknessMm;
    act: EdgeBandingThicknessMm;
  }> = [
    { label: 'H1 (spodní)', exp: expected.edges.hrana1Mm, act: actual.edges.hrana1Mm },
    { label: 'H2 (pravá)', exp: expected.edges.hrana2Mm, act: actual.edges.hrana2Mm },
    { label: 'H3 (horní)', exp: expected.edges.hrana3Mm, act: actual.edges.hrana3Mm },
    { label: 'H4 (levá)', exp: expected.edges.hrana4Mm, act: actual.edges.hrana4Mm },
  ];
  for (const edge of edgeChecks) {
    if (!edgesEqual(edge.exp, edge.act, tol)) {
      diffs.push(`ABS hrana ${edge.label}: očekáváno ${edge.exp} mm, na portálu ${edge.act} mm`);
    }
  }
  return diffs;
}

function normalizeNameForMatch(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Compares the expected cabinet project payload against actual portal read-back state with ±0.1 mm tolerance,
 * returning Czech discrepancy messages and verified `OrderEntryProgress` keys.
 */
export function comparePortalOrderWithProject(
  expected: PortalOrderPayload,
  actual: PortalActualOrderState,
  options?: { toleranceMm?: number },
): PortalVerificationResult {
  const tol = options?.toleranceMm ?? PORTAL_DEFAULT_TOLERANCE_MM;
  const discrepancies: PortalDiscrepancy[] = [];
  const verifiedProgress = createEmptyOrderEntryProgress();

  const usedActualPanelIndices = new Set<number>();
  const pairedPanels: Array<{ exp: PortalPanelPayload; act: PortalParsedPanel | null }> = [];

  // Multi-pass greedy matching so identical panels pair cleanly before falling back to partial name matches
  const remainingExpectedIndices = expected.panels.map((_, i) => i);
  const matchMap = new Map<number, number>();

  const tryMatchPass = (
    predicate: (exp: PortalPanelPayload, act: PortalParsedPanel) => boolean,
  ) => {
    for (const expIdx of remainingExpectedIndices) {
      if (matchMap.has(expIdx)) continue;
      const exp = expected.panels[expIdx];
      const foundActIdx = actual.panels.findIndex(
        (act, actIdx) => !usedActualPanelIndices.has(actIdx) && predicate(exp, act),
      );
      if (foundActIdx !== -1) {
        matchMap.set(expIdx, foundActIdx);
        usedActualPanelIndices.add(foundActIdx);
      }
    }
  };

  // Pass 1: exact panel fields + same name + same CNC count
  tryMatchPass((exp, act) => {
    const actCnc = actual.cncByPanelId[act.idDilec] ?? [];
    return (
      normalizeNameForMatch(exp.name) === normalizeNameForMatch(act.name) &&
      getPanelFieldDiscrepancies(exp, act, tol).length === 0 &&
      actCnc.length === exp.cncOperations.length
    );
  });
  // Pass 2: exact panel fields + same name
  tryMatchPass(
    (exp, act) =>
      normalizeNameForMatch(exp.name) === normalizeNameForMatch(act.name) &&
      getPanelFieldDiscrepancies(exp, act, tol).length === 0,
  );
  // Pass 3: same name + same material + same dimensions
  tryMatchPass(
    (exp, act) =>
      normalizeNameForMatch(exp.name) === normalizeNameForMatch(act.name) &&
      exp.materialId === act.materialId &&
      approxEq(exp.sirka, act.sirka, tol) &&
      approxEq(exp.vyska, act.vyska, tol),
  );
  // Pass 4: same name + same material
  tryMatchPass(
    (exp, act) =>
      normalizeNameForMatch(exp.name) === normalizeNameForMatch(act.name) &&
      exp.materialId === act.materialId,
  );
  // Pass 5: same name only
  tryMatchPass(
    (exp, act) => normalizeNameForMatch(exp.name) === normalizeNameForMatch(act.name),
  );

  for (let i = 0; i < expected.panels.length; i += 1) {
    const actIdx = matchMap.get(i);
    pairedPanels.push({
      exp: expected.panels[i],
      act: actIdx !== undefined ? actual.panels[actIdx] : null,
    });
  }

  let matchedPanels = 0;
  let matchedCncOps = 0;
  let portalCncOpsTotal = 0;

  for (const actPanel of actual.panels) {
    portalCncOpsTotal += (actual.cncByPanelId[actPanel.idDilec] ?? []).length;
  }

  for (const { exp, act } of pairedPanels) {
    if (!act) {
      discrepancies.push({
        category: 'panel-missing',
        panelName: exp.name,
        panelSignature: exp.signature,
        message: `Chybějící dílec na portálu: „${exp.name}“ (${exp.sirka} × ${exp.vyska} mm, ${exp.pocet} ks).`,
      });
      continue;
    }

    const panelDiffs = getPanelFieldDiscrepancies(exp, act, tol);
    if (panelDiffs.length === 0) {
      matchedPanels += 1;
      verifiedProgress.enteredPanels[exp.signature] = true;
    } else {
      for (const detail of panelDiffs) {
        discrepancies.push({
          category: 'panel-mismatch',
          panelName: exp.name,
          panelSignature: exp.signature,
          message: `Dílec „${exp.name}“ — ${detail}.`,
        });
      }
    }

    // Compare CNC operations for this panel
    const actualOps = actual.cncByPanelId[act.idDilec] ?? [];
    const usedActualOpIndices = new Set<number>();
    const unmatchedExpectedOps: PortalCncOperationPayload[] = [];

    for (const expOp of exp.cncOperations) {
      const exactIdx = actualOps.findIndex(
        (actOp, idx) =>
          !usedActualOpIndices.has(idx) && getCncOpMismatchReasons(expOp, actOp, tol).length === 0,
      );
      if (exactIdx !== -1) {
        usedActualOpIndices.add(exactIdx);
        matchedCncOps += 1;
        verifiedProgress.enteredCncOps[expOp.opKey] = true;
      } else {
        unmatchedExpectedOps.push(expOp);
      }
    }

    // Pair remaining unmatched expected CNC ops with closest unmatched actual op of same type/face for clear diagnostics
    for (const expOp of unmatchedExpectedOps) {
      let bestIdx = -1;
      let bestReasonCount = Number.POSITIVE_INFINITY;
      let bestReasons: string[] = [];

      actualOps.forEach((actOp, idx) => {
        if (usedActualOpIndices.has(idx)) return;
        if (actOp.plocha !== expOp.plocha || actOp.portalType !== expOp.portalType) return;
        const reasons = getCncOpMismatchReasons(expOp, actOp, tol);
        if (reasons.length < bestReasonCount) {
          bestReasonCount = reasons.length;
          bestReasons = reasons;
          bestIdx = idx;
        }
      });

      if (bestIdx !== -1) {
        usedActualOpIndices.add(bestIdx);
        discrepancies.push({
          category: 'cnc-mismatch',
          panelName: exp.name,
          panelSignature: exp.signature,
          message: `Dílec „${exp.name}“ — odchylka CNC operace (${describeExpectedCnc(expOp)}): ${bestReasons.join(', ')}.`,
        });
      } else {
        discrepancies.push({
          category: 'cnc-missing',
          panelName: exp.name,
          panelSignature: exp.signature,
          message: `Dílec „${exp.name}“ — chybějící CNC operace na portálu: ${describeExpectedCnc(expOp)}.`,
        });
      }
    }

    actualOps.forEach((actOp, idx) => {
      if (usedActualOpIndices.has(idx)) return;
      discrepancies.push({
        category: 'cnc-extra',
        panelName: exp.name,
        panelSignature: exp.signature,
        message: `Dílec „${exp.name}“ — přebývající CNC operace na portálu: ${describeActualCnc(actOp)}.`,
      });
    });
  }

  actual.panels.forEach((actPanel, idx) => {
    if (usedActualPanelIndices.has(idx)) return;
    discrepancies.push({
      category: 'panel-extra',
      panelName: actPanel.name,
      message: `Přebývající dílec na portálu: „${actPanel.name}“ (${actPanel.sirka} × ${actPanel.vyska} mm, ${actPanel.pocet} ks).`,
    });
  });

  // Aggregate actual hardware quantities by uppercase SKU code
  const actualHwByCode = new Map<string, PortalParsedHardwareItem>();
  for (const item of actual.hardware) {
    const key = item.code.trim().toUpperCase();
    const existing = actualHwByCode.get(key);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      actualHwByCode.set(key, { ...item, code: item.code.trim() });
    }
  }

  const matchedHwCodes = new Set<string>();
  let matchedHardware = 0;

  for (const expHw of expected.hardware) {
    const key = expHw.code.trim().toUpperCase();
    const actHw = actualHwByCode.get(key);
    if (!actHw) {
      discrepancies.push({
        category: 'hardware-missing',
        hardwareCode: expHw.code,
        message: `Chybějící kování v košíku portálu: ${expHw.code} (${expHw.name}), očekáváno ${expHw.quantity} ${expHw.unit}.`,
      });
      continue;
    }
    matchedHwCodes.add(key);
    if (actHw.quantity === expHw.quantity) {
      matchedHardware += 1;
      verifiedProgress.enteredHardware[expHw.code] = true;
    } else {
      discrepancies.push({
        category: 'hardware-mismatch',
        hardwareCode: expHw.code,
        message: `Rozdílné množství kování ${expHw.code} (${expHw.name}): očekáváno ${expHw.quantity} ${expHw.unit}, na portálu ${actHw.quantity} ${expHw.unit}.`,
      });
    }
  }

  for (const [key, actHw] of actualHwByCode.entries()) {
    if (matchedHwCodes.has(key)) continue;
    discrepancies.push({
      category: 'hardware-extra',
      hardwareCode: actHw.code,
      message: `Přebývající kování v košíku portálu: ${actHw.code} (${actHw.name || 'bez názvu'}), ${actHw.quantity} ks.`,
    });
  }

  return {
    isExactMatch: discrepancies.length === 0,
    idZakazka: actual.idZakazka,
    orderName: actual.orderName,
    toleranceMm: tol,
    checkedAt: new Date().toISOString(),
    summary: {
      matchedPanels,
      expectedPanels: expected.panels.length,
      portalPanels: actual.panels.length,
      matchedCncOps,
      expectedCncOps: expected.summary.totalCncOps,
      portalCncOps: portalCncOpsTotal,
      matchedHardware,
      expectedHardware: expected.hardware.length,
      portalHardware: actualHwByCode.size,
    },
    discrepancies,
    verifiedProgress,
  };
}

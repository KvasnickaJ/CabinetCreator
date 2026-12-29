export type MaterialCategory =
  'DTDL' | 'DTDS' | 'HDF' | 'HPL' | 'MDF' | 'MDFL' | 'PD' | 'PT' | 'PV' | 'SPÁROVKA' | 'ZAS';

export type MaterialUnit = 'm2' | 'bm';

export type DefaultGrainDirection = 'po-delce' | 'libovolne';

export interface MaterialItem {
  id: number;
  name: string;
  category: MaterialCategory;
  thicknessMm: number;
  maxX: number;
  maxY: number;
  priceExclVat: number;
  unit: MaterialUnit;
  isFeatured: boolean;
  available: boolean;
  manufacturer: string | null;
  decorCode: string | null;
  defaultGrainDirection: DefaultGrainDirection;
  note?: string;
}

export type HardwareCategory =
  | 'Kolečka'
  | 'Nožky a kluzáky'
  | 'Ostatní'
  | 'Panty'
  | 'Plastové komponenty'
  | 'Spojovací kování a materiál'
  | 'Úchytky a madla'
  | 'Výsuvy'
  | 'Zámky';

export interface HardwareMillingSize {
  length: number;
  width: number;
  depth: number;
}

export interface HardwareSpecs {
  diameterMm?: number;
  lengthMm?: number;
  threadLengthMm?: number;
  threadHoleDiameterMm?: number;
  camOffsetMm?: [number, number];
  boardThicknessMm?: number[];
  mountingSpacingMm?: number;
  heightMm?: number;
  depthMm?: number;
  sideHeightMm?: number;
  railCount?: number;
  openingAngleDeg?: number;
  mountingPlateHeightMm?: number;
  millingSizeMm?: HardwareMillingSize;
  relatedCodes?: string[];
}

export interface HardwareItem {
  id: number;
  code: string;
  name: string;
  category: HardwareCategory;
  priceExclVat: number;
  unit: string;
  stockQty: number;
  description: string;
  specs: HardwareSpecs;
}

/** Selectable per-panel grain orientation in the cabinet configurator. */
export type PanelGrainOrientation = 'svisle' | 'vodorovne' | 'libovolne';

export type BaseMode = 'boky-na-zem' | 'nozky';

export type TopMode = 'vložená' | 'naložená' | 'trnože';

export type BackMode = 'vložená' | 'naložená' | 'v-drazce';

export type DowelMode = 'kolik-installed' | 'kolik-separate';

export type JoineryMethod = 'excentr-kolik' | 'kolik' | 'konfirmat';

export type CabinetPartRole =
  | 'bok-levy'
  | 'bok-pravy'
  | 'dno'
  | 'puda'
  | 'trnoz'
  | 'zada'
  | 'police'
  | 'dvirka'
  | 'celo-zasuvky'
  | 'sokl';

export interface BackConstructionParams {
  mode: BackMode;
  materialId: number;
  /** Width of rabbet (polodrážka) or groove (drážka) along panel edge in mm. */
  rabbetWidthMm: number;
  /** Depth of rabbet (polodrážka) into panel face in mm. */
  rabbetDepthMm: number;
  /** Groove width when mode === 'v-drazce' in mm. */
  grooveWidthMm: number;
  /** Groove depth when mode === 'v-drazce' in mm. */
  grooveDepthMm: number;
  /** Distance from cabinet rear edge to back groove/rabbet in mm. */
  backInsetMm: number;
  /** Whether side panels receive an edge rabbet (polodrážka) for inset/grooved back. */
  useEdgeRabbet: boolean;
}

export interface JoineryConfig {
  method: JoineryMethod;
  dowelMode: DowelMode;
  /** Edge boring depth in mm for glue pocket when dowels are ordered separately or installed (default 29 mm). */
  dowelEdgeDepthMm: number;
  /** Optional override for cam + dowel hardware profile ID. */
  hardwareProfileId?: string;
}

export type PanelGrainSettings = Partial<Record<CabinetPartRole, PanelGrainOrientation>>;

export type EdgeBandingThicknessMm = 0 | 0.4 | 1 | 2;

export interface EdgeBandingSpec {
  /** Přední hrana (L1 / viditelná) */
  frontMm: EdgeBandingThicknessMm;
  /** Zadní hrana (L2) */
  backMm: EdgeBandingThicknessMm;
  /** Horní / levá hrana (P1) */
  topOrLeftMm: EdgeBandingThicknessMm;
  /** Dolní / pravá hrana (P2) */
  bottomOrRightMm: EdgeBandingThicknessMm;
}

export interface PlinthConfig {
  legHardwareCode: 'M0901147' | 'M0901757' | 'M0901148';
  clipHardwareCode: 'M0901149' | 'M0901150';
  heightMm: number;
  frontRecessMm: number;
  includeFrontPlinthBoard: boolean;
}

export interface ShelfConfig {
  id: string;
  count: number;
  adjustable: boolean;
  setbackFrontMm: number;
  shelfPinCode: string;
}

export type DoorMountType = 'naložená' | 'polonaložená' | 'vložená';

export type DoorOpeningSide = 'levá' | 'pravá' | 'dvoukřídlá';

export interface DoorConfig {
  enabled: boolean;
  mountType: DoorMountType;
  openingSide: DoorOpeningSide;
  hingeCode: string;
  mountingPlateCode: string;
  handleCode: string | null;
  gapMm: number;
}

export interface DrawerConfig {
  id: string;
  frontHeightMm: number;
  slideCode: string;
  handleCode: string | null;
}

export interface HardwareProfile {
  id: string;
  name: string;
  description: string;
  camBoltCode: string;
  camNutCode: string;
  dowelCode: string;
  confirmatCode: string;
  defaultLegCode: 'M0901147' | 'M0901757' | 'M0901148';
  defaultClipCode: 'M0901149' | 'M0901150';
  defaultDowelEdgeDepthMm: number;
  camHoleDiameterMm: number;
  camHoleDepthMm: number;
  camBoltHoleDiameterMm: number;
  camBoltEdgeDistanceMm: number;
  dowelDiameterMm: number;
  dowelLengthMm: number;
  confirmatDiameterMm: number;
  confirmatLengthMm: number;
  system32PitchMm: number;
}

export interface CabinetConfig {
  id: string;
  name: string;
  quantity: number;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  carcassMaterialId: number;
  frontMaterialId: number;
  backMaterialId: number;
  baseMode: BaseMode;
  plinth: PlinthConfig;
  topMode: TopMode;
  trnozWidthMm: number;
  back: BackConstructionParams;
  joinery: JoineryConfig;
  grainOrientation: PanelGrainOrientation;
  panelGrainOverrides: PanelGrainSettings;
  defaultEdgeBanding: EdgeBandingSpec;
  shelves: ShelfConfig;
  doors: DoorConfig;
  drawers: DrawerConfig[];
  hardwareProfileId: string;
}

export interface Project {
  id: string;
  name: string;
  customerNote?: string;
  createdAt: string;
  updatedAt: string;
  defaultHardwareProfileId: string;
  cabinets: CabinetConfig[];
}

export type CncOperationType = 'Vrtání' | 'Frézování' | 'Drážka' | 'Polodrážka';

export const CNC_TABLE_HEADERS = [
  'Plocha',
  'Typ',
  'Ø',
  'X',
  'Y',
  'Z',
  'Šířka',
  'd / hl',
  'Hrana',
] as const;

export type CncTableHeader = (typeof CNC_TABLE_HEADERS)[number];

/** Exact CNC operation schema aligned with truhlarske-prirezy.cz export columns: Plocha | Typ | Ø | X | Y | Z | Šířka | d / hl | Hrana */
export interface CncOperation {
  id: string;
  partId: string;
  Plocha: string;
  Typ: CncOperationType;
  Ø: number | null;
  X: number;
  Y: number;
  Z: number | null;
  Šířka: number | null;
  'd / hl': number;
  Hrana: string | null;
  note?: string;
}

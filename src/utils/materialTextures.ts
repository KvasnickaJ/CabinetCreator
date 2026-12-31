import materialTexturesJson from '../data/materialTextures.json';
import type { MaterialItem } from '../types/cabinet';

export type FinishCategory =
  | 'high-gloss'
  | 'gloss'
  | 'satin'
  | 'matte'
  | 'wood-pore'
  | 'deep-pore'
  | 'pearl'
  | 'stone'
  | 'raw';

export type TextureGrainAxis = 'horizontal' | 'vertical' | 'none';

export type TextureSource = 'egger' | 'kronospan' | 'procedural';

export type DecorVisualKind = 'wood' | 'stone' | 'raw' | 'uni';

export interface MaterialTextureEntry {
  materialId: number;
  manufacturer: string | null;
  decorCode: string | null;
  texturePath: string | null;
  surfacePath: string | null;
  dominantColorHex: string;
  accentColorHex: string;
  finishCode: string;
  finishCategory: FinishCategory;
  finishLabelCz: string;
  sheenStrength: number;
  roughness: number;
  grainAxis: TextureGrainAxis;
  source: TextureSource;
  visualKind: DecorVisualKind;
}

export interface MaterialTexturesManifest {
  version: number;
  generatedAt: string;
  totalMaterials: number;
  materials: Record<string, MaterialTextureEntry>;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface AffineMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  matrixString: string;
}

export interface TriangleTextureProjection {
  clipPoints: [Point2D, Point2D, Point2D];
  matrix: AffineMatrix;
}

export interface QuadTextureProjection {
  quadClipPoints: [Point2D, Point2D, Point2D, Point2D];
  texWidth: number;
  texHeight: number;
  triangles: [TriangleTextureProjection, TriangleTextureProjection];
}

export interface DirectionalFaceShade {
  factor: number;
  darknessOpacity: number;
  highlightOpacity: number;
}

export interface SwatchFallbackSpec {
  baseColor: string;
  accentColor: string;
  kind: DecorVisualKind;
  structureCode: string;
  structureLabel: string;
  structurePattern: 'pores' | 'pebble' | 'gloss' | 'raw' | 'matte';
}

export const TEX_SPACE_SIZE = 256;

const FINISH_REGEX =
  /\b(ST\s?\d{1,2}|SM|PM|PG|HG|BS|PE|PW|SU|DP|PR|VL|MAT|MATT|MG|SN|HU|RT|SL|RS|LN|RO|AL|PH|SP|YS|CN|AF|WA|MX|GL|GU|TX|MT|RW|FP|AG|FD|PN)\b/i;

const MANIFEST = materialTexturesJson as MaterialTexturesManifest;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function dotVec3(a: Vec3Like, b: Vec3Like): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function subVec3(a: Vec3Like, b: Vec3Like): Vec3Like {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

/**
 * Returns the full static material-texture manifest loaded from `src/data/materialTextures.json`.
 */
export function getMaterialTexturesManifest(): MaterialTexturesManifest {
  return MANIFEST;
}

/**
 * Resolves calibrated fallback finish metadata for any material item.
 */
export function resolveFallbackFinishMetadata(material: MaterialItem): {
  finishCode: string;
  finishCategory: FinishCategory;
  finishLabelCz: string;
  sheenStrength: number;
  roughness: number;
} {
  const normalizedName = material.name.replace(/\bST\s+(\d{1,2})\b/gi, 'ST$1');
  const match = normalizedName.match(FINISH_REGEX);
  const rawCode = match ? match[1].toUpperCase().replace(/\s+/g, '') : null;
  const lower = material.name.toLowerCase();

  if (
    material.category === 'DTDS' ||
    material.category === 'PT' ||
    material.category === 'SPÁROVKA' ||
    (material.category === 'MDF' && !rawCode) ||
    lower.includes('surov')
  ) {
    return {
      finishCode: rawCode ?? 'RAW',
      finishCategory: 'raw',
      finishLabelCz: 'Surový / přírodní broušený povrch',
      sheenStrength: 0.08,
      roughness: 0.9,
    };
  }
  if (rawCode === 'HG' || rawCode === 'AG' || lower.includes('lesk')) {
    return {
      finishCode: rawCode ?? 'HG',
      finishCategory: 'high-gloss',
      finishLabelCz: `Vysoký lesk (${rawCode ?? 'HG'})`,
      sheenStrength: 0.92,
      roughness: 0.08,
    };
  }
  if (rawCode === 'PG' || rawCode === 'GL') {
    return {
      finishCode: rawCode,
      finishCategory: 'gloss',
      finishLabelCz: `PerfectSense lesk (${rawCode})`,
      sheenStrength: 0.78,
      roughness: 0.16,
    };
  }
  if (rawCode === 'PM' || rawCode === 'SU') {
    return {
      finishCode: rawCode,
      finishCategory: 'matte',
      finishLabelCz:
        rawCode === 'PM' ? 'PerfectSense sametový mat (PM)' : 'Super matný povrch (SU)',
      sheenStrength: 0.12,
      roughness: 0.84,
    };
  }
  if (rawCode === 'ST9' || rawCode === 'SM' || rawCode === 'MG' || rawCode === 'MAT' || rawCode === 'MATT') {
    return {
      finishCode: rawCode,
      finishCategory: 'matte',
      finishLabelCz:
        rawCode === 'ST9'
          ? 'Smoothtouch Matt (ST9)'
          : rawCode === 'SM'
            ? 'Hladký polomat (SM)'
            : `Matný povrch (${rawCode})`,
      sheenStrength: 0.22,
      roughness: 0.72,
    };
  }
  if (rawCode === 'PE' || rawCode === 'BS' || rawCode === 'FP' || rawCode === 'PD' || rawCode === 'DP') {
    return {
      finishCode: rawCode,
      finishCategory: 'pearl',
      finishLabelCz: `Jemná struktura (${rawCode})`,
      sheenStrength: 0.34,
      roughness: 0.56,
    };
  }
  if (
    rawCode &&
    /^(ST10|ST17|ST22|ST28|ST30|ST32|ST36|ST37|ST38|ST40|RW|YS|RT)$/.test(rawCode)
  ) {
    return {
      finishCode: rawCode,
      finishCategory: rawCode === 'RT' ? 'stone' : 'deep-pore',
      finishLabelCz: `Hluboká struktura (${rawCode})`,
      sheenStrength: 0.24,
      roughness: 0.74,
    };
  }
  if (rawCode && /^(ST12|ST15|ST16|ST19|PW|SN|PR|HU|LN|RO|CN|FD|PN)$/.test(rawCode)) {
    return {
      finishCode: rawCode,
      finishCategory: rawCode === 'CN' ? 'stone' : 'wood-pore',
      finishLabelCz: `Struktura dřeva (${rawCode})`,
      sheenStrength: 0.28,
      roughness: 0.62,
    };
  }
  if (rawCode && /^(ST2|ST7|ST75|ST76|ST78|ST87|ST89)$/.test(rawCode)) {
    const isStone = /^ST7[568]|ST8[79]$/.test(rawCode);
    return {
      finishCode: rawCode,
      finishCategory: isStone ? 'stone' : 'satin',
      finishLabelCz: isStone
        ? `Kamenná / minerální struktura (${rawCode})`
        : `Jemná perleť / satin (${rawCode})`,
      sheenStrength: isStone ? 0.26 : 0.36,
      roughness: isStone ? 0.7 : 0.52,
    };
  }
  if (lower.includes('beton') || lower.includes('kámen') || lower.includes('mramor')) {
    return {
      finishCode: rawCode ?? 'STONE',
      finishCategory: 'stone',
      finishLabelCz: 'Kamenný / minerální povrch',
      sheenStrength: 0.24,
      roughness: 0.7,
    };
  }
  if (material.defaultGrainDirection === 'po-delce') {
    return {
      finishCode: rawCode ?? 'WOOD',
      finishCategory: 'wood-pore',
      finishLabelCz: 'Standardní struktura dřeva',
      sheenStrength: 0.28,
      roughness: 0.64,
    };
  }
  return {
    finishCode: rawCode ?? 'STD',
    finishCategory: 'satin',
    finishLabelCz: 'Standardní hladký povrch',
    sheenStrength: 0.28,
    roughness: 0.6,
  };
}

/**
 * Builds a deterministic procedural fallback entry when a material is unlisted or custom.
 */
export function buildFallbackMaterialTextureEntry(material: MaterialItem): MaterialTextureEntry {
  const n = material.name.toLowerCase();
  const code = (material.decorCode ?? '').toLowerCase();
  const finish = resolveFallbackFinishMetadata(material);

  let dominantColorHex = '#dfe4ea';
  let accentColorHex = '#c4ccd6';
  let visualKind: DecorVisualKind = 'uni';

  if (n.includes('čern') || code.includes('u999') || code === '190' || code === '0190') {
    dominantColorHex = '#202630';
    accentColorHex = '#353e4d';
  } else if (n.includes('antracit') || n.includes('grafit') || code.includes('u963') || code.includes('u961')) {
    dominantColorHex = '#47505c';
    accentColorHex = '#5e6875';
  } else if (n.includes('šed') || code.includes('u708') || code.includes('u732') || code.includes('u727') || code === '112') {
    dominantColorHex = '#c6cdd4';
    accentColorHex = '#9ca6b0';
  } else if (n.includes('kašmír') || n.includes('béž') || code.includes('u702') || code.includes('u201')) {
    dominantColorHex = '#d5cdc0';
    accentColorHex = '#b8ae9e';
  } else if (n.includes('beton') || n.includes('kámen') || n.includes('mramor') || code.startsWith('f')) {
    dominantColorHex = '#989ca0';
    accentColorHex = '#6d7278';
    visualKind = 'stone';
  } else if (n.includes('ořech') || n.includes('wenge') || code.includes('h3734')) {
    dominantColorHex = '#765037';
    accentColorHex = '#573824';
    visualKind = 'wood';
  } else if (n.includes('dub') || n.includes('halifax') || n.includes('bardolino') || code.startsWith('h1')) {
    dominantColorHex = '#c29f77';
    accentColorHex = '#9c7850';
    visualKind = 'wood';
  } else if (n.includes('buk') || n.includes('javor') || n.includes('bříza') || n.includes('smrk') || n.includes('borovice')) {
    dominantColorHex = '#dbb98c';
    accentColorHex = '#b89261';
    visualKind = 'wood';
  } else if (material.category === 'DTDS' || material.category === 'PT' || n.includes('surov')) {
    dominantColorHex = '#c8af86';
    accentColorHex = '#a3875b';
    visualKind = 'raw';
  } else if (n.includes('bíl') || code.includes('w960') || code.includes('w980') || code.includes('w1000')) {
    dominantColorHex = '#f1f3f5';
    accentColorHex = '#dde2e7';
  } else if (material.defaultGrainDirection === 'po-delce') {
    dominantColorHex = '#c19c71';
    accentColorHex = '#987248';
    visualKind = 'wood';
  }

  return {
    materialId: material.id,
    manufacturer: material.manufacturer,
    decorCode: material.decorCode,
    texturePath: null,
    surfacePath: null,
    dominantColorHex,
    accentColorHex,
    finishCode: finish.finishCode,
    finishCategory: finish.finishCategory,
    finishLabelCz: finish.finishLabelCz,
    sheenStrength: finish.sheenStrength,
    roughness: finish.roughness,
    grainAxis: visualKind === 'wood' ? 'vertical' : 'none',
    source: 'procedural',
    visualKind,
  };
}

/**
 * Resolves a manifest-relative texture asset path against Vite's `BASE_URL`
 * so subfolder builds (e.g. `/demos/cabinets/`) load swatches and surfaces cleanly.
 */
export function resolveTextureAssetUrl(
  assetPath: string | null,
  baseUrl: string = import.meta.env.BASE_URL,
): string | null {
  if (!assetPath) return null;
  if (/^(https?:|data:|blob:)/i.test(assetPath)) return assetPath;
  const effectiveBase = baseUrl.trim() || '/';
  const normalizedBase = effectiveBase.endsWith('/') ? effectiveBase : `${effectiveBase}/`;
  const trimmedPath = assetPath.replace(/^\/+/, '');
  return `${normalizedBase}${trimmedPath}`;
}

/**
 * Looks up texture & finish metadata for a `MaterialItem`, falling back gracefully if absent.
 */
export function getMaterialTextureEntry(
  material: MaterialItem,
  baseUrl: string = import.meta.env.BASE_URL,
): MaterialTextureEntry {
  const found = MANIFEST.materials[String(material.id)];
  if (found) {
    const texturePath = resolveTextureAssetUrl(found.texturePath, baseUrl);
    const surfacePath = resolveTextureAssetUrl(found.surfacePath, baseUrl);
    if (texturePath === found.texturePath && surfacePath === found.surfacePath) {
      return found;
    }
    return {
      ...found,
      texturePath,
      surfacePath,
    };
  }
  return buildFallbackMaterialTextureEntry(material);
}

/**
 * Maps manifest finish metadata into procedural SVG swatch styling for `MaterialPicker`.
 */
export function getSwatchFallbackSpec(
  material: MaterialItem,
  entry: MaterialTextureEntry = getMaterialTextureEntry(material),
): SwatchFallbackSpec {
  let structurePattern: SwatchFallbackSpec['structurePattern'] = 'matte';
  if (entry.finishCategory === 'high-gloss' || entry.finishCategory === 'gloss') {
    structurePattern = 'gloss';
  } else if (entry.finishCategory === 'pearl' || entry.finishCategory === 'stone') {
    structurePattern = 'pebble';
  } else if (entry.finishCategory === 'wood-pore' || entry.finishCategory === 'deep-pore') {
    structurePattern = 'pores';
  } else if (entry.finishCategory === 'raw') {
    structurePattern = 'raw';
  }

  return {
    baseColor: entry.dominantColorHex,
    accentColor: entry.accentColorHex,
    kind: entry.visualKind,
    structureCode: entry.finishCode,
    structureLabel: entry.finishLabelCz,
    structurePattern,
  };
}

/**
 * Returns directional face shading factors matching the 3D BSP lighting convention.
 */
export function getDirectionalFaceShade(
  axis: 'x' | 'y' | 'z',
  normalSign: 1 | -1,
): DirectionalFaceShade {
  if (axis === 'y' && normalSign === 1) {
    return { factor: 1.0, darknessOpacity: 0, highlightOpacity: 0.08 };
  }
  if (axis === 'z' && normalSign === 1) {
    return { factor: 0.94, darknessOpacity: 0.05, highlightOpacity: 0.03 };
  }
  if (axis === 'x' && normalSign === 1) {
    return { factor: 0.87, darknessOpacity: 0.12, highlightOpacity: 0 };
  }
  if (axis === 'x' && normalSign === -1) {
    return { factor: 0.83, darknessOpacity: 0.16, highlightOpacity: 0 };
  }
  if (axis === 'z' && normalSign === -1) {
    return { factor: 0.78, darknessOpacity: 0.21, highlightOpacity: 0 };
  }
  return { factor: 0.72, darknessOpacity: 0.27, highlightOpacity: 0 };
}

/**
 * Computes the unique 2D SVG affine transformation `matrix(a b c d e f)` mapping
 * source texture triangle `srcTri` to projected screen triangle `dstTri`.
 * Returns `null` when either triangle is degenerate or nearly collinear.
 */
export function computeTriangleAffineMatrix(
  srcTri: readonly [Point2D, Point2D, Point2D],
  dstTri: readonly [Point2D, Point2D, Point2D],
): AffineMatrix | null {
  const [s0, s1, s2] = srcTri;
  const [d0, d1, d2] = dstTri;

  const du1 = s1.x - s0.x;
  const dv1 = s1.y - s0.y;
  const du2 = s2.x - s0.x;
  const dv2 = s2.y - s0.y;

  const det = du1 * dv2 - du2 * dv1;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-6) {
    return null;
  }

  const dx1 = d1.x - d0.x;
  const dy1 = d1.y - d0.y;
  const dx2 = d2.x - d0.x;
  const dy2 = d2.y - d0.y;

  const screenArea2 = Math.abs(dx1 * dy2 - dx2 * dy1);
  if (!Number.isFinite(screenArea2) || screenArea2 < 0.05) {
    return null;
  }

  const invDet = 1 / det;
  const a = (dx1 * dv2 - dx2 * dv1) * invDet;
  const b = (dy1 * dv2 - dy2 * dv1) * invDet;
  const c = (dx2 * du1 - dx1 * du2) * invDet;
  const d = (dy2 * du1 - dy1 * du2) * invDet;
  const e = d0.x - a * s0.x - c * s0.y;
  const f = d0.y - b * s0.x - d * s0.y;

  if (![a, b, c, d, e, f].every(Number.isFinite)) {
    return null;
  }

  return {
    a,
    b,
    c,
    d,
    e,
    f,
    matrixString: `matrix(${a.toFixed(5)} ${b.toFixed(5)} ${c.toFixed(5)} ${d.toFixed(5)} ${e.toFixed(5)} ${f.toFixed(5)})`,
  };
}

/**
 * Nudges a triangle's shared diagonal edge slightly toward the opposite quad vertex so
 * adjacent SVG `<clipPath>` triangles do not show a sub-pixel hairline crack along the diagonal.
 */
function expandTriangleAcrossDiagonal(
  diagA: Point2D,
  oppositeSelf: Point2D,
  diagB: Point2D,
  towardNeighbor: Point2D,
  px = 0.45,
): [Point2D, Point2D, Point2D] {
  const dx = diagB.x - diagA.x;
  const dy = diagB.y - diagA.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) {
    return [diagA, oppositeSelf, diagB];
  }
  let nx = -dy / len;
  let ny = dx / len;
  const mx = (diagA.x + diagB.x) / 2;
  const my = (diagA.y + diagB.y) / 2;
  if (nx * (towardNeighbor.x - mx) + ny * (towardNeighbor.y - my) < 0) {
    nx = -nx;
    ny = -ny;
  }
  return [
    { x: diagA.x + nx * px, y: diagA.y + ny * px },
    oppositeSelf,
    { x: diagB.x + nx * px, y: diagB.y + ny * px },
  ];
}

export interface Box3DLike {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function projectBoxRange(box: Box3DLike, dir: Vec3Like): { min: number; max: number } {
  const x0 = dir.x >= 0 ? box.minX * dir.x : box.maxX * dir.x;
  const x1 = dir.x >= 0 ? box.maxX * dir.x : box.minX * dir.x;
  const y0 = dir.y >= 0 ? box.minY * dir.y : box.maxY * dir.y;
  const y1 = dir.y >= 0 ? box.maxY * dir.y : box.minY * dir.y;
  const z0 = dir.z >= 0 ? box.minZ * dir.z : box.maxZ * dir.z;
  const z1 = dir.z >= 0 ? box.maxZ * dir.z : box.minZ * dir.z;
  return { min: x0 + y0 + z0, max: x1 + y1 + z1 };
}

/**
 * Computes the 2-triangle affine SVG texture projection for a broad `BspQuad` face,
 * aligning the material texture's natural grain axis with the panel's `frame3D.axisX`
 * (which automatically rotates 90° when `grainOrientation` toggles between `svisle` and `vodorovne`).
 */
export function computeQuadTextureProjection(params: {
  corners3D: readonly [Vec3Like, Vec3Like, Vec3Like, Vec3Like];
  projected2D: readonly [Point2D, Point2D, Point2D, Point2D];
  panelWorldBox?: Box3DLike;
  panelOriginWorld: Vec3Like;
  grainAxisWorld: Vec3Like;
  crossAxisWorld: Vec3Like;
  panelLengthMm: number;
  panelWidthMm: number;
  textureGrainAxis: TextureGrainAxis;
}): QuadTextureProjection | null {
  const {
    corners3D,
    projected2D,
    panelWorldBox,
    panelOriginWorld,
    grainAxisWorld,
    crossAxisWorld,
    panelLengthMm,
    panelWidthMm,
    textureGrainAxis,
  } = params;

  const safeLen = Math.max(1, panelLengthMm);
  const safeWid = Math.max(1, panelWidthMm);
  const crossRatio = Math.min(1, Math.max(0.25, safeWid / Math.max(1, safeLen * 0.6)));
  const grainSpan = TEX_SPACE_SIZE;
  const crossSpan = TEX_SPACE_SIZE * crossRatio;

  const gRange = panelWorldBox ? projectBoxRange(panelWorldBox, grainAxisWorld) : null;
  const cRange = panelWorldBox ? projectBoxRange(panelWorldBox, crossAxisWorld) : null;

  const uvs = corners3D.map((corner) => {
    let gFrac: number;
    let cFrac: number;
    if (gRange && cRange) {
      gFrac = clamp01((dotVec3(corner, grainAxisWorld) - gRange.min) / Math.max(1, gRange.max - gRange.min));
      cFrac = clamp01((dotVec3(corner, crossAxisWorld) - cRange.min) / Math.max(1, cRange.max - cRange.min));
    } else {
      const rel = subVec3(corner, panelOriginWorld);
      gFrac = clamp01(dotVec3(rel, grainAxisWorld) / safeLen);
      cFrac = clamp01(dotVec3(rel, crossAxisWorld) / safeWid);
    }
    if (textureGrainAxis === 'horizontal') {
      return {
        x: gFrac * grainSpan,
        y: cFrac * crossSpan,
      };
    }
    return {
      x: cFrac * crossSpan,
      y: gFrac * grainSpan,
    };
  }) as [Point2D, Point2D, Point2D, Point2D];

  const [s0, s1, s2, s3] = projected2D;
  const m1 = computeTriangleAffineMatrix([uvs[0], uvs[1], uvs[2]], [s0, s1, s2]);
  const m2 = computeTriangleAffineMatrix([uvs[0], uvs[2], uvs[3]], [s0, s2, s3]);
  if (!m1 || !m2) {
    return null;
  }

  return {
    quadClipPoints: [s0, s1, s2, s3],
    texWidth: TEX_SPACE_SIZE,
    texHeight: TEX_SPACE_SIZE,
    triangles: [
      {
        clipPoints: expandTriangleAcrossDiagonal(s0, s1, s2, s3),
        matrix: m1,
      },
      {
        clipPoints: [s0, s2, s3],
        matrix: m2,
      },
    ],
  };
}

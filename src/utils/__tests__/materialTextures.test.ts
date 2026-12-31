import { describe, expect, it } from 'vitest';
import materialsJson from '../../data/materials.json';
import type { MaterialItem } from '../../types/cabinet';
import {
  buildFallbackMaterialTextureEntry,
  computeQuadTextureProjection,
  computeTriangleAffineMatrix,
  getDirectionalFaceShade,
  getMaterialTextureEntry,
  getMaterialTexturesManifest,
  getSwatchFallbackSpec,
  resolveTextureAssetUrl,
  TEX_SPACE_SIZE,
} from '../materialTextures';

const CATALOG = materialsJson as MaterialItem[];

describe('materialTextures manifest & affine math', () => {
  it('covers all 528 materials in materials.json with valid metadata and >90% available decor coverage', () => {
    const manifest = getMaterialTexturesManifest();
    expect(manifest.totalMaterials).toBe(CATALOG.length);
    expect(Object.keys(manifest.materials)).toHaveLength(CATALOG.length);

    let availableCount = 0;
    let availableRealCount = 0;
    let availableEggerKronoDecorCount = 0;
    let availableEggerKronoRealCount = 0;

    for (const mat of CATALOG) {
      const entry = getMaterialTextureEntry(mat);
      expect(entry.materialId).toBe(mat.id);
      expect(entry.dominantColorHex).toMatch(/^#[0-9a-f]{6}$/i);
      expect(entry.accentColorHex).toMatch(/^#[0-9a-f]{6}$/i);
      expect(entry.sheenStrength).toBeGreaterThanOrEqual(0);
      expect(entry.sheenStrength).toBeLessThanOrEqual(1);
      expect(entry.roughness).toBeGreaterThanOrEqual(0);
      expect(entry.roughness).toBeLessThanOrEqual(1);
      expect(['egger', 'kronospan', 'procedural']).toContain(entry.source);
      expect(['horizontal', 'vertical', 'none']).toContain(entry.grainAxis);
      expect(entry.finishLabelCz.length).toBeGreaterThan(2);

      if (entry.texturePath !== null) {
        expect(entry.texturePath).toMatch(/^\/textures\/decors\/.+\.jpg$/);
      }
      if (entry.surfacePath !== null) {
        expect(entry.surfacePath).toMatch(/^\/textures\/surfaces\/.+\.jpg$/);
      }

      if (mat.available) {
        availableCount += 1;
        if (entry.texturePath !== null && entry.source !== 'procedural') {
          availableRealCount += 1;
        }
        if ((mat.manufacturer === 'Egger' || mat.manufacturer === 'Kronospan') && mat.decorCode) {
          availableEggerKronoDecorCount += 1;
          if (entry.texturePath !== null && entry.source !== 'procedural') {
            availableEggerKronoRealCount += 1;
          }
        }
      }
    }

    expect(availableEggerKronoRealCount / Math.max(1, availableEggerKronoDecorCount)).toBeGreaterThanOrEqual(0.95);
    expect(availableRealCount / Math.max(1, availableCount)).toBeGreaterThanOrEqual(0.88);
  });

  it('distinguishes high-gloss, matte, wood-pore, and raw finish categories cleanly', () => {
    const glossMat = CATALOG.find((m) => /\b(PG|HG)\b/.test(m.name));
    const matteMat = CATALOG.find((m) => /\b(SM|PM|ST9)\b/.test(m.name));
    const poreMat = CATALOG.find((m) => /\b(ST10|ST37|PW)\b/.test(m.name));
    const rawMat = CATALOG.find((m) => m.category === 'DTDS');

    expect(glossMat).toBeDefined();
    expect(matteMat).toBeDefined();
    expect(poreMat).toBeDefined();
    expect(rawMat).toBeDefined();

    if (glossMat && matteMat && poreMat && rawMat) {
      const glossEntry = getMaterialTextureEntry(glossMat);
      const matteEntry = getMaterialTextureEntry(matteMat);
      const poreEntry = getMaterialTextureEntry(poreMat);
      const rawEntry = getMaterialTextureEntry(rawMat);

      expect(['gloss', 'high-gloss']).toContain(glossEntry.finishCategory);
      expect(glossEntry.sheenStrength).toBeGreaterThan(matteEntry.sheenStrength);
      expect(['matte', 'satin']).toContain(matteEntry.finishCategory);
      expect(['wood-pore', 'deep-pore']).toContain(poreEntry.finishCategory);
      expect(rawEntry.finishCategory).toBe('raw');
      expect(rawEntry.source).toBe('procedural');
    }
  });

  it('computeTriangleAffineMatrix solves exact identity, translation, scale, and 90-degree rotation', () => {
    const src: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 0, y: 200 },
    ];

    // Translation + uniform scale (2x, +10, +25)
    const dstScaled: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
      { x: 10, y: 25 },
      { x: 210, y: 25 },
      { x: 10, y: 425 },
    ];
    const mScaled = computeTriangleAffineMatrix(src, dstScaled);
    expect(mScaled).not.toBeNull();
    if (mScaled) {
      expect(mScaled.a).toBeCloseTo(2, 5);
      expect(mScaled.b).toBeCloseTo(0, 5);
      expect(mScaled.c).toBeCloseTo(0, 5);
      expect(mScaled.d).toBeCloseTo(2, 5);
      expect(mScaled.e).toBeCloseTo(10, 5);
      expect(mScaled.f).toBeCloseTo(25, 5);
      for (let i = 0; i < 3; i += 1) {
        const mappedX = mScaled.a * src[i].x + mScaled.c * src[i].y + mScaled.e;
        const mappedY = mScaled.b * src[i].x + mScaled.d * src[i].y + mScaled.f;
        expect(mappedX).toBeCloseTo(dstScaled[i].x, 4);
        expect(mappedY).toBeCloseTo(dstScaled[i].y, 4);
      }
    }

    // 90-degree rotation: (x, y) -> (-y, x) shifted by (+200, 0)
    const dstRot: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
      { x: 200, y: 0 },
      { x: 200, y: 100 },
      { x: 0, y: 0 },
    ];
    const mRot = computeTriangleAffineMatrix(src, dstRot);
    expect(mRot).not.toBeNull();
    if (mRot) {
      expect(mRot.a).toBeCloseTo(0, 5);
      expect(mRot.b).toBeCloseTo(1, 5);
      expect(mRot.c).toBeCloseTo(-1, 5);
      expect(mRot.d).toBeCloseTo(0, 5);
      expect(mRot.e).toBeCloseTo(200, 5);
      expect(mRot.f).toBeCloseTo(0, 5);
    }

    // Degenerate collinear triangle returns null
    expect(
      computeTriangleAffineMatrix(src, [
        { x: 0, y: 0 },
        { x: 50, y: 50 },
        { x: 100, y: 100 },
      ]),
    ).toBeNull();
  });

  it('computeQuadTextureProjection rotates UV projection by 90 degrees when grain axis swaps', () => {
    const corners3D = [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 720, z: 0 },
      { x: 0, y: 720, z: 540 },
      { x: 0, y: 0, z: 540 },
    ] as const;
    const projected2D = [
      { x: 100, y: 400 },
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 400 },
    ] as const;

    const projVertical = computeQuadTextureProjection({
      corners3D,
      projected2D,
      panelOriginWorld: { x: 0, y: 0, z: 0 },
      grainAxisWorld: { x: 0, y: 1, z: 0 },
      crossAxisWorld: { x: 0, y: 0, z: 1 },
      panelLengthMm: 720,
      panelWidthMm: 540,
      textureGrainAxis: 'vertical',
    });

    const projHorizontal = computeQuadTextureProjection({
      corners3D,
      projected2D,
      panelWorldBox: { minX: 0, maxX: 18, minY: 0, maxY: 720, minZ: 0, maxZ: 540 },
      panelOriginWorld: { x: 0, y: 0, z: 0 },
      grainAxisWorld: { x: 0, y: 0, z: 1 },
      crossAxisWorld: { x: 0, y: -1, z: 0 },
      panelLengthMm: 540,
      panelWidthMm: 720,
      textureGrainAxis: 'vertical',
    });

    expect(projVertical).not.toBeNull();
    expect(projHorizontal).not.toBeNull();

    if (projVertical && projHorizontal) {
      // Vertical grain maps image Y (c/d) along screen Y, image X (a/b) along screen X
      expect(Math.abs(projVertical.triangles[0].matrix.a)).toBeGreaterThan(0.5);
      expect(Math.abs(projVertical.triangles[0].matrix.d)).toBeGreaterThan(0.5);
      expect(Math.abs(projVertical.triangles[0].matrix.b)).toBeLessThan(1e-4);

      // Horizontal grain rotates UV by 90° -> cross terms b/c dominate instead of a/d
      expect(Math.abs(projHorizontal.triangles[0].matrix.b)).toBeGreaterThan(0.5);
      expect(Math.abs(projHorizontal.triangles[0].matrix.c)).toBeGreaterThan(0.5);
      expect(Math.abs(projHorizontal.triangles[0].matrix.a)).toBeLessThan(1e-4);
      expect(projVertical.texWidth).toBe(TEX_SPACE_SIZE);
    }
  });

  it('provides calibrated procedural fallbacks for unlisted custom materials and directional shading', () => {
    const customOak: MaterialItem = {
      id: 999999,
      name: 'DTDL 18 Vlastní Dub Test ST10',
      category: 'DTDL',
      thicknessMm: 18,
      maxX: 2800,
      maxY: 2070,
      priceExclVat: 350,
      unit: 'm2',
      isFeatured: false,
      available: true,
      manufacturer: null,
      decorCode: null,
      defaultGrainDirection: 'po-delce',
    };

    const entry = getMaterialTextureEntry(customOak);
    expect(entry.source).toBe('procedural');
    expect(entry.texturePath).toBeNull();
    expect(entry.finishCategory).toBe('deep-pore');
    expect(entry.visualKind).toBe('wood');

    const fallbackSpec = getSwatchFallbackSpec(customOak, buildFallbackMaterialTextureEntry(customOak));
    expect(fallbackSpec.kind).toBe('wood');
    expect(fallbackSpec.structurePattern).toBe('pores');

    expect(getDirectionalFaceShade('y', 1).factor).toBeGreaterThan(
      getDirectionalFaceShade('y', -1).factor,
    );
    expect(getDirectionalFaceShade('z', 1).factor).toBeGreaterThan(
      getDirectionalFaceShade('x', -1).factor,
    );
  });

  it('resolves texture and surface URLs against root "/" and subfolder "/demos/cabinets/" base URLs', () => {
    expect(resolveTextureAssetUrl(null, '/demos/cabinets/')).toBeNull();
    expect(resolveTextureAssetUrl('/textures/decors/kronospan-0171.jpg', '/')).toBe(
      '/textures/decors/kronospan-0171.jpg',
    );
    expect(resolveTextureAssetUrl('/textures/decors/kronospan-0171.jpg', '/demos/cabinets/')).toBe(
      '/demos/cabinets/textures/decors/kronospan-0171.jpg',
    );
    expect(resolveTextureAssetUrl('/textures/surfaces/kronospan-mg.jpg', '/demos/cabinets')).toBe(
      '/demos/cabinets/textures/surfaces/kronospan-mg.jpg',
    );

    const manifest = getMaterialTexturesManifest();
    const texturedMat = CATALOG.find((m) => {
      const e = manifest.materials[String(m.id)];
      return Boolean(e?.texturePath && e?.surfacePath);
    });
    expect(texturedMat).toBeDefined();

    if (texturedMat) {
      const rootEntry = getMaterialTextureEntry(texturedMat, '/');
      expect(rootEntry.texturePath).toMatch(/^\/textures\/decors\/.+\.jpg$/);
      expect(rootEntry.surfacePath).toMatch(/^\/textures\/surfaces\/.+\.jpg$/);

      const defaultEntry = getMaterialTextureEntry(texturedMat);
      expect(defaultEntry.texturePath).toBe(rootEntry.texturePath);
      expect(defaultEntry.surfacePath).toBe(rootEntry.surfacePath);

      const subEntry = getMaterialTextureEntry(texturedMat, '/demos/cabinets/');
      expect(subEntry.texturePath).toBe(`/demos/cabinets${rootEntry.texturePath}`);
      expect(subEntry.surfacePath).toBe(`/demos/cabinets${rootEntry.surfacePath}`);
    }
  });
});

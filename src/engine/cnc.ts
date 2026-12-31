import type {
  CabinetPartRole,
  CncEdgeName,
  CncFace,
  CncGrooveDirection,
  CncOperation,
  MaterialItem,
  PanelCncEdges,
  PanelGrainOrientation,
} from '../types/cabinet';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Box3D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * Right-handed orthonormal 3D coordinate frame of a finished panel in cabinet world space:
 * - `origin`: world 3D position of local `(X = 0 on Horní, Y = 0 on Horní, Z = 0 on Spodní)`
 * - `axisX`: unit vector along panel `Délka` (`+X` on `Horní`, parallel to grain)
 * - `axisY`: unit vector along panel `Šířka` (`+Y` on `Horní`, perpendicular to grain)
 * - `axisZ`: unit vector `axisX × axisY` pointing from `Spodní` (`Z = 0`) to `Horní` (`Z = thicknessMm`)
 */
export interface PanelFrame3D {
  origin: Vec3;
  axisX: Vec3;
  axisY: Vec3;
  axisZ: Vec3;
}

export interface CalculatedPanel {
  id: string;
  cabinetId: string;
  role: CabinetPartRole;
  /** Czech display name for cut list and CNC export (e.g. 'Bok levý', 'Dno', 'Půda', 'Záda') */
  name: string;
  materialId: number;
  materialName: string;
  /** Finished Délka (X) in mm including ABS edges (parallel to grain) */
  lengthMm: number;
  /** Finished Šířka (Y) in mm including ABS edges (perpendicular to grain) */
  widthMm: number;
  /** Exact parsed material thickness in mm */
  thicknessMm: number;
  /** Raw saw cut length before ABS edges (when no pre-milling allowance is applied) */
  cutLengthMm: number;
  /** Raw saw cut width before ABS edges (when no pre-milling allowance is applied) */
  cutWidthMm: number;
  /** Effective grain orientation applied to this panel */
  grainOrientation: PanelGrainOrientation;
  /** Whether the panel's 2D frame was rotated 90° relative to its canonical structural axis */
  isRotated90: boolean;
  /** ABS edge thicknesses on Hrana 1..4 when viewing Horní plocha */
  edges: PanelCncEdges;
  /** Quantity within a single cabinet instance (typically 1) */
  quantity: number;
  /** Orthonormal 3D basis in cabinet world space [0..W] × [0..H] × [0..D] */
  frame3D: PanelFrame3D;
  /** CNC machine X dimension in mm (`Math.max(lengthMm, widthMm)` matching truhlarske-prirezy.cz cnc.php) */
  cncLengthMm: number;
  /** CNC machine Y dimension in mm (`Math.min(lengthMm, widthMm)` matching truhlarske-prirezy.cz cnc.php) */
  cncWidthMm: number;
  /** Whether `lengthMm < widthMm` and truhlarske-prirezy.cz rotates the panel 90° CCW in CNC machine view */
  cncRotated90: boolean;
  /** ABS edge thicknesses mapped to CNC machine Hrana 1..4 on Horní plocha */
  cncEdges: PanelCncEdges;
  /** Orthonormal 3D basis of the CNC machine frame (equals frame3D when lengthMm >= widthMm; 90° CCW around axisZ when lengthMm < widthMm) */
  cncFrame3D: PanelFrame3D;
  /** Axis-aligned 3D bounding box of this panel in cabinet world space */
  bounds3D: Box3D;
  /** CNC operations attached directly to this panel */
  cncOperations: CncOperation[];
  /** Reference maximum sheet dimensions from catalog material */
  materialMaxX: number;
  materialMaxY: number;
}

export interface WorldOperationGeometry {
  kind: 'face-hole' | 'edge-hole' | 'groove';
  entryPointWorld: Vec3;
  endPointWorld: Vec3;
  axisWorld: Vec3;
  diameterMm: number | null;
  widthMm: number | null;
  depthOrLengthMm: number;
}

export function roundMm(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function vec3(x: number, y: number, z: number): Vec3 {
  return { x: roundMm(x, 6), y: roundMm(y, 6), z: roundMm(z, 6) };
}

export function addVec(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function subVec(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scaleVec(v: Vec3, scalar: number): Vec3 {
  return { x: v.x * scalar, y: v.y * scalar, z: v.z * scalar };
}

export function dotVec(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function crossVec(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function normVec(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function distVec(a: Vec3, b: Vec3): number {
  return normVec(subVec(a, b));
}

export function normalizeVec(v: Vec3): Vec3 {
  const len = normVec(v);
  if (len === 0) {
    return { x: 0, y: 0, z: 0 };
  }
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function pointToLineDistance3D(point: Vec3, lineOrigin: Vec3, lineUnitDir: Vec3): number {
  const diff = subVec(point, lineOrigin);
  const cross = crossVec(diff, normalizeVec(lineUnitDir));
  return normVec(cross);
}

export function pointToSegmentDistance3D(point: Vec3, segStart: Vec3, segEnd: Vec3): number {
  const seg = subVec(segEnd, segStart);
  const segLenSq = dotVec(seg, seg);
  if (segLenSq === 0) {
    return distVec(point, segStart);
  }
  const t = Math.max(0, Math.min(1, dotVec(subVec(point, segStart), seg) / segLenSq));
  const closest = addVec(segStart, scaleVec(seg, t));
  return distVec(point, closest);
}

/**
 * Builds a right-handed 3D panel coordinate frame from a canonical `(axisU, axisV)` basis
 * where `axisU × axisV` points toward the cabinet interior (`Horní plocha`).
 * When `rotate90` is true, rotates `(axisX, axisY)` 90° in-plane around `axisZ` so the panel
 * occupies the exact same 3D volume while swapping `(Délka, Šířka)` and keeping `Horní` inward.
 */
export function createPanelFrame3D(params: {
  baseOrigin: Vec3;
  axisU: Vec3;
  spanU: number;
  axisV: Vec3;
  spanV: number;
  rotate90: boolean;
}): { frame: PanelFrame3D; lengthMm: number; widthMm: number } {
  const { baseOrigin, axisU, spanU, axisV, spanV, rotate90 } = params;
  const axisZ = normalizeVec(crossVec(axisU, axisV));

  if (!rotate90) {
    return {
      frame: {
        origin: vec3(baseOrigin.x, baseOrigin.y, baseOrigin.z),
        axisX: vec3(axisU.x, axisU.y, axisU.z),
        axisY: vec3(axisV.x, axisV.y, axisV.z),
        axisZ: vec3(axisZ.x, axisZ.y, axisZ.z),
      },
      lengthMm: roundMm(spanU),
      widthMm: roundMm(spanV),
    };
  }

  const shiftedOrigin = addVec(baseOrigin, scaleVec(axisU, spanU));
  const negU = scaleVec(axisU, -1);
  return {
    frame: {
      origin: vec3(shiftedOrigin.x, shiftedOrigin.y, shiftedOrigin.z),
      axisX: vec3(axisV.x, axisV.y, axisV.z),
      axisY: vec3(negU.x, negU.y, negU.z),
      axisZ: vec3(axisZ.x, axisZ.y, axisZ.z),
    },
    lengthMm: roundMm(spanV),
    widthMm: roundMm(spanU),
  };
}

export interface CncMachineFrameResult {
  cncFrame3D: PanelFrame3D;
  cncLengthMm: number;
  cncWidthMm: number;
  cncRotated90: boolean;
  cncEdges: PanelCncEdges;
}

/**
 * Derives `truhlarske-prirezy.cz`'s mandatory `max(sirka, vyska) × min(sirka, vyska)` CNC machine
 * coordinate frame from a panel's finished cut-grain frame (`frame3D`, `lengthMm`, `widthMm`, `edges`).
 *
 * Empirically verified against `truhlarske-prirezy.cz` (`cnc.php` / `cnc-generate-image.php`):
 * - When `lengthMm >= widthMm`: identity (`cncFrame3D === frame3D`, `cncEdges === edges`, `cncRotated90 === false`).
 * - When `lengthMm < widthMm`: 90° counter-clockwise (CCW) rotation in-plane around `+axisZ`
 *   (keeping `Horní` unchanged and `Spodní` `[0, 0]` top-left):
 *   - `cncOrigin = origin + widthMm * axisY`
 *   - `cncAxisX = -axisY`, `cncAxisY = +axisX`, `cncAxisZ = +axisZ`
 *   - `cncLengthMm = widthMm`, `cncWidthMm = lengthMm`
 *   - Cut H4 → CNC H1, Cut H1 → CNC H2, Cut H2 → CNC H3, Cut H3 → CNC H4.
 */
export function createCncMachineFrame(
  frame3D: PanelFrame3D,
  lengthMm: number,
  widthMm: number,
  edges: PanelCncEdges,
): CncMachineFrameResult {
  if (lengthMm >= widthMm) {
    return {
      cncFrame3D: frame3D,
      cncLengthMm: roundMm(lengthMm),
      cncWidthMm: roundMm(widthMm),
      cncRotated90: false,
      cncEdges: edges,
    };
  }

  const shiftedOrigin = addVec(frame3D.origin, scaleVec(frame3D.axisY, widthMm));
  const negY = scaleVec(frame3D.axisY, -1);
  return {
    cncFrame3D: {
      origin: vec3(shiftedOrigin.x, shiftedOrigin.y, shiftedOrigin.z),
      axisX: vec3(negY.x, negY.y, negY.z),
      axisY: vec3(frame3D.axisX.x, frame3D.axisX.y, frame3D.axisX.z),
      axisZ: vec3(frame3D.axisZ.x, frame3D.axisZ.y, frame3D.axisZ.z),
    },
    cncLengthMm: roundMm(widthMm),
    cncWidthMm: roundMm(lengthMm),
    cncRotated90: true,
    cncEdges: {
      hrana1Mm: edges.hrana4Mm,
      hrana2Mm: edges.hrana1Mm,
      hrana3Mm: edges.hrana2Mm,
      hrana4Mm: edges.hrana3Mm,
    },
  };
}

export function localToWorld(
  frame: PanelFrame3D,
  xHorni: number,
  yHorni: number,
  zFromSpodni: number,
): Vec3 {
  return {
    x: roundMm(
      frame.origin.x +
        xHorni * frame.axisX.x +
        yHorni * frame.axisY.x +
        zFromSpodni * frame.axisZ.x,
      6,
    ),
    y: roundMm(
      frame.origin.y +
        xHorni * frame.axisX.y +
        yHorni * frame.axisY.y +
        zFromSpodni * frame.axisZ.y,
      6,
    ),
    z: roundMm(
      frame.origin.z +
        xHorni * frame.axisX.z +
        yHorni * frame.axisY.z +
        zFromSpodni * frame.axisZ.z,
      6,
    ),
  };
}

export function worldToLocal(
  frame: PanelFrame3D,
  worldPoint: Vec3,
): { xHorni: number; yHorni: number; zLocal: number } {
  const delta = subVec(worldPoint, frame.origin);
  return {
    xHorni: roundMm(dotVec(delta, frame.axisX), 6),
    yHorni: roundMm(dotVec(delta, frame.axisY), 6),
    zLocal: roundMm(dotVec(delta, frame.axisZ), 6),
  };
}

export function computePanelWorldBox3D(
  frame: PanelFrame3D,
  lengthMm: number,
  widthMm: number,
  thicknessMm: number,
): Box3D {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (const dx of [0, lengthMm]) {
    for (const dy of [0, widthMm]) {
      for (const dz of [0, thicknessMm]) {
        const corner = localToWorld(frame, dx, dy, dz);
        minX = Math.min(minX, corner.x);
        maxX = Math.max(maxX, corner.x);
        minY = Math.min(minY, corner.y);
        maxY = Math.max(maxY, corner.y);
        minZ = Math.min(minZ, corner.z);
        maxZ = Math.max(maxZ, corner.z);
      }
    }
  }

  return {
    minX: roundMm(minX),
    maxX: roundMm(maxX),
    minY: roundMm(minY),
    maxY: roundMm(maxY),
    minZ: roundMm(minZ),
    maxZ: roundMm(maxZ),
  };
}

/**
 * Converts `Horní plocha` `[0, 0]` bottom-left coordinates to `Spodní plocha` `[0, 0]` top-left coordinates:
 * `x_spodni = x_horni`, `y_spodni = widthMm - y_horni`.
 */
export function horniToSpodni(
  xHorni: number,
  yHorni: number,
  widthMm: number,
): { X: number; Y: number } {
  return {
    X: roundMm(xHorni),
    Y: roundMm(widthMm - yHorni),
  };
}

/**
 * Converts `Spodní plocha` `[0, 0]` top-left coordinates back to `Horní plocha` `[0, 0]` bottom-left coordinates.
 */
export function spodniToHorni(
  xSpodni: number,
  ySpodni: number,
  widthMm: number,
): { X: number; Y: number } {
  return {
    X: roundMm(xSpodni),
    Y: roundMm(widthMm - ySpodni),
  };
}

export function horniCoordsToFace(
  face: CncFace,
  xHorni: number,
  yHorni: number,
  widthMm: number,
): { X: number; Y: number } {
  if (face === 'Horní') {
    return { X: roundMm(xHorni), Y: roundMm(yHorni) };
  }
  return horniToSpodni(xHorni, yHorni, widthMm);
}

export function faceCoordsToHorni(
  face: CncFace,
  X: number,
  Y: number,
  widthMm: number,
): { xHorni: number; yHorni: number } {
  if (face === 'Horní') {
    return { xHorni: roundMm(X), yHorni: roundMm(Y) };
  }
  const conv = spodniToHorni(X, Y, widthMm);
  return { xHorni: conv.X, yHorni: conv.Y };
}

/**
 * Returns the outward-pointing 3D world unit normal for `Hrana 1..4` when viewing `Horní plocha`:
 * - `Hrana 1`: bottom edge (`Y = 0`), outward normal `-axisY`
 * - `Hrana 2`: right edge (`X = Délka`), outward normal `+axisX`
 * - `Hrana 3`: top edge (`Y = Šířka`), outward normal `+axisY`
 * - `Hrana 4`: left edge (`X = 0`), outward normal `-axisX`
 */
export function getEdgeOutwardNormalWorld(frame: PanelFrame3D, edge: CncEdgeName): Vec3 {
  switch (edge) {
    case 'Hrana 1':
      return scaleVec(frame.axisY, -1);
    case 'Hrana 2':
      return frame.axisX;
    case 'Hrana 3':
      return frame.axisY;
    case 'Hrana 4':
      return scaleVec(frame.axisX, -1);
  }
}

export function getEdgeInwardAxisWorld(frame: PanelFrame3D, edge: CncEdgeName): Vec3 {
  return scaleVec(getEdgeOutwardNormalWorld(frame, edge), -1);
}

export function resolveEdgeFromInwardDir(frame: PanelFrame3D, inwardDirWorld: Vec3): CncEdgeName {
  const unit = normalizeVec(inwardDirWorld);
  const candidates: readonly CncEdgeName[] = ['Hrana 1', 'Hrana 2', 'Hrana 3', 'Hrana 4'];
  let bestEdge: CncEdgeName = 'Hrana 1';
  let bestDot = Number.NEGATIVE_INFINITY;

  for (const edge of candidates) {
    const d = dotVec(unit, getEdgeInwardAxisWorld(frame, edge));
    if (d > bestDot) {
      bestDot = d;
      bestEdge = edge;
    }
  }
  return bestEdge;
}

export function shouldRotateForLibovolne(
  spanU: number,
  spanV: number,
  material: Pick<MaterialItem, 'maxX' | 'maxY'>,
): boolean {
  const fitsDefault = spanU <= material.maxX && spanV <= material.maxY;
  if (fitsDefault) {
    return false;
  }
  const fitsRotated = spanV <= material.maxX && spanU <= material.maxY;
  return fitsRotated;
}

export function projectWorldFaceHole(params: {
  id: string;
  partId: string;
  frame: PanelFrame3D;
  widthMm: number;
  thicknessMm: number;
  worldEntryPoint: Vec3;
  face?: CncFace;
  through: boolean;
  diameterMm: number;
  depthMm?: number;
  note?: string;
  jointPairId?: string;
}): CncOperation {
  const {
    id,
    partId,
    frame,
    widthMm,
    thicknessMm,
    worldEntryPoint,
    face,
    through,
    diameterMm,
    depthMm,
    note,
    jointPairId,
  } = params;
  const local = worldToLocal(frame, worldEntryPoint);
  const resolvedFace: CncFace =
    face ?? (Math.abs(local.zLocal - thicknessMm) <= Math.abs(local.zLocal) ? 'Horní' : 'Spodní');
  const coords = horniCoordsToFace(resolvedFace, local.xHorni, local.yHorni, widthMm);

  return {
    id,
    partId,
    Plocha: resolvedFace,
    Typ: through ? 'Průchozí' : 'Neprůchozí',
    Ø: roundMm(diameterMm),
    X: coords.X,
    Y: coords.Y,
    Z: null,
    Šířka: null,
    'd / hl': through ? null : roundMm(depthMm ?? 0),
    Hrana: null,
    note,
    jointPairId,
  };
}

export function projectWorldEdgeHole(params: {
  id: string;
  partId: string;
  frame: PanelFrame3D;
  worldEntryPoint: Vec3;
  inwardDirWorld: Vec3;
  mode: 'Jen vrtání' | 'Kolík 8x35';
  diameterMm: number;
  depthMm: number | null;
  note?: string;
  jointPairId?: string;
}): CncOperation {
  const {
    id,
    partId,
    frame,
    worldEntryPoint,
    inwardDirWorld,
    mode,
    diameterMm,
    depthMm,
    note,
    jointPairId,
  } = params;
  const local = worldToLocal(frame, worldEntryPoint);
  const edge = resolveEdgeFromInwardDir(frame, inwardDirWorld);

  return {
    id,
    partId,
    Plocha: 'Horní',
    Typ: mode,
    Ø: roundMm(diameterMm),
    X: roundMm(local.xHorni),
    Y: roundMm(local.yHorni),
    Z: roundMm(local.zLocal),
    Šířka: null,
    'd / hl': mode === 'Kolík 8x35' ? null : depthMm === null ? null : roundMm(depthMm),
    Hrana: edge,
    note,
    jointPairId,
  };
}

export function createGrooveOperation(params: {
  id: string;
  partId: string;
  face: CncFace;
  X: number;
  Y: number;
  grooveDepthMm: number;
  grooveWidthMm: number;
  lengthMm: number;
  direction: CncGrooveDirection;
  note?: string;
}): CncOperation {
  return {
    id: params.id,
    partId: params.partId,
    Plocha: params.face,
    Typ: 'Řezání drážky',
    Ø: null,
    X: roundMm(params.X),
    Y: roundMm(params.Y),
    Z: roundMm(params.grooveDepthMm),
    Šířka: roundMm(params.grooveWidthMm),
    'd / hl': roundMm(params.lengthMm),
    Hrana: params.direction,
    note: params.note,
  };
}

export function projectWorldGroove(params: {
  id: string;
  partId: string;
  frame: PanelFrame3D;
  widthMm: number;
  thicknessMm: number;
  worldStartCenter: Vec3;
  worldEndCenter: Vec3;
  grooveWidthMm: number;
  grooveDepthMm: number;
  face?: CncFace;
  preferredSign?: '+' | '-';
  note?: string;
}): CncOperation {
  const {
    id,
    partId,
    frame,
    widthMm,
    thicknessMm,
    worldStartCenter,
    worldEndCenter,
    grooveWidthMm,
    grooveDepthMm,
    face,
    preferredSign = '+',
    note,
  } = params;

  const p1 = worldToLocal(frame, worldStartCenter);
  const p2 = worldToLocal(frame, worldEndCenter);
  const resolvedFace: CncFace =
    face ?? (Math.abs(p1.zLocal - thicknessMm) <= Math.abs(p1.zLocal) ? 'Horní' : 'Spodní');

  const c1 = horniCoordsToFace(resolvedFace, p1.xHorni, p1.yHorni, widthMm);
  const c2 = horniCoordsToFace(resolvedFace, p2.xHorni, p2.yHorni, widthMm);

  const dx = Math.abs(c2.X - c1.X);
  const dy = Math.abs(c2.Y - c1.Y);

  if (dx >= dy) {
    const len = roundMm(dx);
    const startX = preferredSign === '-' ? Math.max(c1.X, c2.X) : Math.min(c1.X, c2.X);
    const dir: CncGrooveDirection = preferredSign === '-' ? 'X-' : 'X+';
    return createGrooveOperation({
      id,
      partId,
      face: resolvedFace,
      X: startX,
      Y: c1.Y,
      grooveDepthMm,
      grooveWidthMm,
      lengthMm: len,
      direction: dir,
      note,
    });
  }

  const len = roundMm(dy);
  const startY = preferredSign === '-' ? Math.max(c1.Y, c2.Y) : Math.min(c1.Y, c2.Y);
  const dir: CncGrooveDirection = preferredSign === '-' ? 'Y-' : 'Y+';
  return createGrooveOperation({
    id,
    partId,
    face: resolvedFace,
    X: c1.X,
    Y: startY,
    grooveDepthMm,
    grooveWidthMm,
    lengthMm: len,
    direction: dir,
    note,
  });
}

/**
 * Computes the local 3D bounding box `[minX, maxX] × [minY, maxY] × [minZ, maxZ]` of a
 * `Řezání drážky` operation in panel-local `Horní` coordinates (`X ∈ [0..lengthMm]`, `Y ∈ [0..widthMm]`, `Z ∈ [0..thicknessMm]`).
 */
export function getGrooveLocalBounds3D(
  panel: Pick<CalculatedPanel, 'lengthMm' | 'widthMm' | 'thicknessMm'> &
    Partial<Pick<CalculatedPanel, 'cncLengthMm' | 'cncWidthMm'>>,
  op: CncOperation,
): Box3D {
  const activeWidthMm = panel.cncWidthMm ?? panel.widthMm;
  const halfWidth = (op.Šířka ?? 0) / 2;
  const grooveDepth = op.Z ?? 0;
  const grooveLen = op['d / hl'] ?? 0;
  const dir = (op.Hrana as CncGrooveDirection | null) ?? 'X+';

  let xFaceMin = op.X;
  let xFaceMax = op.X;
  let yFaceMin = op.Y;
  let yFaceMax = op.Y;

  switch (dir) {
    case 'X+':
      xFaceMin = op.X;
      xFaceMax = op.X + grooveLen;
      yFaceMin = op.Y - halfWidth;
      yFaceMax = op.Y + halfWidth;
      break;
    case 'X-':
      xFaceMin = op.X - grooveLen;
      xFaceMax = op.X;
      yFaceMin = op.Y - halfWidth;
      yFaceMax = op.Y + halfWidth;
      break;
    case 'Y+':
      xFaceMin = op.X - halfWidth;
      xFaceMax = op.X + halfWidth;
      yFaceMin = op.Y;
      yFaceMax = op.Y + grooveLen;
      break;
    case 'Y-':
      xFaceMin = op.X - halfWidth;
      xFaceMax = op.X + halfWidth;
      yFaceMin = op.Y - grooveLen;
      yFaceMax = op.Y;
      break;
  }

  const yHorniMin = op.Plocha === 'Horní' ? yFaceMin : activeWidthMm - yFaceMax;
  const yHorniMax = op.Plocha === 'Horní' ? yFaceMax : activeWidthMm - yFaceMin;
  const zMin = op.Plocha === 'Horní' ? panel.thicknessMm - grooveDepth : 0;
  const zMax = op.Plocha === 'Horní' ? panel.thicknessMm : grooveDepth;

  return {
    minX: roundMm(xFaceMin),
    maxX: roundMm(xFaceMax),
    minY: roundMm(yHorniMin),
    maxY: roundMm(yHorniMax),
    minZ: roundMm(zMin),
    maxZ: roundMm(zMax),
  };
}

/**
 * Reconstructs the 3D world geometry of any CNC operation on a calculated panel
 * using the panel's authoritative CNC machine coordinate frame (`cncFrame3D`, `cncWidthMm`).
 */
export function operationToWorld3D(
  panel: Pick<CalculatedPanel, 'frame3D' | 'lengthMm' | 'widthMm' | 'thicknessMm'> &
    Partial<Pick<CalculatedPanel, 'cncFrame3D' | 'cncLengthMm' | 'cncWidthMm'>>,
  op: CncOperation,
): WorldOperationGeometry {
  const activeFrame = panel.cncFrame3D ?? panel.frame3D;
  const activeWidthMm = panel.cncWidthMm ?? panel.widthMm;
  const { thicknessMm } = panel;
  const { xHorni, yHorni } = faceCoordsToHorni(op.Plocha, op.X, op.Y, activeWidthMm);

  if (op.Typ === 'Průchozí' || op.Typ === 'Neprůchozí') {
    const zEntry = op.Plocha === 'Horní' ? thicknessMm : 0;
    const axisWorld = op.Plocha === 'Horní' ? scaleVec(activeFrame.axisZ, -1) : activeFrame.axisZ;
    const depthMm = op.Typ === 'Průchozí' ? thicknessMm : (op['d / hl'] ?? 0);
    const entryPointWorld = localToWorld(activeFrame, xHorni, yHorni, zEntry);
    const endPointWorld = addVec(entryPointWorld, scaleVec(axisWorld, depthMm));
    return {
      kind: 'face-hole',
      entryPointWorld,
      endPointWorld,
      axisWorld,
      diameterMm: op.Ø,
      widthMm: null,
      depthOrLengthMm: roundMm(depthMm),
    };
  }

  if (op.Typ === 'Jen vrtání' || op.Typ === 'Kolík 8x35') {
    const edge = (op.Hrana as CncEdgeName | null) ?? 'Hrana 1';
    const zLocal = op.Z ?? thicknessMm / 2;
    const axisWorld = getEdgeInwardAxisWorld(activeFrame, edge);
    const depthMm = op.Typ === 'Kolík 8x35' ? 20 : (op['d / hl'] ?? 0);
    const entryPointWorld = localToWorld(activeFrame, xHorni, yHorni, zLocal);
    const endPointWorld = addVec(entryPointWorld, scaleVec(axisWorld, depthMm));
    return {
      kind: 'edge-hole',
      entryPointWorld,
      endPointWorld,
      axisWorld,
      diameterMm: op.Ø,
      widthMm: null,
      depthOrLengthMm: roundMm(depthMm),
    };
  }

  // Řezání drážky
  const zFace = op.Plocha === 'Horní' ? thicknessMm : 0;
  const dir = (op.Hrana as CncGrooveDirection | null) ?? 'X+';
  const grooveLen = op['d / hl'] ?? 0;

  let endFaceX = op.X;
  let endFaceY = op.Y;
  if (dir === 'X+') endFaceX += grooveLen;
  else if (dir === 'X-') endFaceX -= grooveLen;
  else if (dir === 'Y+') endFaceY += grooveLen;
  else if (dir === 'Y-') endFaceY -= grooveLen;

  const endHorni = faceCoordsToHorni(op.Plocha, endFaceX, endFaceY, activeWidthMm);
  const entryPointWorld = localToWorld(activeFrame, xHorni, yHorni, zFace);
  const endPointWorld = localToWorld(activeFrame, endHorni.xHorni, endHorni.yHorni, zFace);
  const axisWorld = normalizeVec(subVec(endPointWorld, entryPointWorld));

  return {
    kind: 'groove',
    entryPointWorld,
    endPointWorld,
    axisWorld,
    diameterMm: null,
    widthMm: op.Šířka,
    depthOrLengthMm: roundMm(grooveLen),
  };
}

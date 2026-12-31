import type {
  CabinetConfig,
  CabinetPartRole,
  CncEdgeName,
  CncFace,
  CncOperation,
  PanelCncEdges,
} from '../types/cabinet';
import {
  type Box3D,
  type CalculatedPanel,
  faceCoordsToHorni,
  getGrooveLocalBounds3D,
  roundMm,
} from './cnc';

export type ValidationSeverity = 'error' | 'warning';

export type ValidationIssueCode =
  | 'PANEL_INVALID_DIMENSIONS'
  | 'PANEL_EXCEEDS_MAX_DIMENSIONS'
  | 'NARROW_ABS_PANEL'
  | 'HOLE_OUT_OF_BOUNDS'
  | 'GROOVE_OUT_OF_BOUNDS'
  | 'BLIND_HOLE_TOO_DEEP'
  | 'GROOVE_TOO_DEEP'
  | 'OVERLAPPING_HOLES'
  | 'GROOVE_HOLE_COLLISION'
  | 'BACK_THICKER_THAN_GROOVE'
  | 'HINGE_SHELF_COLLISION'
  | 'DRAWER_SLIDE_NO_FIT'
  | 'DRAWER_HEIGHT_TOO_TALL'
  | 'DRAWER_BOARD_NOT_16MM'
  | 'PANEL_3D_COLLISION';

export interface ValidationIssue {
  code: ValidationIssueCode;
  severity: ValidationSeverity;
  /** Czech validation message matching truhlarske-prirezy.cz terminology */
  message: string;
  cabinetId?: string;
  panelId?: string;
  panelName?: string;
  operationIds?: string[];
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface ValidateCabinetInput {
  cabinet?: CabinetConfig;
  panels: CalculatedPanel[];
  cncOperations?: CncOperation[];
  backThicknessMm?: number;
  extraIssues?: ValidationIssue[];
}

const EPS = 1e-4;
const SOLID_COLLISION_TOLERANCE_MM = 0.2;
const MIN_ABS_PANEL_DIMENSION_MM = 70;
const MIN_RESIDUAL_SKIN_MM = 2;

function isGroovableCarcassRole(role: CabinetPartRole): boolean {
  return (
    role === 'bok-levy' ||
    role === 'bok-pravy' ||
    role === 'dno' ||
    role === 'puda' ||
    role === 'trnoz'
  );
}

interface NormalizedFaceHole {
  op: CncOperation;
  face: CncFace;
  through: boolean;
  xHorni: number;
  yHorni: number;
  radiusMm: number;
  depthMm: number;
  zMin: number;
  zMax: number;
}

interface NormalizedEdgeHole {
  op: CncOperation;
  edge: CncEdgeName;
  radiusMm: number;
  depthMm: number;
  zCenter: number;
  zMin: number;
  zMax: number;
  xSegMin: number;
  xSegMax: number;
  ySegMin: number;
  ySegMax: number;
}

interface NormalizedGroove {
  op: CncOperation;
  bounds: Box3D;
}

function hasAnyAbsEdge(edges: PanelCncEdges): boolean {
  return (
    edges.hrana1Mm > 0 ||
    edges.hrana2Mm > 0 ||
    edges.hrana3Mm > 0 ||
    edges.hrana4Mm > 0
  );
}

function collectPanelOperations(
  panel: CalculatedPanel,
  extraOps?: CncOperation[],
): CncOperation[] {
  const byId = new Map<string, CncOperation>();
  for (const op of panel.cncOperations) {
    byId.set(op.id, op);
  }
  if (extraOps) {
    for (const op of extraOps) {
      if (op.partId === panel.id) {
        byId.set(op.id, op);
      }
    }
  }
  return Array.from(byId.values());
}

function segment2DDistanceToPoint(
  px: number,
  py: number,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
): number {
  const clampedX = Math.max(xMin, Math.min(px, xMax));
  const clampedY = Math.max(yMin, Math.min(py, yMax));
  return Math.hypot(px - clampedX, py - clampedY);
}

function axisAlignedBox2DDistance(
  aMinX: number,
  aMaxX: number,
  aMinY: number,
  aMaxY: number,
  bMinX: number,
  bMaxX: number,
  bMinY: number,
  bMaxY: number,
): number {
  const dx = aMaxX < bMinX ? bMinX - aMaxX : aMinX > bMaxX ? aMinX - bMaxX : 0;
  const dy = aMaxY < bMinY ? bMinY - aMaxY : aMinY > bMaxY ? aMinY - bMaxY : 0;
  return Math.hypot(dx, dy);
}

function intervalsOverlap(aMin: number, aMax: number, bMin: number, bMax: number): boolean {
  return Math.min(aMax, bMax) - Math.max(aMin, bMin) > EPS;
}

function isMatedPair(opA: CncOperation, opB: CncOperation): boolean {
  return Boolean(opA.jointPairId && opA.jointPairId === opB.jointPairId);
}

/**
 * Validates generated panels and CNC operations against `truhlarske-prirezy.cz` rules:
 * - Sheet bounds (`Délka <= maxX`, `Šířka <= maxY`) and positive dimensions
 * - Minimum `70 mm` panel dimension when ABS edge banding is applied
 * - Face & edge hole bounds within panel faces/thickness
 * - Blind hole depth `<= thicknessMm - 2`
 * - Overlapping holes (same face, through-holes, opposing faces exceeding `thicknessMm`, edge-to-edge, edge-to-face)
 * - Drilling collisions with back grooves / rear-edge rabbets (`Řezání drážky`)
 */
export function validateCabinet(input: ValidateCabinetInput): ValidationResult {
  const issues: ValidationIssue[] = [...(input.extraIssues ?? [])];
  const { cabinet, panels, cncOperations, backThicknessMm } = input;

  if (cabinet && backThicknessMm !== undefined) {
    const isOverlay = cabinet.back.mode === 'naložená';
    if (!isOverlay && cabinet.back.useEdgeRabbet && backThicknessMm > cabinet.back.rabbetWidthMm + EPS) {
      issues.push({
        code: 'BACK_THICKER_THAN_GROOVE',
        severity: 'warning',
        cabinetId: cabinet.id,
        message: `Tloušťka zad (${backThicknessMm} mm) je větší než šířka polodrážky (${cabinet.back.rabbetWidthMm} mm).`,
      });
    } else if (
      cabinet.back.mode === 'v-drazce' &&
      !cabinet.back.useEdgeRabbet &&
      backThicknessMm > cabinet.back.grooveWidthMm + EPS
    ) {
      issues.push({
        code: 'BACK_THICKER_THAN_GROOVE',
        severity: 'warning',
        cabinetId: cabinet.id,
        message: `Tloušťka zad (${backThicknessMm} mm) je větší než šířka drážky (${cabinet.back.grooveWidthMm} mm).`,
      });
    }
  }

  for (const panel of panels) {
    if (panel.lengthMm <= 0 || panel.widthMm <= 0 || panel.thicknessMm <= 0) {
      issues.push({
        code: 'PANEL_INVALID_DIMENSIONS',
        severity: 'error',
        cabinetId: panel.cabinetId,
        panelId: panel.id,
        panelName: panel.name,
        message: `Dílec „${panel.name}“ má neplatné rozměry (${panel.lengthMm} × ${panel.widthMm} × ${panel.thicknessMm} mm).`,
      });
      continue;
    }

    if (panel.lengthMm > panel.materialMaxX + EPS || panel.widthMm > panel.materialMaxY + EPS) {
      issues.push({
        code: 'PANEL_EXCEEDS_MAX_DIMENSIONS',
        severity: 'error',
        cabinetId: panel.cabinetId,
        panelId: panel.id,
        panelName: panel.name,
        message: `Dílec „${panel.name}“ (${panel.lengthMm} × ${panel.widthMm} mm) překračuje maximální rozměr desky materiálu (${panel.materialMaxX} × ${panel.materialMaxY} mm).`,
      });
    }

    if (
      hasAnyAbsEdge(panel.edges) &&
      Math.min(panel.lengthMm, panel.widthMm) < MIN_ABS_PANEL_DIMENSION_MM - EPS
    ) {
      issues.push({
        code: 'NARROW_ABS_PANEL',
        severity: 'warning',
        cabinetId: panel.cabinetId,
        panelId: panel.id,
        panelName: panel.name,
        message: `Dílec „${panel.name}“ (${panel.lengthMm} × ${panel.widthMm} mm) s ABS hranou má rozměr menší než ${MIN_ABS_PANEL_DIMENSION_MM} mm (minimální šířka pro strojní olepení).`,
      });
    }

    const cncLengthMm = panel.cncLengthMm ?? panel.lengthMm;
    const cncWidthMm = panel.cncWidthMm ?? panel.widthMm;
    const ops = collectPanelOperations(panel, cncOperations);
    const faceHoles: NormalizedFaceHole[] = [];
    const edgeHoles: NormalizedEdgeHole[] = [];
    const grooves: NormalizedGroove[] = [];

    for (const op of ops) {
      if (op.Typ === 'Průchozí' || op.Typ === 'Neprůchozí') {
        const diameter = op.Ø ?? 0;
        const radius = diameter / 2;
        const { xHorni, yHorni } = faceCoordsToHorni(op.Plocha, op.X, op.Y, cncWidthMm);
        const through = op.Typ === 'Průchozí';
        const depth = through ? panel.thicknessMm : (op['d / hl'] ?? 0);

        if (
          radius <= 0 ||
          xHorni - radius < -EPS ||
          xHorni + radius > cncLengthMm + EPS ||
          yHorni - radius < -EPS ||
          yHorni + radius > cncWidthMm + EPS
        ) {
          issues.push({
            code: 'HOLE_OUT_OF_BOUNDS',
            severity: 'error',
            cabinetId: panel.cabinetId,
            panelId: panel.id,
            panelName: panel.name,
            operationIds: [op.id],
            message: `Vrtání do plochy (${op.Plocha}, X=${op.X}, Y=${op.Y}, Ø=${diameter} mm) na dílci „${panel.name}“ zasahuje mimo hranice dílce (${cncLengthMm} × ${cncWidthMm} mm).`,
          });
        }

        const maxBlindDepth = roundMm(panel.thicknessMm - MIN_RESIDUAL_SKIN_MM);
        if (!through && depth > maxBlindDepth + EPS) {
          issues.push({
            code: 'BLIND_HOLE_TOO_DEEP',
            severity: 'error',
            cabinetId: panel.cabinetId,
            panelId: panel.id,
            panelName: panel.name,
            operationIds: [op.id],
            message: `Neprůchozí vrtání (${op.Plocha}, X=${op.X}, Y=${op.Y}, hloubka ${depth} mm) na dílci „${panel.name}“ překračuje maximální povolenou hloubku ${maxBlindDepth} mm (tloušťka ${panel.thicknessMm} mm − ${MIN_RESIDUAL_SKIN_MM} mm).`,
          });
        }

        const zMin = through
          ? 0
          : op.Plocha === 'Horní'
            ? Math.max(0, panel.thicknessMm - depth)
            : 0;
        const zMax = through
          ? panel.thicknessMm
          : op.Plocha === 'Horní'
            ? panel.thicknessMm
            : Math.min(panel.thicknessMm, depth);

        faceHoles.push({
          op,
          face: op.Plocha,
          through,
          xHorni,
          yHorni,
          radiusMm: radius,
          depthMm: depth,
          zMin,
          zMax,
        });
      } else if (op.Typ === 'Jen vrtání' || op.Typ === 'Kolík 8x35') {
        const diameter = op.Ø ?? 0;
        const radius = diameter / 2;
        const zCenter = op.Z ?? panel.thicknessMm / 2;
        const depth = op.Typ === 'Kolík 8x35' ? 20 : (op['d / hl'] ?? 0);
        const edge = (op.Hrana as CncEdgeName | null) ?? 'Hrana 1';

        const zOutOfBounds =
          radius <= 0 || zCenter - radius < -EPS || zCenter + radius > panel.thicknessMm + EPS;

        let edgePosOutOfBounds = false;
        let xSegMin = op.X;
        let xSegMax = op.X;
        let ySegMin = op.Y;
        let ySegMax = op.Y;

        switch (edge) {
          case 'Hrana 1':
            edgePosOutOfBounds =
              Math.abs(op.Y) > EPS ||
              op.X - radius < -EPS ||
              op.X + radius > cncLengthMm + EPS ||
              depth > cncWidthMm - MIN_RESIDUAL_SKIN_MM + EPS;
            ySegMin = 0;
            ySegMax = depth;
            break;
          case 'Hrana 3':
            edgePosOutOfBounds =
              Math.abs(op.Y - cncWidthMm) > EPS ||
              op.X - radius < -EPS ||
              op.X + radius > cncLengthMm + EPS ||
              depth > cncWidthMm - MIN_RESIDUAL_SKIN_MM + EPS;
            ySegMin = cncWidthMm - depth;
            ySegMax = cncWidthMm;
            break;
          case 'Hrana 4':
            edgePosOutOfBounds =
              Math.abs(op.X) > EPS ||
              op.Y - radius < -EPS ||
              op.Y + radius > cncWidthMm + EPS ||
              depth > cncLengthMm - MIN_RESIDUAL_SKIN_MM + EPS;
            xSegMin = 0;
            xSegMax = depth;
            break;
          case 'Hrana 2':
            edgePosOutOfBounds =
              Math.abs(op.X - cncLengthMm) > EPS ||
              op.Y - radius < -EPS ||
              op.Y + radius > cncWidthMm + EPS ||
              depth > cncLengthMm - MIN_RESIDUAL_SKIN_MM + EPS;
            xSegMin = cncLengthMm - depth;
            xSegMax = cncLengthMm;
            break;
        }

        if (zOutOfBounds || edgePosOutOfBounds) {
          issues.push({
            code: 'HOLE_OUT_OF_BOUNDS',
            severity: 'error',
            cabinetId: panel.cabinetId,
            panelId: panel.id,
            panelName: panel.name,
            operationIds: [op.id],
            message: `Vrtání do hrany (${edge}, X=${op.X}, Y=${op.Y}, Z=${zCenter}, Ø=${diameter} mm) na dílci „${panel.name}“ zasahuje mimo hranice nebo tloušťku dílce.`,
          });
        }

        edgeHoles.push({
          op,
          edge,
          radiusMm: radius,
          depthMm: depth,
          zCenter,
          zMin: zCenter - radius,
          zMax: zCenter + radius,
          xSegMin,
          xSegMax,
          ySegMin,
          ySegMax,
        });
      } else if (op.Typ === 'Řezání drážky') {
        const bounds = getGrooveLocalBounds3D(panel, op);
        const grooveDepth = op.Z ?? 0;
        const maxGrooveDepth = roundMm(panel.thicknessMm - MIN_RESIDUAL_SKIN_MM);

        if (
          bounds.minX < -EPS ||
          bounds.maxX > cncLengthMm + EPS ||
          bounds.minY < -EPS ||
          bounds.maxY > cncWidthMm + EPS
        ) {
          issues.push({
            code: 'GROOVE_OUT_OF_BOUNDS',
            severity: 'error',
            cabinetId: panel.cabinetId,
            panelId: panel.id,
            panelName: panel.name,
            operationIds: [op.id],
            message: `Drážka (${op.Plocha}, X=${op.X}, Y=${op.Y}, šířka ${op.Šířka ?? 0} mm) na dílci „${panel.name}“ přesahuje obrys dílce (${cncLengthMm} × ${cncWidthMm} mm).`,
          });
        }

        if (grooveDepth <= 0 || grooveDepth > maxGrooveDepth + EPS) {
          issues.push({
            code: 'GROOVE_TOO_DEEP',
            severity: 'error',
            cabinetId: panel.cabinetId,
            panelId: panel.id,
            panelName: panel.name,
            operationIds: [op.id],
            message: `Drážka (${op.Plocha}, hloubka Z=${grooveDepth} mm) na dílci „${panel.name}“ překračuje povolenou hloubku ${maxGrooveDepth} mm.`,
          });
        }

        grooves.push({ op, bounds });
      }
    }

    // 1. Face hole vs Face hole overlaps (same face, through-holes, or opposing faces exceeding thickness)
    for (let i = 0; i < faceHoles.length; i += 1) {
      for (let j = i + 1; j < faceHoles.length; j += 1) {
        const a = faceHoles[i];
        const b = faceHoles[j];
        if (isMatedPair(a.op, b.op)) continue;

        const distXY = Math.hypot(a.xHorni - b.xHorni, a.yHorni - b.yHorni);
        if (distXY >= a.radiusMm + b.radiusMm - EPS) continue;

        const sameFaceOrThrough = a.face === b.face || a.through || b.through;
        const opposingExceedsThickness =
          a.face !== b.face && a.depthMm + b.depthMm > panel.thicknessMm + EPS;

        if (sameFaceOrThrough || opposingExceedsThickness) {
          issues.push({
            code: 'OVERLAPPING_HOLES',
            severity: 'error',
            cabinetId: panel.cabinetId,
            panelId: panel.id,
            panelName: panel.name,
            operationIds: [a.op.id, b.op.id],
            message: opposingExceedsThickness
              ? `Protilehlé otvory (${a.face} a ${b.face}) na dílci „${panel.name}“ se překrývají a součet jejich hloubek (${roundMm(a.depthMm + b.depthMm)} mm) přesahuje tloušťku dílce (${panel.thicknessMm} mm).`
              : `Otvory v ploše (${a.op.Plocha} X=${a.op.X}, Y=${a.op.Y} a ${b.op.Plocha} X=${b.op.X}, Y=${b.op.Y}) na dílci „${panel.name}“ se vzájemně překrývají.`,
          });
        }
      }
    }

    // 2. Edge hole vs Edge hole overlaps
    for (let i = 0; i < edgeHoles.length; i += 1) {
      for (let j = i + 1; j < edgeHoles.length; j += 1) {
        const a = edgeHoles[i];
        const b = edgeHoles[j];
        if (isMatedPair(a.op, b.op)) continue;

        if (!intervalsOverlap(a.zMin, a.zMax, b.zMin, b.zMax)) continue;
        const distXY = axisAlignedBox2DDistance(
          a.xSegMin,
          a.xSegMax,
          a.ySegMin,
          a.ySegMax,
          b.xSegMin,
          b.xSegMax,
          b.ySegMin,
          b.ySegMax,
        );
        if (distXY < a.radiusMm + b.radiusMm - EPS) {
          issues.push({
            code: 'OVERLAPPING_HOLES',
            severity: 'error',
            cabinetId: panel.cabinetId,
            panelId: panel.id,
            panelName: panel.name,
            operationIds: [a.op.id, b.op.id],
            message: `Vrtání do hrany (${a.edge} a ${b.edge}) na dílci „${panel.name}“ koliduje v prostoru dílce.`,
          });
        }
      }
    }

    // 3. Face hole vs Edge hole overlaps (excluding intentional Excentr bolt + ø15 housing pairs)
    for (const fHole of faceHoles) {
      for (const eHole of edgeHoles) {
        if (isMatedPair(fHole.op, eHole.op)) continue;
        if (!intervalsOverlap(fHole.zMin, fHole.zMax, eHole.zMin, eHole.zMax)) continue;

        const distXY = segment2DDistanceToPoint(
          fHole.xHorni,
          fHole.yHorni,
          eHole.xSegMin,
          eHole.xSegMax,
          eHole.ySegMin,
          eHole.ySegMax,
        );
        if (distXY < fHole.radiusMm + eHole.radiusMm - EPS) {
          issues.push({
            code: 'OVERLAPPING_HOLES',
            severity: 'error',
            cabinetId: panel.cabinetId,
            panelId: panel.id,
            panelName: panel.name,
            operationIds: [fHole.op.id, eHole.op.id],
            message: `Vrtání do plochy (${fHole.face}, X=${fHole.op.X}, Y=${fHole.op.Y}) koliduje s vrtáním do hrany (${eHole.edge}) na dílci „${panel.name}“.`,
          });
        }
      }
    }

    // 4. Groove / Rabbet vs Face & Edge hole collisions
    for (const groove of grooves) {
      const g = groove.bounds;

      for (const fHole of faceHoles) {
        if (!intervalsOverlap(fHole.zMin, fHole.zMax, g.minZ, g.maxZ)) continue;
        const distXY = segment2DDistanceToPoint(
          fHole.xHorni,
          fHole.yHorni,
          g.minX,
          g.maxX,
          g.minY,
          g.maxY,
        );
        if (distXY < fHole.radiusMm - EPS) {
          issues.push({
            code: 'GROOVE_HOLE_COLLISION',
            severity: 'error',
            cabinetId: panel.cabinetId,
            panelId: panel.id,
            panelName: panel.name,
            operationIds: [fHole.op.id, groove.op.id],
            message: `Vrtání do plochy (${fHole.face}, X=${fHole.op.X}, Y=${fHole.op.Y}, Ø=${fHole.op.Ø ?? 0} mm) koliduje s drážkou / polodrážkou pro záda na dílci „${panel.name}“.`,
          });
        }
      }

      for (const eHole of edgeHoles) {
        if (!intervalsOverlap(eHole.zMin, eHole.zMax, g.minZ, g.maxZ)) continue;
        const distXY = axisAlignedBox2DDistance(
          eHole.xSegMin,
          eHole.xSegMax,
          eHole.ySegMin,
          eHole.ySegMax,
          g.minX,
          g.maxX,
          g.minY,
          g.maxY,
        );
        if (distXY < eHole.radiusMm - EPS) {
          issues.push({
            code: 'GROOVE_HOLE_COLLISION',
            severity: 'error',
            cabinetId: panel.cabinetId,
            panelId: panel.id,
            panelName: panel.name,
            operationIds: [eHole.op.id, groove.op.id],
            message: `Vrtání do hrany (${eHole.edge}, X=${eHole.op.X}, Y=${eHole.op.Y}, Ø=${eHole.op.Ø ?? 0} mm) koliduje s drážkou / polodrážkou pro záda na dílci „${panel.name}“.`,
          });
        }
      }
    }
  }

  // 5. Solid 3D panel-vs-panel AABB collision detection (exempting intentional back groove/rabbet engagement)
  const cabinetHasBackGrooveOrRabbet =
    cabinet !== undefined &&
    cabinet.back.mode !== 'naložená' &&
    (cabinet.back.mode === 'v-drazce' || cabinet.back.useEdgeRabbet);

  for (let i = 0; i < panels.length; i += 1) {
    const a = panels[i];
    if (a.lengthMm <= 0 || a.widthMm <= 0 || a.thicknessMm <= 0) continue;

    for (let j = i + 1; j < panels.length; j += 1) {
      const b = panels[j];
      if (b.lengthMm <= 0 || b.widthMm <= 0 || b.thicknessMm <= 0) continue;
      if (a.cabinetId !== b.cabinetId) continue;

      const dx =
        Math.min(a.bounds3D.maxX, b.bounds3D.maxX) - Math.max(a.bounds3D.minX, b.bounds3D.minX);
      const dy =
        Math.min(a.bounds3D.maxY, b.bounds3D.maxY) - Math.max(a.bounds3D.minY, b.bounds3D.minY);
      const dz =
        Math.min(a.bounds3D.maxZ, b.bounds3D.maxZ) - Math.max(a.bounds3D.minZ, b.bounds3D.minZ);

      if (
        dx <= SOLID_COLLISION_TOLERANCE_MM ||
        dy <= SOLID_COLLISION_TOLERANCE_MM ||
        dz <= SOLID_COLLISION_TOLERANCE_MM
      ) {
        continue;
      }

      const isBackCarcassPair =
        (a.role === 'zada' && isGroovableCarcassRole(b.role)) ||
        (b.role === 'zada' && isGroovableCarcassRole(a.role));
      if (isBackCarcassPair) {
        const carcassPanel = a.role === 'zada' ? b : a;
        const carcassOps = collectPanelOperations(carcassPanel, cncOperations);
        const hasGrooveOp = carcassOps.some((op) => op.Typ === 'Řezání drážky');
        if (hasGrooveOp || (cabinetHasBackGrooveOrRabbet && carcassOps.length === 0)) {
          continue;
        }
      }

      issues.push({
        code: 'PANEL_3D_COLLISION',
        severity: 'error',
        cabinetId: a.cabinetId,
        panelId: a.id,
        panelName: a.name,
        message: `3D kolize dílců „${a.name}“ a „${b.name}“ (překryv ${roundMm(dx, 1)} × ${roundMm(dy, 1)} × ${roundMm(dz, 1)} mm).`,
      });
    }
  }

  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');

  return {
    valid: errors.length === 0,
    issues,
    errors,
    warnings,
  };
}

import { useMemo, useRef, useState } from 'react';
import type { Box3D, CabinetCalculationResult, CalculatedPanel } from '../engine';

export type PreviewViewMode = '3d' | 'both-2d';

interface CabinetPreview2DProps {
  calculation: CabinetCalculationResult;
  selectedPanelId?: string;
  onSelectPanel?: (panelId: string) => void;
  viewMode?: PreviewViewMode;
  onViewModeChange?: (mode: PreviewViewMode) => void;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface RenderBoxItem {
  id: string;
  panelId?: string;
  label: string;
  title: string;
  box: Box3D;
  kind: 'carcass' | 'back' | 'plinth' | 'leg';
  isSelected: boolean;
}

interface ProjectedPoint {
  sx: number;
  sy: number;
}

type AxisName = 'x' | 'y' | 'z';

interface BspQuad {
  id: string;
  axis: AxisName;
  c: number;
  normalSign: 1 | -1;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  strokeEdges: [boolean, boolean, boolean, boolean];
  fill: string;
  stroke: string;
  strokeWidth: number;
  panelId?: string;
  title: string;
}

interface BspNode {
  axis: AxisName;
  c: number;
  coplanar: BspQuad[];
  neg: BspNode | null;
  pos: BspNode | null;
}

function getPanelFill(panel: CalculatedPanel, isSelected: boolean): string {
  if (isSelected) return '#d1fae5';
  switch (panel.role) {
    case 'zada':
      return '#fef3c7';
    case 'sokl':
      return '#e2e8f0';
    default:
      return '#f8fafc';
  }
}

function getPanelStroke(panel: CalculatedPanel, isSelected: boolean): string {
  if (isSelected) return '#047857';
  if (panel.role === 'zada') return '#92400e';
  return '#0f172a';
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = Number.parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function shadeHexColor(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgb(${clamp(r)}, ${clamp(g)}, ${clamp(b)})`;
}

function getBoxBaseColor(kind: RenderBoxItem['kind'], isSelected: boolean): string {
  if (isSelected) return '#6ee7b7';
  switch (kind) {
    case 'back':
      return '#fde68a';
    case 'plinth':
      return '#cbd5e1';
    case 'leg':
      return '#64748b';
    default:
      return '#f1f5f9';
  }
}

function getBoxStrokeColor(kind: RenderBoxItem['kind'], isSelected: boolean): string {
  if (isSelected) return '#065f46';
  switch (kind) {
    case 'back':
      return '#b45309';
    case 'leg':
      return '#334155';
    default:
      return '#475569';
  }
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-9) return { x: 1, y: 0, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function boxToBspQuads(item: RenderBoxItem): BspQuad[] {
  const { minX, maxX, minY, maxY, minZ, maxZ } = item.box;
  const baseColor = getBoxBaseColor(item.kind, item.isSelected);
  const stroke = getBoxStrokeColor(item.kind, item.isSelected);
  const strokeWidth = item.isSelected ? 1.5 : 0.9;
  const allEdges: [boolean, boolean, boolean, boolean] = [true, true, true, true];

  return [
    {
      id: `${item.id}:+x`,
      axis: 'x',
      c: maxX,
      normalSign: 1,
      u0: minY,
      u1: maxY,
      v0: minZ,
      v1: maxZ,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 0.87),
      stroke,
      strokeWidth,
      panelId: item.panelId,
      title: item.title,
    },
    {
      id: `${item.id}:-x`,
      axis: 'x',
      c: minX,
      normalSign: -1,
      u0: minY,
      u1: maxY,
      v0: minZ,
      v1: maxZ,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 0.83),
      stroke,
      strokeWidth,
      panelId: item.panelId,
      title: item.title,
    },
    {
      id: `${item.id}:+y`,
      axis: 'y',
      c: maxY,
      normalSign: 1,
      u0: minX,
      u1: maxX,
      v0: minZ,
      v1: maxZ,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 1.0),
      stroke,
      strokeWidth,
      panelId: item.panelId,
      title: item.title,
    },
    {
      id: `${item.id}:-y`,
      axis: 'y',
      c: minY,
      normalSign: -1,
      u0: minX,
      u1: maxX,
      v0: minZ,
      v1: maxZ,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 0.72),
      stroke,
      strokeWidth,
      panelId: item.panelId,
      title: item.title,
    },
    {
      id: `${item.id}:+z`,
      axis: 'z',
      c: maxZ,
      normalSign: 1,
      u0: minX,
      u1: maxX,
      v0: minY,
      v1: maxY,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 0.94),
      stroke,
      strokeWidth,
      panelId: item.panelId,
      title: item.title,
    },
    {
      id: `${item.id}:-z`,
      axis: 'z',
      c: minZ,
      normalSign: -1,
      u0: minX,
      u1: maxX,
      v0: minY,
      v1: maxY,
      strokeEdges: [...allEdges],
      fill: shadeHexColor(baseColor, 0.78),
      stroke,
      strokeWidth,
      panelId: item.panelId,
      title: item.title,
    },
  ];
}

function getQuadAxisBounds(q: BspQuad, ax: AxisName): { min: number; max: number; usesU: boolean } {
  if (q.axis === ax) return { min: q.c, max: q.c, usesU: true };
  if (ax === 'x') return { min: q.u0, max: q.u1, usesU: true };
  if (ax === 'z') return { min: q.v0, max: q.v1, usesU: false };
  // ax === 'y'
  if (q.axis === 'x') return { min: q.u0, max: q.u1, usesU: true };
  return { min: q.v0, max: q.v1, usesU: false };
}

function countQuadSplits(splitter: BspQuad, quads: BspQuad[]): number {
  const eps = 1e-4;
  let count = 0;
  for (const q of quads) {
    const b = getQuadAxisBounds(q, splitter.axis);
    if (b.min < splitter.c - eps && b.max > splitter.c + eps) {
      count += 1;
    }
  }
  return count;
}

function buildBspTree(quads: BspQuad[], depth = 0): BspNode | null {
  if (quads.length === 0) return null;
  if (depth > 32) {
    return {
      axis: quads[0].axis,
      c: quads[0].c,
      coplanar: quads,
      neg: null,
      pos: null,
    };
  }

  let bestSplitter = quads[0];
  let bestSplits = Number.POSITIVE_INFINITY;
  for (const candidate of quads) {
    const splits = countQuadSplits(candidate, quads);
    if (splits < bestSplits) {
      bestSplits = splits;
      bestSplitter = candidate;
      if (splits === 0) break;
    }
  }

  const { axis, c } = bestSplitter;
  const eps = 1e-4;
  const coplanar: BspQuad[] = [];
  const neg: BspQuad[] = [];
  const pos: BspQuad[] = [];

  for (const q of quads) {
    if (q.axis === axis && Math.abs(q.c - c) <= eps) {
      coplanar.push(q);
      continue;
    }
    const b = getQuadAxisBounds(q, axis);
    if (b.max <= c + eps) {
      neg.push(q);
    } else if (b.min >= c - eps) {
      pos.push(q);
    } else if (b.usesU) {
      neg.push({
        ...q,
        id: `${q.id}:L`,
        u1: c,
        strokeEdges: [q.strokeEdges[0], q.strokeEdges[1], false, q.strokeEdges[3]],
      });
      pos.push({
        ...q,
        id: `${q.id}:R`,
        u0: c,
        strokeEdges: [false, q.strokeEdges[1], q.strokeEdges[2], q.strokeEdges[3]],
      });
    } else {
      neg.push({
        ...q,
        id: `${q.id}:B`,
        v1: c,
        strokeEdges: [q.strokeEdges[0], false, q.strokeEdges[2], q.strokeEdges[3]],
      });
      pos.push({
        ...q,
        id: `${q.id}:F`,
        v0: c,
        strokeEdges: [q.strokeEdges[0], q.strokeEdges[1], q.strokeEdges[2], false],
      });
    }
  }

  return {
    axis,
    c,
    coplanar,
    neg: buildBspTree(neg, depth + 1),
    pos: buildBspTree(pos, depth + 1),
  };
}

function collectBspBackToFront(node: BspNode | null, camPos: Vec3, out: BspQuad[]): void {
  if (!node) return;
  const camVal = camPos[node.axis];
  const eps = 1e-4;

  if (camVal > node.c + eps) {
    collectBspBackToFront(node.neg, camPos, out);
    for (const q of node.coplanar) {
      if (q.normalSign === 1) out.push(q);
    }
    collectBspBackToFront(node.pos, camPos, out);
  } else if (camVal < node.c - eps) {
    collectBspBackToFront(node.pos, camPos, out);
    for (const q of node.coplanar) {
      if (q.normalSign === -1) out.push(q);
    }
    collectBspBackToFront(node.neg, camPos, out);
  } else {
    collectBspBackToFront(node.neg, camPos, out);
    collectBspBackToFront(node.pos, camPos, out);
  }
}

function getBspQuadCorners(q: BspQuad): [Vec3, Vec3, Vec3, Vec3] {
  if (q.axis === 'x') {
    return [
      { x: q.c, y: q.u0, z: q.v0 },
      { x: q.c, y: q.u0, z: q.v1 },
      { x: q.c, y: q.u1, z: q.v1 },
      { x: q.c, y: q.u1, z: q.v0 },
    ];
  }
  if (q.axis === 'y') {
    return [
      { x: q.u0, y: q.c, z: q.v0 },
      { x: q.u0, y: q.c, z: q.v1 },
      { x: q.u1, y: q.c, z: q.v1 },
      { x: q.u1, y: q.c, z: q.v0 },
    ];
  }
  return [
    { x: q.u0, y: q.v0, z: q.c },
    { x: q.u0, y: q.v1, z: q.c },
    { x: q.u1, y: q.v1, z: q.c },
    { x: q.u1, y: q.v0, z: q.c },
  ];
}

function buildVisualBoxForPanel(
  panel: CalculatedPanel,
  calculation: CabinetCalculationResult,
): Box3D {
  const b = panel.bounds3D;
  if (panel.role !== 'zada' || calculation.cabinet.back.mode === 'naložená') {
    return b;
  }

  const tC = calculation.carcassMaterial.thicknessMm;
  const W = calculation.geometry.outerWidthMm;
  const H = calculation.geometry.outerHeightMm;
  const hPlinth = calculation.geometry.plinthHeightMm;
  const yTopLimit = calculation.geometry.topHasBackGroove ? H - tC : H;

  return {
    minX: Math.max(b.minX, tC),
    maxX: Math.min(b.maxX, W - tC),
    minY: Math.max(b.minY, hPlinth + tC),
    maxY: Math.min(b.maxY, yTopLimit),
    minZ: b.minZ,
    maxZ: b.maxZ,
  };
}

function getOrientationLabel(yawDeg: number, pitchDeg: number): string {
  const normYaw = ((yawDeg % 360) + 360) % 360;
  if (pitchDeg > 55) return 'SHORA';
  if (pitchDeg < -55) return 'ZDOLA';
  if (normYaw >= 315 || normYaw < 45) return 'PŘEDNÍ';
  if (normYaw >= 45 && normYaw < 135) return 'PRAVÁ';
  if (normYaw >= 135 && normYaw < 225) return 'ZADNÍ';
  return 'LEVÁ';
}

interface Cabinet3DOrbitViewProps {
  calculation: CabinetCalculationResult;
  selectedPanelId?: string;
  onSelectPanel?: (panelId: string) => void;
}

function Cabinet3DOrbitView({
  calculation,
  selectedPanelId,
  onSelectPanel,
}: Cabinet3DOrbitViewProps) {
  const [yawDeg, setYawDeg] = useState(34);
  const [pitchDeg, setPitchDeg] = useState(20);
  const [zoom, setZoom] = useState(1);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  const { cabinet, geometry, panels } = calculation;
  const W = Math.max(100, geometry.outerWidthMm);
  const H = Math.max(100, geometry.outerHeightMm);
  const D = Math.max(100, geometry.outerDepthMm);
  const hPlinth = geometry.plinthHeightMm;

  const svgW = 760;
  const svgH = 490;
  const cx = W / 2;
  const cy = H / 2;
  const cz = D / 2;
  const maxSpan = Math.max(W, H, D);
  const camDist = maxSpan * 2.9;

  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;

  const camDir: Vec3 = {
    x: Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: Math.cos(yaw) * Math.cos(pitch),
  };
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const rightAxis = norm3(cross3(worldUp, camDir));
  const upAxis = cross3(camDir, rightAxis);

  const camPos: Vec3 = {
    x: cx + camDir.x * camDist,
    y: cy + camDir.y * camDist,
    z: cz + camDir.z * camDist,
  };

  const baseScale = (Math.min(svgW * 0.68, svgH * 0.68) / Math.hypot(W, H, D)) * 1.2 * zoom;

  const project = (pt: Vec3): ProjectedPoint => {
    const rel = { x: pt.x - cx, y: pt.y - cy, z: pt.z - cz };
    const vx = dot3(rel, rightAxis);
    const vy = dot3(rel, upAxis);
    const vz = dot3(rel, camDir);
    const persp = camDist / Math.max(camDist * 0.25, camDist - vz);
    return {
      sx: svgW / 2 + vx * baseScale * persp,
      sy: svgH / 2 - vy * baseScale * persp,
    };
  };

  const bspTree = useMemo(() => {
    const boxes: RenderBoxItem[] = panels.map((panel) => ({
      id: panel.id,
      panelId: panel.id,
      label: panel.name,
      title: `${panel.name}: ${panel.lengthMm} × ${panel.widthMm} × ${panel.thicknessMm} mm`,
      box: buildVisualBoxForPanel(panel, calculation),
      kind: panel.role === 'zada' ? 'back' : panel.role === 'sokl' ? 'plinth' : 'carcass',
      isSelected: panel.id === selectedPanelId,
    }));

    if (cabinet.baseMode === 'nozky' && hPlinth > 0) {
      const legHalf = 14;
      const tC = calculation.carcassMaterial.thicknessMm;
      const xLeft = Math.min(70, W * 0.16);
      const xRight = Math.max(W - 70, W * 0.84);
      const zBack = Math.max(45, D * 0.12);
      const maxZBehindSokl = cabinet.plinth.includeFrontPlinthBoard
        ? D - cabinet.plinth.frontRecessMm - tC - legHalf - 4
        : D - 30;
      const zFront = Math.max(zBack + 30, Math.min(D - cabinet.plinth.frontRecessMm - 50, maxZBehindSokl));

      for (const leg of [
        { id: 'leg-bl', x: xLeft, z: zBack },
        { id: 'leg-br', x: xRight, z: zBack },
        { id: 'leg-fl', x: xLeft, z: zFront },
        { id: 'leg-fr', x: xRight, z: zFront },
      ]) {
        boxes.push({
          id: leg.id,
          label: 'Soklová noha',
          title: `Soklová noha (${cabinet.plinth.legHardwareCode}, ${hPlinth} mm)`,
          box: {
            minX: leg.x - legHalf,
            maxX: leg.x + legHalf,
            minY: 0,
            maxY: hPlinth,
            minZ: leg.z - legHalf,
            maxZ: leg.z + legHalf,
          },
          kind: 'leg',
          isSelected: false,
        });
      }
    }

    const quads = boxes.flatMap(boxToBspQuads);
    return buildBspTree(quads);
  }, [panels, calculation, selectedPanelId, cabinet.baseMode, cabinet.plinth, hPlinth, W, D]);

  const orderedQuads: BspQuad[] = [];
  collectBspBackToFront(bspTree, camPos, orderedQuads);

  const selectedPanel = panels.find((p) => p.id === selectedPanelId);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      yaw: yawDeg,
      pitch: pitchDeg,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!isDragging && Math.hypot(dx, dy) > 3) {
      setIsDragging(true);
    }
    if (Math.hypot(dx, dy) > 3 || isDragging) {
      setYawDeg(start.yaw - dx * 0.45);
      setPitchDeg(Math.max(-75, Math.min(75, start.pitch + dy * 0.35)));
    }
  };

  const endDrag = () => {
    dragStartRef.current = null;
    if (isDragging) {
      setTimeout(() => setIsDragging(false), 0);
    }
  };

  const floorPad = 80;
  const f0 = project({ x: -floorPad, y: 0, z: -floorPad });
  const f1 = project({ x: W + floorPad, y: 0, z: -floorPad });
  const f2 = project({ x: W + floorPad, y: 0, z: D + floorPad });
  const f3 = project({ x: -floorPad, y: 0, z: D + floorPad });

  const dimW1 = project({ x: 0, y: H + 28, z: D });
  const dimW2 = project({ x: W, y: H + 28, z: D });
  const dimWLabel = project({ x: W / 2, y: H + 44, z: D });

  const dimH1 = project({ x: -32, y: 0, z: D });
  const dimH2 = project({ x: -32, y: H, z: D });
  const dimHLabel = project({ x: -58, y: H / 2, z: D });

  const dimD1 = project({ x: W + 28, y: 0, z: 0 });
  const dimD2 = project({ x: W + 28, y: 0, z: D });
  const dimDLabel = project({ x: W + 48, y: 12, z: D / 2 });

  return (
    <div className="flex flex-col">
      {/* Non-overlapping 3D toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-1.5 text-[11px]">
        <div className="flex items-center gap-1.5">
          {selectedPanel ? (
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-900">
              <span>
                Dílec: {selectedPanel.name} ({selectedPanel.lengthMm} × {selectedPanel.widthMm} mm)
              </span>
              <button
                type="button"
                onClick={() => onSelectPanel?.('')}
                title="Zrušit výběr dílce"
                aria-label="Zrušit výběr dílce"
                className="rounded px-1 text-emerald-700 hover:bg-emerald-200/70"
              >
                ×
              </button>
            </span>
          ) : (
            <span className="text-slate-500">
              Klikněte na dílec pro úpravu parametrů · kliknutím mimo skříňku výběr zrušíte
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white">
            {getOrientationLabel(yawDeg, pitchDeg)}
          </span>
          <button
            type="button"
            onClick={() => {
              setYawDeg(34);
              setPitchDeg(20);
              setZoom(1);
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Izometrie
          </button>
          <button
            type="button"
            onClick={() => {
              setYawDeg(0);
              setPitchDeg(6);
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Zepředu
          </button>
          <button
            type="button"
            onClick={() => {
              setYawDeg(90);
              setPitchDeg(8);
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Z boku
          </button>
          <button
            type="button"
            onClick={() => {
              setYawDeg(155);
              setPitchDeg(18);
            }}
            className="rounded px-1.5 py-0.5 font-medium text-slate-700 hover:bg-slate-100"
          >
            Zezadu
          </button>
          <span className="mx-0.5 h-3.5 w-px bg-slate-300" />
          <button
            type="button"
            aria-label="Oddálit 3D pohled"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
            className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100"
          >
            −
          </button>
          <span className="min-w-9 text-center tabular-nums text-slate-600">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Přiblížit 3D pohled"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100"
          >
            +
          </button>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className={`h-auto max-h-[540px] w-full select-none touch-none bg-gradient-to-b from-slate-50 via-white to-slate-100/90 ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        role="img"
        aria-label={`3D pohled na skříňku ${cabinet.name}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onPointerCancel={endDrag}
        onClick={() => {
          if (!isDragging) {
            onSelectPanel?.('');
          }
        }}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.1 : -0.1;
          setZoom((z) => Math.max(0.6, Math.min(2.2, Number((z + delta).toFixed(2)))));
        }}
      >
        <polygon
          points={`${f0.sx},${f0.sy} ${f1.sx},${f1.sy} ${f2.sx},${f2.sy} ${f3.sx},${f3.sy}`}
          fill="#e2e8f0"
          fillOpacity={0.38}
          stroke="#cbd5e1"
          strokeWidth="1"
          strokeDasharray="5 4"
        />

        {orderedQuads.map((q) => {
          const pts = getBspQuadCorners(q).map(project);
          const ptsStr = pts.map((p) => `${p.sx.toFixed(1)},${p.sy.toFixed(1)}`).join(' ');
          const allEdgesStroked =
            q.strokeEdges[0] && q.strokeEdges[1] && q.strokeEdges[2] && q.strokeEdges[3];

          return (
            <g
              key={q.id}
              onClick={(e) => {
                e.stopPropagation();
                if (!isDragging && q.panelId) {
                  onSelectPanel?.(q.panelId);
                }
              }}
              className={q.panelId ? 'cursor-pointer' : undefined}
            >
              <title>{q.title}</title>
              <polygon
                points={ptsStr}
                fill={q.fill}
                stroke={allEdgesStroked ? q.stroke : 'none'}
                strokeWidth={allEdgesStroked ? q.strokeWidth : 0}
                strokeLinejoin="round"
              />
              {!allEdgesStroked &&
                ([0, 1, 2, 3] as const).map((edgeIdx) => {
                  if (!q.strokeEdges[edgeIdx]) return null;
                  const a = pts[edgeIdx];
                  const b = pts[(edgeIdx + 1) % 4];
                  return (
                    <line
                      key={edgeIdx}
                      x1={a.sx.toFixed(1)}
                      y1={a.sy.toFixed(1)}
                      x2={b.sx.toFixed(1)}
                      y2={b.sy.toFixed(1)}
                      stroke={q.stroke}
                      strokeWidth={q.strokeWidth}
                      strokeLinecap="round"
                    />
                  );
                })}
            </g>
          );
        })}

        <g className="pointer-events-none">
          <line
            x1={dimW1.sx}
            y1={dimW1.sy}
            x2={dimW2.sx}
            y2={dimW2.sy}
            stroke="#0f172a"
            strokeWidth="1"
            strokeDasharray="3 2"
          />
          <text
            x={dimWLabel.sx}
            y={dimWLabel.sy}
            textAnchor="middle"
            fontSize="11"
            fontWeight="600"
            fill="#0f172a"
          >
            Š {W} mm
          </text>

          <line
            x1={dimH1.sx}
            y1={dimH1.sy}
            x2={dimH2.sx}
            y2={dimH2.sy}
            stroke="#0f172a"
            strokeWidth="1"
            strokeDasharray="3 2"
          />
          <text
            x={dimHLabel.sx}
            y={dimHLabel.sy}
            textAnchor="middle"
            fontSize="11"
            fontWeight="600"
            fill="#0f172a"
          >
            V {H} mm
          </text>

          <line
            x1={dimD1.sx}
            y1={dimD1.sy}
            x2={dimD2.sx}
            y2={dimD2.sy}
            stroke="#047857"
            strokeWidth="1"
            strokeDasharray="3 2"
          />
          <text
            x={dimDLabel.sx}
            y={dimDLabel.sy}
            textAnchor="middle"
            fontSize="11"
            fontWeight="600"
            fill="#047857"
          >
            H {D} mm
          </text>
        </g>
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white/90 px-3 py-1.5 text-[11px] text-slate-600">
        <span>
          Tažením myší otáčejte 3D model · kolečkem přibližujte · kliknutím na dílec zobrazíte jeho parametry
        </span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-xs border border-slate-600 bg-slate-100" />
            Korpus
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-xs border border-amber-600 bg-amber-200" />
            Záda
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-xs border border-emerald-700 bg-emerald-200" />
            Vybraný
          </span>
        </div>
      </div>
    </div>
  );
}

interface TechnicalDrawing2DProps {
  calculation: CabinetCalculationResult;
  selectedPanelId?: string;
  onSelectPanel?: (panelId: string) => void;
}

function TechnicalDrawing2D({
  calculation,
  selectedPanelId,
  onSelectPanel,
}: TechnicalDrawing2DProps) {
  const { cabinet, geometry, panels, carcassMaterial, backMaterial } = calculation;
  const W = Math.max(100, geometry.outerWidthMm);
  const H = Math.max(100, geometry.outerHeightMm);
  const D = Math.max(100, geometry.outerDepthMm);
  const hPlinth = geometry.plinthHeightMm;
  const tC = carcassMaterial.thicknessMm;

  const sheetW = 920;
  const sheetH = 540;
  const margin = 16;

  const frontRegion = { x: 74, y: 74, w: 400, h: 350 };
  const sideRegion = { x: 520, y: 74, w: 340, h: 350 };

  const sharedScale = Math.min(frontRegion.w / W, sideRegion.w / D, frontRegion.h / H);

  const frontBoxW = W * sharedScale;
  const frontBoxH = H * sharedScale;
  const frontOriginX = frontRegion.x + (frontRegion.w - frontBoxW) / 2;
  const frontOriginY = frontRegion.y + (frontRegion.h - frontBoxH) / 2;

  const sideBoxW = D * sharedScale;
  const sideBoxH = H * sharedScale;
  const sideOriginX = sideRegion.x + (sideRegion.w - sideBoxW) / 2;
  const sideOriginY = frontOriginY;

  const orderedForFront = [...panels].sort((a, b) => {
    const rank = (p: CalculatedPanel) => (p.role === 'zada' ? 0 : p.role === 'sokl' ? 2 : 1);
    return rank(a) - rank(b);
  });

  const orderedForSide = [...panels].sort((a, b) => {
    const rank = (p: CalculatedPanel) =>
      p.role === 'bok-levy' || p.role === 'bok-pravy' ? 0 : p.role === 'zada' ? 2 : 1;
    return rank(a) - rank(b);
  });

  const legPositionsX =
    cabinet.baseMode === 'nozky' && hPlinth > 0
      ? [Math.min(70, W * 0.15), Math.max(W - 70, W * 0.85)]
      : [];

  return (
    <div className="bg-white p-2">
      <svg
        viewBox={`0 0 ${sheetW} ${sheetH}`}
        className="h-auto w-full rounded border border-slate-300 bg-white"
        role="img"
        aria-label={`Technický výkres 2D pohled zepředu a boční řez skříňky ${cabinet.name}`}
        onClick={() => onSelectPanel?.('')}
      >
        <defs>
          <pattern id="tech-grid-minor" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#f1f5f9" strokeWidth="0.7" />
          </pattern>
          <pattern id="tech-grid-major" width="100" height="100" patternUnits="userSpaceOnUse">
            <rect width="100" height="100" fill="url(#tech-grid-minor)" />
            <path d="M 100 0 L 0 0 0 100" fill="none" stroke="#e2e8f0" strokeWidth="1" />
          </pattern>
          <pattern
            id="section-hatch"
            width="6"
            height="6"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              stroke="#475569"
              strokeWidth="0.9"
              strokeOpacity="0.45"
            />
          </pattern>
          <marker
            id="dim-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 2 L 10 5 L 0 8 z" fill="#1e293b" />
          </marker>
        </defs>

        <rect x="0" y="0" width={sheetW} height={sheetH} fill="url(#tech-grid-major)" />
        <rect
          x={margin}
          y={margin}
          width={sheetW - margin * 2}
          height={sheetH - margin * 2}
          fill="none"
          stroke="#1e293b"
          strokeWidth="1.5"
        />

        <line
          x1={frontOriginX + frontBoxW}
          y1={frontOriginY}
          x2={sideOriginX}
          y2={sideOriginY}
          stroke="#cbd5e1"
          strokeWidth="0.8"
          strokeDasharray="3 3"
        />
        <line
          x1={frontOriginX + frontBoxW}
          y1={frontOriginY + frontBoxH}
          x2={sideOriginX}
          y2={sideOriginY + sideBoxH}
          stroke="#cbd5e1"
          strokeWidth="0.8"
          strokeDasharray="3 3"
        />

        {/* FRONT ELEVATION */}
        <g role="img" aria-label={`Pohled zepředu na skříňku ${cabinet.name}`}>
          <text
            x={frontOriginX + frontBoxW / 2}
            y={38}
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            letterSpacing="0.8"
            fill="#0f172a"
          >
            POHLED ZEPŘEDU (Š × V)
          </text>

          <line
            x1={frontOriginX - 24}
            y1={frontOriginY + frontBoxH}
            x2={frontOriginX + frontBoxW + 24}
            y2={frontOriginY + frontBoxH}
            stroke="#64748b"
            strokeWidth="1"
            strokeDasharray="8 3 2 3"
          />

          <line
            x1={frontOriginX + frontBoxW / 2}
            y1={frontOriginY - 12}
            x2={frontOriginX + frontBoxW / 2}
            y2={frontOriginY + frontBoxH + 12}
            stroke="#94a3b8"
            strokeWidth="0.8"
            strokeDasharray="10 3 2 3"
          />

          {legPositionsX.map((lx, idx) => {
            const svgX = frontOriginX + lx * sharedScale;
            const legH = hPlinth * sharedScale;
            const legY = frontOriginY + frontBoxH - legH;
            return (
              <rect
                key={idx}
                x={svgX - 5}
                y={legY}
                width={10}
                height={legH}
                fill="#94a3b8"
                fillOpacity={0.35}
                stroke="#475569"
                strokeWidth="0.8"
                strokeDasharray="2 2"
              />
            );
          })}

          {orderedForFront.map((panel) => {
            const b = panel.bounds3D;
            const x = frontOriginX + b.minX * sharedScale;
            const y = frontOriginY + (H - b.maxY) * sharedScale;
            const w = Math.max(1.5, (b.maxX - b.minX) * sharedScale);
            const h = Math.max(1.5, (b.maxY - b.minY) * sharedScale);
            const isSelected = panel.id === selectedPanelId;
            const isBack = panel.role === 'zada';

            return (
              <g
                key={panel.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPanel?.(panel.id);
                }}
                className={onSelectPanel ? 'cursor-pointer' : undefined}
              >
                <title>
                  {`${panel.name}: ${panel.lengthMm} × ${panel.widthMm} × ${panel.thicknessMm} mm`}
                </title>
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={getPanelFill(panel, isSelected)}
                  fillOpacity={isBack ? 0.55 : panel.role === 'sokl' ? 0.85 : 0.95}
                  stroke={getPanelStroke(panel, isSelected)}
                  strokeWidth={isSelected ? 2 : 1.1}
                  strokeDasharray={isBack ? '4 2' : undefined}
                />
              </g>
            );
          })}

          <line
            x1={frontOriginX}
            y1={frontOriginY}
            x2={frontOriginX}
            y2={frontOriginY - 22}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={frontOriginX + frontBoxW}
            y1={frontOriginY}
            x2={frontOriginX + frontBoxW}
            y2={frontOriginY - 22}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={frontOriginX}
            y1={frontOriginY - 16}
            x2={frontOriginX + frontBoxW}
            y2={frontOriginY - 16}
            stroke="#1e293b"
            strokeWidth="1"
            markerStart="url(#dim-arrow)"
            markerEnd="url(#dim-arrow)"
          />
          <text
            x={frontOriginX + frontBoxW / 2}
            y={frontOriginY - 21}
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="700"
            fill="#0f172a"
          >
            {W}
          </text>

          {W > 2 * tC && (
            <>
              <line
                x1={frontOriginX + tC * sharedScale}
                y1={frontOriginY + frontBoxH * 0.45}
                x2={frontOriginX + (W - tC) * sharedScale}
                y2={frontOriginY + frontBoxH * 0.45}
                stroke="#475569"
                strokeWidth="0.8"
                markerStart="url(#dim-arrow)"
                markerEnd="url(#dim-arrow)"
              />
              <rect
                x={frontOriginX + frontBoxW / 2 - 22}
                y={frontOriginY + frontBoxH * 0.45 - 8}
                width="44"
                height="14"
                fill="#ffffff"
                fillOpacity="0.9"
              />
              <text
                x={frontOriginX + frontBoxW / 2}
                y={frontOriginY + frontBoxH * 0.45 + 3}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                fill="#334155"
              >
                sv. {Math.round(W - 2 * tC)}
              </text>
            </>
          )}

          <line
            x1={frontOriginX}
            y1={frontOriginY}
            x2={frontOriginX - 24}
            y2={frontOriginY}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={frontOriginX}
            y1={frontOriginY + frontBoxH}
            x2={frontOriginX - 24}
            y2={frontOriginY + frontBoxH}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={frontOriginX - 18}
            y1={frontOriginY}
            x2={frontOriginX - 18}
            y2={frontOriginY + frontBoxH}
            stroke="#1e293b"
            strokeWidth="1"
            markerStart="url(#dim-arrow)"
            markerEnd="url(#dim-arrow)"
          />
          <text
            x={frontOriginX - 24}
            y={frontOriginY + frontBoxH / 2}
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="700"
            fill="#0f172a"
            transform={`rotate(-90 ${frontOriginX - 24} ${frontOriginY + frontBoxH / 2})`}
          >
            {H}
          </text>

          {hPlinth > 0 && (
            <g>
              <line
                x1={frontOriginX + frontBoxW}
                y1={frontOriginY + frontBoxH - hPlinth * sharedScale}
                x2={frontOriginX + frontBoxW + 22}
                y2={frontOriginY + frontBoxH - hPlinth * sharedScale}
                stroke="#047857"
                strokeWidth="0.8"
              />
              <line
                x1={frontOriginX + frontBoxW}
                y1={frontOriginY + frontBoxH}
                x2={frontOriginX + frontBoxW + 22}
                y2={frontOriginY + frontBoxH}
                stroke="#047857"
                strokeWidth="0.8"
              />
              <line
                x1={frontOriginX + frontBoxW + 16}
                y1={frontOriginY + frontBoxH - hPlinth * sharedScale}
                x2={frontOriginX + frontBoxW + 16}
                y2={frontOriginY + frontBoxH}
                stroke="#047857"
                strokeWidth="1"
                markerStart="url(#dim-arrow)"
                markerEnd="url(#dim-arrow)"
              />
              <text
                x={frontOriginX + frontBoxW + 24}
                y={frontOriginY + frontBoxH - (hPlinth * sharedScale) / 2 + 3.5}
                fontSize="9.5"
                fontWeight="700"
                fill="#047857"
              >
                {hPlinth}
              </text>
            </g>
          )}
        </g>

        {/* SIDE CROSS-SECTION */}
        <g role="img" aria-label={`Boční řez skříňkou ${cabinet.name}`}>
          <text
            x={sideOriginX + sideBoxW / 2}
            y={38}
            textAnchor="middle"
            fontSize="12"
            fontWeight="700"
            letterSpacing="0.8"
            fill="#0f172a"
          >
            BOČNÍ ŘEZ A–A (HLOUBKA × VÝŠKA)
          </text>

          <line
            x1={sideOriginX - 20}
            y1={sideOriginY + sideBoxH}
            x2={sideOriginX + sideBoxW + 20}
            y2={sideOriginY + sideBoxH}
            stroke="#64748b"
            strokeWidth="1"
            strokeDasharray="8 3 2 3"
          />

          {cabinet.baseMode === 'nozky' && hPlinth > 0 && (
            <>
              <rect
                x={sideOriginX + Math.min(60, D * 0.15) * sharedScale - 4}
                y={sideOriginY + sideBoxH - hPlinth * sharedScale}
                width={8}
                height={hPlinth * sharedScale}
                fill="#94a3b8"
                fillOpacity={0.35}
                stroke="#475569"
                strokeWidth="0.8"
                strokeDasharray="2 2"
              />
              <rect
                x={
                  sideOriginX +
                  Math.max(D - cabinet.plinth.frontRecessMm - 35, D * 0.7) * sharedScale -
                  4
                }
                y={sideOriginY + sideBoxH - hPlinth * sharedScale}
                width={8}
                height={hPlinth * sharedScale}
                fill="#94a3b8"
                fillOpacity={0.35}
                stroke="#475569"
                strokeWidth="0.8"
                strokeDasharray="2 2"
              />
            </>
          )}

          {orderedForSide.map((panel) => {
            if (panel.role === 'bok-pravy') return null;

            const b = panel.bounds3D;
            const x = sideOriginX + b.minZ * sharedScale;
            const y = sideOriginY + (H - b.maxY) * sharedScale;
            const w = Math.max(2, (b.maxZ - b.minZ) * sharedScale);
            const h = Math.max(2, (b.maxY - b.minY) * sharedScale);
            const isSide = panel.role === 'bok-levy';
            const isSelected = panel.id === selectedPanelId;

            return (
              <g
                key={panel.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPanel?.(panel.id);
                }}
                className={onSelectPanel ? 'cursor-pointer' : undefined}
              >
                <title>
                  {`${panel.name}: Z=[${b.minZ}..${b.maxZ}], Y=[${b.minY}..${b.maxY}] mm`}
                </title>
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={isSide ? 'none' : getPanelFill(panel, isSelected)}
                  fillOpacity={isSide ? 0 : 0.92}
                  stroke={getPanelStroke(panel, isSelected)}
                  strokeWidth={isSelected ? 2 : 1.1}
                  strokeDasharray={isSide ? '6 3' : undefined}
                />
                {!isSide && (
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill="url(#section-hatch)"
                    className="pointer-events-none"
                  />
                )}
              </g>
            );
          })}

          <line
            x1={sideOriginX}
            y1={sideOriginY}
            x2={sideOriginX}
            y2={sideOriginY - 22}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={sideOriginX + sideBoxW}
            y1={sideOriginY}
            x2={sideOriginX + sideBoxW}
            y2={sideOriginY - 22}
            stroke="#475569"
            strokeWidth="0.8"
          />
          <line
            x1={sideOriginX}
            y1={sideOriginY - 16}
            x2={sideOriginX + sideBoxW}
            y2={sideOriginY - 16}
            stroke="#1e293b"
            strokeWidth="1"
            markerStart="url(#dim-arrow)"
            markerEnd="url(#dim-arrow)"
          />
          <text
            x={sideOriginX + sideBoxW / 2}
            y={sideOriginY - 21}
            textAnchor="middle"
            fontSize="10.5"
            fontWeight="700"
            fill="#0f172a"
          >
            {D}
          </text>

          {hPlinth > 0 && cabinet.plinth.includeFrontPlinthBoard && cabinet.plinth.frontRecessMm > 0 && (
            <g>
              <line
                x1={sideOriginX + (D - cabinet.plinth.frontRecessMm) * sharedScale}
                y1={sideOriginY + sideBoxH + 10}
                x2={sideOriginX + sideBoxW}
                y2={sideOriginY + sideBoxH + 10}
                stroke="#047857"
                strokeWidth="0.9"
                markerStart="url(#dim-arrow)"
                markerEnd="url(#dim-arrow)"
              />
              <text
                x={sideOriginX + (D - cabinet.plinth.frontRecessMm / 2) * sharedScale}
                y={sideOriginY + sideBoxH + 22}
                textAnchor="middle"
                fontSize="9"
                fontWeight="600"
                fill="#047857"
              >
                {cabinet.plinth.frontRecessMm}
              </text>
            </g>
          )}

          <text
            x={sideOriginX}
            y={sideOriginY + sideBoxH + 22}
            textAnchor="start"
            fontSize="9"
            fill="#64748b"
          >
            Z=0 (zadní)
          </text>
          <text
            x={sideOriginX + sideBoxW}
            y={sideOriginY + sideBoxH - sideBoxH - 4}
            textAnchor="end"
            fontSize="9"
            fill="#64748b"
          >
            Přední Z={D}
          </text>
        </g>

        <g transform={`translate(${margin}, ${sheetH - margin - 62})`}>
          <rect
            x="0"
            y="0"
            width={sheetW - margin * 2}
            height="62"
            fill="#f8fafc"
            stroke="#1e293b"
            strokeWidth="1.2"
          />
          <line x1="250" y1="0" x2="250" y2="62" stroke="#1e293b" strokeWidth="1" />
          <line x1="560" y1="0" x2="560" y2="62" stroke="#1e293b" strokeWidth="1" />
          <line x1="760" y1="0" x2="760" y2="62" stroke="#1e293b" strokeWidth="1" />
          <line
            x1="0"
            y1="31"
            x2={sheetW - margin * 2}
            y2="31"
            stroke="#cbd5e1"
            strokeWidth="0.9"
          />

          <text x="10" y="13" fontSize="8.5" fill="#64748b">
            NÁZEV SKŘÍŇKY / SESTAVA
          </text>
          <text x="10" y="25" fontSize="10.5" fontWeight="700" fill="#0f172a">
            {cabinet.name} ({cabinet.quantity} ks)
          </text>
          <text x="10" y="43" fontSize="8.5" fill="#64748b">
            ROZMĚRY (Š × V × H)
          </text>
          <text x="10" y="55" fontSize="10" fontWeight="700" fill="#0f172a">
            {W} × {H} × {D} mm (sokl {hPlinth} mm)
          </text>

          <text x="260" y="13" fontSize="8.5" fill="#64748b">
            MATERIÁL KORPUSU
          </text>
          <text x="260" y="25" fontSize="9.5" fontWeight="600" fill="#0f172a">
            {carcassMaterial.name}
          </text>
          <text x="260" y="43" fontSize="8.5" fill="#64748b">
            MATERIÁL ZAD
          </text>
          <text x="260" y="55" fontSize="9.5" fontWeight="600" fill="#0f172a">
            {backMaterial.name}
          </text>

          <text x="570" y="13" fontSize="8.5" fill="#64748b">
            KONSTRUKCE
          </text>
          <text x="570" y="25" fontSize="9.5" fill="#0f172a">
            Dno: {geometry.bottomMode} · Horní: {cabinet.topMode}
          </text>
          <text x="570" y="43" fontSize="8.5" fill="#64748b">
            ULOŽENÍ ZAD
          </text>
          <text x="570" y="55" fontSize="9.5" fill="#0f172a">
            {cabinet.back.mode}
            {cabinet.back.useEdgeRabbet ? ' (polodrážka)' : ''}
            {cabinet.back.mode === 'v-drazce' && !cabinet.back.useEdgeRabbet
              ? ` ${cabinet.back.grooveWidthMm}×${cabinet.back.grooveDepthMm} / ods. ${cabinet.back.backInsetMm} mm`
              : ''}
          </text>

          <text x="770" y="13" fontSize="8.5" fill="#64748b">
            JEDNOTKY
          </text>
          <text x="770" y="25" fontSize="10" fontWeight="700" fill="#0f172a">
            mm
          </text>
          <text x="770" y="43" fontSize="8.5" fill="#64748b">
            MĚŘÍTKO
          </text>
          <text x="770" y="55" fontSize="10" fontWeight="600" fill="#0f172a">
            1 : {Math.max(1, Math.round(1 / sharedScale))}
          </text>
        </g>
      </svg>
    </div>
  );
}

export function CabinetPreview2D({
  calculation,
  selectedPanelId,
  onSelectPanel,
  viewMode: controlledViewMode,
  onViewModeChange,
}: CabinetPreview2DProps) {
  const [internalViewMode, setInternalViewMode] = useState<PreviewViewMode>('3d');
  const viewMode = controlledViewMode ?? internalViewMode;
  const setViewMode = onViewModeChange ?? setInternalViewMode;

  return (
    <section className="flex flex-col" aria-label="Přehled skříňky 3D a 2D výkres">
      {controlledViewMode === undefined && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
          <div className="text-xs font-semibold text-slate-800">
            Přehled skříňky ({calculation.geometry.outerWidthMm} ×{' '}
            {calculation.geometry.outerHeightMm} × {calculation.geometry.outerDepthMm} mm)
          </div>
          <div
            className="flex items-center gap-1"
            role="group"
            aria-label="Přepnutí pohledu skříňky"
          >
            {(
              [
                { id: '3d', label: '3D pohled' },
                { id: 'both-2d', label: '2D oba pohledy' },
              ] as const
            ).map((mode) => {
              const active = viewMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setViewMode(mode.id)}
                  className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? 'bg-emerald-700 text-white'
                      : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {viewMode === '3d' ? (
        <Cabinet3DOrbitView
          calculation={calculation}
          selectedPanelId={selectedPanelId}
          onSelectPanel={onSelectPanel}
        />
      ) : (
        <TechnicalDrawing2D
          calculation={calculation}
          selectedPanelId={selectedPanelId}
          onSelectPanel={onSelectPanel}
        />
      )}
    </section>
  );
}

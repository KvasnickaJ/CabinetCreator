import { useState } from 'react';
import {
  type CalculatedPanel,
  faceCoordsToHorni,
  getGrooveLocalBounds3D,
  type ValidationResult,
} from '../engine';
import type { CncEdgeName, CncFace, CncOperation, EdgeBandingThicknessMm } from '../types/cabinet';
import { formatCncCell } from '../utils/clipboard';
import { ValidationBanner } from './ValidationBanner';

interface CncPartViewerSvgProps {
  panels: CalculatedPanel[];
  selectedPanelId: string;
  onSelectPanel: (panelId: string) => void;
  validation: ValidationResult;
  printMode?: boolean;
}

function getEdgeStripColor(thicknessMm: EdgeBandingThicknessMm): string | null {
  if (thicknessMm === 2) return '#16a34a';
  if (thicknessMm === 1) return '#2563eb';
  if (thicknessMm === 0.45 || thicknessMm === 0.4) return '#dc2626';
  return null;
}

function formatEdgeLabel(edgeNum: 1 | 2 | 3 | 4, thicknessMm: EdgeBandingThicknessMm): string {
  return thicknessMm > 0 ? `H${edgeNum}: ${thicknessMm} mm` : `H${edgeNum}: 0`;
}

function formatOpTooltip(op: CncOperation): string {
  const parts = [
    `Plocha: ${op.Plocha}`,
    `Typ: ${op.Typ}`,
    op.Ø !== null ? `Ø ${op.Ø} mm` : null,
    `X=${op.X}`,
    `Y=${op.Y}`,
    op.Z !== null ? `Z=${op.Z}` : null,
    op.Šířka !== null ? `Šířka=${op.Šířka}` : null,
    op['d / hl'] !== null ? `d/hl=${op['d / hl']}` : null,
    op.Hrana !== null ? `Hrana=${op.Hrana}` : null,
  ].filter(Boolean);
  return parts.join(' | ');
}

interface SingleFaceSvgProps {
  panel: CalculatedPanel;
  face: CncFace;
  zoom: number;
  hoveredOpId: string | null;
  onHoverOp: (op: CncOperation | null) => void;
  printMode?: boolean;
}

function SingleFaceSvg({
  panel,
  face,
  zoom,
  hoveredOpId,
  onHoverOp,
  printMode = false,
}: SingleFaceSvgProps) {
  const L = Math.max(10, panel.cncLengthMm);
  const W = Math.max(10, panel.cncWidthMm);

  const svgW = 540;
  const svgH = 340;
  const padX = 72;
  const padY = 50;
  const drawW = svgW - padX * 2;
  const drawH = svgH - padY * 2;

  const scale = Math.min(drawW / L, drawH / W);
  const rectW = L * scale;
  const rectH = W * scale;
  const leftX = padX + (drawW - rectW) / 2;
  const topY = padY + (drawH - rectH) / 2;

  const mapPointToSvg = (xVal: number, yVal: number, inputCoords: 'Horní' | 'Spodní') => {
    const horni =
      inputCoords === 'Horní'
        ? { xHorni: xVal, yHorni: yVal }
        : faceCoordsToHorni('Spodní', xVal, yVal, W);

    if (face === 'Horní') {
      return {
        sx: leftX + horni.xHorni * scale,
        sy: topY + (W - horni.yHorni) * scale,
      };
    }

    const ySpodni = W - horni.yHorni;
    return {
      sx: leftX + horni.xHorni * scale,
      sy: topY + ySpodni * scale,
    };
  };

  const stripThick = 7;
  const stripGap = 2;

  const topEdgeVal = panel.cncEdges.hrana3Mm;
  const bottomEdgeVal = panel.cncEdges.hrana1Mm;
  const leftEdgeVal = panel.cncEdges.hrana4Mm;
  const rightEdgeVal = panel.cncEdges.hrana2Mm;

  const topColor = getEdgeStripColor(topEdgeVal);
  const bottomColor = getEdgeStripColor(bottomEdgeVal);
  const leftColor = getEdgeStripColor(leftEdgeVal);
  const rightColor = getEdgeStripColor(rightEdgeVal);

  const originPoint =
    face === 'Horní'
      ? { x: leftX, y: topY + rectH, dyArrow: -28 }
      : { x: leftX, y: topY, dyArrow: 28 };

  const faceOps = panel.cncOperations.filter(
    (op) => op.Typ === 'Průchozí' || op.Typ === 'Neprůchozí',
  );
  const edgeOps = panel.cncOperations.filter(
    (op) => op.Typ === 'Jen vrtání' || op.Typ === 'Kolík 8x35',
  );
  const grooveOps = panel.cncOperations.filter((op) => op.Typ === 'Řezání drážky');

  return (
    <div
      className={
        printMode
          ? 'flex flex-col rounded border border-slate-300 bg-white p-2'
          : 'flex min-h-0 flex-col rounded-lg border border-slate-200 bg-white p-2.5'
      }
      data-testid={printMode ? `cnc-print-face-view-${face}` : `cnc-face-view-${face}`}
    >
      <div className="mb-1.5 flex shrink-0 items-center justify-between text-xs">
        <span className="font-semibold text-slate-900">
          Plocha: {face}{' '}
          <span className="font-normal text-slate-500">
            ({face === 'Horní' ? '[0, 0] vlevo dole, +Y nahoru' : '[0, 0] vlevo nahoře, +Y dolů'})
          </span>
        </span>
        <span className="tabular-nums text-slate-600">
          {panel.cncLengthMm} × {panel.cncWidthMm} × {panel.thicknessMm} mm
        </span>
      </div>

      <div
        className={
          printMode
            ? 'relative rounded border border-slate-200 bg-white'
            : 'relative min-h-0 flex-1 overflow-auto rounded border border-slate-100 bg-slate-50/40'
        }
      >
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          style={
            !printMode && zoom > 1
              ? { width: `${Math.round(zoom * 100)}%`, height: `${Math.round(zoom * 100)}%` }
              : printMode
                ? { maxHeight: '185px' }
                : undefined
          }
          preserveAspectRatio="xMidYMid meet"
          className={printMode ? 'block w-full bg-white' : 'block h-full w-full bg-white'}
          role="img"
          aria-label={
            printMode
              ? `Tiskový CNC pohled ${face} pro dílec ${panel.name}`
              : `CNC pohled ${face} pro dílec ${panel.name}`
          }
        >
          <rect
            x={leftX}
            y={topY}
            width={rectW}
            height={rectH}
            fill={printMode ? '#ffffff' : '#fefce8'}
            stroke={printMode ? '#0f172a' : '#334155'}
            strokeWidth="1.5"
          />

          <rect
            x={leftX}
            y={topY - stripGap - stripThick}
            width={rectW}
            height={stripThick}
            rx={1.5}
            fill={topColor ?? 'transparent'}
            stroke={topColor ?? '#cbd5e1'}
            strokeDasharray={topColor ? undefined : '3 2'}
            strokeWidth="1"
          />
          <text
            x={leftX + rectW / 2}
            y={topY - stripGap - stripThick - 5}
            textAnchor="middle"
            fontSize="10"
            fontWeight="600"
            fill={topColor ?? '#64748b'}
          >
            {formatEdgeLabel(3, topEdgeVal)}
          </text>

          <rect
            x={leftX}
            y={topY + rectH + stripGap}
            width={rectW}
            height={stripThick}
            rx={1.5}
            fill={bottomColor ?? 'transparent'}
            stroke={bottomColor ?? '#cbd5e1'}
            strokeDasharray={bottomColor ? undefined : '3 2'}
            strokeWidth="1"
          />
          <text
            x={leftX + rectW / 2}
            y={topY + rectH + stripGap + stripThick + 13}
            textAnchor="middle"
            fontSize="10"
            fontWeight="600"
            fill={bottomColor ?? '#64748b'}
          >
            {formatEdgeLabel(1, bottomEdgeVal)}
          </text>

          <rect
            x={leftX - stripGap - stripThick}
            y={topY}
            width={stripThick}
            height={rectH}
            rx={1.5}
            fill={leftColor ?? 'transparent'}
            stroke={leftColor ?? '#cbd5e1'}
            strokeDasharray={leftColor ? undefined : '3 2'}
            strokeWidth="1"
          />
          <text
            x={leftX - stripGap - stripThick - 6}
            y={topY + rectH / 2}
            textAnchor="middle"
            fontSize="10"
            fontWeight="600"
            fill={leftColor ?? '#64748b'}
            transform={`rotate(-90 ${leftX - stripGap - stripThick - 6} ${topY + rectH / 2})`}
          >
            {formatEdgeLabel(4, leftEdgeVal)}
          </text>

          <rect
            x={leftX + rectW + stripGap}
            y={topY}
            width={stripThick}
            height={rectH}
            rx={1.5}
            fill={rightColor ?? 'transparent'}
            stroke={rightColor ?? '#cbd5e1'}
            strokeDasharray={rightColor ? undefined : '3 2'}
            strokeWidth="1"
          />
          <text
            x={leftX + rectW + stripGap + stripThick + 12}
            y={topY + rectH / 2}
            textAnchor="middle"
            fontSize="10"
            fontWeight="600"
            fill={rightColor ?? '#64748b'}
            transform={`rotate(90 ${leftX + rectW + stripGap + stripThick + 12} ${topY + rectH / 2})`}
          >
            {formatEdgeLabel(2, rightEdgeVal)}
          </text>

          {panel.grainOrientation === 'libovolne' ? (
            <text
              x={leftX + rectW / 2}
              y={topY + rectH / 2 + 4}
              textAnchor="middle"
              fontSize="11"
              fill="#94a3b8"
            >
              Směr vláken: libovolně
            </text>
          ) : panel.cncRotated90 ? (
            <g opacity={0.55}>
              <line
                x1={leftX + rectW / 2}
                y1={topY + rectH * 0.22}
                x2={leftX + rectW / 2}
                y2={topY + rectH * 0.78}
                stroke="#a16207"
                strokeWidth="1.2"
              />
              <polygon
                points={`${leftX + rectW / 2},${topY + rectH * 0.22} ${leftX + rectW / 2 - 3.5},${topY + rectH * 0.22 + 6} ${leftX + rectW / 2 + 3.5},${topY + rectH * 0.22 + 6}`}
                fill="#a16207"
              />
              <polygon
                points={`${leftX + rectW / 2},${topY + rectH * 0.78} ${leftX + rectW / 2 - 3.5},${topY + rectH * 0.78 - 6} ${leftX + rectW / 2 + 3.5},${topY + rectH * 0.78 - 6}`}
                fill="#a16207"
              />
              <text
                x={leftX + rectW / 2 + 8}
                y={topY + rectH / 2 + 3}
                textAnchor="start"
                fontSize="10"
                fill="#854d0e"
              >
                Léta / vlákna ({panel.grainOrientation}, CNC 90°)
              </text>
            </g>
          ) : (
            <g opacity={0.55}>
              <line
                x1={leftX + rectW * 0.22}
                y1={topY + rectH / 2}
                x2={leftX + rectW * 0.78}
                y2={topY + rectH / 2}
                stroke="#a16207"
                strokeWidth="1.2"
              />
              <polygon
                points={`${leftX + rectW * 0.78},${topY + rectH / 2} ${leftX + rectW * 0.78 - 6},${topY + rectH / 2 - 3.5} ${leftX + rectW * 0.78 - 6},${topY + rectH / 2 + 3.5}`}
                fill="#a16207"
              />
              <polygon
                points={`${leftX + rectW * 0.22},${topY + rectH / 2} ${leftX + rectW * 0.22 + 6},${topY + rectH / 2 - 3.5} ${leftX + rectW * 0.22 + 6},${topY + rectH / 2 + 3.5}`}
                fill="#a16207"
              />
              <text
                x={leftX + rectW / 2}
                y={topY + rectH / 2 - 6}
                textAnchor="middle"
                fontSize="10"
                fill="#854d0e"
              >
                Léta / vlákna ({panel.grainOrientation})
              </text>
            </g>
          )}

          {grooveOps.map((op) => {
            const bounds = getGrooveLocalBounds3D(panel, op);
            const isSameFace = op.Plocha === face;
            const pMin = mapPointToSvg(bounds.minX, bounds.minY, 'Horní');
            const pMax = mapPointToSvg(bounds.maxX, bounds.maxY, 'Horní');
            const gx = Math.min(pMin.sx, pMax.sx);
            const gy = Math.min(pMin.sy, pMax.sy);
            const gw = Math.max(2, Math.abs(pMax.sx - pMin.sx));
            const gh = Math.max(2, Math.abs(pMax.sy - pMin.sy));
            const isHovered = hoveredOpId === op.id;

            return (
              <g
                key={op.id}
                onMouseEnter={printMode ? undefined : () => onHoverOp(op)}
                onMouseLeave={printMode ? undefined : () => onHoverOp(null)}
                onFocus={printMode ? undefined : () => onHoverOp(op)}
                onBlur={printMode ? undefined : () => onHoverOp(null)}
                tabIndex={printMode ? undefined : 0}
                className={printMode ? undefined : 'cursor-pointer focus:outline-none'}
              >
                <title>{formatOpTooltip(op)}</title>
                <rect
                  x={gx}
                  y={gy}
                  width={gw}
                  height={gh}
                  fill={isSameFace ? '#ec4899' : '#f472b6'}
                  fillOpacity={isSameFace ? (isHovered ? 0.5 : 0.28) : 0.12}
                  stroke={isHovered ? '#9d174d' : '#db2777'}
                  strokeWidth={isHovered ? 2 : 1.2}
                  strokeDasharray={isSameFace ? undefined : '4 2'}
                />
              </g>
            );
          })}

          {edgeOps.map((op) => {
            const edge = (op.Hrana as CncEdgeName | null) ?? 'Hrana 1';
            const depthMm = op.Typ === 'Kolík 8x35' ? 20 : (op['d / hl'] ?? 20);
            const diaMm = op.Ø ?? 8;
            const halfW = (diaMm / 2) * scale;
            const start = mapPointToSvg(op.X, op.Y, 'Horní');

            let endHorniX = op.X;
            let endHorniY = op.Y;
            if (edge === 'Hrana 1') endHorniY += depthMm;
            else if (edge === 'Hrana 3') endHorniY -= depthMm;
            else if (edge === 'Hrana 4') endHorniX += depthMm;
            else if (edge === 'Hrana 2') endHorniX -= depthMm;

            const end = mapPointToSvg(endHorniX, endHorniY, 'Horní');
            const isHorizontal = edge === 'Hrana 4' || edge === 'Hrana 2';
            const rx = isHorizontal ? Math.min(start.sx, end.sx) : start.sx - halfW;
            const ry = isHorizontal ? start.sy - halfW : Math.min(start.sy, end.sy);
            const rw = isHorizontal ? Math.max(2, Math.abs(end.sx - start.sx)) : Math.max(3, halfW * 2);
            const rh = isHorizontal ? Math.max(3, halfW * 2) : Math.max(2, Math.abs(end.sy - start.sy));
            const isHovered = hoveredOpId === op.id;

            return (
              <g
                key={op.id}
                onMouseEnter={printMode ? undefined : () => onHoverOp(op)}
                onMouseLeave={printMode ? undefined : () => onHoverOp(null)}
                onFocus={printMode ? undefined : () => onHoverOp(op)}
                onBlur={printMode ? undefined : () => onHoverOp(null)}
                tabIndex={printMode ? undefined : 0}
                className={printMode ? undefined : 'cursor-pointer focus:outline-none'}
              >
                <title>{formatOpTooltip(op)}</title>
                <rect
                  x={rx}
                  y={ry}
                  width={rw}
                  height={rh}
                  rx={1.5}
                  fill="#ec4899"
                  fillOpacity={isHovered ? 0.55 : 0.25}
                  stroke={isHovered ? '#9d174d' : '#db2777'}
                  strokeWidth={isHovered ? 2 : 1.1}
                  strokeDasharray={op.Typ === 'Kolík 8x35' ? undefined : '3 2'}
                />
                <circle cx={start.sx} cy={start.sy} r={2.2} fill="#be185d" />
              </g>
            );
          })}

          {faceOps.map((op) => {
            const isSameFace = op.Plocha === face;
            const isThrough = op.Typ === 'Průchozí';
            const center = mapPointToSvg(op.X, op.Y, op.Plocha);
            const radiusPx = Math.max(3.5, ((op.Ø ?? 8) / 2) * scale);
            const isHovered = hoveredOpId === op.id;

            return (
              <g
                key={op.id}
                onMouseEnter={printMode ? undefined : () => onHoverOp(op)}
                onMouseLeave={printMode ? undefined : () => onHoverOp(null)}
                onFocus={printMode ? undefined : () => onHoverOp(op)}
                onBlur={printMode ? undefined : () => onHoverOp(null)}
                tabIndex={printMode ? undefined : 0}
                className={printMode ? undefined : 'cursor-pointer focus:outline-none'}
              >
                <title>{formatOpTooltip(op)}</title>
                <circle
                  cx={center.sx}
                  cy={center.sy}
                  r={radiusPx}
                  fill={isSameFace || isThrough ? '#ec4899' : 'transparent'}
                  fillOpacity={isSameFace || isThrough ? (isHovered ? 0.65 : 0.35) : 0}
                  stroke={isHovered ? '#9d174d' : '#db2777'}
                  strokeWidth={isHovered ? 2.2 : 1.4}
                  strokeDasharray={isSameFace || isThrough ? undefined : '2.5 2'}
                />
                <circle cx={center.sx} cy={center.sy} r={1.3} fill="#9d174d" />
              </g>
            );
          })}

          <g>
            <circle cx={originPoint.x} cy={originPoint.y} r={3.5} fill="#0f172a" />
            <line
              x1={originPoint.x}
              y1={originPoint.y}
              x2={originPoint.x + 28}
              y2={originPoint.y}
              stroke="#0f172a"
              strokeWidth="1.4"
            />
            <line
              x1={originPoint.x}
              y1={originPoint.y}
              x2={originPoint.x}
              y2={originPoint.y + originPoint.dyArrow}
              stroke="#0f172a"
              strokeWidth="1.4"
            />
            <text
              x={originPoint.x + 31}
              y={originPoint.y + 3}
              fontSize="9.5"
              fontWeight="700"
              fill="#0f172a"
            >
              +X
            </text>
            <text
              x={originPoint.x + 4}
              y={originPoint.y + (originPoint.dyArrow < 0 ? -24 : 28)}
              fontSize="9.5"
              fontWeight="700"
              fill="#0f172a"
            >
              +Y
            </text>
            <text
              x={originPoint.x + 6}
              y={originPoint.y + (originPoint.dyArrow < 0 ? -6 : 12)}
              fontSize="9"
              fontWeight="700"
              fill="#0f172a"
            >
              [0,0]
            </text>
          </g>
        </svg>
      </div>
    </div>
  );
}

export function CncPartViewerSvg({
  panels,
  selectedPanelId,
  onSelectPanel,
  validation,
  printMode = false,
}: CncPartViewerSvgProps) {
  const [hoveredOp, setHoveredOp] = useState<CncOperation | null>(null);
  const [zoom, setZoom] = useState(1);
  const selectedPanel = panels.find((p) => p.id === selectedPanelId) ?? panels[0];

  if (!selectedPanel) {
    return null;
  }

  if (printMode) {
    return (
      <div className="grid grid-cols-2 gap-2.5" aria-label={`Tiskový CNC výkres ${selectedPanel.name}`}>
        <SingleFaceSvg
          panel={selectedPanel}
          face="Horní"
          zoom={1}
          hoveredOpId={null}
          onHoverOp={() => {}}
          printMode
        />
        <SingleFaceSvg
          panel={selectedPanel}
          face="Spodní"
          zoom={1}
          hoveredOpId={null}
          onHoverOp={() => {}}
          printMode
        />
      </div>
    );
  }

  return (
    <section
      className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-3"
      aria-label="CNC SVG náhled dílce"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            CNC výkres dílce (truhlarske-prirezy.cz)
          </h3>
          <p className="text-xs text-slate-500">
            Čistý rozměr: {selectedPanel.lengthMm} × {selectedPanel.widthMm} ×{' '}
            {selectedPanel.thicknessMm} mm · Řezný rozměr bez hran:{' '}
            {selectedPanel.cutLengthMm} × {selectedPanel.cutWidthMm} mm
          </p>
          {selectedPanel.cncRotated90 && (
            <div
              data-testid="cnc-rotated-90-notice"
              className="mt-1 inline-flex flex-wrap items-center gap-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900"
            >
              CNC otočeno o 90°: {selectedPanel.cncLengthMm} × {selectedPanel.cncWidthMm} mm
              (stroj truhlarske-prirezy.cz) · Řez dle let: {selectedPanel.lengthMm} ×{' '}
              {selectedPanel.widthMm} mm
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <label className="text-xs font-medium text-slate-600" htmlFor="cnc-panel-select">
              Dílec:
            </label>
            <select
              id="cnc-panel-select"
              value={selectedPanel.id}
              onChange={(e) => {
                setHoveredOp(null);
                onSelectPanel(e.target.value);
              }}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900"
            >
              {panels.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.lengthMm} × {p.widthMm} mm · {p.cncOperations.length} op.)
                </option>
              ))}
            </select>
          </div>

          <div
            className="flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs"
            aria-label="Přiblížení CNC výkresu"
          >
            <button
              type="button"
              aria-label="Oddálit CNC výkres"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
              className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100"
            >
              −
            </button>
            <span className="min-w-10 text-center tabular-nums font-semibold text-slate-700">
              {Math.round(zoom * 100)} %
            </span>
            <button
              type="button"
              aria-label="Přiblížit CNC výkres"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              className="rounded px-1.5 py-0.5 font-bold text-slate-700 hover:bg-slate-100"
            >
              +
            </button>
            {zoom > 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="shrink-0">
        <ValidationBanner
          validation={validation}
          panelId={selectedPanel.id}
          title={`Validace dílce ${selectedPanel.name}`}
          compact
        />
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-3 text-slate-700">
          <span className="font-semibold">ABS hrany:</span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-4 rounded-xs bg-[#16a34a]" />2 mm
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-4 rounded-xs bg-[#2563eb]" />1 mm
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-4 rounded-xs bg-[#dc2626]" />
            0.45 mm
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-4 rounded-xs border border-dashed border-slate-400" />
            0 mm
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-full border border-pink-600 bg-pink-500/40" />
            CNC operace
          </span>
        </div>

        <div className="font-mono text-[11px] text-slate-700" aria-live="polite">
          {hoveredOp
            ? `${hoveredOp.Plocha} | ${hoveredOp.Typ} | Ø${formatCncCell(hoveredOp.Ø)} | X=${hoveredOp.X} Y=${hoveredOp.Y} Z=${formatCncCell(hoveredOp.Z)} | Šířka=${formatCncCell(hoveredOp.Šířka)} | d/hl=${formatCncCell(hoveredOp['d / hl'])} | ${formatCncCell(hoveredOp.Hrana)}`
            : `Najeďte myší na růžový prvek pro souřadnice (${selectedPanel.cncOperations.length} op.)`}
        </div>
      </div>

      {/* Both Horní (top) and Spodní (bottom) plates side-by-side inside one container with zoom */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2 md:grid-rows-[minmax(0,1fr)]">
        <SingleFaceSvg
          panel={selectedPanel}
          face="Horní"
          zoom={zoom}
          hoveredOpId={hoveredOp?.id ?? null}
          onHoverOp={setHoveredOp}
        />
        <SingleFaceSvg
          panel={selectedPanel}
          face="Spodní"
          zoom={zoom}
          hoveredOpId={hoveredOp?.id ?? null}
          onHoverOp={setHoveredOp}
        />
      </div>
    </section>
  );
}

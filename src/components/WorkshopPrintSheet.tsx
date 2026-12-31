import { useMemo } from 'react';
import type {
  MergedCutListItem,
  ProjectCalculationResult,
  ValidationResult,
} from '../engine';
import { CNC_TABLE_HEADERS } from '../types/cabinet';
import {
  computeWholeBoardTotals,
  formatCncCell,
  formatCurrencyCz,
  formatEdgesSummary,
  formatNumberCz,
} from '../utils/clipboard';
import {
  formatCutListCabinetBreakdown,
  getCutListCabinetBreakdown,
} from '../utils/storage';
import { CncPartViewerSvg } from './CncPartViewerSvg';

interface WorkshopPrintSheetProps {
  calculation: ProjectCalculationResult;
}

const EMPTY_PRINT_VALIDATION: ValidationResult = {
  valid: true,
  issues: [],
  errors: [],
  warnings: [],
};

function formatGrainText(grain: MergedCutListItem['grainOrientation']): string {
  if (grain === 'svisle') return 'Svisle';
  if (grain === 'vodorovne') return 'Vodorovně';
  return 'Libovolně';
}

export function WorkshopPrintSheet({ calculation }: WorkshopPrintSheetProps) {
  const { project, cabinets, cutList, allPanels, bom } = calculation;
  const wholeTotals = useMemo(() => computeWholeBoardTotals(bom), [bom]);
  const totalPieces = useMemo(
    () => cutList.reduce((acc, item) => acc + item.quantity, 0),
    [cutList],
  );

  const groupedCutList = useMemo(() => {
    const groups = new Map<
      number,
      {
        materialId: number;
        materialName: string;
        thicknessMm: number;
        items: MergedCutListItem[];
        totalPieces: number;
      }
    >();

    for (const item of cutList) {
      const existing = groups.get(item.materialId);
      if (existing) {
        existing.items.push(item);
        existing.totalPieces += item.quantity;
      } else {
        groups.set(item.materialId, {
          materialId: item.materialId,
          materialName: item.materialName,
          thicknessMm: item.thicknessMm,
          items: [item],
          totalPieces: item.quantity,
        });
      }
    }

    return Array.from(groups.values());
  }, [cutList]);

  const cncCards = useMemo(() => {
    const panelById = new Map(allPanels.map((panel) => [panel.id, panel]));
    return cutList
      .filter((item) => item.cncOperations.length > 0)
      .map((item) => {
        const panel = item.sourcePanelIds
          .map((id) => panelById.get(id))
          .find((found) => found !== undefined);
        const sources = formatCutListCabinetBreakdown(
          getCutListCabinetBreakdown(item, cabinets),
        );
        return { item, panel, sources };
      });
  }, [allPanels, cabinets, cutList]);

  const formattedDate = useMemo(() => {
    const parsed = new Date(project.updatedAt);
    if (Number.isNaN(parsed.getTime())) {
      return new Date().toLocaleDateString('cs-CZ');
    }
    return parsed.toLocaleDateString('cs-CZ');
  }, [project.updatedAt]);

  return (
    <section
      aria-label="Tisková dílenská dokumentace"
      data-testid="workshop-print-sheet"
      className="hidden bg-white text-slate-900 print:block"
    >
      {/* 1. Přehled projektu a skříněk */}
      <div className="space-y-4">
        <header className="border-b-2 border-slate-900 pb-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
                Konfigurátor skříněk — Dílenská výrobní dokumentace
              </div>
              <h2 className="mt-0.5 text-xl font-bold text-slate-950">{project.name}</h2>
              {project.customerNote && project.customerNote.trim().length > 0 && (
                <p className="mt-1 text-xs text-slate-700">
                  <strong>Poznámka k zakázce:</strong> {project.customerNote}
                </p>
              )}
            </div>
            <div className="text-right text-xs text-slate-700">
              <div>
                <strong>Datum:</strong> {formattedDate}
              </div>
              <div>
                <strong>Skříňky:</strong> {cabinets.length} · <strong>Dílce:</strong> {totalPieces}{' '}
                ks
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-2 text-xs">
            <div className="rounded border border-slate-300 px-2.5 py-1.5">
              <div className="text-[10px] text-slate-600">Celé desky + kování (s 21% DPH)</div>
              <div className="font-bold tabular-nums text-slate-950">
                {formatCurrencyCz(wholeTotals.totalWholeBoardsAndHardwareInclVat)}
              </div>
              <div className="text-[10px] tabular-nums text-slate-600">
                Bez DPH: {formatCurrencyCz(wholeTotals.totalWholeBoardsAndHardwareExclVat)}
              </div>
            </div>
            <div className="rounded border border-slate-300 px-2.5 py-1.5">
              <div className="text-[10px] text-slate-600">Čistá plocha + kování (s 21% DPH)</div>
              <div className="font-bold tabular-nums text-slate-950">
                {formatCurrencyCz(bom.totals.totalInclVat)}
              </div>
              <div className="text-[10px] tabular-nums text-slate-600">
                Bez DPH: {formatCurrencyCz(bom.totals.totalExclVat)}
              </div>
            </div>
            <div className="rounded border border-slate-300 px-2.5 py-1.5">
              <div className="text-[10px] text-slate-600">Deskový materiál</div>
              <div className="font-bold tabular-nums text-slate-950">
                {formatNumberCz(bom.totals.totalNetAreaM2, 2)} m² čisté
              </div>
              <div className="text-[10px] tabular-nums text-slate-600">
                S prořezem: {formatNumberCz(bom.totals.totalEstimatedGrossAreaM2, 2)} m²
              </div>
            </div>
            <div className="rounded border border-slate-300 px-2.5 py-1.5">
              <div className="text-[10px] text-slate-600">ABS hrany</div>
              <div className="font-bold tabular-nums text-slate-950">
                {formatNumberCz(bom.totals.totalNetEdgeLengthBm, 2)} bm čisté
              </div>
              <div className="text-[10px] tabular-nums text-slate-600">
                S přídavkem: {formatNumberCz(bom.totals.totalEstimatedEdgeLengthBm, 2)} bm
              </div>
            </div>
          </div>
        </header>

        <div className="space-y-1.5">
          <h3 className="text-sm font-bold text-slate-950">1. Přehled projektu a skříněk</h3>
          <table className="print-table w-full border-collapse border border-slate-300 text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-400 bg-slate-100 text-[10px] uppercase text-slate-700">
                <th className="border-r border-slate-300 px-2 py-1">Skříňka</th>
                <th className="border-r border-slate-300 px-2 py-1 text-right">Ks</th>
                <th className="border-r border-slate-300 px-2 py-1">Rozměry (Š × V × H)</th>
                <th className="border-r border-slate-300 px-2 py-1">Korpus</th>
                <th className="border-r border-slate-300 px-2 py-1">Čela / dvířka</th>
                <th className="border-r border-slate-300 px-2 py-1">Záda</th>
                <th className="px-2 py-1 text-right">Dílců / ks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 tabular-nums">
              {cabinets.map((cab) => {
                const prefix = `${cab.cabinet.id}:`;
                const overriddenPanels = cab.panels.filter((panel) => {
                  const panelKey = panel.id.startsWith(prefix)
                    ? panel.id.slice(prefix.length)
                    : panel.id;
                  return cab.cabinet.panelMaterialOverrides?.[panelKey] !== undefined;
                });
                return (
                  <tr key={cab.cabinet.id}>
                    <td className="border-r border-slate-200 px-2 py-1 font-semibold">
                      <div>{cab.cabinet.name}</div>
                      {overriddenPanels.length > 0 && (
                        <div className="mt-0.5 text-[10px] font-normal text-slate-600">
                          Vlastní materiál dílců ({overriddenPanels.length}):{' '}
                          {overriddenPanels
                            .map((p) => `${p.name} → ${p.materialName}`)
                            .join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right">
                      {cab.quantity}
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1">
                      {cab.cabinet.widthMm} × {cab.cabinet.heightMm} × {cab.cabinet.depthMm} mm
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1">
                      {cab.carcassMaterial.name}
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1">
                      {cab.frontMaterial.name}
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1">
                      {cab.backMaterial.name}
                    </td>
                    <td className="px-2 py-1 text-right">{cab.panels.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. Nářezový plán a ABS hrany */}
      <div className="mt-6 space-y-3">
        <h3 className="border-b border-slate-400 pb-1 text-sm font-bold text-slate-950">
          2. Nářezový plán a ABS hrany
        </h3>

        {groupedCutList.map((group) => {
          const bomMat = bom.materials.find((m) => m.materialId === group.materialId);
          return (
            <div key={group.materialId} className="space-y-1">
              <div className="flex items-baseline justify-between text-xs font-bold text-slate-900">
                <span>
                  {group.materialName} (tl. {group.thicknessMm} mm)
                </span>
                <span className="text-[11px] font-normal text-slate-600">
                  Skupin: {group.items.length} · Kusů: {group.totalPieces}
                  {bomMat ? ` · Čistá plocha: ${formatNumberCz(bomMat.netAreaM2, 2)} m²` : ''}
                </span>
              </div>

              <table className="print-table w-full border-collapse border border-slate-300 text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-400 bg-slate-100 text-[10px] uppercase text-slate-700">
                    <th className="w-7 border-r border-slate-300 px-1.5 py-1 text-center">☐</th>
                    <th className="border-r border-slate-300 px-2 py-1">Název dílce</th>
                    <th className="border-r border-slate-300 px-2 py-1 text-right">Ks</th>
                    <th className="border-r border-slate-300 px-2 py-1 text-right">Délka (X)</th>
                    <th className="border-r border-slate-300 px-2 py-1 text-right">Šířka (Y)</th>
                    <th className="border-r border-slate-300 px-2 py-1">Vlákna</th>
                    <th className="border-r border-slate-300 px-2 py-1">ABS H1 / H2 / H3 / H4</th>
                    <th className="px-2 py-1 text-right">CNC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 tabular-nums">
                  {group.items.map((item) => {
                    const sources = formatCutListCabinetBreakdown(
                      getCutListCabinetBreakdown(item, cabinets),
                    );
                    return (
                      <tr key={item.signature}>
                        <td className="border-r border-slate-200 px-1.5 py-1 text-center font-mono">
                          ☐
                        </td>
                        <td className="border-r border-slate-200 px-2 py-1">
                          <div className="font-semibold text-slate-950">{item.name}</div>
                          {sources && (
                            <div className="text-[10px] text-slate-600">{sources}</div>
                          )}
                        </td>
                        <td className="border-r border-slate-200 px-2 py-1 text-right font-semibold">
                          {item.quantity}
                        </td>
                        <td className="border-r border-slate-200 px-2 py-1 text-right">
                          {item.lengthMm} mm
                        </td>
                        <td className="border-r border-slate-200 px-2 py-1 text-right">
                          {item.widthMm} mm
                        </td>
                        <td className="border-r border-slate-200 px-2 py-1">
                          {formatGrainText(item.grainOrientation)}
                        </td>
                        <td className="border-r border-slate-200 px-2 py-1">
                          {formatEdgesSummary(item.edges)}
                        </td>
                        <td className="px-2 py-1 text-right font-semibold">
                          {item.cncOperations.length}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>

      {/* 3. CNC výrobní karty */}
      <div className="print-page-break-before mt-6 space-y-4">
        <h3 className="border-b border-slate-400 pb-1 text-sm font-bold text-slate-950">
          3. CNC výrobní karty ({cncCards.length})
        </h3>

        {cncCards.length === 0 ? (
          <p className="text-xs text-slate-600">
            Projekt neobsahuje žádné dílce s CNC operacemi.
          </p>
        ) : (
          <div className="space-y-4">
            {cncCards.map(({ item, panel, sources }) => (
              <article
                key={item.signature}
                className={
                  item.cncOperations.length <= 20
                    ? 'print-avoid-break space-y-2 rounded border border-slate-400 p-2.5'
                    : 'space-y-2 rounded border border-slate-400 p-2.5'
                }
              >
                <div className="print-avoid-break space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-1.5 text-xs">
                    <div>
                      <span className="font-bold text-slate-950">{item.name}</span>
                      <span className="ml-2 text-slate-600">
                        {item.materialName} (tl. {item.thicknessMm} mm)
                      </span>
                      {sources && (
                        <span className="ml-2 text-[11px] text-slate-500">· {sources}</span>
                      )}
                    </div>
                    <div className="font-semibold tabular-nums text-slate-900">
                      {item.lengthMm} × {item.widthMm} mm · {item.quantity} ks · ABS:{' '}
                      {formatEdgesSummary(item.edges)}
                    </div>
                  </div>

                  {item.cncRotated90 && (
                    <div
                      data-testid="print-cnc-rotated-90-notice"
                      className="rounded border border-slate-400 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-800"
                    >
                      CNC otočeno o 90°: {item.cncLengthMm} × {item.cncWidthMm} mm (stroj
                      truhlarske-prirezy.cz) · Řez dle let: {item.lengthMm} × {item.widthMm} mm
                    </div>
                  )}

                  {panel && (
                    <CncPartViewerSvg
                      panels={[panel]}
                      selectedPanelId={panel.id}
                      onSelectPanel={() => {}}
                      validation={EMPTY_PRINT_VALIDATION}
                      printMode
                    />
                  )}
                </div>

                <table className="print-table w-full border-collapse border border-slate-300 text-left text-[10px]">
                  <thead>
                    <tr className="border-b border-slate-400 bg-slate-100 font-semibold text-slate-700">
                      {CNC_TABLE_HEADERS.map((col) => (
                        <th key={col} className="border-r border-slate-200 px-1.5 py-1 last:border-r-0">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 tabular-nums">
                    {item.cncOperations.map((op) => (
                      <tr key={op.id}>
                        <td className="border-r border-slate-200 px-1.5 py-0.5 font-medium">
                          {op.Plocha}
                        </td>
                        <td className="border-r border-slate-200 px-1.5 py-0.5">{op.Typ}</td>
                        <td className="border-r border-slate-200 px-1.5 py-0.5">
                          {formatCncCell(op.Ø)}
                        </td>
                        <td className="border-r border-slate-200 px-1.5 py-0.5">{op.X}</td>
                        <td className="border-r border-slate-200 px-1.5 py-0.5">{op.Y}</td>
                        <td className="border-r border-slate-200 px-1.5 py-0.5">
                          {formatCncCell(op.Z)}
                        </td>
                        <td className="border-r border-slate-200 px-1.5 py-0.5">
                          {formatCncCell(op.Šířka)}
                        </td>
                        <td className="border-r border-slate-200 px-1.5 py-0.5">
                          {formatCncCell(op['d / hl'])}
                        </td>
                        <td className="px-1.5 py-0.5">{formatCncCell(op.Hrana)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* 4. Seznam kování a materiálový rozpis */}
      <div className="print-page-break-before mt-6 space-y-4">
        <h3 className="border-b border-slate-400 pb-1 text-sm font-bold text-slate-950">
          4. Seznam kování a materiálový rozpis
        </h3>

        <div className="space-y-1.5">
          <div className="text-xs font-bold text-slate-900">
            Seznam kování ({bom.hardware.length} položek)
          </div>
          {bom.hardware.length === 0 ? (
            <p className="text-xs text-slate-600">Žádné kování není vyžadováno.</p>
          ) : (
            <table className="print-table w-full border-collapse border border-slate-300 text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-400 bg-slate-100 text-[10px] uppercase text-slate-700">
                  <th className="w-7 border-r border-slate-300 px-1.5 py-1 text-center">☐</th>
                  <th className="border-r border-slate-300 px-2 py-1">Kód</th>
                  <th className="border-r border-slate-300 px-2 py-1">Název položky</th>
                  <th className="border-r border-slate-300 px-2 py-1">Kategorie</th>
                  <th className="border-r border-slate-300 px-2 py-1 text-right">Množství</th>
                  <th className="border-r border-slate-300 px-2 py-1 text-right">Cena/j. bez DPH</th>
                  <th className="border-r border-slate-300 px-2 py-1 text-right">Celkem bez DPH</th>
                  <th className="px-2 py-1 text-right">Celkem s 21% DPH</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 tabular-nums">
                {bom.hardware.map((line) => (
                  <tr key={line.code}>
                    <td className="border-r border-slate-200 px-1.5 py-1 text-center font-mono">
                      ☐
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 font-mono font-semibold">
                      {line.code}
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1">{line.name}</td>
                    <td className="border-r border-slate-200 px-2 py-1">{line.category}</td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right font-semibold">
                      {line.quantity} {line.unit}
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right">
                      {formatCurrencyCz(line.unitPriceExclVat)}
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right">
                      {formatCurrencyCz(line.totalPriceExclVat)}
                    </td>
                    <td className="px-2 py-1 text-right font-semibold">
                      {formatCurrencyCz(line.totalPriceInclVat)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="print-avoid-break space-y-1.5">
          <div className="text-xs font-bold text-slate-900">Rozpis deskového materiálu</div>
          <table className="print-table w-full border-collapse border border-slate-300 text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-400 bg-slate-100 text-[10px] uppercase text-slate-700">
                <th className="border-r border-slate-300 px-2 py-1">Materiál</th>
                <th className="border-r border-slate-300 px-2 py-1">Kat. / Tl.</th>
                <th className="border-r border-slate-300 px-2 py-1 text-right">Dílce</th>
                <th className="border-r border-slate-300 px-2 py-1 text-right">Čistá plocha</th>
                <th className="border-r border-slate-300 px-2 py-1 text-right">Odhad desek</th>
                <th className="border-r border-slate-300 px-2 py-1 text-right">Čistá cena s DPH</th>
                <th className="px-2 py-1 text-right">Celé desky s 21% DPH</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 tabular-nums">
              {bom.materials.map((mat) => {
                const wholeExcl =
                  mat.unit === 'bm'
                    ? mat.totalPriceExclVat
                    : mat.estimatedSheetsCount * mat.sheetAreaM2 * mat.unitPriceExclVat;
                const wholeIncl = wholeExcl * (1 + bom.totals.vatRate);
                return (
                  <tr key={mat.materialId}>
                    <td className="border-r border-slate-200 px-2 py-1 font-medium">{mat.name}</td>
                    <td className="border-r border-slate-200 px-2 py-1">
                      {mat.category} · {mat.thicknessMm} mm
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right">
                      {mat.panelCount} ks
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right">
                      {formatNumberCz(mat.netAreaM2, 2)} m²
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right">
                      {mat.estimatedSheetsCount} ks ({formatNumberCz(mat.sheetAreaM2, 2)} m²)
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right">
                      {formatCurrencyCz(mat.totalPriceInclVat)}
                    </td>
                    <td className="px-2 py-1 text-right font-semibold">
                      {formatCurrencyCz(wholeIncl)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="print-avoid-break space-y-1.5">
          <div className="text-xs font-bold text-slate-900">Rozpis ABS hran (bm)</div>
          {bom.edges.length === 0 ? (
            <p className="text-xs text-slate-600">Žádné ohraněné dílce.</p>
          ) : (
            <table className="print-table w-full border-collapse border border-slate-300 text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-400 bg-slate-100 text-[10px] uppercase text-slate-700">
                  <th className="border-r border-slate-300 px-2 py-1">Deskový materiál</th>
                  <th className="border-r border-slate-300 px-2 py-1 text-right">Tl. desky</th>
                  <th className="border-r border-slate-300 px-2 py-1 text-right">Tl. ABS</th>
                  <th className="border-r border-slate-300 px-2 py-1 text-right">Počet hran</th>
                  <th className="border-r border-slate-300 px-2 py-1 text-right">Čistá délka</th>
                  <th className="px-2 py-1 text-right">Odhad s přídavkem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 tabular-nums">
                {bom.edges.map((edge) => (
                  <tr
                    key={`${edge.materialId}-${edge.boardThicknessMm}-${edge.edgeThicknessMm}`}
                  >
                    <td className="border-r border-slate-200 px-2 py-1">{edge.materialName}</td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right">
                      {edge.boardThicknessMm} mm
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right font-semibold">
                      {edge.edgeThicknessMm} mm
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right">
                      {edge.edgedSidesCount}
                    </td>
                    <td className="border-r border-slate-200 px-2 py-1 text-right">
                      {formatNumberCz(edge.netLengthBm, 2)} bm
                    </td>
                    <td className="px-2 py-1 text-right font-semibold">
                      {formatNumberCz(edge.estimatedLengthBm, 2)} bm
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}

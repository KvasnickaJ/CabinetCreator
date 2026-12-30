import { useMemo, useState } from 'react';
import type { ProjectCalculationResult } from '../engine';
import {
  computeWholeBoardTotals,
  copyTextToClipboard,
  formatCurrencyCz,
  formatNumberCz,
} from '../utils/clipboard';
import {
  computeOrderEntryProgressStats,
  createEmptyOrderEntryProgress,
  type OrderEntryProgress,
} from '../utils/storage';

interface HardwareBomTabProps {
  calculation: ProjectCalculationResult;
  progress?: OrderEntryProgress;
  onToggleHardwareEntered?: (code: string) => void;
  onResetHardwareProgress?: () => void;
  onPrintDocumentation?: () => void;
}

export function HardwareBomTab({
  calculation,
  progress,
  onToggleHardwareEntered,
  onResetHardwareProgress,
  onPrintDocumentation,
}: HardwareBomTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [hideEntered, setHideEntered] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState<string | null>(null);
  const { bom } = calculation;
  const wholeTotals = computeWholeBoardTotals(bom);
  const safeProgress = progress ?? createEmptyOrderEntryProgress();

  const stats = useMemo(
    () =>
      computeOrderEntryProgressStats(
        calculation.cutList,
        bom.hardware,
        safeProgress,
      ),
    [calculation.cutList, bom.hardware, safeProgress],
  );

  const categories = useMemo(
    () =>
      Array.from(new Set(bom.hardware.map((h) => h.category))).sort((a, b) =>
        a.localeCompare(b, 'cs'),
      ),
    [bom.hardware],
  );

  const filteredHardware = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return bom.hardware.filter((line) => {
      if (categoryFilter !== 'ALL' && line.category !== categoryFilter) {
        return false;
      }
      if (hideEntered && safeProgress.enteredHardware[line.code]) {
        return false;
      }
      if (
        query &&
        !line.code.toLowerCase().includes(query) &&
        !line.name.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [bom.hardware, categoryFilter, hideEntered, safeProgress.enteredHardware, searchQuery]);

  const hwProgressPct =
    stats.totalHardwareCount > 0
      ? Math.round((stats.enteredHardwareCount / stats.totalHardwareCount) * 100)
      : 0;

  const handleCopy = async (label: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    setCopiedFeedback(
      ok
        ? `Zkopírováno (${label}): ${value.length > 48 ? `${value.slice(0, 48)}…` : value}`
        : 'Nepodařilo se zkopírovat do schránky.',
    );
  };

  return (
    <section className="space-y-4" aria-label="Seznam kování a materiálový rozpis">
      {/* Top price and rough material estimates */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-xs">
          <div className="text-xs font-medium text-emerald-800">
            Odhad celé desky + kování (s 21% DPH)
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums text-emerald-950">
            {formatCurrencyCz(wholeTotals.totalWholeBoardsAndHardwareInclVat)}
          </div>
          <div className="mt-1 text-[11px] text-emerald-900">
            Bez DPH: {formatCurrencyCz(wholeTotals.totalWholeBoardsAndHardwareExclVat)} (desky{' '}
            {formatCurrencyCz(wholeTotals.wholeBoardsExclVat)} + kování{' '}
            {formatCurrencyCz(bom.totals.hardwareExclVat)})
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs text-slate-500">Čistá plocha + kování (skladové)</div>
          <div className="mt-1 text-xl font-bold tabular-nums text-slate-900">
            {formatCurrencyCz(bom.totals.totalInclVat)}
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            Celkem bez DPH: {formatCurrencyCz(bom.totals.totalExclVat)} (s 21% DPH)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs text-slate-500">Deskový materiál (odhad)</div>
          <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
            {formatNumberCz(bom.totals.totalNetAreaM2, 2)} m² čisté
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            Hrubý odhad (+15 % prořez): {formatNumberCz(bom.totals.totalEstimatedGrossAreaM2, 2)} m²
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs text-slate-500">ABS hrany (odhad)</div>
          <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
            {formatNumberCz(bom.totals.totalNetEdgeLengthBm, 2)} bm čisté
          </div>
          <div className="mt-1 text-[11px] text-slate-600">
            Odhad s přídavkem (+40 mm/hrana):{' '}
            {formatNumberCz(bom.totals.totalEstimatedEdgeLengthBm, 2)} bm
          </div>
        </div>
      </div>

      {/* Pricing note from truhlarske-prirezy.cz */}
      <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950">
        <strong>Poznámka k ceně řezání a ABS hran (truhlarske-prirezy.cz):</strong> Portál
        nepublikuje pevný ceník za metr řezu ani za bm ABS hrany — cenu formátování, hran Hranipex i
        CNC operací spočítá online kalkulátor portálu až podle reálného nářezového plánu. U
        objednávkových dekorů se účtují celé tabule desek, u vybraných skladových dekorů (zeleně)
        pouze čistá plocha dílců.
      </div>

      {copiedFeedback && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-900"
        >
          {copiedFeedback}
        </div>
      )}

      {/* Hardware BOM table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="space-y-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Seznam kování ({bom.hardware.length} položek)
              </h2>
              <p className="text-xs text-slate-600">
                Přesné katalogové kódy pro vložení do košíku na truhlarske-prirezy.cz
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {bom.hardware.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      'Seznam kování',
                      bom.hardware.map((h) => `${h.code}\t${h.quantity}\t${h.name}`).join('\n'),
                    )
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Kopírovat celý seznam (TSV)
                </button>
              )}
              <button
                type="button"
                onClick={() => (onPrintDocumentation ? onPrintDocumentation() : window.print())}
                className="rounded-lg border border-emerald-700 bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Tisk dokumentace
              </button>
            </div>
          </div>

          {bom.hardware.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor="hw-search-input">
                  Hledat kování
                </label>
                <input
                  id="hw-search-input"
                  type="text"
                  aria-label="Hledat kování"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Hledat kód nebo název..."
                  className="w-48 rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                />

                <label className="sr-only" htmlFor="hw-category-select">
                  Filtr kategorie kování
                </label>
                <select
                  id="hw-category-select"
                  aria-label="Filtr kategorie kování"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                >
                  <option value="ALL">Všechny kategorie</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={hideEntered}
                    onChange={(e) => setHideEntered(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-700"
                  />
                  Skrýt zadané
                </label>

                <button
                  type="button"
                  onClick={() => onResetHardwareProgress?.()}
                  disabled={stats.enteredHardwareCount === 0}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Vynulovat stav zadání
                </button>
              </div>

              <div className="flex min-w-44 flex-col gap-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-700">
                    Zadáno kování:{' '}
                    <strong className="tabular-nums text-slate-900">
                      {stats.enteredHardwareCount} / {stats.totalHardwareCount}
                    </strong>
                  </span>
                  <span className="font-semibold tabular-nums text-emerald-800">
                    {hwProgressPct} %
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Průběh zadání kování"
                  aria-valuenow={hwProgressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200"
                >
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-200"
                    style={{ width: `${hwProgressPct}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {bom.hardware.length === 0 ? (
          <div className="p-4 text-xs text-slate-500">
            Pro aktuální konfiguraci není vyžadováno žádné kování (např. kolíky zalisované z výroby
            bez nožek).
          </div>
        ) : filteredHardware.length === 0 ? (
          <div className="p-4 text-xs text-slate-600">
            {hideEntered &&
            stats.enteredHardwareCount === stats.totalHardwareCount &&
            !searchQuery.trim() &&
            categoryFilter === 'ALL'
              ? `Všechno kování je označené jako zadané (${stats.enteredHardwareCount} / ${stats.totalHardwareCount}).`
              : 'Žádné kování neodpovídá zvolenému filtru.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <th className="w-14 px-3 py-2 text-center">Zadáno</th>
                  <th className="px-3 py-2">Kód katalogu</th>
                  <th className="px-3 py-2">Název položky</th>
                  <th className="px-3 py-2">Kategorie</th>
                  <th className="px-3 py-2">Množství</th>
                  <th className="px-3 py-2">Cena / j. bez DPH</th>
                  <th className="px-3 py-2">Celkem bez DPH</th>
                  <th className="px-3 py-2">Celkem s 21% DPH</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {filteredHardware.map((line) => {
                  const isEntered = Boolean(safeProgress.enteredHardware[line.code]);
                  return (
                    <tr
                      key={line.code}
                      className={
                        isEntered
                          ? 'bg-emerald-50/40 text-slate-500 transition-colors'
                          : 'hover:bg-slate-50'
                      }
                    >
                      <td className="px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={isEntered}
                          onChange={() => onToggleHardwareEntered?.(line.code)}
                          aria-label={`Zadáno kování ${line.code}`}
                          className="h-4 w-4 cursor-pointer accent-emerald-700"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-900">
                            {line.code}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(`Kód ${line.code}`, line.code)}
                            aria-label={`Kopírovat kód ${line.code}`}
                            className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100"
                          >
                            Kop. kód
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={
                              isEntered
                                ? 'font-medium text-slate-500 line-through decoration-emerald-600/60'
                                : 'font-medium text-slate-900'
                            }
                          >
                            {line.name}
                          </span>
                          {isEntered && (
                            <span className="rounded border border-emerald-300 bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                              Zadáno
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-slate-600">{line.category}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {line.quantity} {line.unit}
                      </td>
                      <td className="px-3 py-2">{formatCurrencyCz(line.unitPriceExclVat)}</td>
                      <td className="px-3 py-2 font-medium">
                        {formatCurrencyCz(line.totalPriceExclVat)}
                      </td>
                      <td className="px-3 py-2 font-semibold text-emerald-900">
                        {formatCurrencyCz(line.totalPriceInclVat)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Materials BOM table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">
            Rozpis deskového materiálu (celé tabule vs čistá plocha)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                <th className="px-3 py-2">Materiál</th>
                <th className="px-3 py-2">Kat. / Tl.</th>
                <th className="px-3 py-2">Dílce</th>
                <th className="px-3 py-2">Čistá plocha</th>
                <th className="px-3 py-2">Odhad desek</th>
                <th className="px-3 py-2">Čistá cena s DPH</th>
                <th className="px-3 py-2">Celé desky s 21% DPH</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {bom.materials.map((mat) => {
                const wholeExcl =
                  mat.unit === 'bm'
                    ? mat.totalPriceExclVat
                    : mat.estimatedSheetsCount * mat.sheetAreaM2 * mat.unitPriceExclVat;
                const wholeIncl = wholeExcl * (1 + bom.totals.vatRate);
                return (
                  <tr key={mat.materialId} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-medium text-slate-900">{mat.name}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {mat.category} · {mat.thicknessMm} mm
                    </td>
                    <td className="px-3 py-2">{mat.panelCount} ks</td>
                    <td className="px-3 py-2 font-medium">
                      {formatNumberCz(mat.netAreaM2, 2)} m²
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {mat.estimatedSheetsCount} ks ({formatNumberCz(mat.sheetAreaM2, 2)} m²/deska)
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {formatCurrencyCz(mat.totalPriceInclVat)}
                    </td>
                    <td className="px-3 py-2 font-semibold text-emerald-900">
                      {formatCurrencyCz(wholeIncl)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edge Banding BOM table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h3 className="text-sm font-bold text-slate-900">Rozpis ABS hran (bm)</h3>
        </div>
        {bom.edges.length === 0 ? (
          <div className="p-4 text-xs text-slate-500">Žádné ohraněné dílce.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <th className="px-3 py-2">Deskový materiál</th>
                  <th className="px-3 py-2">Tl. desky</th>
                  <th className="px-3 py-2">Tl. ABS hrany</th>
                  <th className="px-3 py-2">Ohraněných stran</th>
                  <th className="px-3 py-2">Čistá délka</th>
                  <th className="px-3 py-2">Odhad s přídavkem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {bom.edges.map((edge) => (
                  <tr
                    key={`${edge.materialId}-${edge.boardThicknessMm}-${edge.edgeThicknessMm}`}
                    className="hover:bg-slate-50"
                  >
                    <td className="px-3 py-2 font-medium text-slate-900">{edge.materialName}</td>
                    <td className="px-3 py-2">{edge.boardThicknessMm} mm</td>
                    <td className="px-3 py-2 font-semibold">{edge.edgeThicknessMm} mm</td>
                    <td className="px-3 py-2">{edge.edgedSidesCount}</td>
                    <td className="px-3 py-2 font-medium">
                      {formatNumberCz(edge.netLengthBm, 2)} bm
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {formatNumberCz(edge.estimatedLengthBm, 2)} bm
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

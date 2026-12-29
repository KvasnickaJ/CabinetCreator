import { useState } from 'react';
import type { ProjectCalculationResult } from '../engine';
import type { CabinetConfig, Project } from '../types/cabinet';

interface CabinetListProps {
  project: Project;
  calculation: ProjectCalculationResult;
  selectedCabinetId: string;
  onSelectCabinet: (cabinetId: string) => void;
  onAddCabinet: () => void;
  onDuplicateCabinet: (cabinetId: string) => void;
  onDeleteCabinet: (cabinetId: string) => void;
}

type PendingAction =
  | { kind: 'duplicate'; cabinet: CabinetConfig }
  | { kind: 'delete'; cabinet: CabinetConfig }
  | null;

export function CabinetList({
  project,
  calculation,
  selectedCabinetId,
  onSelectCabinet,
  onAddCabinet,
  onDuplicateCabinet,
  onDeleteCabinet,
}: CabinetListProps) {
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  const handleConfirmAction = () => {
    if (!pendingAction) return;
    if (pendingAction.kind === 'duplicate') {
      onDuplicateCabinet(pendingAction.cabinet.id);
    } else {
      onDeleteCabinet(pendingAction.cabinet.id);
    }
    setPendingAction(null);
  };

  return (
    <>
      <nav
        aria-label="Správa skříněk v projektu"
        className="mx-auto flex w-full max-w-[1600px] shrink-0 items-end gap-1 overflow-x-auto px-3 pt-2 whitespace-nowrap sm:px-4"
      >
        <span className="mr-1 shrink-0 pb-1.5 text-[11px] font-semibold text-slate-500">
          Skříňky v projektu ({project.cabinets.length}):
        </span>

        {project.cabinets.map((cabinet: CabinetConfig) => {
          const calc = calculation.cabinets.find((c) => c.cabinet.id === cabinet.id);
          const isSelected = cabinet.id === selectedCabinetId;
          const errCount = calc?.validation.errors.length ?? 0;

          return (
            <div
              key={cabinet.id}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-t-lg border border-b-0 px-2.5 py-1.5 text-xs transition ${
                isSelected
                  ? 'relative z-10 -mb-px border-slate-300 bg-white pb-[7px] text-slate-900 shadow-2xs'
                  : 'border-slate-300/70 bg-slate-200/70 text-slate-700 hover:bg-white/80'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectCabinet(cabinet.id)}
                aria-pressed={isSelected}
                title={`${cabinet.name} (${cabinet.widthMm} × ${cabinet.heightMm} × ${cabinet.depthMm} mm)`}
                className="inline-flex items-center gap-1.5 whitespace-nowrap focus:outline-none"
              >
                <span className="font-semibold">{cabinet.name}</span>
                {cabinet.quantity > 1 && (
                  <span className="rounded bg-slate-100 px-1 py-0.2 text-[10px] font-semibold tabular-nums text-slate-600">
                    {cabinet.quantity} ks
                  </span>
                )}
                {errCount > 0 && (
                  <span className="rounded bg-rose-100 px-1 text-[10px] font-semibold text-rose-800">
                    {errCount}!
                  </span>
                )}
              </button>

              <span className="h-3 w-px bg-slate-300" />

              <button
                type="button"
                onClick={() => setPendingAction({ kind: 'duplicate', cabinet })}
                title="Duplikovat skříňku"
                aria-label={`Duplikovat ${cabinet.name}`}
                className="inline-flex items-center justify-center rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <svg
                  viewBox="0 0 16 16"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  aria-hidden="true"
                >
                  <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" />
                  <path d="M10.5 5.5V3.7A1.2 1.2 0 0 0 9.3 2.5H3.7A1.2 1.2 0 0 0 2.5 3.7v5.6a1.2 1.2 0 0 0 1.2 1.2h1.8" />
                </svg>
              </button>
              <button
                type="button"
                disabled={project.cabinets.length <= 1}
                onClick={() => setPendingAction({ kind: 'delete', cabinet })}
                title="Smazat skříňku"
                aria-label={`Smazat ${cabinet.name}`}
                className="rounded px-1 py-0.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-35"
              >
                ×
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={onAddCabinet}
          className="mb-1 ml-1 shrink-0 rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-white hover:bg-emerald-800"
        >
          + Přidat skříňku
        </button>
      </nav>

      {pendingAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={
            pendingAction.kind === 'duplicate' ? 'Potvrzení duplikace skříňky' : 'Potvrzení smazání skříňky'
          }
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-xl">
            <h2 className="text-sm font-bold text-slate-900">
              {pendingAction.kind === 'duplicate' ? 'Duplikovat skříňku?' : 'Smazat skříňku?'}
            </h2>
            <p className="mt-1.5 text-xs text-slate-600">
              {pendingAction.kind === 'duplicate'
                ? `Opravdu chcete vytvořit kopii skříňky „${pendingAction.cabinet.name}“?`
                : `Opravdu chcete trvale odstranit skříňku „${pendingAction.cabinet.name}“ z projektu?`}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Zrušit
              </button>
              <button
                type="button"
                onClick={handleConfirmAction}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white ${
                  pendingAction.kind === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {pendingAction.kind === 'duplicate' ? 'Ano, duplikovat' : 'Ano, smazat'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

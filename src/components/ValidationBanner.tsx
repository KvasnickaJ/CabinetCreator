import type { ValidationIssue, ValidationResult } from '../engine';

interface ValidationBannerProps {
  validation: ValidationResult;
  cabinetId?: string;
  panelId?: string;
  title?: string;
  compact?: boolean;
  onSelectPanel?: (panelId: string) => void;
}

function filterIssues(
  issues: ValidationIssue[],
  cabinetId?: string,
  panelId?: string,
): ValidationIssue[] {
  return issues.filter((issue) => {
    if (panelId) {
      if (issue.panelId) return issue.panelId === panelId;
      return false;
    }
    if (cabinetId && issue.cabinetId) {
      return issue.cabinetId === cabinetId;
    }
    return true;
  });
}

export function ValidationBanner({
  validation,
  cabinetId,
  panelId,
  title = 'Kontrola vyrobitelnosti (CNC a formáty)',
  compact = false,
  onSelectPanel,
}: ValidationBannerProps) {
  const errors = filterIssues(validation.errors, cabinetId, panelId);
  const warnings = filterIssues(validation.warnings, cabinetId, panelId);

  if (errors.length === 0 && warnings.length === 0) {
    if (compact) return null;
    return (
      <div
        role="status"
        className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900"
      >
        <span className="font-medium">
          ✓ {title}: bez chyb a kolizí (připraveno pro truhlarske-prirezy.cz)
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2" role="region" aria-label={title}>
      {errors.length > 0 && (
        <div
          role="alert"
          className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-950"
        >
          <div className="flex items-center justify-between font-semibold text-rose-900">
            <span>Chyby kontroly ({errors.length})</span>
            <span className="text-[11px] uppercase tracking-wide text-rose-700">Nutno opravit</span>
          </div>
          <ul className="mt-1.5 space-y-1">
            {errors.map((issue, idx) => (
              <li key={`${issue.code}-${issue.panelId ?? 'global'}-${idx}`} className="flex items-start justify-between gap-2">
                <span>
                  <code className="mr-1.5 rounded bg-rose-100 px-1 py-0.5 font-mono text-[10px] text-rose-800">
                    {issue.code}
                  </code>
                  {issue.message}
                </span>
                {issue.panelId && onSelectPanel && (
                  <button
                    type="button"
                    onClick={() => onSelectPanel(issue.panelId!)}
                    className="shrink-0 font-medium text-rose-800 underline hover:text-rose-950"
                  >
                    Zobrazit dílec
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {warnings.length > 0 && (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
        >
          <div className="font-semibold text-amber-900">
            Upozornění ({warnings.length})
          </div>
          <ul className="mt-1.5 space-y-1">
            {warnings.map((issue, idx) => (
              <li key={`${issue.code}-${issue.panelId ?? 'global'}-${idx}`} className="flex items-start justify-between gap-2">
                <span>
                  <code className="mr-1.5 rounded bg-amber-100 px-1 py-0.5 font-mono text-[10px] text-amber-800">
                    {issue.code}
                  </code>
                  {issue.message}
                </span>
                {issue.panelId && onSelectPanel && (
                  <button
                    type="button"
                    onClick={() => onSelectPanel(issue.panelId!)}
                    className="shrink-0 font-medium text-amber-900 underline hover:text-amber-950"
                  >
                    Zobrazit dílec
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

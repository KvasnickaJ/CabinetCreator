import type { CncOperation, PanelCncEdges } from '../types/cabinet';
import type { ProjectBomSummary } from '../engine';

export interface WholeBoardBomTotals {
  wholeBoardsExclVat: number;
  wholeBoardsInclVat: number;
  totalWholeBoardsAndHardwareExclVat: number;
  totalWholeBoardsAndHardwareInclVat: number;
}

function roundCzk(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computeWholeBoardTotals(bom: ProjectBomSummary): WholeBoardBomTotals {
  let wholeBoardsExclVat = 0;
  for (const mat of bom.materials) {
    if (mat.unit === 'bm') {
      wholeBoardsExclVat += mat.totalPriceExclVat;
    } else {
      wholeBoardsExclVat += roundCzk(
        mat.estimatedSheetsCount * mat.sheetAreaM2 * mat.unitPriceExclVat,
      );
    }
  }
  const roundedBoardsExcl = roundCzk(wholeBoardsExclVat);
  const roundedBoardsIncl = roundCzk(roundedBoardsExcl * (1 + bom.totals.vatRate));
  const totalExcl = roundCzk(roundedBoardsExcl + bom.totals.hardwareExclVat);
  const totalIncl = roundCzk(totalExcl * (1 + bom.totals.vatRate));

  return {
    wholeBoardsExclVat: roundedBoardsExcl,
    wholeBoardsInclVat: roundedBoardsIncl,
    totalWholeBoardsAndHardwareExclVat: totalExcl,
    totalWholeBoardsAndHardwareInclVat: totalIncl,
  };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function formatNumberCz(value: number, decimals = 2): string {
  const rounded = Number(value.toFixed(decimals));
  return rounded.toLocaleString('cs-CZ', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

export function formatCurrencyCz(value: number): string {
  return `${value.toLocaleString('cs-CZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} Kč`;
}

export function formatEdgesSummary(edges: PanelCncEdges): string {
  return `${edges.hrana1Mm} / ${edges.hrana2Mm} / ${edges.hrana3Mm} / ${edges.hrana4Mm}`;
}

export function formatEdgesForCopy(edges: PanelCncEdges): string {
  return `${edges.hrana1Mm}\t${edges.hrana2Mm}\t${edges.hrana3Mm}\t${edges.hrana4Mm}`;
}

export function formatCncCell(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

export function formatCncRowForCopy(op: CncOperation): string {
  return [
    op.Plocha,
    op.Typ,
    op.Ø ?? '',
    op.X,
    op.Y,
    op.Z ?? '',
    op.Šířka ?? '',
    op['d / hl'] ?? '',
    op.Hrana ?? '',
  ].join('\t');
}

export function formatCncTableForCopy(operations: CncOperation[]): string {
  return operations.map(formatCncRowForCopy).join('\n');
}

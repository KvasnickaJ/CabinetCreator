import { useId, useMemo, useState } from 'react';
import type { MaterialCategory, MaterialItem } from '../types/cabinet';

interface MaterialPickerProps {
  isOpen: boolean;
  title: string;
  materials: MaterialItem[];
  selectedMaterialId: number;
  initialThicknessFilter?: number | 'ALL';
  onSelect: (material: MaterialItem) => void;
  onClose: () => void;
}

interface DecorVisualSpec {
  baseColor: string;
  accentColor: string;
  kind: 'wood' | 'stone' | 'raw' | 'uni';
}

interface SurfaceStructureSpec {
  code: string;
  label: string;
  pattern: 'pores' | 'pebble' | 'gloss' | 'raw' | 'matte';
}

const MATERIAL_CATEGORIES: MaterialCategory[] = [
  'DTDL',
  'DTDS',
  'HDF',
  'HPL',
  'MDF',
  'MDFL',
  'PD',
  'PT',
  'PV',
  'SPÁROVKA',
  'ZAS',
];

function formatGrainDirection(dir: MaterialItem['defaultGrainDirection']): string {
  return dir === 'po-delce' ? 'Po délce' : 'Libovolně';
}

function resolveDecorVisual(material: MaterialItem): DecorVisualSpec {
  const n = material.name.toLowerCase();
  const code = (material.decorCode ?? '').toLowerCase();

  if (n.includes('čern') || code.includes('u999')) {
    return { baseColor: '#1e293b', accentColor: '#334155', kind: 'uni' };
  }
  if (n.includes('antracit') || n.includes('grafit') || code.includes('u963') || code.includes('u961')) {
    return { baseColor: '#475569', accentColor: '#64748b', kind: 'uni' };
  }
  if (n.includes('šed') || code.includes('u708') || code.includes('u732') || code.includes('u727')) {
    return { baseColor: '#cbd5e1', accentColor: '#94a3b8', kind: 'uni' };
  }
  if (n.includes('kašmír') || n.includes('béž') || code.includes('u702') || code.includes('u201')) {
    return { baseColor: '#d6cfc2', accentColor: '#bfb5a4', kind: 'uni' };
  }
  if (n.includes('beton') || n.includes('kámen') || n.includes('mramor') || code.startsWith('f')) {
    return { baseColor: '#9ca3af', accentColor: '#6b7280', kind: 'stone' };
  }
  if (n.includes('ořech') || code.includes('h3734') || n.includes('tmav')) {
    return { baseColor: '#7c5338', accentColor: '#5c3b25', kind: 'wood' };
  }
  if (n.includes('dub') || n.includes('halifax') || n.includes('bardolino') || code.startsWith('h1')) {
    return { baseColor: '#c7a47b', accentColor: '#9f7b52', kind: 'wood' };
  }
  if (n.includes('buk') || n.includes('javor') || n.includes('bříza') || n.includes('smrk') || n.includes('borovice')) {
    return { baseColor: '#dfc096', accentColor: '#bc9665', kind: 'wood' };
  }
  if (material.category === 'DTDS' || material.category === 'PT' || n.includes('surov')) {
    return { baseColor: '#cbb28a', accentColor: '#a68b60', kind: 'raw' };
  }
  if (n.includes('bíl') || code.includes('w960') || code.includes('w980') || code.includes('w1000')) {
    return { baseColor: '#f8fafc', accentColor: '#e2e8f0', kind: 'uni' };
  }
  if (material.defaultGrainDirection === 'po-delce') {
    return { baseColor: '#c5a076', accentColor: '#9a734a', kind: 'wood' };
  }
  return { baseColor: '#e2e8f0', accentColor: '#cbd5e1', kind: 'uni' };
}

function resolveSurfaceStructure(material: MaterialItem): SurfaceStructureSpec {
  const match = material.name.match(/\b(ST\d{1,2}|SM|PE|BS|HG|PG|PR|SU|VL|MAT)\b/i);
  const rawCode = match ? match[1].toUpperCase() : null;
  const n = material.name.toLowerCase();

  if (rawCode === 'HG' || rawCode === 'PG' || n.includes('lesk')) {
    return { code: rawCode ?? 'LESK', label: 'Vysoký lesk', pattern: 'gloss' };
  }
  if (rawCode === 'PE' || n.includes('perlič')) {
    return { code: 'PE', label: 'Perlička (jemná)', pattern: 'pebble' };
  }
  if (rawCode && /^ST(10|12|22|28|36|37|38|40)$/.test(rawCode)) {
    return { code: rawCode, label: `Struktura ${rawCode} (pór)`, pattern: 'pores' };
  }
  if (rawCode === 'ST9' || rawCode === 'SM' || rawCode === 'MAT') {
    return { code: rawCode, label: `Hladká matná (${rawCode})`, pattern: 'matte' };
  }
  if (rawCode === 'BS') {
    return { code: 'BS', label: 'Kancelářská struktura', pattern: 'pebble' };
  }
  if (material.category === 'DTDS' || material.category === 'MDF' || n.includes('surov')) {
    return { code: rawCode ?? 'SUROVÁ', label: 'Surový broušený povrch', pattern: 'raw' };
  }
  if (material.defaultGrainDirection === 'po-delce') {
    return { code: rawCode ?? 'DŘEVO', label: 'Struktura dřeva', pattern: 'pores' };
  }
  return { code: rawCode ?? 'STD', label: 'Standardní hladký povrch', pattern: 'matte' };
}

interface SwatchSvgProps {
  kind: 'texture' | 'structure';
  material: MaterialItem;
  decor: DecorVisualSpec;
  structure: SurfaceStructureSpec;
  gradId: string;
  className: string;
  ariaHidden?: boolean;
}

function MaterialSwatchSvg({
  kind,
  material,
  decor,
  structure,
  gradId,
  className,
  ariaHidden,
}: SwatchSvgProps) {
  if (kind === 'texture') {
    return (
      <svg
        viewBox="0 0 64 44"
        className={className}
        role={ariaHidden ? undefined : 'img'}
        aria-hidden={ariaHidden || undefined}
        aria-label={ariaHidden ? undefined : `Textura materiálu ${material.name}`}
      >
        {!ariaHidden && <title>{`Textura / dekor: ${material.name}`}</title>}
        <rect x="0" y="0" width="64" height="44" fill={decor.baseColor} />
        {decor.kind === 'wood' && (
          <g stroke={decor.accentColor} strokeOpacity="0.6" fill="none">
            <path d="M0 7 Q20 5 40 8 T64 7" strokeWidth="1.2" />
            <path d="M0 15 Q16 18 36 14 T64 16" strokeWidth="1" />
            <path d="M0 24 Q24 21 44 25 T64 23" strokeWidth="1.4" />
            <path d="M0 33 Q18 36 42 32 T64 34" strokeWidth="1" />
            <ellipse cx="44" cy="24" rx="6" ry="2.2" strokeWidth="0.9" />
          </g>
        )}
        {decor.kind === 'stone' && (
          <g fill={decor.accentColor} fillOpacity="0.45">
            <circle cx="12" cy="11" r="2" />
            <circle cx="28" cy="19" r="3" />
            <circle cx="48" cy="10" r="1.8" />
            <circle cx="20" cy="34" r="2.5" />
            <circle cx="52" cy="31" r="3.2" />
            <circle cx="38" cy="28" r="1.6" />
          </g>
        )}
        {decor.kind === 'raw' && (
          <g stroke={decor.accentColor} strokeOpacity="0.45" strokeWidth="0.9">
            <line x1="6" y1="8" x2="18" y2="11" />
            <line x1="25" y1="18" x2="39" y2="16" />
            <line x1="42" y1="30" x2="57" y2="33" />
            <line x1="10" y1="31" x2="21" y2="28" />
          </g>
        )}
        {decor.kind === 'uni' && (
          <rect x="0" y="0" width="64" height="44" fill={decor.accentColor} fillOpacity="0.16" />
        )}
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 64 44"
      className={className}
      role={ariaHidden ? undefined : 'img'}
      aria-hidden={ariaHidden || undefined}
      aria-label={ariaHidden ? undefined : `Struktura povrchu ${structure.label}`}
    >
      {!ariaHidden && <title>{`Struktura povrchu: ${structure.label}`}</title>}
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.45" />
          <stop offset="50%" stopColor="#94a3b8" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#0f172a" stopOpacity="0.22" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="44" fill="#e2e8f0" />
      <rect x="0" y="0" width="64" height="44" fill={`url(#${gradId})`} />

      {structure.pattern === 'pores' && (
        <g stroke="#475569" strokeOpacity="0.55" strokeWidth="1">
          <line x1="2" y1="6" x2="62" y2="6" strokeDasharray="7 3 12 2" />
          <line x1="4" y1="12" x2="60" y2="12" strokeDasharray="10 4 6 3" />
          <line x1="2" y1="18" x2="62" y2="18" strokeDasharray="5 2 14 3" />
          <line x1="6" y1="24" x2="58" y2="24" strokeDasharray="12 3 8 2" />
          <line x1="2" y1="30" x2="62" y2="30" strokeDasharray="8 4 10 3" />
          <line x1="4" y1="36" x2="60" y2="36" strokeDasharray="11 2 7 4" />
        </g>
      )}

      {structure.pattern === 'pebble' && (
        <g fill="#475569" fillOpacity="0.42">
          {[8, 18, 28, 38, 48, 56].map((x) =>
            [8, 17, 26, 35].map((y) => (
              <circle key={`${x}-${y}`} cx={x + ((y / 9) % 2) * 3} cy={y} r="1.4" />
            )),
          )}
        </g>
      )}

      {structure.pattern === 'gloss' && (
        <polygon points="8,0 26,0 50,44 32,44" fill="#ffffff" fillOpacity="0.72" />
      )}

      {structure.pattern === 'raw' && (
        <g stroke="#64748b" strokeOpacity="0.5" strokeWidth="0.9">
          <line x1="4" y1="10" x2="22" y2="16" />
          <line x1="28" y1="8" x2="48" y2="5" />
          <line x1="12" y1="26" x2="34" y2="23" />
          <line x1="40" y1="28" x2="58" y2="35" />
          <line x1="8" y1="38" x2="29" y2="34" />
        </g>
      )}

      {structure.pattern === 'matte' && (
        <g stroke="#64748b" strokeOpacity="0.22" strokeWidth="0.8">
          <line x1="0" y1="11" x2="64" y2="11" />
          <line x1="0" y1="22" x2="64" y2="22" />
          <line x1="0" y1="33" x2="64" y2="33" />
        </g>
      )}

      <rect x="2" y="29" width="38" height="13" rx="2" fill="#0f172a" fillOpacity="0.72" />
      <text x="21" y="38.5" textAnchor="middle" fontSize="8" fontWeight="700" fill="#ffffff">
        {structure.code}
      </text>
    </svg>
  );
}

interface MaterialSampleSwatchesProps {
  material: MaterialItem;
  size?: 'sm' | 'md';
}

export function MaterialSampleSwatches({
  material,
  size = 'sm',
}: MaterialSampleSwatchesProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const decor = resolveDecorVisual(material);
  const structure = resolveSurfaceStructure(material);
  const boxClass = size === 'md' ? 'h-12 w-16' : 'h-9 w-12';

  const [zoomState, setZoomState] = useState<{
    kind: 'texture' | 'structure';
    top: number;
    left: number;
  } | null>(null);

  const openZoom = (kind: 'texture' | 'structure', target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    const popupW = 224;
    const popupH = 200;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

    const placeRight = rect.right + 10 + popupW <= vw - 12;
    const left = placeRight
      ? Math.max(12, rect.right + 10)
      : Math.max(12, rect.left - popupW - 10);
    const top = Math.max(12, Math.min(vh - popupH - 12, rect.top - 16));

    setZoomState({ kind, top, left });
  };

  return (
    <div
      className="relative flex shrink-0 items-center gap-1.5"
      aria-label={`Vzorky materiálu ${material.name}`}
    >
      <figure
        className="flex cursor-zoom-in flex-col items-center"
        tabIndex={0}
        onMouseEnter={(e) => openZoom('texture', e.currentTarget)}
        onMouseLeave={() => setZoomState(null)}
        onFocus={(e) => openZoom('texture', e.currentTarget)}
        onBlur={() => setZoomState(null)}
      >
        <MaterialSwatchSvg
          kind="texture"
          material={material}
          decor={decor}
          structure={structure}
          gradId={`sheen-sm-${uid}`}
          className={`${boxClass} rounded border border-slate-300 shadow-2xs transition hover:border-emerald-600`}
        />
        <figcaption className="mt-0.5 text-[9px] font-medium text-slate-500">
          Textura
        </figcaption>
      </figure>

      <figure
        className="flex cursor-zoom-in flex-col items-center"
        tabIndex={0}
        onMouseEnter={(e) => openZoom('structure', e.currentTarget)}
        onMouseLeave={() => setZoomState(null)}
        onFocus={(e) => openZoom('structure', e.currentTarget)}
        onBlur={() => setZoomState(null)}
      >
        <MaterialSwatchSvg
          kind="structure"
          material={material}
          decor={decor}
          structure={structure}
          gradId={`sheen-sm-${uid}`}
          className={`${boxClass} rounded border border-slate-300 shadow-2xs transition hover:border-emerald-600`}
        />
        <figcaption className="mt-0.5 text-[9px] font-medium text-slate-500">
          Struktura
        </figcaption>
      </figure>

      {zoomState && (
        <div
          role="tooltip"
          style={{ top: zoomState.top, left: zoomState.left }}
          className="pointer-events-none fixed z-[70] w-56 rounded-xl border border-slate-300 bg-white p-2.5 shadow-2xl"
        >
          <div className="mb-1.5 text-[11px] font-bold text-slate-900">
            {zoomState.kind === 'texture'
              ? 'Zvětšená textura dekoru'
              : `Struktura povrchu: ${structure.label}`}
          </div>
          <MaterialSwatchSvg
            kind={zoomState.kind}
            material={material}
            decor={decor}
            structure={structure}
            gradId={`sheen-lg-${uid}`}
            className="h-36 w-full rounded-lg border border-slate-300"
            ariaHidden
          />
          <div className="mt-1.5 text-[10px] leading-tight text-slate-600">
            {material.name}
          </div>
        </div>
      )}
    </div>
  );
}

export function MaterialPicker({
  isOpen,
  title,
  materials,
  selectedMaterialId,
  initialThicknessFilter = 'ALL',
  onSelect,
  onClose,
}: MaterialPickerProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MaterialCategory | 'ALL'>('ALL');
  const [thicknessFilter, setThicknessFilter] = useState<string>(
    initialThicknessFilter === 'ALL' ? 'ALL' : String(initialThicknessFilter),
  );
  const [hideUnavailable, setHideUnavailable] = useState(false);

  const uniqueThicknesses = useMemo(() => {
    const set = new Set<number>();
    for (const item of materials) {
      set.add(item.thicknessMm);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [materials]);

  const filteredMaterials = useMemo(() => {
    const q = query.trim().toLowerCase();
    const targetThickness = thicknessFilter === 'ALL' ? null : Number(thicknessFilter);

    return materials.filter((item) => {
      if (hideUnavailable && !item.available) return false;
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (targetThickness !== null && Math.abs(item.thicknessMm - targetThickness) > 1e-4) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.decorCode?.toLowerCase().includes(q) ?? false) ||
        (item.manufacturer?.toLowerCase().includes(q) ?? false) ||
        String(item.id).includes(q)
      );
    });
  }, [materials, query, categoryFilter, thicknessFilter, hideUnavailable]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500">
              Vyhledávejte podle názvu, kódu dekoru nebo výrobce · najetím myší na náhled vzorku
              zobrazíte zvětšení (textura dekoru a struktura povrchu)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Zavřít
          </button>
        </div>

        <div className="space-y-3 border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Hledat název, dekor (např. W960, H1145) nebo výrobce..."
              aria-label="Hledat materiál"
              className="min-w-60 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-emerald-600 focus:outline-none"
            />
            <select
              value={thicknessFilter}
              onChange={(e) => setThicknessFilter(e.target.value)}
              aria-label="Filtr tloušťky"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="ALL">Všechny tloušťky</option>
              {uniqueThicknesses.map((t) => (
                <option key={t} value={String(t)}>
                  {t} mm
                </option>
              ))}
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as MaterialCategory | 'ALL')}
              aria-label="Filtr kategorie materiálu"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="ALL">Všechny kategorie</option>
              {MATERIAL_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={hideUnavailable}
                onChange={(e) => setHideUnavailable(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-700"
              />
              Skrýt NEDOSTUPNÉ
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-500">Rychlá tloušťka:</span>
              {(['ALL', 18, 18.6, 16, 12, 3] as const).map((preset) => {
                const key = String(preset);
                const active = thicknessFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setThicknessFilter(key)}
                    className={`rounded px-2 py-0.5 font-medium transition ${
                      active
                        ? 'bg-emerald-700 text-white'
                        : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset === 'ALL' ? 'Vše' : `${preset} mm`}
                  </button>
                );
              })}
            </div>
            <span>Nalezeno {filteredMaterials.length} materiálů</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3">
          {filteredMaterials.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Žádný materiál neodpovídá zadaným filtrům.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-slate-200 text-slate-500 uppercase">
                  <th className="px-2 py-2">Vzorek (Textura + Struktura)</th>
                  <th className="px-2 py-2">Název / Dekor</th>
                  <th className="px-2 py-2">Kat.</th>
                  <th className="px-2 py-2">Tl.</th>
                  <th className="px-2 py-2">Formát (mm)</th>
                  <th className="px-2 py-2">Vlákna</th>
                  <th className="px-2 py-2">Cena bez DPH</th>
                  <th className="px-2 py-2">Stav</th>
                  <th className="px-2 py-2 text-right">Akce</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMaterials.slice(0, 150).map((item) => {
                  const isCurrent = item.id === selectedMaterialId;
                  return (
                    <tr
                      key={item.id}
                      className={isCurrent ? 'bg-emerald-50' : 'hover:bg-slate-50'}
                    >
                      <td className="px-2 py-2">
                        <MaterialSampleSwatches material={item} size="sm" />
                      </td>
                      <td className="px-2 py-2">
                        <div className="font-medium text-slate-900">
                          {item.name}
                          {item.isFeatured && (
                            <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                              Doporučený
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          ID {item.id}
                          {item.manufacturer ? ` · ${item.manufacturer}` : ''}
                          {item.decorCode ? ` · dekor ${item.decorCode}` : ''}
                        </div>
                      </td>
                      <td className="px-2 py-2 font-medium text-slate-700">{item.category}</td>
                      <td className="px-2 py-2 tabular-nums font-medium">{item.thicknessMm} mm</td>
                      <td className="px-2 py-2 tabular-nums text-slate-600">
                        {item.maxX} × {item.maxY}
                      </td>
                      <td className="px-2 py-2 text-slate-600">
                        {formatGrainDirection(item.defaultGrainDirection)}
                      </td>
                      <td className="px-2 py-2 tabular-nums font-medium text-slate-900">
                        {item.priceExclVat} Kč / {item.unit}
                      </td>
                      <td className="px-2 py-2">
                        {item.available ? (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">
                            Dostupný
                          </span>
                        ) : (
                          <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700">
                            NEDOSTUPNÉ
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            onSelect(item);
                            onClose();
                          }}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            isCurrent
                              ? 'bg-emerald-700 text-white'
                              : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                          }`}
                        >
                          {isCurrent ? 'Vybráno' : 'Vybrat'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {filteredMaterials.length > 150 && (
            <p className="mt-2 text-center text-[11px] text-slate-500">
              Zobrazeno prvních 150 položek — upřesněte hledání pro zúžení výběru.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import materialsData from './data/materials.json';
import hardwareData from './data/hardware.json';
import {
  DEFAULT_DOWEL_EDGE_DEPTH_MM,
  DEFAULT_HARDWARE_PROFILES,
  resolveProfileHardwareItems,
} from './data/hardwareProfiles';
import {
  CNC_TABLE_HEADERS,
  type HardwareCategory,
  type HardwareItem,
  type MaterialCategory,
  type MaterialItem,
} from './types/cabinet';

const materials = materialsData as MaterialItem[];
const hardware = hardwareData as HardwareItem[];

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

const HARDWARE_CATEGORIES: HardwareCategory[] = [
  'Kolečka',
  'Nožky a kluzáky',
  'Ostatní',
  'Panty',
  'Plastové komponenty',
  'Spojovací kování a materiál',
  'Úchytky a madla',
  'Výsuvy',
  'Zámky',
];

type ActiveTab = 'materials' | 'hardware';

function formatGrainLabel(direction: MaterialItem['defaultGrainDirection']): string {
  return direction === 'po-delce' ? 'Po délce' : 'Libovolně';
}

function formatSpecs(item: HardwareItem): string {
  const parts: string[] = [];
  if (item.specs.diameterMm != null) parts.push(`Ø ${item.specs.diameterMm} mm`);
  if (item.specs.lengthMm != null) parts.push(`L ${item.specs.lengthMm} mm`);
  if (item.specs.sideHeightMm != null) parts.push(`bočnice ${item.specs.sideHeightMm} mm`);
  if (item.specs.heightMm != null) parts.push(`výška ${item.specs.heightMm} mm`);
  if (item.specs.mountingSpacingMm != null) {
    parts.push(`rozteč ${item.specs.mountingSpacingMm} mm`);
  }
  if (item.specs.openingAngleDeg != null) parts.push(`úhel ${item.specs.openingAngleDeg}°`);
  if (item.specs.boardThicknessMm?.length) {
    parts.push(`deska ${item.specs.boardThicknessMm.join('/')} mm`);
  }
  return parts.join(' · ');
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('materials');
  const [materialQuery, setMaterialQuery] = useState('');
  const [materialCategory, setMaterialCategory] = useState<MaterialCategory | 'ALL'>('ALL');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [showAllMaterials, setShowAllMaterials] = useState(false);

  const [hardwareQuery, setHardwareQuery] = useState('');
  const [hardwareCategory, setHardwareCategory] = useState<HardwareCategory | 'ALL'>('ALL');

  const availableCount = useMemo(() => materials.filter((item) => item.available).length, []);
  const featuredCount = useMemo(() => materials.filter((item) => item.isFeatured).length, []);

  const filteredMaterials = useMemo(() => {
    const q = materialQuery.trim().toLowerCase();
    return materials.filter((item) => {
      if (materialCategory !== 'ALL' && item.category !== materialCategory) return false;
      if (onlyAvailable && !item.available) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.manufacturer?.toLowerCase().includes(q) ?? false) ||
        (item.decorCode?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [materialQuery, materialCategory, onlyAvailable]);

  const visibleMaterials = showAllMaterials ? filteredMaterials : filteredMaterials.slice(0, 60);

  const filteredHardware = useMemo(() => {
    const q = hardwareQuery.trim().toLowerCase();
    return hardware.filter((item) => {
      if (hardwareCategory !== 'ALL' && item.category !== hardwareCategory) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [hardwareQuery, hardwareCategory]);

  const defaultProfile = DEFAULT_HARDWARE_PROFILES[0];
  const resolvedDefault = useMemo(
    () => resolveProfileHardwareItems(defaultProfile, hardware),
    [defaultProfile],
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold tracking-wide text-emerald-700 uppercase">
              truhlarske-prirezy.cz · Ověření katalogu
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              Konfigurátor skříněk — Katalog materiálů a kování
            </h1>
          </div>
          <div className="flex flex-wrap gap-3 text-sm">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-slate-500">Materiály: </span>
              <strong className="font-semibold text-slate-900">{materials.length}</strong>
              <span className="ml-2 text-xs text-slate-500">
                (dostupných {availableCount}, doporučených {featuredCount})
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-slate-500">Kování: </span>
              <strong className="font-semibold text-slate-900">{hardware.length}</strong>
              <span className="ml-2 text-xs text-slate-500">
                ({HARDWARE_CATEGORIES.length} kategorií)
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-6">
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">
              Výchozí profil kování ({defaultProfile.name})
            </h2>
            <p className="mt-1 text-xs text-slate-600">{defaultProfile.description}</p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-slate-500">Táhlo excentru</dt>
                <dd className="font-medium text-slate-900">
                  {resolvedDefault.camBolt?.code} ({resolvedDefault.camBolt?.priceExclVat} Kč)
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Matice excentru</dt>
                <dd className="font-medium text-slate-900">
                  {resolvedDefault.camNut?.code} ({resolvedDefault.camNut?.priceExclVat} Kč)
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Kolík / kapsa</dt>
                <dd className="font-medium text-slate-900">
                  {resolvedDefault.dowel?.code} · hl. {DEFAULT_DOWEL_EDGE_DEPTH_MM} mm
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Konfirmát</dt>
                <dd className="font-medium text-slate-900">
                  {resolvedDefault.confirmat?.code} ({resolvedDefault.confirmat?.priceExclVat} Kč)
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Soklová noha</dt>
                <dd className="font-medium text-slate-900">
                  {resolvedDefault.plinthLeg?.code} (100/120/150 mm)
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Příchytka soklu</dt>
                <dd className="font-medium text-slate-900">
                  {resolvedDefault.plinthClip?.code} (M0901149 / M0901150)
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">Schéma CNC operací pro export</h2>
            <p className="mt-1 text-xs text-slate-600">
              Sloupce připravené pro export vrtání a frézování na truhlarske-prirezy.cz:
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    {CNC_TABLE_HEADERS.map((col) => (
                      <th key={col} className="px-2 py-1.5 font-semibold">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="text-slate-500">
                    <td className="px-2 py-1.5">Horní</td>
                    <td className="px-2 py-1.5">Vrtání</td>
                    <td className="px-2 py-1.5">8</td>
                    <td className="px-2 py-1.5">37</td>
                    <td className="px-2 py-1.5">9</td>
                    <td className="px-2 py-1.5">—</td>
                    <td className="px-2 py-1.5">—</td>
                    <td className="px-2 py-1.5">{DEFAULT_DOWEL_EDGE_DEPTH_MM}</td>
                    <td className="px-2 py-1.5">P1</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
            <div className="flex gap-2" role="tablist" aria-label="Sekce katalogu">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'materials'}
                onClick={() => setActiveTab('materials')}
                className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                  activeTab === 'materials'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Deskový materiál ({materials.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'hardware'}
                onClick={() => setActiveTab('hardware')}
                className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                  activeTab === 'hardware'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Kování ({hardware.length})
              </button>
            </div>
          </div>

          {activeTab === 'materials' ? (
            <div className="space-y-4 p-4">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="search"
                  value={materialQuery}
                  onChange={(e) => {
                    setMaterialQuery(e.target.value);
                    setShowAllMaterials(false);
                  }}
                  placeholder="Hledat dekor, výrobce nebo kód..."
                  aria-label="Hledat deskový materiál"
                  className="min-w-64 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                />
                <select
                  value={materialCategory}
                  onChange={(e) => {
                    setMaterialCategory(e.target.value as MaterialCategory | 'ALL');
                    setShowAllMaterials(false);
                  }}
                  aria-label="Kategorie materiálu"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="ALL">Všechny kategorie ({materials.length})</option>
                  {MATERIAL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={onlyAvailable}
                    onChange={(e) => setOnlyAvailable(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                  />
                  Pouze dostupné
                </label>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  Zobrazeno {visibleMaterials.length} z {filteredMaterials.length} nalezených
                  položek
                </span>
                {filteredMaterials.length > 60 && !showAllMaterials && (
                  <button
                    type="button"
                    onClick={() => setShowAllMaterials(true)}
                    className="font-medium text-emerald-700 hover:underline"
                  >
                    Zobrazit všech {filteredMaterials.length} položek
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 uppercase">
                      <th className="px-3 py-2">ID</th>
                      <th className="px-3 py-2">Název materiálu</th>
                      <th className="px-3 py-2">Kat.</th>
                      <th className="px-3 py-2">Tl.</th>
                      <th className="px-3 py-2">Formát (mm)</th>
                      <th className="px-3 py-2">Směr vláken</th>
                      <th className="px-3 py-2">Cena bez DPH</th>
                      <th className="px-3 py-2">Stav</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleMaterials.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono text-xs text-slate-500">{item.id}</td>
                        <td className="px-3 py-2">
                          <span className={item.isFeatured ? 'font-semibold text-slate-900' : ''}>
                            {item.name}
                          </span>
                          {item.note && (
                            <span className="ml-2 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                              {item.note}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs font-medium text-slate-700">
                          {item.category}
                        </td>
                        <td className="px-3 py-2 tabular-nums">{item.thicknessMm} mm</td>
                        <td className="px-3 py-2 text-xs tabular-nums text-slate-600">
                          {item.maxX} × {item.maxY}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          {formatGrainLabel(item.defaultGrainDirection)}
                        </td>
                        <td className="px-3 py-2 font-medium tabular-nums">
                          {item.priceExclVat} Kč / {item.unit}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          {item.available ? (
                            <span className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                              Dostupný
                            </span>
                          ) : (
                            <span className="rounded bg-rose-50 px-2 py-0.5 font-medium text-rose-700">
                              Nedostupné
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="space-y-4 p-4">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="search"
                  value={hardwareQuery}
                  onChange={(e) => setHardwareQuery(e.target.value)}
                  placeholder="Hledat kód M... nebo název kování..."
                  aria-label="Hledat kování"
                  className="min-w-64 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                />
                <select
                  value={hardwareCategory}
                  onChange={(e) => setHardwareCategory(e.target.value as HardwareCategory | 'ALL')}
                  aria-label="Kategorie kování"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="ALL">Všechny kategorie ({hardware.length})</option>
                  {HARDWARE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="text-xs text-slate-500">
                Zobrazeno {filteredHardware.length} z {hardware.length} položek kování
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 uppercase">
                      <th className="px-3 py-2">Kód</th>
                      <th className="px-3 py-2">Název položky</th>
                      <th className="px-3 py-2">Kategorie</th>
                      <th className="px-3 py-2">Skladem</th>
                      <th className="px-3 py-2">Cena bez DPH</th>
                      <th className="px-3 py-2">Parametry a popis</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredHardware.map((item) => {
                      const specSummary = formatSpecs(item);
                      return (
                        <tr key={item.code} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-mono text-xs font-semibold text-slate-800">
                            {item.code}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-900">{item.name}</td>
                          <td className="px-3 py-2 text-xs text-slate-600">{item.category}</td>
                          <td className="px-3 py-2 text-xs tabular-nums">
                            {item.stockQty} {item.unit}
                          </td>
                          <td className="px-3 py-2 font-medium tabular-nums">
                            {item.priceExclVat} Kč / {item.unit}
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-600">
                            {specSummary && (
                              <div className="font-medium text-slate-800">{specSummary}</div>
                            )}
                            {item.description && <div className="mt-0.5">{item.description}</div>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

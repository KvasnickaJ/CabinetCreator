import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import {
  createDefaultProject,
  loadWorkspaceState,
  parseImportedProjectJson,
  resolveFloorWallDragPosition,
  serializeProjectForExport,
  snapCabinetPlacement,
  WORKSPACE_STORAGE_KEY,
} from '../utils/storage';

describe('Cabinet Configurator App UI', () => {
  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders Fusion 360 layout, 3D/2D technical drawing switcher, and zoomable CNC Horní/Spodní SVG diagrams', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'Konfigurátor skříněk' })).toBeInTheDocument();
    expect(screen.getByLabelText('Název projektu')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nastavení kování projektu' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Profil kování')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Viditelnost spojů')).not.toBeInTheDocument();
    expect(screen.queryByText(/bez chyb a kolizí/i)).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Seznam kování' })).toBeInTheDocument();
    expect(screen.getByLabelText('Boční panel nastavení skříňky')).toBeInTheDocument();

    // Open project hardware settings from header; verify no default leg length clutter
    fireEvent.click(screen.getByRole('button', { name: 'Nastavení kování projektu' }));
    const hwDialog = screen.getByRole('dialog', { name: 'Nastavení kování projektu' });
    expect(within(hwDialog).queryByText('Výchozí soklová noha')).not.toBeInTheDocument();
    fireEvent.click(within(hwDialog).getByRole('button', { name: 'Zavřít' }));

    // Overview selector has ONLY 3D pohled and 2D oba pohledy (technical drawing with front & side)
    expect(screen.getByRole('button', { name: '3D pohled' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2D oba pohledy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pohled zepředu' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Boční řez' })).not.toBeInTheDocument();

    const threeDSvg = screen.getByRole('img', { name: /3D pohled na skříňku/i });
    expect(threeDSvg).toBeInTheDocument();
    expect(screen.queryByTestId('cnc-face-view-Horní')).not.toBeInTheDocument();

    // Nothing selected initially; clicking a 3D part shows part joinery/dowels/cam face and hides cabinet settings
    expect(screen.queryByLabelText(/Parametry vybraného dílce/i)).not.toBeInTheDocument();
    expect(screen.getByText('Rozměry a označení skříňky')).toBeInTheDocument();
    const dnoPartGroup = Array.from(threeDSvg.querySelectorAll('g.cursor-pointer')).find((g) =>
      g.querySelector('title')?.textContent?.includes('· Dno:'),
    );
    expect(dnoPartGroup).toBeDefined();
    if (dnoPartGroup) {
      fireEvent.click(dnoPartGroup);
      expect(screen.getByLabelText(/Parametry vybraného dílce/i)).toBeInTheDocument();
      expect(screen.getByLabelText('Směr vláken dílce')).toBeInTheDocument();
      expect(screen.getByLabelText('Typ spojení dílce')).toBeInTheDocument();
      expect(screen.getByLabelText('Režim kolíků')).toBeInTheDocument();
      expect(screen.getByLabelText('Plocha pro matici excentru')).toBeInTheDocument();
      expect(screen.queryByText('Rozměry a označení skříňky')).not.toBeInTheDocument();

      // Setting cam housing face to Horní displays visible Excentr cam nuts on Dno in 3D view
      fireEvent.change(screen.getByLabelText('Plocha pro matici excentru'), {
        target: { value: 'horni' },
      });
      expect(
        threeDSvg.querySelectorAll('[data-connection-kind="excentr"]').length,
      ).toBeGreaterThan(0);
      fireEvent.change(screen.getByLabelText('Plocha pro matici excentru'), {
        target: { value: 'auto' },
      });

      fireEvent.click(threeDSvg);
      expect(screen.queryByLabelText(/Parametry vybraného dílce/i)).not.toBeInTheDocument();
      expect(screen.getByText('Rozměry a označení skříňky')).toBeInTheDocument();
    }

    // Switching joinery method to Konfirmát shows visible screw heads on outer panel in 3D view
    fireEvent.change(screen.getByLabelText('Výchozí způsob spojení skříňky'), {
      target: { value: 'konfirmat' },
    });
    expect(
      threeDSvg.querySelectorAll('[data-connection-kind="konfirmat"]').length,
    ).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Výchozí způsob spojení skříňky'), {
      target: { value: 'excentr-kolik' },
    });

    fireEvent.click(screen.getByRole('button', { name: '2D oba pohledy' }));
    expect(screen.getByRole('img', { name: /Technický výkres 2D/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Pohled zepředu na skříňku/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Boční řez skříňkou/i })).toBeInTheDocument();

    // Material cards display 2 sample images (Textura + Struktura) with hover zoom popup
    const textureSwatches = screen.getAllByRole('img', { name: /Textura materiálu/i });
    expect(textureSwatches.length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole('img', { name: /Struktura povrchu/i }).length).toBeGreaterThanOrEqual(2);
    const firstSwatchFigure = textureSwatches[0].closest('figure');
    expect(firstSwatchFigure).not.toBeNull();
    if (firstSwatchFigure) {
      fireEvent.mouseEnter(firstSwatchFigure);
      expect(screen.getByRole('tooltip')).toHaveTextContent('Zvětšená textura dekoru');
      fireEvent.mouseLeave(firstSwatchFigure);
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    }

    // Switch primary selector to CNC výkres dílce -> renders Horní and Spodní side-by-side with zoom
    fireEvent.click(screen.getByRole('button', { name: 'CNC výkres dílce' }));
    expect(screen.queryByRole('img', { name: /Technický výkres 2D/i })).not.toBeInTheDocument();

    const horniView = screen.getByTestId('cnc-face-view-Horní');
    const spodniView = screen.getByTestId('cnc-face-view-Spodní');
    expect(within(horniView).getByRole('img', { name: /CNC pohled Horní/i })).toBeInTheDocument();
    expect(within(spodniView).getByRole('img', { name: /CNC pohled Spodní/i })).toBeInTheDocument();
    expect(within(horniView).getAllByText('[0,0]').length).toBeGreaterThan(0);
    expect(within(spodniView).getAllByText('[0,0]').length).toBeGreaterThan(0);
    expect(within(horniView).getByText(/H1: 0.45 mm/)).toBeInTheDocument();
    expect(within(horniView).getByText(/H2: 2 mm/)).toBeInTheDocument();
    expect(within(horniView).getByText(/H3: 2 mm/)).toBeInTheDocument();
    expect(within(horniView).getByText(/H4: 2 mm/)).toBeInTheDocument();

    // Verify CNC zoom works
    expect(screen.getByText('100 %')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Přiblížit CNC výkres' }));
    expect(screen.getByText('125 %')).toBeInTheDocument();

    // Inspector toggle hides & restores settings panel inside overview
    fireEvent.click(screen.getByRole('button', { name: 'Skrýt parametry' }));
    expect(screen.queryByLabelText('Boční panel nastavení skříňky')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Zobrazit parametry' }));
    expect(screen.getByLabelText('Boční panel nastavení skříňky')).toBeInTheDocument();
  });

  it('supports adding, confirming duplication/deletion of cabinets, and live recalculation', () => {
    render(<App />);

    expect(screen.getByText(/Skříňky v projektu \(1\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Přidat skříňku' }));
    expect(screen.getByText(/Skříňky v projektu \(2\)/)).toBeInTheDocument();

    const widthInput = screen.getByLabelText('Šířka (mm)') as HTMLInputElement;
    fireEvent.change(widthInput, { target: { value: '800' } });
    expect(screen.getAllByText(/800 × 820 × 560 mm/).length).toBeGreaterThan(0);

    // Cancel duplicate confirmation first
    const duplicateBtns = screen.getAllByRole('button', { name: /Duplikovat/i });
    fireEvent.click(duplicateBtns[0]);
    const dupDialog = screen.getByRole('dialog', { name: 'Potvrzení duplikace skříňky' });
    fireEvent.click(within(dupDialog).getByRole('button', { name: 'Zrušit' }));
    expect(screen.getByText(/Skříňky v projektu \(2\)/)).toBeInTheDocument();

    // Confirm duplicate
    fireEvent.click(screen.getAllByRole('button', { name: /Duplikovat/i })[0]);
    const dupDialogConfirm = screen.getByRole('dialog', { name: 'Potvrzení duplikace skříňky' });
    fireEvent.click(within(dupDialogConfirm).getByRole('button', { name: 'Ano, duplikovat' }));
    expect(screen.getByText(/Skříňky v projektu \(3\)/)).toBeInTheDocument();

    // Confirm delete
    fireEvent.click(screen.getAllByRole('button', { name: /Smazat/i })[2]);
    const delDialog = screen.getByRole('dialog', { name: 'Potvrzení smazání skříňky' });
    fireEvent.click(within(delDialog).getByRole('button', { name: 'Ano, smazat' }));
    expect(screen.getByText(/Skříňky v projektu \(2\)/)).toBeInTheDocument();
  });

  it('filters materials by search, thickness, category, and hides NEDOSTUPNÉ items', () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Změnit materiál korpusu' }));
    const dialog = screen.getByRole('dialog', { name: 'Výběr materiálu korpusu' });

    expect(within(dialog).getAllByRole('img', { name: /Textura materiálu/i }).length).toBeGreaterThan(0);
    expect(within(dialog).getAllByRole('img', { name: /Struktura povrchu/i }).length).toBeGreaterThan(0);

    const searchInput = within(dialog).getByLabelText('Hledat materiál');
    fireEvent.change(searchInput, { target: { value: 'W980' } });
    expect(within(dialog).getAllByText(/Platinově bílá - NEDOSTUPNÉ/i).length).toBeGreaterThan(0);

    const hideUnavailableCheckbox = within(dialog).getByLabelText('Skrýt NEDOSTUPNÉ');
    fireEvent.click(hideUnavailableCheckbox);
    expect(within(dialog).queryByText(/Platinově bílá - NEDOSTUPNÉ/i)).not.toBeInTheDocument();

    // Filter by thickness 18 mm and select Dub Bardolino
    fireEvent.change(searchInput, { target: { value: 'H1145' } });
    fireEvent.change(within(dialog).getByLabelText('Filtr tloušťky'), { target: { value: '18' } });
    fireEvent.change(within(dialog).getByLabelText('Filtr kategorie materiálu'), {
      target: { value: 'DTDL' },
    });

    const selectBtn = within(dialog).getByRole('button', { name: 'Vybrat' });
    fireEvent.click(selectBtn);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getAllByText(/H1145 ST10 Dub Bardolino/i).length).toBeGreaterThan(0);
  });

  it('displays grouped order entry with 9-column CNC table and hardware BOM with VAT & copy', async () => {
    render(<App />);

    // Open Order Entry tab
    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    expect(
      screen.getByRole('heading', { name: /DTDL 18 Egger W960 SM Bílá/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /HDF 3 Kronospan LAK 101 PE Bílá/i }),
    ).toBeInTheDocument();

    // Expand CNC operations for the first panel
    const cncButtons = screen.getAllByRole('button', { name: /CNC \(\d+\)/i });
    expect(cncButtons.length).toBeGreaterThan(0);
    fireEvent.click(cncButtons[0]);

    for (const header of ['Plocha', 'Typ', 'Ø', 'X', 'Y', 'Z', 'Šířka', 'd / hl', 'Hrana']) {
      expect(screen.getAllByRole('columnheader', { name: header }).length).toBeGreaterThan(0);
    }

    // Copy a length value
    const copyLenBtns = screen.getAllByRole('button', { name: /Kopírovat délku/i });
    fireEvent.click(copyLenBtns[0]);
    expect(navigator.clipboard.writeText).toHaveBeenCalled();

    // Open Hardware BOM tab
    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    expect(screen.getByText('M0901956')).toBeInTheDocument();
    expect(screen.getByText('M0900133')).toBeInTheDocument();
    expect(screen.getByText('M1200015')).toBeInTheDocument();
    expect(screen.getAllByText(/Odhad celé desky \+ kování \(s 21% DPH\)/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Celé desky s 21% DPH/i).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Kopírovat kód M0901956' }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('M0901956');
  });

  it('persists workspace in localStorage and round-trips project JSON cleanly', () => {
    const project = createDefaultProject();
    project.name = 'Testovací sestava';
    project.cabinets[0].widthMm = 750;
    project.cabinets[0].panelEdgeOverrides = {
      'bok-levy': { hrana1Mm: 2, hrana3Mm: 0 },
    };

    const json = serializeProjectForExport(project);
    const parsed = parseImportedProjectJson(json);

    expect(parsed.project.name).toBe('Testovací sestava');
    expect(parsed.project.cabinets[0].widthMm).toBe(750);
    expect(parsed.project.cabinets[0].panelEdgeOverrides?.['bok-levy']).toEqual({
      hrana1Mm: 2,
      hrana3Mm: 0,
    });

    window.localStorage.setItem(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        project: parsed.project,
        hardwareProfiles: parsed.hardwareProfiles,
        selectedCabinetId: parsed.project.cabinets[0].id,
      }),
    );

    const reloaded = loadWorkspaceState();
    expect(reloaded.project.name).toBe('Testovací sestava');
    expect(reloaded.project.cabinets[0].widthMm).toBe(750);
  });

  it('updates CNC SVG tooltips, auto back groove, custom ABS mode, joinery modes, and validation alerts live', () => {
    render(<App />);

    // Automatic groove width (3 mm for HDF 3) and fixed 12 mm depth, with editable inset
    expect(screen.getByTestId('back-groove-width-auto')).toHaveTextContent('3 mm');
    expect(screen.getByTestId('back-groove-depth-fixed')).toHaveTextContent('12 mm');
    fireEvent.change(screen.getByLabelText('Odsazení zezadu (mm)'), {
      target: { value: '20' },
    });

    // Change back material to 16 mm board and verify groove width auto-updates to 16 mm while depth stays 12 mm
    fireEvent.click(screen.getByRole('button', { name: 'Změnit materiál zad' }));
    const backDialog = screen.getByRole('dialog', { name: 'Výběr materiálu zad skříňky' });
    fireEvent.change(within(backDialog).getByLabelText('Filtr tloušťky'), { target: { value: '16' } });
    fireEvent.click(within(backDialog).getAllByRole('button', { name: 'Vybrat' })[0]);
    expect(screen.getByTestId('back-groove-width-auto')).toHaveTextContent('16 mm');
    expect(screen.getByTestId('back-groove-depth-fixed')).toHaveTextContent('12 mm');

    // Enabling polodrážka (falc) locks rabbet width to back thickness (16 mm) and depth to carcass - 6 mm (12 mm)
    const rabbetCheckbox = screen.getByLabelText('Polodrážka (falc) v hraně') as HTMLInputElement;
    fireEvent.click(rabbetCheckbox);
    expect(screen.getByTestId('back-rabbet-width-auto')).toHaveTextContent('16 mm (dle tl. zad)');
    expect(screen.getByTestId('back-rabbet-depth-auto')).toHaveTextContent(
      '12 mm (tl. korpusu − 6 mm)',
    );
    fireEvent.click(rabbetCheckbox);
    expect(screen.getByTestId('back-groove-width-auto')).toHaveTextContent('16 mm');

    // Switch to CNC view to inspect pink markers, tooltips, and ABS edges
    fireEvent.click(screen.getByRole('button', { name: 'CNC výkres dílce' }));
    const horniView = screen.getByTestId('cnc-face-view-Horní');
    const firstHoleTooltip = horniView.querySelector('svg title');
    expect(firstHoleTooltip?.textContent).toMatch(/Plocha:.*X=.*Y=/);
    const interactiveMarker = horniView.querySelector('svg g[tabindex="0"]');
    expect(interactiveMarker).not.toBeNull();
    if (interactiveMarker) {
      fireEvent.mouseEnter(interactiveMarker);
      expect(screen.getByText(/Ø— \| X=6 Y=28 Z=12 \| Šířka=16/)).toBeInTheDocument();
    }

    // Custom ABS inputs are hidden until "Vlastní nastavení ABS hran" is selected
    expect(screen.queryByLabelText(/Přední hrana \(mm\)/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Režim ABS hran'), { target: { value: 'custom' } });
    expect(screen.getByLabelText(/Přední hrana \(mm\)/i)).toBeInTheDocument();

    // Override Hrana 1 ABS edge on Bok levý and verify CNC SVG updates to H1: 2 mm
    fireEvent.change(screen.getByLabelText(/Hrana 1 \(spodní Y=0\)/i), {
      target: { value: '2' },
    });
    expect(within(horniView).getByText(/H1: 2 mm/)).toBeInTheDocument();

    // Switching back to default restores 0.45 mm on rear edge and hides custom inputs
    fireEvent.change(screen.getByLabelText('Režim ABS hran'), { target: { value: 'default' } });
    expect(screen.queryByLabelText(/Přední hrana \(mm\)/i)).not.toBeInTheDocument();
    expect(within(horniView).getByText(/H1: 0.45 mm/)).toBeInTheDocument();

    // Select a panel in CNC selector to inspect part joinery params and switch dowel mode
    const cncPanelSelect = screen.getByLabelText('Dílec:') as HTMLSelectElement;
    const dnoOption = Array.from(cncPanelSelect.options).find((o) =>
      o.textContent?.includes('Dno'),
    );
    expect(dnoOption).toBeDefined();
    if (dnoOption) {
      fireEvent.change(cncPanelSelect, { target: { value: dnoOption.value } });
    }
    fireEvent.change(screen.getByLabelText('Režim kolíků'), {
      target: { value: 'kolik-installed' },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Zadání do truhlarske-prirezy.cz' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rozbalit všechna CNC' }));
    expect(screen.getAllByText('Kolík 8x35').length).toBeGreaterThan(0);

    // Hardware BOM should omit M1200015 when dowels are factory-installed
    fireEvent.click(screen.getByRole('tab', { name: 'Seznam kování' }));
    expect(screen.queryByText('M1200015')).not.toBeInTheDocument();

    // Return to Configurator tab, deselect part, and verify baseMode / bottomMode constraint
    fireEvent.click(screen.getByRole('tab', { name: 'Konfigurátor a 2D / CNC náhled' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zrušit výběr' }));

    // Switch baseMode to boky-na-zem and verify bottomMode resets to vložené and naložené is disabled
    const baseSelect = screen.getByLabelText('Základna') as HTMLSelectElement;
    const bottomSelect = screen.getByLabelText('Umístění dna') as HTMLSelectElement;
    fireEvent.change(bottomSelect, { target: { value: 'naložené' } });
    expect(bottomSelect.value).toBe('naložené');
    fireEvent.change(baseSelect, { target: { value: 'boky-na-zem' } });
    expect(bottomSelect.value).toBe('vložené');
    const overlaidBottomOption = within(bottomSelect).getByRole('option', {
      name: 'Dno naložené (pod boky)',
    }) as HTMLOptionElement;
    expect(overlaidBottomOption.disabled).toBe(true);

    // Switch back to nozky so following validation triggers test cleanly
    fireEvent.change(baseSelect, { target: { value: 'nozky' } });
    expect(overlaidBottomOption.disabled).toBe(false);

    // Trigger oversize width and verify inline Czech validation alert appears in Configurator & CNC viewer
    fireEvent.change(screen.getByLabelText('Šířka (mm)'), {
      target: { value: '3500' },
    });
    expect(screen.getAllByText('PANEL_EXCEEDS_MAX_DIMENSIONS').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/překračuje maximální rozměr desky materiálu/i).length).toBeGreaterThan(0);
  });

  it('snaps cabinets side-by-side and stacked on top in Přehled sestavy and persists placements', () => {
    const baseBox = {
      id: 'cab-1',
      name: 'Spodní skříňka 1',
      minX: 0,
      maxX: 600,
      minY: 0,
      maxY: 820,
      minZ: 0,
      maxZ: 560,
    };

    // Snap side-by-side next to cab-1 + align Z front/rear
    const sideSnap = snapCabinetPlacement({
      movingSize: { widthMm: 500, heightMm: 820, depthMm: 560 },
      raw: { xMm: 582, yMm: 0, zMm: 14, rotationDeg: 0 },
      others: [baseBox],
      axisMode: 'xz',
      snapEnabled: true,
    });
    expect(sideSnap.placement.xMm).toBe(600);
    expect(sideSnap.placement.zMm).toBe(0);
    expect(sideSnap.guides.some((g) => g.axis === 'x' && g.valueMm === 600)).toBe(true);

    // Snap vertically on top of cab-1 + align left edge X=0
    const topSnap = snapCabinetPlacement({
      movingSize: { widthMm: 600, heightMm: 720, depthMm: 320 },
      raw: { xMm: 12, yMm: 805, zMm: 0, rotationDeg: 0 },
      others: [baseBox],
      axisMode: 'xy',
      snapEnabled: true,
    });
    expect(topSnap.placement.xMm).toBe(0);
    expect(topSnap.placement.yMm).toBe(820);
    expect(topSnap.guides.some((g) => g.axis === 'y' && g.valueMm === 820)).toBe(true);

    // Push cabinet past the rear wall (Z = 0) -> transitions to climbing UP the wall onto cab-1
    const wallPush = resolveFloorWallDragPosition({
      startPlacement: { xMm: 10, yMm: 0, zMm: 100, rotationDeg: 0 },
      grabOffset: { x: 0, y: 0, z: 0 },
      hitFloor: { x: 10, z: -80 },
      hitWall: { x: 10, y: 810 },
    });
    expect(wallPush.wallClimbed).toBe(true);
    expect(wallPush.rawZ).toBe(0);
    expect(wallPush.effectiveAxis).toBe('xy');
    const wallClimbedSnap = snapCabinetPlacement({
      movingSize: { widthMm: 600, heightMm: 720, depthMm: 320 },
      raw: {
        xMm: wallPush.rawX,
        yMm: wallPush.rawY,
        zMm: wallPush.rawZ,
        rotationDeg: 0,
      },
      others: [baseBox],
      axisMode: wallPush.effectiveAxis,
      snapEnabled: true,
    });
    expect(wallClimbedSnap.placement).toEqual({
      xMm: 0,
      yMm: 820,
      zMm: 0,
      rotationDeg: 0,
    });

    // UI flow: setting quantity=2 renders 2 separate instances in Přehled sestavy
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Přehled sestavy' }));
    expect(screen.getByText(/Sestava: Š 600 × V 820 × H 560 mm \(1 ks\)/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Počet ks'), { target: { value: '2' } });
    expect(screen.getByText(/Sestava: Š 1200 × V 820 × H 560 mm \(2 ks\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '#1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '#2' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '#2' }));
    expect((screen.getByLabelText('Pozice X v sestavě (mm)') as HTMLInputElement).value).toBe(
      '600',
    );

    fireEvent.change(screen.getByLabelText('Výška Y v sestavě (mm)'), {
      target: { value: '820' },
    });
    fireEvent.change(screen.getByLabelText('Pozice X v sestavě (mm)'), {
      target: { value: '0' },
    });
    expect(screen.getByText(/Sestava: Š 600 × V 1640 × H 560 mm \(2 ks\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Otočit \+90°/ }));
    expect(screen.getByRole('button', { name: /Otočit \+90° \(90°\)/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Srovnat do řady' }));
    expect((screen.getByLabelText('Výška Y v sestavě (mm)') as HTMLInputElement).value).toBe('0');
  });
});

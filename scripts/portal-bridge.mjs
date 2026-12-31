#!/usr/bin/env node
/**
 * Local Playwright Chromium bridge for `truhlarske-prirezy.cz`.
 *
 * Security & non-submission invariants:
 * - Never stores credentials, passwords, or exported session cookies.
 * - Opens a visible Chromium window (optional persistent profile strictly inside gitignored `.portal-profile/`)
 *   so the user logs in manually.
 * - Never clicks "Objednat" / finalizes / pays an order; stops strictly at populating and verifying the draft Zakázka.
 *
 * Usage as dev middleware backend: imported lazily by `vite.config.ts` under `/__portal/*`.
 * Usage as standalone CLI: `npm run portal-upload -- <order-payload.json> [--order-id <id>]`
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, URLSearchParams } from 'node:url';
import { parse as parseHtml } from 'node-html-parser';

export const PORTAL_BASE_URL = 'https://www.truhlarske-prirezy.cz';
const REQUEST_PACING_MS = 120;
const PROFILE_DIR = path.resolve(process.cwd(), '.portal-profile');

const STATE_KEY = '__CABINET_PORTAL_BRIDGE_STATE__';
const state =
  globalThis[STATE_KEY] ||
  (globalThis[STATE_KEY] = {
    context: null,
    page: null,
    busy: false,
    activeOperation: 'idle',
    lastError: null,
  });

function isSessionOpen() {
  return Boolean(state.context && state.page && !state.page.isClosed());
}

async function getActivePage() {
  if (!state.context) return null;
  if (state.page && !state.page.isClosed()) {
    return state.page;
  }
  const pages = state.context.pages().filter((p) => !p.isClosed());
  if (pages.length > 0) {
    state.page = pages[0];
    return state.page;
  }
  return null;
}

function parseNumericValue(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim();
  if (!cleaned || cleaned === '-' || cleaned === '—') return null;
  const match = cleaned.match(/-?\d+(?:[.,]\d+)?/);
  if (!match) return null;
  const num = Number(match[0].replace(',', '.'));
  return Number.isFinite(num) ? num : null;
}

function parseHranyHtml(html) {
  const root = parseHtml(html || '');
  const items = root.querySelectorAll('.item[data-hrana-id]');
  const options = [];
  for (const el of items) {
    const id = (el.getAttribute('data-hrana-id') || '').trim();
    const thck = parseNumericValue(el.getAttribute('data-hrana-thck'));
    const name = (el.getAttribute('data-hrana-name') || el.text || '').trim();
    if (id && thck !== null) {
      options.push({ id, thicknessMm: thck, name });
    }
  }
  return options;
}

function resolveEdgeId(thicknessMm, options, boardThicknessMm) {
  if (!thicknessMm || thicknessMm === 0) {
    return { hranaId: '0', warning: null };
  }
  const target = thicknessMm === 0.4 ? 0.45 : thicknessMm;
  const candidates = options.filter((o) => Math.abs(o.thicknessMm - target) <= 0.1);
  if (candidates.length === 0) {
    return {
      hranaId: '0',
      warning: `Materiál nemá v katalogu portálu ABS hranu tl. ${thicknessMm} mm — použito 0 (bez hrany).`,
    };
  }
  if (candidates.length === 1 || !boardThicknessMm) {
    return { hranaId: candidates[0].id, warning: null };
  }
  const idealWidth = boardThicknessMm + 4;
  let best = candidates[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const cand of candidates) {
    const widthMatch = cand.name.match(/\d+(?:[.,]\d+)?\s*(?:x|×|\/)\s*(\d+(?:[.,]\d+)?)/i);
    if (widthMatch) {
      const w = parseNumericValue(widthMatch[1]);
      if (w !== null) {
        const dist = Math.abs(w - idealWidth);
        if (dist < bestDist) {
          bestDist = dist;
          best = cand;
        }
      }
    }
  }
  return { hranaId: best.id, warning: null };
}

function isNavigableHref(href) {
  if (!href) return false;
  const trimmed = String(href).trim();
  if (!trimmed || trimmed === '#' || /^javascript:/i.test(trimmed)) return false;
  return true;
}

function extractDilceSummaries(html) {
  const root = parseHtml(html || '');
  const forms = root.querySelectorAll('form');
  const results = [];
  for (const form of forms) {
    const idInput = form.querySelector('input[name="idDilec"]');
    const formIdAttr = form.getAttribute('id') || '';
    const idDilec = (
      idInput?.getAttribute('value') ||
      (formIdAttr.startsWith('dilec-') ? formIdAttr.slice('dilec-'.length) : '')
    ).trim();
    if (!idDilec) continue;
    const matInput = form.querySelector('input[name="hlavni-material"]');
    const nameInput = form.querySelector('input[name="nazevDilce"]');
    const sirkaInput = form.querySelector('input[name="sirka"]');
    const vyskaInput = form.querySelector('input[name="vyska"]');
    const cncLink = form.querySelector('a.cncEditor, .cncEditor a, .cncEditor');
    const formHtmlText = form.toString();
    const cncUrlMatch =
      formHtmlText.match(/(?:href|data-href|data-url)\s*=\s*["']([^"']*cnc\.php[^"']*)["']/i) ||
      formHtmlText.match(/((?:https?:\/\/|\/)[^\s"'()]*cnc\.php[^\s"'()]*)/i);
    const candidateHrefs = [
      cncLink?.getAttribute('data-href'),
      cncLink?.getAttribute('data-url'),
      cncLink?.getAttribute('href'),
      cncUrlMatch?.[1],
    ];
    const cncHref = candidateHrefs.find(isNavigableHref) || null;
    results.push({
      idDilec,
      materialId: Math.round(parseNumericValue(matInput?.getAttribute('value')) ?? 0),
      name: (nameInput?.getAttribute('value') || '').trim(),
      sirka: parseNumericValue(sirkaInput?.getAttribute('value')) ?? 0,
      vyska: parseNumericValue(vyskaInput?.getAttribute('value')) ?? 0,
      cncHref,
    });
  }
  return results;
}

function extractFittingsSearch(html) {
  const root = parseHtml(html || '');
  const items = root.querySelectorAll('.fittingItem');
  const out = [];
  for (const el of items) {
    const fittingId = (el.getAttribute('rel') || el.getAttribute('data-fitting-id') || '').trim();
    if (!fittingId) continue;
    const code = (el.querySelector('.code')?.text || '').trim();
    const name = (el.querySelector('.name')?.text || '').trim();
    out.push({ fittingId, code, name });
  }
  return out;
}

async function portalPostForm(page, endpoint, fields, options = {}) {
  const { allowNoResults = false } = options;
  await delay(REQUEST_PACING_MS);
  const body = new URLSearchParams(
    Object.entries(fields).map(([k, v]) => [k, v === null || v === undefined ? '' : String(v)]),
  ).toString();

  const response = await page.evaluate(
    async ({ targetEndpoint, encodedBody }) => {
      const res = await globalThis.fetch(targetEndpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: encodedBody,
      });
      const text = await res.text();
      return {
        ok: res.ok,
        status: res.status,
        url: res.url,
        text,
      };
    },
    { targetEndpoint: endpoint, encodedBody: body },
  );

  if (!response.ok) {
    throw new Error(`Portál vrátil HTTP ${response.status} pro ${endpoint}.`);
  }

  let parsed;
  try {
    parsed = JSON.parse(response.text);
  } catch {
    if (
      /přihlášení|prihlaseni|login/i.test(response.text) &&
      /<form/i.test(response.text)
    ) {
      throw new Error('Nejste přihlášen(a) na truhlarske-prirezy.cz. Přihlaste se prosím v otevřeném okně Chromium.');
    }
    throw new Error(`Neplatná JSON odpověď z ${endpoint}: ${response.text.slice(0, 160)}`);
  }

  if (parsed && parsed.status) {
    const statusUpper = String(parsed.status).toUpperCase();
    if (statusUpper === 'NO_RESULTS' || statusUpper === 'EMPTY') {
      if (allowNoResults) {
        return { ...parsed, html: parsed.html || '', hrany: parsed.hrany || '' };
      }
    }
    if (statusUpper !== 'OK') {
      const errMsg = parsed.error_message || parsed.message || parsed.error || JSON.stringify(parsed);
      throw new Error(`Portál odmítl požadavek (${endpoint}): ${errMsg}`);
    }
  }

  return parsed;
}

async function inspectPortalPageState(page) {
  const url = page.url();
  let onPortal = false;
  try {
    const parsedUrl = new URL(url);
    onPortal = parsedUrl.hostname.includes('truhlarske-prirezy.cz');
  } catch {
    onPortal = false;
  }

  if (!onPortal) {
    return {
      url,
      onPortal: false,
      loggedIn: false,
      openOrderId: null,
      openOrderName: null,
    };
  }

  const domInfo = await page.evaluate(() => {
    const doc = globalThis.document;
    const loc = globalThis.location;
    const bodyText = (doc.body?.innerText || '').toLowerCase();

    const hasLogout =
      Boolean(doc.querySelector('a[href*="logout"], a[href*="odhlas"], a[href*="signout"]')) ||
      bodyText.includes('odhlásit');
    const hasOrderUi =
      Boolean(doc.querySelector('input[name="idZakazka"], #idZakazka, form[id^="dilec-"], .zakazka, #zakazka')) ||
      loc.pathname.toLowerCase().includes('zakazk');
    const hasLoginInput = Boolean(
      doc.querySelector('input[type="password"][name*="pass"], input[type="password"][name*="hesl"]'),
    );

    const loggedIn = hasLogout || (hasOrderUi && !hasLoginInput);

    const searchParams = new globalThis.URLSearchParams(loc.search);
    const idFromQuery =
      searchParams.get('id') ||
      searchParams.get('idZakazka') ||
      searchParams.get('idZakazky') ||
      searchParams.get('idObj') ||
      null;
    const idInput =
      doc.querySelector('input[name="idZakazka"]') ||
      doc.querySelector('#idZakazka') ||
      doc.querySelector('input[name="idObj"]');
    const openOrderId =
      (idInput && idInput.value && idInput.value !== '0' ? String(idInput.value).trim() : null) ||
      (idFromQuery && /^\d+$/.test(idFromQuery) ? idFromQuery : null);

    const nameInput =
      doc.querySelector('input[name="nameZakazka"]') ||
      doc.querySelector('input[name="name"]') ||
      doc.querySelector('#nameZakazka');
    const openOrderName = nameInput && nameInput.value ? String(nameInput.value).trim() : null;

    return {
      loggedIn,
      openOrderId,
      openOrderName,
    };
  });

  return {
    url,
    onPortal: true,
    ...domInfo,
  };
}

export async function getPortalSessionStatus() {
  const page = await getActivePage();
  if (!page) {
    return {
      available: true,
      browserOpen: false,
      onPortal: false,
      loggedIn: false,
      url: null,
      openOrderId: null,
      openOrderName: null,
      busy: state.busy,
      activeOperation: state.activeOperation,
      lastError: state.lastError,
    };
  }

  try {
    const info = await inspectPortalPageState(page);
    return {
      available: true,
      browserOpen: true,
      ...info,
      busy: state.busy,
      activeOperation: state.activeOperation,
      lastError: state.lastError,
    };
  } catch (err) {
    return {
      available: true,
      browserOpen: isSessionOpen(),
      onPortal: false,
      loggedIn: false,
      url: null,
      openOrderId: null,
      openOrderName: null,
      busy: state.busy,
      activeOperation: state.activeOperation,
      lastError: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function launchPortalSession() {
  state.lastError = null;
  const existingPage = await getActivePage();
  if (existingPage) {
    await existingPage.bringToFront();
    const currentUrl = existingPage.url();
    if (!currentUrl.includes('truhlarske-prirezy.cz')) {
      await existingPage.goto(PORTAL_BASE_URL, { waitUntil: 'domcontentloaded' });
    }
    return getPortalSessionStatus();
  }

  const { chromium } = await import('playwright');
  await fs.mkdir(PROFILE_DIR, { recursive: true });

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: false,
    viewport: { width: 1360, height: 900 },
  });

  context.on('close', () => {
    state.context = null;
    state.page = null;
    state.busy = false;
    state.activeOperation = 'idle';
  });

  const existingPages = context.pages();
  const page = existingPages.length > 0 ? existingPages[0] : await context.newPage();
  state.context = context;
  state.page = page;

  await page.goto(PORTAL_BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.bringToFront();
  return getPortalSessionStatus();
}

export async function closePortalSession() {
  if (state.context) {
    try {
      await state.context.close();
    } catch {
      // Ignore close errors if window was already closed by user
    }
  }
  state.context = null;
  state.page = null;
  state.busy = false;
  state.activeOperation = 'idle';
  return { ok: true };
}

function formatMm1(val) {
  const n = Number(val ?? 0);
  const rounded = Math.round((n + Number.EPSILON) * 10) / 10;
  return `${(Math.abs(rounded) < 1e-9 ? 0 : rounded).toFixed(1)} mm`;
}

function buildFallbackCncActionParams(idDilec, op) {
  if (op.operation === 'grooving') {
    const p = op.uiFormParams || {};
    return {
      action: 'add',
      id_dilec: idDilec,
      side: op.side || '1',
      operation: 'grooving',
      type: String(p.smerDrazky || op.hrana || 'X+'),
      prumer: '0',
      x: formatMm1(p.startX ?? op.xMm ?? 0),
      y: formatMm1(p.startY ?? op.yMm ?? 0),
      z: formatMm1(p.hloubkaDrazky ?? op.zMm ?? 12),
      sirka: formatMm1(p.sirkaDrazky ?? op.sirkaMm ?? 3),
      delka: formatMm1(p.delkaDrazky ?? op.delkaMm ?? 0),
      hrana: '0',
    };
  }

  // Vrtání + kolík (portal JS sends side: 1, prumer: 0, delka: 0)
  const p = op.uiFormParams || {};
  const hrana = String(p.hrana || op.hrana || '1');
  const isHoriz = hrana === '1' || hrana === '3';
  return {
    action: 'add',
    id_dilec: idDilec,
    side: '1',
    operation: 'boringEdge',
    type: String(p.typVrtani || 'Vrtání + kolík'),
    prumer: '0',
    x: isHoriz ? formatMm1(p.poziceXy ?? op.xMm ?? 0) : '0',
    y: isHoriz ? '0' : formatMm1(p.poziceXy ?? op.yMm ?? 0),
    z: formatMm1(p.poziceZ ?? op.zMm ?? 9),
    hrana,
    sirka: '0',
    delka: '0',
  };
}

async function submitCncUiFormOperation(context, mainPage, idDilec, idZakazka, cncHref, op) {
  const isGrooving = op.operation === 'grooving';
  const formSelector = isGrooving ? '.operationForm.grooving' : '.operationForm.boringEdge';

  const candidateUrls = [];
  if (isNavigableHref(cncHref)) {
    candidateUrls.push(new URL(cncHref, PORTAL_BASE_URL).toString());
  }
  candidateUrls.push(
    `${PORTAL_BASE_URL}/cnc.php?id_dilec=${encodeURIComponent(idDilec)}&id_zakazky=${encodeURIComponent(idZakazka)}`,
    `${PORTAL_BASE_URL}/zakazka/cnc.php?id_dilec=${encodeURIComponent(idDilec)}&id_zakazky=${encodeURIComponent(idZakazka)}`,
    `${PORTAL_BASE_URL}/cnc.php?id=${encodeURIComponent(idDilec)}`,
  );

  const cncPage = await context.newPage();
  let formFound = false;
  try {
    for (const candidateUrl of candidateUrls) {
      try {
        const navRes = await cncPage.goto(candidateUrl, { waitUntil: 'domcontentloaded', timeout: 10000 });
        if (!navRes || navRes.status() >= 400) continue;
        await delay(REQUEST_PACING_MS);
        const hasForm = (await cncPage.locator(formSelector).count()) > 0;
        if (hasForm) {
          formFound = true;
          break;
        }
      } catch {
        // Try next candidate URL
      }
    }

    if (!formFound) {
      // Fall back to direct cnc-operation-actions.php API call (always verifying status === OK)
      await portalPostForm(
        mainPage,
        '/jquery/scripts/zakazka/cnc-operation-actions.php',
        buildFallbackCncActionParams(idDilec, op),
      );
      return;
    }

    // Select panel face (Horní = 1, Spodní = 2) if face switcher exists
    await cncPage.evaluate((sideVal) => {
      const doc = globalThis.document;
      const sideInput =
        doc.querySelector(`input[name="side"][value="${sideVal}"]`) ||
        doc.querySelector(`input[name="plocha"][value="${sideVal}"]`);
      if (sideInput) {
        sideInput.click();
        sideInput.dispatchEvent(new globalThis.Event('change', { bubbles: true }));
      }
      const sideSelect = doc.querySelector('select[name="side"], select[name="plocha"]');
      if (sideSelect) {
        sideSelect.value = sideVal;
        sideSelect.dispatchEvent(new globalThis.Event('change', { bubbles: true }));
      }
      const sideBtn = doc.querySelector(`[data-side="${sideVal}"]`);
      if (sideBtn) {
        sideBtn.click();
      }
    }, op.side);

    await delay(100);

    // Activate operation tab/button if form is hidden
    await cncPage.evaluate(
      ({ targetKind, selector }) => {
        const doc = globalThis.document;
        const form = doc.querySelector(selector);
        if (form && form.offsetParent !== null) return;
        const tabTrigger =
          doc.querySelector(`[data-operation="${targetKind}"]`) ||
          doc.querySelector(`.operationSelect [rel="${targetKind}"]`) ||
          Array.from(doc.querySelectorAll('button, a, li, .tab')).find((el) =>
            targetKind === 'grooving'
              ? /drážk/i.test(el.textContent || '')
              : /hran|kolík/i.test(el.textContent || ''),
          );
        if (tabTrigger) {
          tabTrigger.click();
        }
      },
      { targetKind: op.operation, selector: formSelector },
    );

    await delay(100);

    const formLocator = cncPage.locator(formSelector).first();
    const params = op.uiFormParams || {};
    if (isGrooving) {
      await formLocator.locator('select[name="smer_drazky"]').selectOption(String(params.smerDrazky || 'X+'));
      await formLocator.locator('input[name="sirka_drazky"]').fill(String(params.sirkaDrazky ?? op.sirkaMm ?? 3));
      await formLocator.locator('input[name="hloubka_drazky"]').fill(String(params.hloubkaDrazky ?? op.zMm ?? 12));
      await formLocator.locator('input[name="start_x"]').fill(String(params.startX ?? op.xMm ?? 0));
      await formLocator.locator('input[name="start_y"]').fill(String(params.startY ?? op.yMm ?? 0));
      await formLocator.locator('input[name="delka_drazky"]').fill(String(params.delkaDrazky ?? op.delkaMm ?? 0));
    } else {
      const typSelect = formLocator.locator('select[name="typ_vrtani"]');
      if ((await typSelect.count()) > 0) {
        await typSelect.selectOption(String(params.typVrtani || 'Vrtání + kolík'));
      }
      const prumerInput = formLocator.locator('input[name="prumer_vrtani"], select[name="prumer_vrtani"]').first();
      if ((await prumerInput.count()) > 0) {
        const tagName = await prumerInput.evaluate((el) => el.tagName.toLowerCase());
        if (tagName === 'select') {
          await prumerInput.selectOption(String(params.prumerVrtani ?? op.prumerMm ?? 8));
        } else {
          await prumerInput.fill(String(params.prumerVrtani ?? op.prumerMm ?? 8));
        }
      }
      const hranaField = formLocator.locator('select[name="hrana"], input[name="hrana"]').first();
      if ((await hranaField.count()) > 0) {
        const tagName = await hranaField.evaluate((el) => el.tagName.toLowerCase());
        if (tagName === 'select') {
          await hranaField.selectOption(String(params.hrana ?? op.hrana ?? '1'));
        } else {
          await hranaField.fill(String(params.hrana ?? op.hrana ?? '1'));
        }
      }
      await formLocator.locator('input[name="pozice_xy"]').fill(String(params.poziceXy ?? 0));
      await formLocator.locator('input[name="pozice_z"]').fill(String(params.poziceZ ?? op.zMm ?? 9));
    }

    const submitBtn = formLocator
      .locator('button[type="submit"], input[type="submit"], button:has-text("Přidat operaci"), .addOperation')
      .first();

    const [ajaxResponse] = await Promise.all([
      cncPage.waitForResponse(
        (res) => res.url().includes('cnc-operation-actions.php') && res.request().method() === 'POST',
        { timeout: 15000 },
      ),
      submitBtn.click(),
    ]);

    const resText = await ajaxResponse.text();
    let parsed;
    try {
      parsed = JSON.parse(resText);
    } catch {
      throw new Error(`Neplatná JSON odpověď z cnc-operation-actions.php: ${resText.slice(0, 140)}`);
    }
    if (!parsed || String(parsed.status).toUpperCase() !== 'OK') {
      const msg = parsed?.error_message || parsed?.message || resText.slice(0, 140);
      throw new Error(`Portál zamítl CNC operaci (${op.portalType}): ${msg}`);
    }
  } finally {
    if (!cncPage.isClosed()) {
      await cncPage.close();
    }
  }
}

export async function readPortalOrderState(explicitOrderId) {
  const page = await getActivePage();
  if (!page) {
    throw new Error('Okno prohlížeče portálu není otevřené. Nejdříve klikněte na „1. Otevřít portál a přihlásit se“.');
  }

  const statusInfo = await inspectPortalPageState(page);
  if (!statusInfo.onPortal || !statusInfo.loggedIn) {
    throw new Error('Nejste přihlášen(a) na truhlarske-prirezy.cz. Přihlaste se prosím v okně Chromium.');
  }

  const idZakazka = String(explicitOrderId || statusInfo.openOrderId || '').trim();
  if (!idZakazka) {
    throw new Error('Nebylo zjištěno ID otevřené zakázky na portálu. Otevřete zakázku v Chromium nebo zadejte její ID.');
  }

  state.busy = true;
  state.activeOperation = 'verifying';
  state.lastError = null;

  try {
    const dilceRes = await portalPostForm(
      page,
      '/jquery/scripts/zakazka/dilce-list.php',
      {
        idZakazky: idZakazka,
        filterName: '',
        filterMaterial: '',
      },
      { allowNoResults: true },
    );
    const dilceHtml = String(dilceRes.html || '');
    const summaries = extractDilceSummaries(dilceHtml);

    // Fetch ABS edge thicknesses for each distinct material so verification knows exact edge mm
    const hranaThicknessById = {};
    const distinctMaterials = Array.from(
      new Set(summaries.map((s) => s.materialId).filter((id) => id > 0)),
    );
    for (const matId of distinctMaterials) {
      const hranyRes = await portalPostForm(
        page,
        '/jquery/scripts/zakazka/hrany-for-search.php',
        {
          searchString: '',
          m1: String(matId),
        },
        { allowNoResults: true },
      );
      for (const opt of parseHranyHtml(String(hranyRes.hrany || ''))) {
        hranaThicknessById[opt.id] = opt.thicknessMm;
      }
    }

    const cncHtmlByPanelId = {};
    for (const panel of summaries) {
      const cncRes = await portalPostForm(
        page,
        '/jquery/scripts/zakazka/cnc-operation-list.php',
        {
          id_dilec: panel.idDilec,
          readOnly: 'false',
        },
        { allowNoResults: true },
      );
      cncHtmlByPanelId[panel.idDilec] = String(cncRes.html || '');
    }

    const cartRes = await portalPostForm(
      page,
      '/jquery/scripts/zakazka/fittings-cart.php',
      {
        action: '',
        fittingId: '0',
        ammount: '0',
        zakazkaId: idZakazka,
        readOnly: 'false',
      },
      { allowNoResults: true },
    );
    const fittingsCartHtml = String(cartRes.html || cartRes.cart || '');

    return {
      idZakazka,
      orderName: statusInfo.openOrderName || undefined,
      dilceHtml,
      cncHtmlByPanelId,
      fittingsCartHtml,
      hranaThicknessById,
    };
  } catch (err) {
    state.lastError = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    state.busy = false;
    state.activeOperation = 'idle';
  }
}

export async function uploadOrderToPortal(payload, options = {}, onProgress = () => {}) {
  if (state.busy) {
    throw new Error('Jiná operace s portálem již probíhá. Vyčkejte prosím na její dokončení.');
  }

  const page = await getActivePage();
  if (!page) {
    throw new Error('Okno prohlížeče portálu není otevřené. Nejdříve klikněte na „1. Otevřít portál a přihlásit se“.');
  }

  const statusInfo = await inspectPortalPageState(page);
  if (!statusInfo.onPortal || !statusInfo.loggedIn) {
    throw new Error('Nejste přihlášen(a) na truhlarske-prirezy.cz. Přihlaste se prosím v otevřeném okně Chromium.');
  }

  const mode = options.mode === 'existing' ? 'existing' : 'new';
  const orderName = String(options.orderName || payload.orderName || 'Zakázka skříněk').trim();
  const includeHardware = options.includeHardware !== false;
  const panels = Array.isArray(payload.panels) ? payload.panels : [];
  const hardware = includeHardware && Array.isArray(payload.hardware) ? payload.hardware : [];

  const totalSteps =
    1 + // draft order
    panels.length +
    panels.reduce((acc, p) => acc + (Array.isArray(p.cncOperations) ? p.cncOperations.length : 0), 0) +
    hardware.length +
    1; // final read-back

  let currentStep = 0;
  const warnings = [];

  const emit = (level, message) => {
    const percent = Math.min(100, Math.round((currentStep / Math.max(1, totalSteps)) * 100));
    onProgress({
      type: 'progress',
      step: currentStep,
      totalSteps,
      percent,
      level,
      message,
    });
  };

  state.busy = true;
  state.activeOperation = 'uploading';
  state.lastError = null;

  try {
    // 1. Create or open draft Zakázka (NEVER submit / order)
    let idZakazka = '';
    if (mode === 'existing') {
      idZakazka = String(options.idZakazka || statusInfo.openOrderId || '').trim();
      if (!idZakazka) {
        throw new Error('Režim „Nahrát do otevřené zakázky“ vyžaduje otevřenou zakázku na portálu.');
      }
      currentStep += 1;
      emit('info', `Použita otevřená rozpracovaná zakázka #${idZakazka}.`);
    } else {
      emit('info', `Zakládám novou rozpracovanou zakázku „${orderName}“…`);
      const orderRes = await portalPostForm(page, '/jquery/scripts/zakazka/add-edit.php', {
        name: orderName,
        id: '',
      });
      idZakazka = String(orderRes.idObj || '').trim();
      if (!idZakazka) {
        throw new Error('Portál nevrátil ID nové zakázky (idObj).');
      }
      currentStep += 1;
      emit('ok', `Založena rozpracovaná zakázka „${orderName}“ (ID #${idZakazka}).`);
    }

    // 2. Resolve Hranipex ABS edges per material
    const edgeOptionsByMaterial = new Map();
    const hranaThicknessById = {};
    const distinctMaterials = Array.from(new Set(panels.map((p) => p.materialId)));
    for (const matId of distinctMaterials) {
      const hranyRes = await portalPostForm(
        page,
        '/jquery/scripts/zakazka/hrany-for-search.php',
        {
          searchString: '',
          m1: String(matId),
        },
        { allowNoResults: true },
      );
      const opts = parseHranyHtml(String(hranyRes.hrany || ''));
      edgeOptionsByMaterial.set(matId, opts);
      for (const opt of opts) {
        hranaThicknessById[opt.id] = opt.thicknessMm;
      }
    }

    // Snapshot existing panel IDs so newly created idDilec can be identified deterministically
    const initialDilceRes = await portalPostForm(
      page,
      '/jquery/scripts/zakazka/dilce-list.php',
      {
        idZakazky: idZakazka,
        filterName: '',
        filterMaterial: '',
      },
      { allowNoResults: true },
    );
    const knownPanelIds = new Set(
      extractDilceSummaries(String(initialDilceRes.html || '')).map((p) => p.idDilec),
    );

    // 3. Upload panels & CNC operations
    for (let i = 0; i < panels.length; i += 1) {
      const panel = panels[i];
      const matEdges = edgeOptionsByMaterial.get(panel.materialId) || [];

      const h1 = resolveEdgeId(panel.edges?.hrana1Mm ?? 0, matEdges, panel.thicknessMm);
      const h2 = resolveEdgeId(panel.edges?.hrana2Mm ?? 0, matEdges, panel.thicknessMm);
      const h3 = resolveEdgeId(panel.edges?.hrana3Mm ?? 0, matEdges, panel.thicknessMm);
      const h4 = resolveEdgeId(panel.edges?.hrana4Mm ?? 0, matEdges, panel.thicknessMm);

      for (const [edgeLabel, res] of [
        ['H1', h1],
        ['H2', h2],
        ['H3', h3],
        ['H4', h4],
      ]) {
        if (res.warning) {
          const msg = `Dílec „${panel.name}“ (${edgeLabel}): ${res.warning}`;
          warnings.push(msg);
          emit('warn', msg);
        }
      }

      emit(
        'info',
        `Přidávám dílec ${i + 1}/${panels.length}: „${panel.name}“ (${panel.sirka} × ${panel.vyska} mm, ${panel.pocet} ks)…`,
      );

      const addRes = await portalPostForm(page, '/jquery/scripts/zakazka/dilec-add.php', {
        'material-add-search': '',
        'hlavni-material': String(panel.materialId),
        sizeX: String(panel.sizeX),
        sizeY: String(panel.sizeY),
        nazevDilce: panel.name,
        sirka: String(panel.sirka),
        vyska: String(panel.vyska),
        pocet: String(panel.pocet),
        letaDekoru: panel.letaDekoru === '2' ? '2' : '1',
        'hrana-add-search': '',
        'hrana-spodni': h1.hranaId,
        'hrana-prava': h2.hranaId,
        'hrana-horni': h3.hranaId,
        'hrana-leva': h4.hranaId,
        nameZakazka: orderName,
        idZakazka,
      });

      // Read back dilce-list.php to resolve newly created idDilec & exact CNC editor URL
      const afterAddRes = await portalPostForm(
        page,
        '/jquery/scripts/zakazka/dilce-list.php',
        {
          idZakazky: idZakazka,
          filterName: '',
          filterMaterial: '',
        },
        { allowNoResults: true },
      );
      const afterSummaries = extractDilceSummaries(String(afterAddRes.html || ''));
      let createdSummary =
        afterSummaries.find((s) => !knownPanelIds.has(s.idDilec)) ||
        (addRes.idDilec ? afterSummaries.find((s) => s.idDilec === String(addRes.idDilec)) : null) ||
        afterSummaries
          .slice()
          .reverse()
          .find(
            (s) =>
              s.name === panel.name &&
              Math.abs(s.sirka - panel.sirka) <= 0.1 &&
              Math.abs(s.vyska - panel.vyska) <= 0.1,
          );

      const idDilec = createdSummary?.idDilec || (addRes.idDilec ? String(addRes.idDilec) : '');
      if (idDilec) {
        knownPanelIds.add(idDilec);
      }

      currentStep += 1;
      emit('ok', `Přidán dílec „${panel.name}“${idDilec ? ` (ID #${idDilec})` : ''}.`);

      const cncOps = Array.isArray(panel.cncOperations) ? panel.cncOperations : [];
      if (cncOps.length > 0 && !idDilec) {
        const msg = `Nepodařilo se zjistit idDilec pro „${panel.name}“ — CNC operace (${cncOps.length}) přeskočeny.`;
        warnings.push(msg);
        emit('warn', msg);
        currentStep += cncOps.length;
        continue;
      }

      for (let opIdx = 0; opIdx < cncOps.length; opIdx += 1) {
        const op = cncOps[opIdx];
        if (op.directActionParams) {
          await portalPostForm(page, '/jquery/scripts/zakazka/cnc-operation-actions.php', {
            ...op.directActionParams,
            id_dilec: idDilec,
          });
        } else {
          await submitCncUiFormOperation(
            state.context,
            page,
            idDilec,
            idZakazka,
            createdSummary?.cncHref || null,
            op,
          );
        }
        currentStep += 1;
        emit(
          'info',
          `CNC ${opIdx + 1}/${cncOps.length} pro „${panel.name}“: ${op.plocha} · ${op.portalType}.`,
        );
      }
    }

    // 4. Add hardware items to portal cart
    for (let hIdx = 0; hIdx < hardware.length; hIdx += 1) {
      const hw = hardware[hIdx];
      let fittingId = '';

      try {
        const listRes = await portalPostForm(
          page,
          '/jquery/scripts/zakazka/fittings-list.php',
          {
            searchWord: hw.code,
            zakazkaId: idZakazka,
            readOnly: 'false',
          },
          { allowNoResults: true },
        );
        const hits = extractFittingsSearch(String(listRes.html || ''));
        const exact = hits.find(
          (item) => item.code.trim().toUpperCase() === hw.code.trim().toUpperCase(),
        );
        fittingId = exact?.fittingId || hits[0]?.fittingId || '';
      } catch {
        // Fallback to catalog ID below
      }

      if (!fittingId && hw.catalogFittingId) {
        fittingId = String(hw.catalogFittingId);
      }

      if (!fittingId) {
        const msg = `Kování ${hw.code} (${hw.name}) nebylo nalezeno v katalogu portálu — přeskočeno.`;
        warnings.push(msg);
        emit('warn', msg);
        currentStep += 1;
        continue;
      }

      await portalPostForm(page, '/jquery/scripts/zakazka/fittings-cart.php', {
        action: 'add',
        fittingId,
        ammount: String(hw.quantity),
        zakazkaId: idZakazka,
      });

      currentStep += 1;
      emit('ok', `Kování ${hw.code}: vloženo ${hw.quantity} ${hw.unit || 'ks'} do košíku zakázky.`);
    }

    // 5. Reload the draft order page in Chromium so the user sees the populated draft immediately
    try {
      const currentUrl = page.url();
      if (currentUrl.includes(idZakazka)) {
        await page.reload({ waitUntil: 'domcontentloaded' });
      } else {
        const orderHref = await page.evaluate((targetId) => {
          const links = Array.from(globalThis.document.querySelectorAll('a[href]'));
          const hit = links.find((a) => (a.getAttribute('href') || '').includes(targetId));
          return hit ? hit.getAttribute('href') : null;
        }, idZakazka);
        if (orderHref) {
          await page.goto(new URL(orderHref, PORTAL_BASE_URL).toString(), {
            waitUntil: 'domcontentloaded',
          });
        } else {
          await page.reload({ waitUntil: 'domcontentloaded' });
        }
      }
    } catch {
      // Non-fatal: order data is already persisted on portal
    }

    // 6. Read back live portal state for 1:1 verification
    emit('info', 'Načítám uloženou zakázku zpět z portálu pro ověření shody 1:1…');
    state.busy = false;
    const readBack = await readPortalOrderState(idZakazka);
    readBack.orderName = readBack.orderName || orderName;
    readBack.hranaThicknessById = {
      ...hranaThicknessById,
      ...(readBack.hranaThicknessById || {}),
    };
    currentStep = totalSteps;
    emit('ok', `Nahrávání dokončeno pro zakázku #${idZakazka}. Objednávka NEBYLA odeslána.`);

    return {
      idZakazka,
      orderName,
      warnings,
      readBack,
    };
  } catch (err) {
    state.lastError = err instanceof Error ? err.message : String(err);
    emit('error', state.lastError);
    throw err;
  } finally {
    state.busy = false;
    state.activeOperation = 'idle';
  }
}

async function runCli() {
  const args = process.argv.slice(2);
  const filePath = args.find((a) => !a.startsWith('--'));
  const orderIdFlagIdx = args.indexOf('--order-id');
  const existingOrderId = orderIdFlagIdx !== -1 ? args[orderIdFlagIdx + 1] : '';

  if (!filePath) {
    console.error('Usage: npm run portal-upload -- <order-payload.json> [--order-id <idZakazka>]');
    process.exit(1);
  }

  const raw = await fs.readFile(path.resolve(process.cwd(), filePath), 'utf8');
  const payload = JSON.parse(raw);

  console.log(`Otevírám Chromium na ${PORTAL_BASE_URL}…`);
  await launchPortalSession();

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    await rl.question(
      'Přihlaste se prosím v otevřeném okně Chromium na truhlarske-prirezy.cz a poté stiskněte Enter pro zahájení nahrávání… ',
    );
  } finally {
    rl.close();
  }

  const result = await uploadOrderToPortal(
    payload,
    {
      mode: existingOrderId ? 'existing' : 'new',
      idZakazka: existingOrderId || undefined,
      orderName: payload.orderName,
    },
    (ev) => {
      console.log(`[${ev.percent}%] (${ev.level}) ${ev.message}`);
    },
  );

  console.log(
    `Hotovo! Rozpracovaná zakázka #${result.idZakazka} („${result.orderName}“) byla nahrána. Upozornění: ${result.warnings.length}. Objednávku zkontrolujte v okně Chromium.`,
  );
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  runCli().catch((err) => {
    console.error('Chyba při nahrávání na portál:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

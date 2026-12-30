import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const MATERIALS_PATH = path.join(ROOT_DIR, 'src/data/materials.json');
const MANIFEST_PATH = path.join(ROOT_DIR, 'src/data/materialTextures.json');
const TEXTURES_DIR = path.join(ROOT_DIR, 'public/textures');
const DECORS_DIR = path.join(TEXTURES_DIR, 'decors');
const SURFACES_DIR = path.join(TEXTURES_DIR, 'surfaces');

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const EGGER_SITEMAP_URL = 'https://www.egger.com/sitemap/s/pimedp-0.xml';
const EGGER_TEXTURES_URL =
  'https://www.egger.com/en/furniture-interior-design/decorative-collection/textures/?lci=bmM9ZXVjMSAg';
const EGGER_ST40_URL =
  'https://www.egger.com/en/furniture-interior-design/decorative-collection/textures/st40?lci=bmM9ZXVjMSAg';
const KRONO_INIT_URL = 'https://kronospan.com/en_EN/ajax/decors/init_decores';
const KRONO_GET_DECORS_URL = 'https://kronospan.com/en_EN/ajax/decors/get_decors';

const FINISH_REGEX =
  /\b(ST\s?\d{1,2}|SM|PM|PG|HG|BS|PE|PW|SU|DP|PR|VL|MAT|MATT|MG|SN|HU|RT|SL|RS|LN|RO|AL|PH|SP|YS|CN|AF|WA|MX|GL|GU|TX|MT|RW|FP|AG|FD|PN)\b/i;

function parseArgs(argv) {
  let availableOnly = true;
  let force = false;
  for (const arg of argv) {
    if (arg === '--force') force = true;
    else if (arg === '--all' || arg === '--available-only=false') availableOnly = false;
    else if (arg === '--available-only' || arg === '--available-only=true') availableOnly = true;
  }
  return { availableOnly, force };
}

function slugify(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractPrimaryDecorCode(material) {
  const raw = material.decorCode || '';
  if (!raw) return null;
  const first = raw.split('/')[0].trim().toUpperCase();
  return first || null;
}

function resolveFinishMetadata(material) {
  const normalizedName = material.name.replace(/\bST\s+(\d{1,2})\b/gi, 'ST$1');
  const match = normalizedName.match(FINISH_REGEX);
  const rawCode = match ? match[1].toUpperCase().replace(/\s+/g, '') : null;
  const lower = material.name.toLowerCase();

  if (
    material.category === 'DTDS' ||
    material.category === 'PT' ||
    material.category === 'SPÁROVKA' ||
    (material.category === 'MDF' && !rawCode) ||
    lower.includes('surov')
  ) {
    return {
      finishCode: rawCode ?? 'RAW',
      finishCategory: 'raw',
      finishLabelCz: 'Surový / přírodní broušený povrch',
      sheenStrength: 0.08,
      roughness: 0.9,
    };
  }

  if (rawCode === 'HG' || rawCode === 'AG' || lower.includes('lesk')) {
    return {
      finishCode: rawCode ?? 'HG',
      finishCategory: 'high-gloss',
      finishLabelCz: `Vysoký lesk (${rawCode ?? 'HG'})`,
      sheenStrength: 0.92,
      roughness: 0.08,
    };
  }
  if (rawCode === 'PG' || rawCode === 'GL') {
    return {
      finishCode: rawCode,
      finishCategory: 'gloss',
      finishLabelCz: `PerfectSense lesk (${rawCode})`,
      sheenStrength: 0.78,
      roughness: 0.16,
    };
  }
  if (rawCode === 'PM' || rawCode === 'SU') {
    return {
      finishCode: rawCode,
      finishCategory: 'matte',
      finishLabelCz:
        rawCode === 'PM' ? 'PerfectSense sametový mat (PM)' : 'Super matný povrch (SU)',
      sheenStrength: 0.12,
      roughness: 0.84,
    };
  }
  if (rawCode === 'ST9' || rawCode === 'SM' || rawCode === 'MG' || rawCode === 'MAT' || rawCode === 'MATT') {
    return {
      finishCode: rawCode,
      finishCategory: 'matte',
      finishLabelCz:
        rawCode === 'ST9'
          ? 'Smoothtouch Matt (ST9)'
          : rawCode === 'SM'
            ? 'Hladký polomat (SM)'
            : `Matný povrch (${rawCode})`,
      sheenStrength: 0.22,
      roughness: 0.72,
    };
  }
  if (rawCode === 'PE' || rawCode === 'BS' || rawCode === 'FP' || rawCode === 'PD' || rawCode === 'DP') {
    const labelMap = {
      PE: 'Jemná perlička (PE)',
      BS: 'Kancelářská struktura (BS)',
      FP: 'Jemný pór (FP)',
      PD: 'Perleťový písek (PD)',
      DP: 'Hluboký pór (DP)',
    };
    return {
      finishCode: rawCode,
      finishCategory: 'pearl',
      finishLabelCz: labelMap[rawCode] ?? `Jemná struktura (${rawCode})`,
      sheenStrength: 0.34,
      roughness: 0.56,
    };
  }
  if (
    rawCode &&
    /^(ST10|ST17|ST22|ST28|ST30|ST32|ST36|ST37|ST38|ST40|RW|YS|RT)$/.test(rawCode)
  ) {
    const deepLabels = {
      ST10: 'Hluboká přírodní struktura (ST10)',
      ST17: 'Hluboký dubový pór (ST17)',
      ST22: 'Hluboce kartáčovaná struktura (ST22)',
      ST28: 'Autentický reliéf dřeva (ST28)',
      ST30: 'Zrcadlový lesk / pór (ST30)',
      ST32: 'Vintage reliéf dřeva (ST32)',
      ST36: 'Kartáčovaný matný pór (ST36)',
      ST37: 'Synchronizovaný pór Feelwood (ST37)',
      ST38: 'Hluboce kartáčovaný jehličnan (ST38)',
      ST40: 'Olejovaný dubový pór (ST40)',
      RW: 'Kartáčovaný dub Rift Wood (RW)',
      YS: 'Hluboký synchronizovaný reliéf (YS)',
      RT: 'Rustikální struktura (RT)',
    };
    return {
      finishCode: rawCode,
      finishCategory: rawCode === 'RT' ? 'stone' : 'deep-pore',
      finishLabelCz: deepLabels[rawCode] ?? `Hluboká struktura (${rawCode})`,
      sheenStrength: 0.24,
      roughness: 0.74,
    };
  }
  if (rawCode && /^(ST12|ST15|ST16|ST19|PW|SN|PR|HU|LN|RO|CN|FD|PN)$/.test(rawCode)) {
    const woodLabels = {
      ST12: 'Matný pór Omnipore (ST12)',
      ST15: 'Jemná struktura dřeva (ST15)',
      ST16: 'Minerální / dřevěný pór (ST16)',
      ST19: 'Lineární dřevěný pór (ST19)',
      PW: 'Čistý pór dřeva Pure Wood (PW)',
      SN: 'Přírodní struktura Super Natural (SN)',
      PR: 'Struktura dřevěných pórů (PR)',
      HU: 'Struktura Hudson (HU)',
    };
    return {
      finishCode: rawCode,
      finishCategory: rawCode === 'CN' ? 'stone' : 'wood-pore',
      finishLabelCz: woodLabels[rawCode] ?? `Struktura dřeva (${rawCode})`,
      sheenStrength: 0.28,
      roughness: 0.62,
    };
  }
  if (rawCode && /^(ST2|ST7|ST75|ST76|ST78|ST87|ST89)$/.test(rawCode)) {
    const isStone = /^ST7[568]|ST8[79]$/.test(rawCode);
    return {
      finishCode: rawCode,
      finishCategory: isStone ? 'stone' : 'satin',
      finishLabelCz: isStone
        ? `Kamenná / minerální struktura (${rawCode})`
        : `Jemná perleť / satin (${rawCode})`,
      sheenStrength: isStone ? 0.26 : 0.36,
      roughness: isStone ? 0.7 : 0.52,
    };
  }

  if (lower.includes('beton') || lower.includes('kámen') || lower.includes('mramor')) {
    return {
      finishCode: rawCode ?? 'STONE',
      finishCategory: 'stone',
      finishLabelCz: 'Kamenný / minerální povrch',
      sheenStrength: 0.24,
      roughness: 0.7,
    };
  }

  if (material.defaultGrainDirection === 'po-delce') {
    return {
      finishCode: rawCode ?? 'WOOD',
      finishCategory: 'wood-pore',
      finishLabelCz: 'Standardní struktura dřeva',
      sheenStrength: 0.28,
      roughness: 0.64,
    };
  }

  return {
    finishCode: rawCode ?? 'STD',
    finishCategory: 'satin',
    finishLabelCz: 'Standardní hladký povrch',
    sheenStrength: 0.28,
    roughness: 0.6,
  };
}

function resolveCalibratedDecorFallback(material) {
  const n = material.name.toLowerCase();
  const code = (material.decorCode ?? '').toLowerCase();

  if (n.includes('čern') || code.includes('u999') || code === '190' || code === '0190') {
    return { dominantColorHex: '#202630', accentColorHex: '#353e4d', visualKind: 'uni' };
  }
  if (n.includes('antracit') || n.includes('grafit') || code.includes('u963') || code.includes('u961')) {
    return { dominantColorHex: '#47505c', accentColorHex: '#5e6875', visualKind: 'uni' };
  }
  if (n.includes('půlnoční') || n.includes('džínov') || n.includes('modr') || code.includes('u5')) {
    return { dominantColorHex: '#3f5a75', accentColorHex: '#2c4157', visualKind: 'uni' };
  }
  if (n.includes('zelen') || n.includes('eukalypt') || code.includes('u6')) {
    return { dominantColorHex: '#7e907f', accentColorHex: '#637565', visualKind: 'uni' };
  }
  if (n.includes('červen') || code.includes('u3')) {
    return { dominantColorHex: '#943c39', accentColorHex: '#752b29', visualKind: 'uni' };
  }
  if (n.includes('šed') || code.includes('u708') || code.includes('u732') || code.includes('u727') || code === '112') {
    return { dominantColorHex: '#c6cdd4', accentColorHex: '#9ca6b0', visualKind: 'uni' };
  }
  if (n.includes('kašmír') || n.includes('béž') || n.includes('mandl') || n.includes('slon') || code.includes('u702') || code.includes('u201') || code === '5981') {
    return { dominantColorHex: '#d5cdc0', accentColorHex: '#b8ae9e', visualKind: 'uni' };
  }
  if (n.includes('beton') || n.includes('kámen') || n.includes('mramor') || n.includes('travertin') || n.includes('stěrka') || code.startsWith('f')) {
    return { dominantColorHex: '#989ca0', accentColorHex: '#6d7278', visualKind: 'stone' };
  }
  if (n.includes('ořech') || n.includes('wenge') || n.includes('tmav') || code.includes('h3734')) {
    return { dominantColorHex: '#765037', accentColorHex: '#573824', visualKind: 'wood' };
  }
  if (n.includes('dub') || n.includes('halifax') || n.includes('bardolino') || n.includes('kaštan') || code.startsWith('h1') || code.startsWith('h3')) {
    return { dominantColorHex: '#c29f77', accentColorHex: '#9c7850', visualKind: 'wood' };
  }
  if (n.includes('buk') || n.includes('javor') || n.includes('bříza') || n.includes('smrk') || n.includes('borovice') || n.includes('jasan') || n.includes('topol')) {
    return { dominantColorHex: '#dbb98c', accentColorHex: '#b89261', visualKind: 'wood' };
  }
  if (material.category === 'DTDS' || material.category === 'PT' || material.category === 'MDF' || n.includes('surov')) {
    return { dominantColorHex: '#c8af86', accentColorHex: '#a3875b', visualKind: 'raw' };
  }
  if (n.includes('bíl') || code.includes('w960') || code.includes('w980') || code.includes('w1000') || code === '101' || code === '8685' || code === '8100') {
    return { dominantColorHex: '#f1f3f5', accentColorHex: '#dde2e7', visualKind: 'uni' };
  }
  if (material.defaultGrainDirection === 'po-delce') {
    return { dominantColorHex: '#c19c71', accentColorHex: '#987248', visualKind: 'wood' };
  }
  return { dominantColorHex: '#dfe4ea', accentColorHex: '#c4ccd6', visualKind: 'uni' };
}

function rgbToHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function analyzeImageWithSips(imagePath) {
  const tmpBmp = `${imagePath}.probe.bmp`;
  try {
    execFileSync('sips', ['-z', '32', '32', '-s', 'format', 'bmp', imagePath, '--out', tmpBmp], {
      stdio: 'ignore',
    });
    const bmp = fs.readFileSync(tmpBmp);
    const offset = bmp.readUInt32LE(10);
    const w = bmp.readInt32LE(18);
    const h = Math.abs(bmp.readInt32LE(22));
    const bpp = bmp.readUInt16LE(28);
    const stride = Math.ceil((w * bpp) / 32) * 4;
    const bytesPerPx = Math.max(3, bpp / 8);

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    const lumGrid = [];
    for (let y = 0; y < h; y += 1) {
      const row = [];
      for (let x = 0; x < w; x += 1) {
        const i = offset + y * stride + x * bytesPerPx;
        if (i + 2 >= bmp.length) {
          row.push(128);
          continue;
        }
        const b = bmp[i];
        const g = bmp[i + 1];
        const r = bmp[i + 2];
        rSum += r;
        gSum += g;
        bSum += b;
        count += 1;
        row.push((r + g + b) / 3);
      }
      lumGrid.push(row);
    }

    let dx = 0;
    let dy = 0;
    for (let y = 0; y < h - 1; y += 1) {
      for (let x = 0; x < w - 1; x += 1) {
        dx += Math.abs(lumGrid[y][x + 1] - lumGrid[y][x]);
        dy += Math.abs(lumGrid[y + 1][x] - lumGrid[y][x]);
      }
    }

    const rAvg = rSum / Math.max(1, count);
    const gAvg = gSum / Math.max(1, count);
    const bAvg = bSum / Math.max(1, count);

    return {
      dominantColorHex: rgbToHex(rAvg, gAvg, bAvg),
      accentColorHex: rgbToHex(rAvg * 0.8, gAvg * 0.8, bAvg * 0.8),
      measuredGrainAxis: dy < dx * 0.9 ? 'vertical' : dx < dy * 0.9 ? 'horizontal' : 'vertical',
    };
  } finally {
    if (fs.existsSync(tmpBmp)) {
      fs.unlinkSync(tmpBmp);
    }
  }
}

async function fetchBufferWithRetry(url, options = {}, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await globalThis.fetch(url, {
        ...options,
        headers: {
          'User-Agent': USER_AGENT,
          ...(options.headers || {}),
        },
        signal: globalThis.AbortSignal.timeout(15000),
      });
      if (res.status === 404 || res.status === 410 || res.status === 400) {
        return null;
      }
      if (!res.ok) {
        if (attempt === retries) return null;
        await delay(400 * (attempt + 1));
        continue;
      }
      const ct = res.headers.get('content-type') || '';
      const arr = await res.arrayBuffer();
      return { buffer: Buffer.from(arr), contentType: ct };
    } catch {
      if (attempt === retries) return null;
      await delay(400 * (attempt + 1));
    }
  }
  return null;
}

async function fetchText(url, options = {}) {
  const res = await fetchBufferWithRetry(url, options);
  if (!res) return null;
  return res.buffer.toString('utf8');
}

async function downloadAndOptimizeImage(url, destPath, maxEdgePx = 400) {
  const res = await fetchBufferWithRetry(url);
  if (!res || !res.contentType.startsWith('image/') || res.buffer.length < 250) {
    return false;
  }

  const ext = res.contentType.includes('webp')
    ? 'webp'
    : res.contentType.includes('png')
      ? 'png'
      : 'jpg';
  const tmpRaw = `${destPath}.raw.${ext}`;
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(tmpRaw, res.buffer);
  try {
    execFileSync(
      'sips',
      ['-Z', String(maxEdgePx), '-s', 'format', 'jpeg', '-s', 'formatOptions', '82', tmpRaw, '--out', destPath],
      { stdio: 'ignore' },
    );
    return fs.existsSync(destPath) && fs.statSync(destPath).size > 200;
  } catch {
    return false;
  } finally {
    if (fs.existsSync(tmpRaw)) {
      fs.unlinkSync(tmpRaw);
    }
  }
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx], idx);
      await delay(100);
    }
  });
  await Promise.all(runners);
}

async function buildEggerIndexes() {
  const pageByKey = new Map();
  const xml = await fetchText(EGGER_SITEMAP_URL);
  if (xml) {
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    for (const url of locs) {
      const m = url.match(/\/(?:decors|dekory|dekore)\/([A-Z]\d+)_([^?]+)/i);
      if (!m) continue;
      const code = m[1].toUpperCase();
      const fin = m[2].toUpperCase();
      const fullKey = `${code}_${fin}`;
      const score = url.includes('/en/') ? 3 : url.includes('/cs/') ? 2 : url.includes('/de/') ? 1 : 0;
      if (score === 0) continue;

      const prevFull = pageByKey.get(fullKey);
      if (!prevFull || score > prevFull.score) {
        pageByKey.set(fullKey, { url, score });
      }
      const prevCode = pageByKey.get(code);
      if (!prevCode || score > prevCode.score) {
        pageByKey.set(code, { url, score });
      }
    }
  }

  const surfaceUrlByCode = new Map();
  for (const pageUrl of [EGGER_TEXTURES_URL, EGGER_ST40_URL]) {
    const html = await fetchText(pageUrl);
    if (!html) continue;
    const urls = [...new Set(html.match(/https:\/\/cdn\.egger\.com\/img\/cms\/[^"'\s<>)]+/g) || [])]
      .map((u) => u.replace(/&amp;/g, '&'))
      .filter((u) => u.includes('width=768') || u.includes('FALLBACK'));

    // Prioritize clean u961 macro texture swatches first, then texture/structure close-ups
    const ordered = urls.sort((a, b) => {
      const rank = (u) =>
        u.includes('structure_format_25')
          ? 0
          : u.includes('edp_edc24_texture_')
            ? 1
            : u.includes('structure_texture_') || u.includes('structure_detail_')
              ? 2
              : 3;
      return rank(a) - rank(b);
    });

    for (const u of ordered) {
      const filename = u.split('/').pop()?.split('?')[0] || '';
      const m = filename.match(/(?:_|^)(st\d+|pm|pg|hg|sm|tm\d+|pa)(?:_|\.)/i);
      if (m) {
        const code = m[1].toUpperCase();
        if (!surfaceUrlByCode.has(code)) {
          surfaceUrlByCode.set(code, u);
        }
      }
    }
  }

  return { pageByKey, surfaceUrlByCode };
}

async function buildKronospanIndexes() {
  const decorImageByCode = new Map();
  const surfaceUrlByCode = new Map();

  const initText = await fetchText(KRONO_INIT_URL, {
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  if (initText) {
    try {
      const initJson = JSON.parse(initText);
      for (const col of initJson.data || []) {
        for (const item of col.items || []) {
          if (item.decor_number && item.decor_image) {
            decorImageByCode.set(
              String(item.decor_number).toUpperCase(),
              `https://kronospan.com${item.decor_image}`,
            );
          }
        }
      }
      for (const tex of initJson.filters?.textures || []) {
        const slugMatch = tex.image?.match(/\/textures\/([a-z0-9]+)_/i);
        if (slugMatch) {
          const code = slugMatch[1].toUpperCase();
          surfaceUrlByCode.set(code, `https://kronospan.com/public/files/textures/${code.toLowerCase()}.jpg`);
        }
      }
      const cols = initJson.filters?.collections || [];
      await runPool(cols, 6, async (col) => {
        const colRes = await fetchText(KRONO_GET_DECORS_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ collection_id: col.id }),
        });
        if (!colRes) return;
        const parsed = JSON.parse(colRes);
        for (const item of parsed.data || []) {
          if (item.decor_number && item.decor_image) {
            const key = String(item.decor_number).toUpperCase();
            if (!decorImageByCode.has(key)) {
              decorImageByCode.set(key, `https://kronospan.com${item.decor_image}`);
            }
          }
        }
      });
    } catch {
      // Ignore partial JSON errors and proceed with search/supplier fallbacks
    }
  }

  for (const extraCode of ['SM', 'BS', 'MG', 'HU', 'FP', 'PE', 'PW', 'SN', 'SU', 'HG', 'RW', 'RT', 'PR', 'PT']) {
    if (!surfaceUrlByCode.has(extraCode)) {
      surfaceUrlByCode.set(
        extraCode,
        `https://kronospan.com/public/files/textures/${extraCode.toLowerCase()}.jpg`,
      );
    }
  }

  return { decorImageByCode, surfaceUrlByCode };
}

async function resolveEggerDecorImageUrl(decorCode, finishCode, eggerIndexes, siblingIds) {
  const numPart = finishCode.startsWith('ST') ? finishCode.slice(2) : finishCode;
  const pageEntry =
    eggerIndexes.pageByKey.get(`${decorCode}_${numPart}`) ||
    eggerIndexes.pageByKey.get(`${decorCode}_${finishCode}`) ||
    eggerIndexes.pageByKey.get(decorCode);

  if (pageEntry) {
    const html = await fetchText(pageEntry.url);
    if (html) {
      const m = html.match(/https:\/\/cdn\.egger\.com\/img\/pim\/(\d+\/\d+)\//);
      if (m) {
        return `https://cdn.egger.com/img/pim/${m[1]}/original.jpg?width=480&srcext=png`;
      }
    }
  }

  for (const id of siblingIds) {
    const candidate = `https://www.truhlarske-prirezy.cz/admin/pictures/plosny/${id}.jpg`;
    const head = await fetchBufferWithRetry(candidate, { method: 'HEAD' }, 0);
    if (head && head.contentType.startsWith('image/')) {
      return candidate;
    }
  }
  return null;
}

async function resolveKronospanDecorImageUrl(decorCode, kronoIndexes, siblingIds) {
  const candidates = [
    decorCode,
    decorCode.padStart(4, '0'),
    decorCode.replace(/^0+/, ''),
    decorCode.startsWith('K') ? decorCode : `K${decorCode}`,
  ];
  for (const c of candidates) {
    if (kronoIndexes.decorImageByCode.has(c)) {
      return kronoIndexes.decorImageByCode.get(c);
    }
  }

  const searchHtml = await fetchText(
    `https://kronospan.com/en_EN/search?q=${encodeURIComponent(decorCode)}`,
  );
  if (searchHtml) {
    const thumb = searchHtml.match(/\/public\/thumbs\/320x0\/decors\/[^"'\s<>)]+/);
    if (thumb) {
      return `https://kronospan.com${thumb[0]}`;
    }
  }

  for (const id of siblingIds) {
    const candidate = `https://www.truhlarske-prirezy.cz/admin/pictures/plosny/${id}.jpg`;
    const head = await fetchBufferWithRetry(candidate, { method: 'HEAD' }, 0);
    if (head && head.contentType.startsWith('image/')) {
      return candidate;
    }
  }
  return null;
}

async function main() {
  const { availableOnly, force } = parseArgs(process.argv.slice(2));
  const materials = JSON.parse(fs.readFileSync(MATERIALS_PATH, 'utf8'));

  fs.mkdirSync(DECORS_DIR, { recursive: true });
  fs.mkdirSync(SURFACES_DIR, { recursive: true });

  // Group Egger and Kronospan materials by (manufacturer, decorCode)
  const decorGroups = new Map();
  const surfaceGroups = new Map();

  for (const mat of materials) {
    const finishMeta = resolveFinishMetadata(mat);
    const mfr = mat.manufacturer;
    const code = extractPrimaryDecorCode(mat);

    if ((mfr === 'Egger' || mfr === 'Kronospan') && code) {
      const mfrKey = mfr.toLowerCase();
      const groupKey = `${mfrKey}:${code}`;
      if (!decorGroups.has(groupKey)) {
        decorGroups.set(groupKey, {
          key: groupKey,
          manufacturer: mfrKey,
          decorCode: code,
          finishCode: finishMeta.finishCode,
          hasAvailable: Boolean(mat.available),
          materialIds: [mat.id],
        });
      } else {
        const grp = decorGroups.get(groupKey);
        grp.materialIds.push(mat.id);
        if (mat.available) grp.hasAvailable = true;
      }

      if (finishMeta.finishCategory !== 'raw' && finishMeta.finishCode !== 'STD' && finishMeta.finishCode !== 'WOOD') {
        const surfKey = `${mfrKey}:${finishMeta.finishCode}`;
        if (!surfaceGroups.has(surfKey)) {
          surfaceGroups.set(surfKey, {
            key: surfKey,
            manufacturer: mfrKey,
            finishCode: finishMeta.finishCode,
            hasAvailable: Boolean(mat.available),
          });
        } else if (mat.available) {
          surfaceGroups.get(surfKey).hasAvailable = true;
        }
      }
    }
  }

  const decorList = Array.from(decorGroups.values());
  const surfaceList = Array.from(surfaceGroups.values());

  const needRemoteDecors = decorList.some((g) => {
    if (availableOnly && !g.hasAvailable) return false;
    const file = path.join(DECORS_DIR, `${g.manufacturer}-${slugify(g.decorCode)}.jpg`);
    return force || !fs.existsSync(file);
  });

  const needRemoteSurfaces = surfaceList.some((s) => {
    if (availableOnly && !s.hasAvailable) return false;
    const file = path.join(SURFACES_DIR, `${s.manufacturer}-${slugify(s.finishCode)}.jpg`);
    return force || !fs.existsSync(file);
  });

  let eggerIndexes = { pageByKey: new Map(), surfaceUrlByCode: new Map() };
  let kronoIndexes = { decorImageByCode: new Map(), surfaceUrlByCode: new Map() };

  if (needRemoteDecors || needRemoteSurfaces) {
    console.log('Loading public Egger and Kronospan catalogs...');
    [eggerIndexes, kronoIndexes] = await Promise.all([
      buildEggerIndexes(),
      buildKronospanIndexes(),
    ]);
  }

  let fetchedDecors = 0;
  let cachedDecors = 0;
  let fallbackDecors = 0;
  const decorFileByKey = new Map();

  await runPool(decorList, 5, async (grp) => {
    const filename = `${grp.manufacturer}-${slugify(grp.decorCode)}.jpg`;
    const localAbs = path.join(DECORS_DIR, filename);
    const publicRel = `/textures/decors/${filename}`;

    if (!force && fs.existsSync(localAbs) && fs.statSync(localAbs).size > 200) {
      cachedDecors += 1;
      decorFileByKey.set(grp.key, { localAbs, publicRel });
      return;
    }

    if (availableOnly && !grp.hasAvailable) {
      fallbackDecors += 1;
      return;
    }

    const url =
      grp.manufacturer === 'egger'
        ? await resolveEggerDecorImageUrl(grp.decorCode, grp.finishCode, eggerIndexes, grp.materialIds)
        : await resolveKronospanDecorImageUrl(grp.decorCode, kronoIndexes, grp.materialIds);

    if (url && (await downloadAndOptimizeImage(url, localAbs, 400))) {
      fetchedDecors += 1;
      decorFileByKey.set(grp.key, { localAbs, publicRel });
    } else {
      fallbackDecors += 1;
    }
  });

  let fetchedSurfaces = 0;
  let cachedSurfaces = 0;
  const surfaceFileByKey = new Map();

  await runPool(surfaceList, 5, async (surf) => {
    const filename = `${surf.manufacturer}-${slugify(surf.finishCode)}.jpg`;
    const localAbs = path.join(SURFACES_DIR, filename);
    const publicRel = `/textures/surfaces/${filename}`;

    if (!force && fs.existsSync(localAbs) && fs.statSync(localAbs).size > 200) {
      cachedSurfaces += 1;
      surfaceFileByKey.set(surf.key, publicRel);
      return;
    }

    if (availableOnly && !surf.hasAvailable) {
      return;
    }

    let url = null;
    if (surf.manufacturer === 'egger') {
      const aliasMap = {
        ST15: 'ST9',
        ST16: 'ST12',
        ST2: 'ST7',
        ST30: 'PG',
        ST89: 'ST87',
      };
      const code = surf.finishCode;
      url =
        eggerIndexes.surfaceUrlByCode.get(code) ||
        eggerIndexes.surfaceUrlByCode.get(aliasMap[code] || '') ||
        null;
    } else {
      const aliasMap = {
        AG: 'HG',
        PN: 'PE',
        FD: 'FP',
        DP: 'PW',
      };
      const code = surf.finishCode;
      url =
        kronoIndexes.surfaceUrlByCode.get(code) ||
        kronoIndexes.surfaceUrlByCode.get(aliasMap[code] || '') ||
        null;
    }

    if (url && (await downloadAndOptimizeImage(url, localAbs, 320))) {
      fetchedSurfaces += 1;
      surfaceFileByKey.set(surf.key, publicRel);
    }
  });

  // Analyze downloaded decor images once per decor file
  const analysisCache = new Map();
  for (const [key, fileInfo] of decorFileByKey.entries()) {
    analysisCache.set(key, analyzeImageWithSips(fileInfo.localAbs));
  }

  // Build manifest for all 528 materials
  const manifestEntries = {};
  let realMaterialCount = 0;
  let proceduralMaterialCount = 0;

  for (const mat of materials) {
    const finishMeta = resolveFinishMetadata(mat);
    const fallbackColors = resolveCalibratedDecorFallback(mat);
    const mfrLower = mat.manufacturer ? mat.manufacturer.toLowerCase() : null;
    const code = extractPrimaryDecorCode(mat);
    const decorKey =
      (mfrLower === 'egger' || mfrLower === 'kronospan') && code ? `${mfrLower}:${code}` : null;
    const surfKey =
      mfrLower === 'egger' || mfrLower === 'kronospan'
        ? `${mfrLower}:${finishMeta.finishCode}`
        : null;

    const decorFile = decorKey ? decorFileByKey.get(decorKey) : undefined;
    const surfacePath = surfKey ? surfaceFileByKey.get(surfKey) ?? null : null;
    const imageStats = decorKey ? analysisCache.get(decorKey) : undefined;

    const hasRealTexture = Boolean(decorFile);
    const source =
      hasRealTexture && (mfrLower === 'egger' || mfrLower === 'kronospan')
        ? mfrLower
        : 'procedural';

    if (hasRealTexture) realMaterialCount += 1;
    else proceduralMaterialCount += 1;

    const grainAxis =
      fallbackColors.visualKind === 'uni'
        ? 'none'
        : mat.defaultGrainDirection === 'po-delce'
          ? imageStats?.measuredGrainAxis ?? 'vertical'
          : fallbackColors.visualKind === 'wood'
            ? imageStats?.measuredGrainAxis ?? 'vertical'
            : 'none';

    manifestEntries[String(mat.id)] = {
      materialId: mat.id,
      manufacturer: mat.manufacturer,
      decorCode: mat.decorCode,
      texturePath: decorFile ? decorFile.publicRel : null,
      surfacePath,
      dominantColorHex: imageStats ? imageStats.dominantColorHex : fallbackColors.dominantColorHex,
      accentColorHex: imageStats ? imageStats.accentColorHex : fallbackColors.accentColorHex,
      finishCode: finishMeta.finishCode,
      finishCategory: finishMeta.finishCategory,
      finishLabelCz: finishMeta.finishLabelCz,
      sheenStrength: finishMeta.sheenStrength,
      roughness: finishMeta.roughness,
      grainAxis,
      source,
      visualKind: fallbackColors.visualKind,
    };
  }

  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    totalMaterials: materials.length,
    materials: manifestEntries,
  };

  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const availableMaterials = materials.filter((m) => m.available);
  const availableReal = availableMaterials.filter(
    (m) => manifestEntries[String(m.id)]?.texturePath !== null,
  ).length;
  const pctAvail = ((availableReal / Math.max(1, availableMaterials.length)) * 100).toFixed(1);

  console.log(
    [
      `Texture fetch complete (${availableOnly ? 'available-only' : 'all'}):`,
      `  Decors: ${fetchedDecors} fetched, ${cachedDecors} cached, ${fallbackDecors} procedural fallback`,
      `  Surfaces: ${fetchedSurfaces} fetched, ${cachedSurfaces} cached`,
      `  Manifest (${materials.length} total): ${realMaterialCount} real textures, ${proceduralMaterialCount} procedural`,
      `  Available coverage: ${availableReal}/${availableMaterials.length} (${pctAvail}%)`,
      `  Written: ${path.relative(ROOT_DIR, MANIFEST_PATH)}`,
    ].join('\n'),
  );
}

main().catch((err) => {
  console.error('fetch-textures failed:', err);
  process.exit(1);
});

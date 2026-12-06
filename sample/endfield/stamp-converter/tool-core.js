'use strict';
/*
 * おしこよ「画像＋タグパッケージ」変換ツールの中核ロジック（試作）
 * ブラウザと Node の両方で動く。外部ライブラリ不要。
 *
 * 役割:
 *  - ZIP を解凍する（store / deflate 対応、日本語ファイル名の UTF-8 / Shift_JIS 判定）
 *  - 定義データ（ファイル名 / SHA-256 → タグ）と照合する
 *  - おしこよ既存形式 image_tag_package v1 の .json.gz を生成する
 */

// ---------- 小物 ----------

function guessMime(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    webp: 'image/webp', gif: 'image/gif',
  }[ext] || 'application/octet-stream';
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);
function isImageName(name) {
  return IMAGE_EXTS.has((name.split('.').pop() || '').toLowerCase());
}

function base64Encode(bytes) {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function dedup(seq) {
  const seen = new Set(); const out = [];
  for (const v of seq) { if (v && !seen.has(v)) { seen.add(v); out.push(v); } }
  return out;
}

// ---------- ZIP 解凍 ----------

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function decodeZipName(bytes, utf8Flag) {
  try {
    return new TextDecoder(utf8Flag ? 'utf-8' : 'shift_jis').decode(bytes);
  } catch (e) {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/**
 * ZIP の ArrayBuffer から [{ name, bytes, lastModified }] を返す。
 * システムファイル (__MACOSX, .DS_Store 等) は除外する。
 */
async function unzipEntries(arrayBuffer) {
  const buf = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  // End of Central Directory を末尾から探す
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 65536; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP形式ではありません（EOCDが見つかりません）');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true); // central directory offset

  const entries = [];
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const nameBytes = buf.subarray(p + 46, p + 46 + nameLen);
    const name = decodeZipName(nameBytes, (flags & 0x800) !== 0);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const base = name.split('/').pop();
    if (name.includes('__MACOSX/') || base === '.DS_Store' || base === 'Thumbs.db' || base.startsWith('.')) continue;

    // ローカルヘッダから実データ位置を求める
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const comp = buf.subarray(dataStart, dataStart + compSize);
    let bytes;
    if (method === 0) bytes = new Uint8Array(comp);
    else if (method === 8) bytes = await inflateRaw(comp);
    else throw new Error(`未対応のZIP圧縮形式です (method=${method}): ${name}`);
    entries.push({ name, bytes, lastModified: Date.now() });
  }
  return entries;
}

// ---------- 照合とパッケージ生成 ----------

/**
 * files: [{ name(パス可), bytes, lastModified }]
 * definitions: { commonTags: [], items: [{ file, sha256?, tags: [] }] }
 * 照合優先順: SHA-256 → ファイル名。ファイル名で複数候補が当たる場合は曖昧として報告。
 */
async function buildPackage(files, definitions) {
  const commonTags = definitions.commonTags || [];
  const items = definitions.items || [];

  const byName = new Map();
  for (const f of files) {
    const base = f.name.split('/').pop();
    if (!byName.has(base)) byName.set(base, []);
    byName.get(base).push(f);
  }
  const byHash = new Map();
  for (const item of items) {
    if (item.sha256) byHash.set(item.sha256.toLowerCase(), item);
  }

  const tagMap = {}; const labelToId = {};
  const tagId = (label) => {
    if (!(label in labelToId)) {
      const id = `t${Object.keys(labelToId).length}`;
      labelToId[label] = id; tagMap[id] = label;
    }
    return labelToId[label];
  };

  const images = [];
  const report = { matched: 0, commonOnly: 0, ambiguous: [], usedItems: new Set() };

  for (const f of files) {
    const base = f.name.split('/').pop();
    let item = null;
    const hash = await sha256Hex(f.bytes);
    if (byHash.has(hash)) {
      item = byHash.get(hash);
    } else {
      const candidates = items.filter(it => it.file === base);
      const fileCandidates = byName.get(base) || [];
      if (candidates.length === 1 && fileCandidates.length === 1) item = candidates[0];
      else if (candidates.length >= 1 && fileCandidates.length > 1) {
        report.ambiguous.push(base);
      }
    }

    let tags;
    if (item) {
      report.matched++;
      report.usedItems.add(item);
      tags = dedup([...commonTags, ...(item.tags || [])]);
    } else {
      report.commonOnly++;
      tags = dedup([...commonTags]);
    }

    const mime = guessMime(base);
    images.push({
      name: base,
      type: mime,
      lastModified: f.lastModified || Date.now(),
      data: `data:${mime};base64,${base64Encode(f.bytes)}`,
      tags: tags.map(tagId),
      _tagLabels: tags,
    });
  }

  report.unusedItems = items.filter(it => !report.usedItems.has(it));
  const pkg = {
    version: 1,
    type: 'image_tag_package',
    timestamp: new Date().toISOString(),
    tagMap,
    images: images.map(({ _tagLabels, ...rest }) => rest),
  };
  return { pkg, report, images };
}

async function packageToBlob(pkg) {
  const json = JSON.stringify(pkg);
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
  return await new Response(stream).blob();
}

// ---------- 書き出し（Node テスト用） ----------

const OshikoyoToolCore = { unzipEntries, buildPackage, packageToBlob, guessMime, isImageName, sha256Hex };
if (typeof module !== 'undefined' && module.exports) module.exports = OshikoyoToolCore;
if (typeof window !== 'undefined') window.OshikoyoToolCore = OshikoyoToolCore;

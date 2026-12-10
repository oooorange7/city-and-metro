'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');

const keyPattern = /^metro-game\.community\.slot\.[a-zA-Z0-9_.-]{1,220}$/;
const maxBytes = 64 * 1024 * 1024;
const exists = file => fs.existsSync(file);
const folder = dir => fs.mkdirSync(dir, { recursive: true });
const text = file => fs.readFileSync(file, 'utf8');
const empty = () => ({ games: {}, slots: {} });

function atomicWrite(file, value) {
  folder(path.dirname(file));
  const temporary = path.join(path.dirname(file), '.' + randomUUID() + '.tmp');
  try {
    const descriptor = fs.openSync(temporary, 'wx');
    try {
      fs.writeFileSync(descriptor, value, 'utf8');
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function validateEnvelope(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > maxBytes) throw Error('存档大小无效');
  const env = JSON.parse(value);
  if (env.format !== 'city-metro-save' || typeof env.body !== 'string') throw Error('存档格式无效');
  let hash = 0x811c9dc5;
  for (let i = 0; i < env.body.length; i++) hash = Math.imul(hash ^ env.body.charCodeAt(i), 0x01000193);
  if ((hash >>> 0).toString(16).padStart(8, '0') !== env.checksum) throw Error('存档校验失败');
  return env;
}

function validateIndex(json) {
  const idx = JSON.parse(json);
  const record = value => value && typeof value === 'object' && !Array.isArray(value);
  if (!record(idx.games) || !record(idx.slots)) throw Error('存档目录格式无效');
  for (const [id, slot] of Object.entries(idx.slots)) {
    if (!record(slot) || slot.slotId !== id || !keyPattern.test(slot.key) ||
        typeof slot.gameId !== 'string' || !['manual', 'auto', 'backup'].includes(slot.kind) ||
        !Array.isArray(slot.date) || slot.date.length !== 3 || !slot.date.every(Number.isSafeInteger) ||
        !Object.hasOwn(idx.games, slot.gameId) || slot.store !== 'desktop') throw Error('存档目录条目无效');
  }
  return idx;
}

function openStore(root) {
  const active = path.join(root, 'Saves');
  const backups = path.join(root, 'Backups');
  const imports = path.join(root, '待导入');
  const originals = path.join(root, '已导入原件');
  const indexPath = path.join(root, 'index.json');
  const previousPath = path.join(root, 'index.previous.json');
  [active, backups, imports, originals].forEach(folder);
  const slotFile = key => {
    if (!keyPattern.test(key)) throw Error('存档标识无效');
    return path.join(active, key + '.cmsave.json');
  };
  const archiveDir = id => path.join(backups, createHash('sha256').update(id).digest('hex').slice(0, 16));
  const archiveOf = slot => path.join(archiveDir(slot.gameId), slot.kind + '-' + slot.date.join('-') + '-' + slot.key + '.cmsave.json');
  const hasSlot = slot => exists(slotFile(slot.key)) || exists(archiveOf(slot));
  const candidate = file => {
    try {
      const candidate = validateIndex(text(file));
      return Object.values(candidate.slots).every(hasSlot) ? candidate : null;
    } catch { return null; }
  };
  let index = candidate(indexPath);
  let recovery = '';
  if (!index) {
    index = candidate(previousPath);
    if (index) {
      atomicWrite(indexPath, JSON.stringify(index));
      recovery = '已从上一份完好的目录恢复存档。';
    } else if (exists(indexPath) || exists(previousPath) || fs.readdirSync(active).some(n => n.endsWith('.cmsave.json'))) {
      throw Error('存档目录损坏，现有进度文件和历史备份仍可在存档文件夹中查看和手动导入。');
    } else {
      index = empty();
      atomicWrite(indexPath, JSON.stringify(index));
    }
  }

  function pruneAutomatic(gameId) {
    const dir = archiveDir(gameId);
    const keep = new Set(Object.values(index.slots).map(archiveOf));
    const previous = candidate(previousPath);
    if (previous) for (const slot of Object.values(previous.slots)) keep.add(archiveOf(slot));
    const files = fs.readdirSync(dir)
      .filter(name => name.startsWith('auto-') && name.endsWith('.cmsave.json'))
      .map(name => path.join(dir, name))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    for (const file of files.slice(12)) if (!keep.has(file)) fs.rmSync(file);
  }

  return {
    root, backups, imports, originals, recovery,
    readIndex: () => JSON.stringify(index),
    writeIndex(json) {
      const next = validateIndex(json);
      const existing = new Set(Object.values(index.slots).map(s => s.key));
      const autos = new Set();
      for (const slot of Object.values(next.slots)) {
        if (existing.has(slot.key)) continue;
        const value = text(slotFile(slot.key));
        validateEnvelope(value);
        atomicWrite(archiveOf(slot), value);
        atomicWrite(path.join(archiveDir(slot.gameId), '进度名称.txt'), String(slot.name || slot.gameId));
        if (slot.kind === 'auto') autos.add(slot.gameId);
      }
      atomicWrite(previousPath, JSON.stringify(index));
      atomicWrite(indexPath, json);
      index = next;
      for (const id of autos) {
        try { pruneAutomatic(id); } catch (error) { console.warn('保留了额外自动备份', error.message); }
      }
    },
    put(key, value) {
      validateEnvelope(value);
      atomicWrite(slotFile(key), value);
    },
    get(key) {
      const file = slotFile(key);
      const slot = Object.values(index.slots).find(s => s.key === key);
      let original = null;
      if (exists(file)) {
        original = text(file);
        try { validateEnvelope(original); return original; } catch { /* 继续尝试备份。 */ }
      }
      return slot && exists(archiveOf(slot)) ? text(archiveOf(slot)) : original;
    },
    remove(key) {
      if (Object.values(index.slots).some(s => s.key === key)) return;
      fs.rmSync(slotFile(key), { force: true });
    },
    importFiles() {
      return fs.readdirSync(imports, { withFileTypes: true }).filter(file =>
        file.isFile() && /\.cmsave\.json$/i.test(file.name))
        .map(file => {
          const full = path.join(imports, file.name);
          if (fs.statSync(full).size > maxBytes) return { name: file.name, error: '文件过大' };
          const value = text(full).replace(/^\uFEFF/, '');
          return { name: file.name, value, digest: createHash('sha256').update(value).digest('hex') };
        });
    },
    finishImport(name, digest) {
      if (path.basename(name) !== name || !/\.cmsave\.json$/i.test(name)) throw Error('文件名无效');
      if (!Object.values(index.slots).some(slot => slot.importSource === digest)) throw Error('导入尚未保存');
      const source = path.join(imports, name), dest = path.join(originals, name);
      if (!exists(source)) return;
      if (!exists(dest)) fs.renameSync(source, dest);
      else if (text(source) === text(dest)) fs.rmSync(source);
      else fs.renameSync(source, path.join(originals, digest.slice(0, 10) + '-' + name));
    },
  };
}

module.exports = { openStore, validateEnvelope };

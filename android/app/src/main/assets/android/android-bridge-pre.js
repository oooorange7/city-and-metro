'use strict';
// Pre-boot Android bridge: runs BEFORE game scripts so window.MetroDesktop,
// safe-area insets, and hardware keyboard/mouse mode are ready on frame 0.
(function () {
  const N = window.MetroNative;
  if (!N) return;

  // ---------------- Async Native I/O Dispatcher ----------------
  let seq = 0;
  const pending = new Map();
  function nextId() { return 'c' + (++seq); }

  window.__metroAsyncDone = function (callId, ok, error) {
    const entry = pending.get(callId);
    if (!entry) return;
    pending.delete(callId);
    if (!ok) {
      entry.reject(new Error(error || '本机存档操作失败'));
      return;
    }
    try {
      if (entry.take) {
        const raw = N.takeResult(callId);
        entry.resolve(entry.parseJson ? (raw ? JSON.parse(raw) : []) : raw);
      } else {
        entry.resolve();
      }
    } catch (e) {
      entry.reject(e);
    }
  };

  function parseSync(raw) {
    const res = JSON.parse(raw || '{}');
    if (!res.ok) throw new Error(res.error || '本机存档服务不可用');
    return res.value;
  }

  let closeHandler = null;
  window.__metroTriggerClose = function () {
    if (typeof closeHandler === 'function') {
      try { closeHandler(); } catch (e) { N.completeClose(false, String(e && e.message || e)); }
    } else {
      N.completeClose(true, '');
    }
  };

  // ---------------- window.MetroDesktop (100% Electron Parity) ----------------
  window.MetroDesktop = {
    isAndroid: true,
    index: function () { return parseSync(N.readIndex()); },
    writeIndex: function (json) { return parseSync(N.writeIndex(String(json))); },
    put: function (key, text) {
      const id = nextId();
      return new Promise(function (resolve, reject) {
        pending.set(id, { resolve: resolve, reject: reject, take: false });
        N.startPut(id, String(key), String(text));
      });
    },
    get: function (key) {
      const id = nextId();
      return new Promise(function (resolve, reject) {
        pending.set(id, { resolve: resolve, reject: reject, take: true, parseJson: false });
        N.startGet(id, String(key));
      });
    },
    remove: function (key) {
      const id = nextId();
      return new Promise(function (resolve, reject) {
        pending.set(id, { resolve: resolve, reject: reject, take: false });
        N.startRemove(id, String(key));
      });
    },
    importFiles: function () {
      const id = nextId();
      return new Promise(function (resolve, reject) {
        pending.set(id, { resolve: resolve, reject: reject, take: true, parseJson: true });
        N.startImportFiles(id);
      });
    },
    finishImport: function (name, digest) {
      const id = nextId();
      return new Promise(function (resolve, reject) {
        pending.set(id, { resolve: resolve, reject: reject, take: false });
        N.startFinishImport(id, String(name), String(digest));
      });
    },
    openSaves: function () {
      try { N.openSaves(); return Promise.resolve(''); }
      catch (e) { return Promise.resolve(String(e && e.message || e)); }
    },
    onClose: function (fn) { closeHandler = fn; },
    completeClose: function (ok, message) { N.completeClose(!!ok, String(message || '')); },
  };

  // ---------------- Safe Area Cutout Insets ----------------
  window.__metroSetSafeInsets = function (top, right, bottom, left) {
    const root = document.documentElement;
    if (!root) return;
    root.style.setProperty('--safe-top', Math.max(0, Number(top) || 0) + 'px');
    root.style.setProperty('--safe-right', Math.max(0, Number(right) || 0) + 'px');
    root.style.setProperty('--safe-bottom', Math.max(0, Number(bottom) || 0) + 'px');
    root.style.setProperty('--safe-left', Math.max(0, Number(left) || 0) + 'px');
    if (window.CM && window.CM.ui && window.CM.ui.queueLayout) {
      window.CM.ui.queueLayout();
    }
  };
  try {
    const insets = JSON.parse(N.getSafeInsets() || '{}');
    window.__metroSetSafeInsets(insets.top || 0, insets.right || 0, insets.bottom || 0, insets.left || 0);
  } catch (e) { /* ignore */ }

  // ---------------- Tablet Keyboard & Mouse / Touch Mode ----------------
  const PREF_KEY = 'cm1.android.inputMode';
  let pref = 'auto';
  try {
    const saved = localStorage.getItem(PREF_KEY);
    if (saved === 'auto' || saved === 'touch' || saved === 'kbm') pref = saved;
  } catch (e) { /* ignore */ }

  let hw = { mouse: false, keyboard: false };
  try {
    const parsed = JSON.parse(N.getHardwareInput() || '{}');
    hw.mouse = !!parsed.mouse;
    hw.keyboard = !!parsed.keyboard;
  } catch (e) { /* ignore */ }

  let lastKbmEventAt = -1e9;
  let effective = 'touch';

  function computeEffective() {
    if (pref === 'kbm') return 'kbm';
    if (pref === 'touch') return 'touch';
    if (hw.mouse || hw.keyboard) return 'kbm';
    if (lastKbmEventAt > 0 && performance.now() - lastKbmEventAt < 8000) return 'kbm';
    return 'touch';
  }

  function applyInputMode(notify) {
    const next = computeEffective();
    const changed = next !== effective || document.documentElement.dataset.inputMode !== next;
    effective = next;
    document.documentElement.dataset.inputMode = next;
    if (changed && window.CM) {
      if (window.CM.Settings && window.CM.Settings.apply) window.CM.Settings.apply('uiScale');
      if (window.CM.ui) {
        if (window.CM.ui.layoutHud) window.CM.ui.layoutHud();
        if (window.CM.ui.renderToolbar) window.CM.ui.renderToolbar();
        if (window.CM.ui.queueLayout) window.CM.ui.queueLayout();
        if (notify && window.CM.ui.toast) {
          window.CM.ui.toast(
            next === 'kbm' ? '已切换至键鼠模式（支持右键菜单、滚轮缩放与全部快捷键）' : '已切换至触控模式',
            'info'
          );
        }
      }
    }
    return next;
  }

  window.MetroAndroidInput = {
    getPref: function () { return pref; },
    setPref: function (next) {
      if (next !== 'auto' && next !== 'touch' && next !== 'kbm') next = 'auto';
      pref = next;
      try { localStorage.setItem(PREF_KEY, pref); } catch (e) { /* ignore */ }
      return applyInputMode(false);
    },
    getEffective: function () { return effective; },
    getHardware: function () { return { mouse: hw.mouse, keyboard: hw.keyboard }; },
    noteKbmActivity: function () {
      lastKbmEventAt = performance.now();
      if (pref === 'auto' && effective !== 'kbm') applyInputMode(false);
    },
    noteTouchActivity: function () {
      if (pref === 'auto' && !hw.mouse && !hw.keyboard && effective !== 'touch') {
        lastKbmEventAt = -1e9;
        applyInputMode(false);
      }
    },
    apply: applyInputMode,
  };

  window.__metroHardwareInputChanged = function (hasMouse, hasKeyboard) {
    const hadAny = hw.mouse || hw.keyboard;
    hw.mouse = !!hasMouse;
    hw.keyboard = !!hasKeyboard;
    const hasAny = hw.mouse || hw.keyboard;
    if (pref === 'auto') {
      applyInputMode(hadAny !== hasAny);
    }
  };

  applyInputMode(false);
})();

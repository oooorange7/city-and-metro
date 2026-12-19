'use strict';
// Post-boot Android bridge: runs AFTER js/main.js to wire native SAF file
// exports (saves, schematic PNG, review poster PNG), hardware KBM detection,
// Android Back handling, lifecycle autosave, and Settings UI extensions.
(function (CM) {
  const N = window.MetroNative;
  if (!N || !CM) return;
  const U = CM.U, h = U && U.h;
  const Input = window.MetroAndroidInput;

  // ---------------- Native Export Hooks (SAF) ----------------
  if (CM.Save) {
    CM.Save.download = function (text, filename) {
      const res = JSON.parse(N.exportTextFile(String(filename || 'metro-save.cmsave.json'), 'application/json', String(text || '')) || '{}');
      if (!res.ok) throw new Error(res.error || '无法导出存档文件');
    };
  }

  if (U) {
    U.downloadBlob = function (blob, filename) {
      if (!blob || !blob.size) throw new Error('无法生成文件');
      const mime = blob.type || (/\.png$/i.test(filename || '') ? 'image/png' : 'application/octet-stream');
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const dataUrl = String(reader.result || '');
          const comma = dataUrl.indexOf(',');
          const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
          const res = JSON.parse(N.exportBase64File(String(filename || 'metro-export.png'), mime, b64) || '{}');
          if (!res.ok && CM.ui && CM.ui.toast) {
            CM.ui.toast('导出失败：' + (res.error || '未知错误'), 'bad');
          }
        } catch (e) {
          if (CM.ui && CM.ui.toast) CM.ui.toast('导出失败：' + (e && e.message || e), 'bad');
        }
      };
      reader.onerror = function () {
        if (CM.ui && CM.ui.toast) CM.ui.toast('读取导出数据失败', 'bad');
      };
      reader.readAsDataURL(blob);
    };
  }

  // ---------------- Theme Sync With Native Window ----------------
  if (typeof CM.setTheme === 'function') {
    const origSetTheme = CM.setTheme;
    CM.setTheme = function (name) {
      try { N.setTheme(name === 'dark' ? 'dark' : 'light'); } catch (e) { /* ignore */ }
      return origSetTheme.apply(this, arguments);
    };
    try { N.setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'); } catch (e) { /* ignore */ }
  }

  // ---------------- Compact Mode Awareness for Tablet KBM ----------------
  if (CM.UI && CM.UI.prototype && typeof CM.UI.prototype.compact === 'function') {
    const origCompact = CM.UI.prototype.compact;
    CM.UI.prototype.compact = function () {
      if (Input && Input.getEffective() === 'kbm' && window.innerWidth >= 820) {
        return false;
      }
      return origCompact.call(this);
    };
  }

  // ---------------- Real-Time Input Activity Detection ----------------
  window.addEventListener('pointerdown', function (e) {
    if (!Input) return;
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
      Input.noteKbmActivity();
    } else if (e.pointerType === 'touch') {
      Input.noteTouchActivity();
    }
  }, { capture: true, passive: true });

  window.addEventListener('pointermove', function (e) {
    if (Input && e.pointerType === 'mouse') {
      Input.noteKbmActivity();
    }
  }, { capture: true, passive: true });

  window.addEventListener('wheel', function () {
    if (Input) Input.noteKbmActivity();
  }, { capture: true, passive: true });

  window.addEventListener('keydown', function (e) {
    if (e.code === 'F11') {
      e.preventDefault();
      try { N.toggleFullscreen(); } catch (err) { /* ignore */ }
      return;
    }
    if (Input && e.code && !e.isComposing && e.keyCode !== 229) {
      const t = e.target;
      const inText = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (!inText) Input.noteKbmActivity();
    }
  }, true);

  // ---------------- Synthetic Right-Click Fallback (Quirky Tablet OEMs) ----------------
  window.__metroSyntheticRightClick = function (x, y) {
    const target = document.elementFromPoint(x, y);
    if (!target) return;
    const ev = new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, view: window,
      clientX: x, clientY: y, button: 2, buttons: 2,
    });
    target.dispatchEvent(ev);
    if (target.id === 'map' && CM.tools && CM.game && CM.ui && !CM.ui.blocking()) {
      CM.tools.onRight({ clientX: x, clientY: y, button: 2, preventDefault: function () {} });
    }
  };

  // ---------------- Native Quit & Android Back Button ----------------
  if (CM.UI && CM.UI.prototype) {
    CM.UI.prototype.quitGame = function () {
      const self = this;
      this.confirm(
        '退出游戏？',
        '进度已保存在本机，下次打开应用可点击「继续游戏」。',
        '退出',
        function () { N.quitApp(); },
        false,
        'power'
      );
    };
  }

  let lastBackExitAt = 0;
  window.__metroAndroidBack = function () {
    if (CM.isLoading && CM.isLoading()) return;
    const screen = document.getElementById('screen');
    const onStartMenu = !CM.game && screen && !screen.classList.contains('hidden')
      && !!screen.querySelector('.start-menu');

    if (onStartMenu) {
      const now = Date.now();
      if (now - lastBackExitAt < 2000) {
        N.quitApp();
      } else {
        lastBackExitAt = now;
        if (CM.ui && CM.ui.toast) CM.ui.toast('再按一次返回键退出游戏', 'info');
        else N.showToast('再按一次返回键退出游戏');
      }
      return;
    }

    // Dispatch standard Escape keydown so every game screen, modal, OpsApp,
    // VoicesApp, NetMap, Stats, dropdown, panel, and tool closes identically to desktop.
    const target = (document.activeElement && document.activeElement !== document.body)
      ? document.activeElement : window;
    const ev = new KeyboardEvent('keydown', {
      key: 'Escape', code: 'Escape', keyCode: 27, which: 27,
      bubbles: true, cancelable: true,
    });
    target.dispatchEvent(ev);
  };

  // ---------------- Lifecycle Pause Auto-Save ----------------
  window.__metroAndroidPause = function () {
    try {
      if (CM.Sound && CM.Sound.stopCues) CM.Sound.stopCues(true);
      if ((!CM.isLoading || !CM.isLoading()) && CM.game && CM.ui && !CM.ui.isSaved()) {
        CM.ui.doAutosave(true);
      }
    } catch (e) {
      console.error('Android pause autosave failed', e);
    }
  };

  // ---------------- Settings Extensions (Input Mode & Full Backup ZIP) ----------------
  if (CM.UI && CM.UI.settingsExtra && h) {
    const ic = function (name) { return CM.icon ? CM.icon(name) : null; };
    const snd = function (name) { if (CM.Sound) CM.Sound.play(name); };

    if (Array.isArray(CM.UI.settingsExtra.display)) {
      CM.UI.settingsExtra.display.push(function () {
        if (!Input) return null;
        const opts = [['auto', '自动'], ['touch', '触控'], ['kbm', '键鼠']];
        const hw = Input.getHardware();
        const hwLabels = [];
        if (hw.mouse) hwLabels.push('鼠标');
        if (hw.keyboard) hwLabels.push('实体键盘');
        const desc = (hwLabels.length ? '当前已连接：' + hwLabels.join(' + ') + '。' : '')
          + '平板连接键鼠时自动启用右键菜单、滚轮缩放、悬停提示与快捷键标注。';

        const seg = h('div', { class: 'seg-ctl' });
        const btns = opts.map(function (o) {
          return h('button', {
            class: Input.getPref() === o[0] ? 'on' : '',
            'data-silent': '1',
            onclick: function () {
              if (Input.getPref() === o[0]) return;
              Input.setPref(o[0]);
              snd('soft');
              btns.forEach(function (b, idx) { b.classList.toggle('on', opts[idx][0] === o[0]); });
            },
          }, o[1]);
        });
        btns.forEach(function (b) { seg.appendChild(b); });

        return h('div', { class: 'set-row' },
          h('span', { class: 'set-ico' }, ic('keyboard')),
          h('div', { class: 'grow' },
            h('div', { class: 'set-t' }, '操作模式（触控 / 键鼠）'),
            h('div', { class: 'set-d' }, desc)),
          seg);
      });
    }

    if (Array.isArray(CM.UI.settingsExtra.data)) {
      CM.UI.settingsExtra.data.push(function () {
        return h('div', { class: 'set-row' },
          h('span', { class: 'set-ico' }, ic('folder')),
          h('div', { class: 'grow' },
            h('div', { class: 'set-t' }, '本机存档备份（与电脑版互通）'),
            h('div', { class: 'set-d' }, '导出全部本机存档与历史自动备份为 ZIP 文件，可与电脑版 Metro Game.exe 互相导入')),
          h('button', {
            class: 'btn sm',
            onclick: function () { N.exportAllBackupsZip(); },
          }, '导出全部备份'));
      });
    }
  }

  // Re-apply safe insets & layout after UI initialization completes.
  if (CM.ui && CM.ui.queueLayout) {
    requestAnimationFrame(function () { CM.ui.queueLayout(); });
  }
})(window.CM);

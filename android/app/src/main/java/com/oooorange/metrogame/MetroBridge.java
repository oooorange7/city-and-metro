package com.oooorange.metrogame;

import android.util.Base64;
import android.webkit.JavascriptInterface;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * JavascriptInterface bridge exposed as window.MetroNative.
 * Powers window.MetroDesktop (native file-backed saves & backups),
 * native SAF file export (saves, line schematic PNG, city review poster PNG),
 * hardware keyboard/mouse detection, fullscreen toggle, and app lifecycle.
 */
public final class MetroBridge {

    public interface Host {
        void postJs(String js);
        void onOpenSavesDialog(Map<String, Object> summary);
        void onExportBytes(String filename, String mimeType, byte[] data);
        void onExportAllBackupsZip();
        void onToggleFullscreen();
        void onSetTheme(String theme);
        void onCompleteClose(boolean ok, String message);
        void onQuitApp();
        void onShowToast(String message);
        Map<String, Object> getHardwareInputState();
        Map<String, Object> getSafeInsetsCss();
    }

    private final SaveStore store;
    private final Host host;
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "MetroSaveIO");
        t.setDaemon(true);
        return t;
    });
    private final ConcurrentHashMap<String, String> pendingResults = new ConcurrentHashMap<>();

    public MetroBridge(SaveStore store, Host host) {
        this.store = store;
        this.host = host;
    }

    public void shutdown() {
        ioExecutor.shutdown();
    }

    // ---------------- Synchronous SaveStore Index APIs ----------------

    @JavascriptInterface
    public String readIndex() {
        try {
            return okJson(store.readIndex());
        } catch (Exception e) {
            return errJson(e);
        }
    }

    @JavascriptInterface
    public String writeIndex(String json) {
        try {
            store.writeIndex(json);
            return okJson(null);
        } catch (Exception e) {
            return errJson(e);
        }
    }

    @JavascriptInterface
    public String getRecoveryMessage() {
        return store.getRecoveryMessage();
    }

    // ---------------- Asynchronous SaveStore File I/O ----------------

    @JavascriptInterface
    public void startPut(String callId, String key, String value) {
        ioExecutor.execute(() -> {
            try {
                store.put(key, value);
                notifyAsync(callId, true, null);
            } catch (Exception e) {
                notifyAsync(callId, false, errMessage(e));
            }
        });
    }

    @JavascriptInterface
    public void startGet(String callId, String key) {
        ioExecutor.execute(() -> {
            try {
                String value = store.get(key);
                if (value != null) {
                    pendingResults.put(callId, value);
                }
                notifyAsync(callId, true, null);
            } catch (Exception e) {
                notifyAsync(callId, false, errMessage(e));
            }
        });
    }

    @JavascriptInterface
    public void startRemove(String callId, String key) {
        ioExecutor.execute(() -> {
            try {
                store.remove(key);
                notifyAsync(callId, true, null);
            } catch (Exception e) {
                notifyAsync(callId, false, errMessage(e));
            }
        });
    }

    @JavascriptInterface
    public void startImportFiles(String callId) {
        ioExecutor.execute(() -> {
            try {
                List<Map<String, Object>> files = store.importFiles();
                pendingResults.put(callId, MiniJson.stringify(files));
                notifyAsync(callId, true, null);
            } catch (Exception e) {
                notifyAsync(callId, false, errMessage(e));
            }
        });
    }

    @JavascriptInterface
    public void startFinishImport(String callId, String name, String digest) {
        ioExecutor.execute(() -> {
            try {
                store.finishImport(name, digest);
                notifyAsync(callId, true, null);
            } catch (Exception e) {
                notifyAsync(callId, false, errMessage(e));
            }
        });
    }

    @JavascriptInterface
    public String takeResult(String callId) {
        if (callId == null) return null;
        return pendingResults.remove(callId);
    }

    @JavascriptInterface
    public void openSaves() {
        ioExecutor.execute(() -> {
            Map<String, Object> summary = store.summary();
            host.onOpenSavesDialog(summary);
        });
    }

    // ---------------- Native Export & System APIs ----------------

    @JavascriptInterface
    public String exportTextFile(String filename, String mimeType, String text) {
        try {
            byte[] data = (text != null ? text : "").getBytes(StandardCharsets.UTF_8);
            host.onExportBytes(safeFilename(filename, "metro-save.cmsave.json"),
                    mimeType != null && !mimeType.isEmpty() ? mimeType : "application/json", data);
            return okJson(null);
        } catch (Exception e) {
            return errJson(e);
        }
    }

    @JavascriptInterface
    public String exportBase64File(String filename, String mimeType, String base64Data) {
        try {
            byte[] data = Base64.decode(base64Data != null ? base64Data : "", Base64.DEFAULT);
            host.onExportBytes(safeFilename(filename, "metro-export.png"),
                    mimeType != null && !mimeType.isEmpty() ? mimeType : "application/octet-stream", data);
            return okJson(null);
        } catch (Exception e) {
            return errJson(e);
        }
    }

    @JavascriptInterface
    public void exportAllBackupsZip() {
        host.onExportAllBackupsZip();
    }

    @JavascriptInterface
    public String getHardwareInput() {
        return MiniJson.stringify(host.getHardwareInputState());
    }

    @JavascriptInterface
    public String getSafeInsets() {
        return MiniJson.stringify(host.getSafeInsetsCss());
    }

    @JavascriptInterface
    public void toggleFullscreen() {
        host.onToggleFullscreen();
    }

    @JavascriptInterface
    public void setTheme(String theme) {
        host.onSetTheme(theme);
    }

    @JavascriptInterface
    public void completeClose(boolean ok, String message) {
        host.onCompleteClose(ok, message);
    }

    @JavascriptInterface
    public void quitApp() {
        host.onQuitApp();
    }

    @JavascriptInterface
    public void showToast(String message) {
        if (message != null && !message.isEmpty()) {
            host.onShowToast(message);
        }
    }

    // ---------------- Helpers ----------------

    private void notifyAsync(String callId, boolean ok, String error) {
        String js = "window.__metroAsyncDone&&window.__metroAsyncDone("
                + MiniJson.stringify(callId) + ","
                + (ok ? "true" : "false") + ","
                + MiniJson.stringify(error != null ? error : "")
                + ");";
        host.postJs(js);
    }

    private static String okJson(Object value) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ok", true);
        if (value != null) m.put("value", value);
        return MiniJson.stringify(m);
    }

    private static String errJson(Exception e) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ok", false);
        m.put("error", errMessage(e));
        return MiniJson.stringify(m);
    }

    private static String errMessage(Exception e) {
        String msg = e.getMessage();
        return (msg != null && !msg.isEmpty()) ? msg : e.getClass().getSimpleName();
    }

    private static String safeFilename(String name, String fallback) {
        if (name == null || name.trim().isEmpty()) return fallback;
        String clean = name.replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_").trim();
        return clean.isEmpty() ? fallback : clean;
    }
}

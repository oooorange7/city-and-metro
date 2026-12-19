package com.oooorange.metrogame;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.hardware.input.InputManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends AppCompatActivity implements MetroBridge.Host, InputManager.InputDeviceListener {

    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String GAME_HOME_URL = "https://" + ASSET_HOST + "/assets/game/index.html";

    private MetroWebView webView;
    private SaveStore saveStore;
    private MetroBridge bridge;
    private WebViewAssetLoader assetLoader;
    private InputManager inputManager;

    private boolean immersiveFullscreen = true;
    private boolean pageReady = false;
    private boolean exitRequested = false;

    private float safeTopCss = 0f;
    private float safeRightCss = 0f;
    private float safeBottomCss = 0f;
    private float safeLeftCss = 0f;

    // Pending SAF file chooser (<input type="file">)
    private ValueCallback<Uri[]> fileChooserCallback;

    // Pending SAF export payload (single file or all-backups zip)
    private byte[] pendingExportBytes;
    private boolean pendingExportZip = false;
    private String pendingExportFilename;

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                ValueCallback<Uri[]> cb = fileChooserCallback;
                fileChooserCallback = null;
                if (cb == null) return;
                Uri[] uris = null;
                if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                        int count = data.getClipData().getItemCount();
                        uris = new Uri[count];
                        for (int i = 0; i < count; i++) {
                            uris[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        uris = new Uri[]{data.getData()};
                    }
                }
                cb.onReceiveValue(uris);
            });

    private final ActivityResultLauncher<Intent> exportDocumentLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                byte[] bytes = pendingExportBytes;
                boolean exportZip = pendingExportZip;
                String filename = pendingExportFilename;
                pendingExportBytes = null;
                pendingExportZip = false;
                pendingExportFilename = null;

                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
                    return;
                }
                Uri uri = result.getData().getData();
                new Thread(() -> {
                    try (OutputStream out = getContentResolver().openOutputStream(uri, "w")) {
                        if (out == null) throw new IOException("无法打开目标文件");
                        if (exportZip) {
                            saveStore.exportAllBackupsZip(out);
                        } else if (bytes != null) {
                            out.write(bytes);
                            out.flush();
                        }
                        runOnUiThread(() -> Toast.makeText(
                                MainActivity.this,
                                "已保存：" + (filename != null ? filename : "文件"),
                                Toast.LENGTH_SHORT
                        ).show());
                    } catch (Exception e) {
                        runOnUiThread(() -> Toast.makeText(
                                MainActivity.this,
                                "保存失败：" + e.getMessage(),
                                Toast.LENGTH_LONG
                        ).show());
                    }
                }, "MetroExportIO").start();
            });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        configureWindowForLandscapeGame();

        try {
            File saveRoot = new File(getFilesDir(), "MetroGameSaves");
            saveStore = new SaveStore(saveRoot);
        } catch (Exception e) {
            new AlertDialog.Builder(this)
                    .setTitle("存档目录无法打开")
                    .setMessage(e.getMessage())
                    .setPositiveButton("退出", (d, w) -> finish())
                    .setCancelable(false)
                    .show();
            return;
        }

        inputManager = (InputManager) getSystemService(INPUT_SERVICE);

        FrameLayout root = new FrameLayout(this);
        root.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        webView = new MetroWebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(webView);
        setContentView(root);

        setupDisplayCutoutListener(root);
        setupAssetLoader();
        setupWebView();
        setupBackNavigation();

        webView.loadUrl(GAME_HOME_URL);
        webView.requestFocus();
    }

    private void configureWindowForLandscapeGame() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        applyFullscreenBars();
    }

    private void applyFullscreenBars() {
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller == null) return;
        controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (immersiveFullscreen) {
            controller.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars());
        }
    }

    private void setupDisplayCutoutListener(View root) {
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout());
            Insets bars = immersiveFullscreen
                    ? Insets.NONE
                    : insets.getInsets(WindowInsetsCompat.Type.systemBars());
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            safeTopCss = Math.max(cutout.top, bars.top) / density;
            safeRightCss = Math.max(cutout.right, bars.right) / density;
            safeBottomCss = Math.max(cutout.bottom, bars.bottom) / density;
            safeLeftCss = Math.max(cutout.left, bars.left) / density;
            pushSafeInsetsToJs();
            return insets;
        });
        ViewCompat.requestApplyInsets(root);
    }

    private void pushSafeInsetsToJs() {
        if (webView == null) return;
        String js = "window.__metroSetSafeInsets&&window.__metroSetSafeInsets("
                + String.format(Locale.ROOT, "%.2f,%.2f,%.2f,%.2f",
                safeTopCss, safeRightCss, safeBottomCss, safeLeftCss) + ");";
        postJs(js);
    }

    private void setupAssetLoader() {
        assetLoader = new WebViewAssetLoader.Builder()
                .setDomain(ASSET_HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void setupWebView() {
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        bridge = new MetroBridge(saveStore, this);
        webView.addJavascriptInterface(bridge, "MetroNative");

        webView.setWebViewClient(new WebViewClient() {
            @Nullable
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && ASSET_HOST.equals(uri.getHost())) {
                    WebResourceResponse resp = assetLoader.shouldInterceptRequest(uri);
                    if (resp != null) {
                        fixMimeType(resp, uri.getPath());
                        return resp;
                    }
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            null, new ByteArrayInputStream("Not Found".getBytes(StandardCharsets.UTF_8)));
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                if (ASSET_HOST.equals(uri.getHost())) return false;
                if ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme())) {
                    openExternalUrl(uri);
                    return true;
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageReady = true;
                pushSafeInsetsToJs();
                pushHardwareInputToJs();
                view.requestFocus();
                String recovery = saveStore.getRecoveryMessage();
                if (recovery != null && !recovery.isEmpty()) {
                    Toast.makeText(MainActivity.this, recovery, Toast.LENGTH_LONG).show();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback,
                                             FileChooserParams fileChooserParams) {
                if (fileChooserCallback != null) {
                    fileChooserCallback.onReceiveValue(null);
                }
                fileChooserCallback = filePathCallback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                // Use */* so .cmsave.json is never greyed out on Android OEM file pickers.
                intent.setType("*/*");
                try {
                    fileChooserLauncher.launch(intent);
                    return true;
                } catch (Exception e) {
                    fileChooserCallback = null;
                    Toast.makeText(MainActivity.this, "无法打开文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView.HitTestResult hit = view.getHitTestResult();
                if (hit != null && hit.getExtra() != null && hit.getExtra().startsWith("http")) {
                    openExternalUrl(Uri.parse(hit.getExtra()));
                    return false;
                }
                // Handle window.open(url, '_blank') cleanly via a temporary WebView to capture URL.
                WebView temp = new WebView(MainActivity.this);
                temp.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                        Uri u = req.getUrl();
                        if (u != null && ("https".equalsIgnoreCase(u.getScheme()) || "http".equalsIgnoreCase(u.getScheme()))) {
                            openExternalUrl(u);
                        }
                        v.destroy();
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(temp);
                resultMsg.sendToTarget();
                return true;
            }
        });
    }

    private static void fixMimeType(WebResourceResponse resp, @Nullable String path) {
        if (path == null) return;
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) {
            resp.setMimeType("text/javascript");
            resp.setEncoding("utf-8");
        } else if (lower.endsWith(".css")) {
            resp.setMimeType("text/css");
            resp.setEncoding("utf-8");
        } else if (lower.endsWith(".html")) {
            resp.setMimeType("text/html");
            resp.setEncoding("utf-8");
        } else if (lower.endsWith(".json")) {
            resp.setMimeType("application/json");
            resp.setEncoding("utf-8");
        } else if (lower.endsWith(".svg")) {
            resp.setMimeType("image/svg+xml");
            resp.setEncoding("utf-8");
        } else if (lower.endsWith(".txt")) {
            resp.setMimeType("text/plain");
            resp.setEncoding("utf-8");
        } else if (lower.endsWith(".png")) {
            resp.setMimeType("image/png");
        } else if (lower.endsWith(".webp")) {
            resp.setMimeType("image/webp");
        } else if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
            resp.setMimeType("image/jpeg");
        }
    }

    private void openExternalUrl(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "无法打开链接：" + uri, Toast.LENGTH_SHORT).show();
        }
    }

    private void setupBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (!pageReady || webView == null) {
                    finish();
                    return;
                }
                postJs("window.__metroAndroidBack&&window.__metroAndroidBack();");
            }
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (webView != null && event != null) {
            int code = event.getKeyCode();

            // Physical keyboard F11 toggles fullscreen system bars.
            if (code == KeyEvent.KEYCODE_F11) {
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    onToggleFullscreen();
                }
                return true;
            }

            // Suppress mouse right-click being converted into Android Back by OEM ROMs.
            if (code == KeyEvent.KEYCODE_BACK) {
                boolean fromMouse = isMouseSource(event.getSource());
                long sinceRight = SystemClock.uptimeMillis() - webView.getLastSecondaryButtonTimeMs();
                if (fromMouse || sinceRight < 260) {
                    if (event.getAction() == KeyEvent.ACTION_UP) {
                        boolean alreadyHandledByWebView = webView.consumeSecondarySeenInMotion();
                        if (fromMouse && !alreadyHandledByWebView) {
                            float density = Math.max(1f, getResources().getDisplayMetrics().density);
                            float cssX = webView.getLastMouseX() / density;
                            float cssY = webView.getLastMouseY() / density;
                            postJs("window.__metroSyntheticRightClick&&window.__metroSyntheticRightClick("
                                    + String.format(Locale.ROOT, "%.2f,%.2f", cssX, cssY) + ");");
                        }
                    }
                    return true;
                }
            }

            // Always route physical Escape directly to WebView instead of closing the Activity.
            if (code == KeyEvent.KEYCODE_ESCAPE) {
                if (!webView.hasFocus()) webView.requestFocus();
                return webView.dispatchKeyEvent(event);
            }

            // Ensure WebView keeps focus for hardware keyboard shortcuts (WASD, Space, Ctrl+Z, etc.).
            if (event.getAction() == KeyEvent.ACTION_DOWN && !isVolumeOrSystemKey(code) && !webView.hasFocus()) {
                webView.requestFocus();
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private static boolean isMouseSource(int source) {
        return (source & InputDevice.SOURCE_MOUSE) == InputDevice.SOURCE_MOUSE
                || (source & InputDevice.SOURCE_MOUSE_RELATIVE) == InputDevice.SOURCE_MOUSE_RELATIVE
                || (source & InputDevice.SOURCE_TOUCHPAD) == InputDevice.SOURCE_TOUCHPAD;
    }

    private static boolean isVolumeOrSystemKey(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_VOLUME_UP
                || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN
                || keyCode == KeyEvent.KEYCODE_VOLUME_MUTE
                || keyCode == KeyEvent.KEYCODE_POWER
                || keyCode == KeyEvent.KEYCODE_HOME
                || keyCode == KeyEvent.KEYCODE_APP_SWITCH;
    }

    // ---------------- Hardware Keyboard & Mouse Detection ----------------

    @Override
    public Map<String, Object> getHardwareInputState() {
        boolean hasMouse = false;
        boolean hasKeyboard = false;
        if (inputManager != null) {
            int[] ids = inputManager.getInputDeviceIds();
            for (int id : ids) {
                InputDevice dev = inputManager.getInputDevice(id);
                if (dev == null || dev.isVirtual()) continue;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1 && !dev.isEnabled()) continue;
                int sources = dev.getSources();
                if ((sources & InputDevice.SOURCE_MOUSE) == InputDevice.SOURCE_MOUSE
                        || (sources & InputDevice.SOURCE_MOUSE_RELATIVE) == InputDevice.SOURCE_MOUSE_RELATIVE
                        || (sources & InputDevice.SOURCE_TOUCHPAD) == InputDevice.SOURCE_TOUCHPAD) {
                    hasMouse = true;
                }
                if ((sources & InputDevice.SOURCE_KEYBOARD) == InputDevice.SOURCE_KEYBOARD
                        && dev.getKeyboardType() == InputDevice.KEYBOARD_TYPE_ALPHABETIC) {
                    hasKeyboard = true;
                }
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mouse", hasMouse);
        out.put("keyboard", hasKeyboard);
        return out;
    }

    @Override
    public Map<String, Object> getSafeInsetsCss() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("top", safeTopCss);
        out.put("right", safeRightCss);
        out.put("bottom", safeBottomCss);
        out.put("left", safeLeftCss);
        return out;
    }

    private void pushHardwareInputToJs() {
        if (!pageReady) return;
        Map<String, Object> state = getHardwareInputState();
        boolean hasMouse = Boolean.TRUE.equals(state.get("mouse"));
        boolean hasKeyboard = Boolean.TRUE.equals(state.get("keyboard"));
        postJs("window.__metroHardwareInputChanged&&window.__metroHardwareInputChanged("
                + hasMouse + "," + hasKeyboard + ");");
    }

    @Override
    public void onInputDeviceAdded(int deviceId) {
        pushHardwareInputToJs();
    }

    @Override
    public void onInputDeviceRemoved(int deviceId) {
        pushHardwareInputToJs();
    }

    @Override
    public void onInputDeviceChanged(int deviceId) {
        pushHardwareInputToJs();
    }

    // ---------------- Lifecycle & Auto-Save ----------------

    @Override
    protected void onStart() {
        super.onStart();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyFullscreenBars();
        if (inputManager != null) {
            inputManager.registerInputDeviceListener(this, null);
        }
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
            webView.requestFocus();
        }
        pushHardwareInputToJs();
    }

    @Override
    protected void onPause() {
        if (inputManager != null) {
            inputManager.unregisterInputDeviceListener(this);
        }
        if (pageReady && webView != null) {
            // Trigger autosave while WebView JS queue is still active so writeIndex commits cleanly.
            webView.evaluateJavascript("window.__metroAndroidPause&&window.__metroAndroidPause();", null);
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        if (webView != null) {
            webView.onPause();
        }
        super.onStop();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyFullscreenBars();
            if (webView != null) webView.requestFocus();
        }
    }

    @Override
    protected void onDestroy() {
        if (bridge != null) {
            bridge.shutdown();
        }
        if (webView != null) {
            webView.removeJavascriptInterface("MetroNative");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    // ---------------- MetroBridge.Host Callbacks ----------------

    @Override
    public void postJs(String js) {
        runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onOpenSavesDialog(Map<String, Object> summary) {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            int games = summary.get("games") instanceof Number ? ((Number) summary.get("games")).intValue() : 0;
            int slots = summary.get("slots") instanceof Number ? ((Number) summary.get("slots")).intValue() : 0;
            long backups = summary.get("backups") instanceof Number ? ((Number) summary.get("backups")).longValue() : 0L;
            long bytes = summary.get("bytes") instanceof Number ? ((Number) summary.get("bytes")).longValue() : 0L;
            double mb = bytes / (1024.0 * 1024.0);

            String msg = String.format(Locale.ROOT,
                    "本机进度：%d 个\n当前槽位：%d 个\n历史备份：%d 份（共 %.2f MB）\n\n存档已使用原子写入保存于应用私有存储，支持导出为 ZIP 备份到本机目录或与电脑版（Metro Game.exe）互通。",
                    games, slots, backups, mb);

            new AlertDialog.Builder(this)
                    .setTitle("本机存档与备份")
                    .setMessage(msg)
                    .setPositiveButton("导出全部备份 (.zip)", (d, w) -> onExportAllBackupsZip())
                    .setNegativeButton("关闭", null)
                    .show();
        });
    }

    @Override
    public void onExportBytes(String filename, String mimeType, byte[] data) {
        runOnUiThread(() -> {
            pendingExportBytes = data;
            pendingExportZip = false;
            pendingExportFilename = filename;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(mimeType);
            intent.putExtra(Intent.EXTRA_TITLE, filename);
            try {
                exportDocumentLauncher.launch(intent);
            } catch (Exception e) {
                pendingExportBytes = null;
                Toast.makeText(this, "无法打开系统保存窗口：" + e.getMessage(), Toast.LENGTH_LONG).show();
            }
        });
    }

    @Override
    public void onExportAllBackupsZip() {
        runOnUiThread(() -> {
            String stamp = new SimpleDateFormat("yyyyMMdd-HHmm", Locale.ROOT).format(new Date());
            String filename = "MetroGame_全部存档备份_" + stamp + ".zip";
            pendingExportBytes = null;
            pendingExportZip = true;
            pendingExportFilename = filename;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/zip");
            intent.putExtra(Intent.EXTRA_TITLE, filename);
            try {
                exportDocumentLauncher.launch(intent);
            } catch (Exception e) {
                pendingExportZip = false;
                Toast.makeText(this, "无法打开系统保存窗口：" + e.getMessage(), Toast.LENGTH_LONG).show();
            }
        });
    }

    @Override
    public void onToggleFullscreen() {
        runOnUiThread(() -> {
            immersiveFullscreen = !immersiveFullscreen;
            applyFullscreenBars();
            View root = findViewById(android.R.id.content);
            if (root != null) ViewCompat.requestApplyInsets(root);
        });
    }

    @Override
    public void onSetTheme(String theme) {
        runOnUiThread(() -> {
            boolean dark = "dark".equals(theme);
            int bg = Color.parseColor(dark ? "#111925" : "#EAF1F7");
            getWindow().getDecorView().setBackgroundColor(bg);
            if (webView != null) webView.setBackgroundColor(bg);
            WindowInsetsControllerCompat controller =
                    WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (controller != null) {
                controller.setAppearanceLightStatusBars(!dark);
                controller.setAppearanceLightNavigationBars(!dark);
            }
        });
    }

    @Override
    public void onCompleteClose(boolean ok, String message) {
        runOnUiThread(() -> {
            if (!exitRequested) return;
            exitRequested = false;
            if (!ok) {
                Toast.makeText(this, "存档未写入：" + (message != null ? message : "保存失败"), Toast.LENGTH_LONG).show();
                return;
            }
            finish();
        });
    }

    @Override
    public void onQuitApp() {
        runOnUiThread(() -> {
            if (!pageReady || webView == null) {
                finish();
                return;
            }
            if (exitRequested) return;
            exitRequested = true;
            postJs("window.__metroTriggerClose&&window.__metroTriggerClose();");
            // Failsafe in case page has no close listener registered yet.
            webView.postDelayed(() -> {
                if (exitRequested) {
                    exitRequested = false;
                    finish();
                }
            }, 3000);
        });
    }

    @Override
    public void onShowToast(String message) {
        runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_SHORT).show());
    }
}

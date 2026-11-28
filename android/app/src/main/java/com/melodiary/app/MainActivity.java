package com.melodiary.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Offline Android host. The only accessible web origin is the packaged application. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String APP_URL = "https://" + HOST + "/index.html";
    private static final int OPEN_FILE = 101;
    private static final int SAVE_FILE = 102;
    private static final int MAX_EXPORT_BYTES = 5 * 1024 * 1024;
    private static final String PREFERENCES = "melodiary_settings";
    private static final String ORIENTATION_PREFERENCE = "orientationPreference";

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private byte[] pendingExport;

    @SuppressLint("SetJavaScriptEnabled")
    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setVolumeControlStream(android.media.AudioManager.STREAM_MUSIC);
        applyOrientation(getSharedPreferences(PREFERENCES, MODE_PRIVATE)
                .getString(ORIENTATION_PREFERENCE, "auto"));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(247, 248, 244));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        webView.addJavascriptInterface(new FileBridge(), "AndroidBridge");
        webView.setWebViewClient(new LocalAssetsClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES,
                        new String[] {"application/json", "text/plain", "application/octet-stream"});
                try {
                    startActivityForResult(intent, OPEN_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback.onReceiveValue(null);
                    fileCallback = null;
                    notifyUser("未找到文件选择器");
                }
                return true;
            }
        });
        setContentView(webView);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBackPressed);
        }
        enterFullscreen();
        if (savedInstanceState == null) webView.loadUrl(APP_URL);
        else webView.restoreState(savedInstanceState);
    }

    private void enterFullscreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.systemBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterFullscreen();
    }

    @Override public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // Retain the existing WebView, score, undo history and playback on rotation.
        // Responsive HTML receives the viewport resize without reloading the document.
        enterFullscreen();
    }

    private static String normalizeOrientation(String mode) {
        return "portrait".equals(mode) || "landscape".equals(mode) ? mode : "auto";
    }

    private void applyOrientation(String mode) {
        switch (normalizeOrientation(mode)) {
            case "portrait":
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
                break;
            case "landscape":
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                break;
            default:
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR);
                break;
        }
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override protected void onPause() {
        webView.evaluateJavascript("window.dispatchEvent(new Event('melodiary:pause'))", null);
        super.onPause();
    }

    @Override public void onBackPressed() {
        handleBackPressed();
    }

    private void handleBackPressed() {
        webView.evaluateJavascript(
                "(function(){return typeof window.onAndroidBack === 'function'"
                + " ? window.onAndroidBack() : false;})()",
                handled -> { if ("false".equals(handled)) finish(); });
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == OPEN_FILE && fileCallback != null) {
            Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
            fileCallback.onReceiveValue(uri == null ? null : new Uri[] {uri});
            fileCallback = null;
        } else if (requestCode == SAVE_FILE) {
            byte[] content = pendingExport;
            pendingExport = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && content != null) {
                try (OutputStream output = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    if (output == null) throw new IOException("No document stream");
                    output.write(content);
                } catch (IOException e) {
                    notifyExportResult(false);
                    return;
                }
                notifyExportResult(true);
            } else {
                notifyExportResult(false);
            }
        }
    }

    private void notifyUser(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    private void notifyExportResult(boolean success) {
        webView.evaluateJavascript(
                "(function(){if(typeof window.onAndroidExportComplete === 'function'){"
                + "window.onAndroidExportComplete(" + success + ");return true;}return false;})()",
                handled -> {
                    if (!"true".equals(handled)) {
                        notifyUser(success ? "乐谱文件已导出" : "未保存文件，可稍后再次导出");
                    }
                });
    }

    private final class FileBridge {
        @JavascriptInterface public String getOrientation() {
            return normalizeOrientation(getSharedPreferences(PREFERENCES, MODE_PRIVATE)
                    .getString(ORIENTATION_PREFERENCE, "auto"));
        }

        @JavascriptInterface public void setOrientation(String mode) {
            final String preference = normalizeOrientation(mode);
            getSharedPreferences(PREFERENCES, MODE_PRIVATE).edit()
                    .putString(ORIENTATION_PREFERENCE, preference).apply();
            runOnUiThread(() -> applyOrientation(preference));
        }

        @JavascriptInterface public void saveFile(String filename, String json) {
            if (json == null) return;
            byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
            if (bytes.length > MAX_EXPORT_BYTES) {
                runOnUiThread(() -> notifyUser("文件超过 5MB，请缩小后重试"));
                return;
            }
            String safeName = filename == null ? "MeloDiary.melodiary" :
                    filename.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
            if (safeName.length() > 120) safeName = safeName.substring(0, 120);
            final String exportName = safeName;
            runOnUiThread(() -> {
                if (pendingExport != null) return;
                pendingExport = bytes;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                intent.putExtra(Intent.EXTRA_TITLE, exportName);
                try {
                    startActivityForResult(intent, SAVE_FILE);
                } catch (ActivityNotFoundException e) {
                    pendingExport = null;
                    notifyExportResult(false);
                }
            });
        }
    }

    private final class LocalAssetsClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !isLocalUri(request.getUrl());
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!isLocalUri(uri)) return emptyResponse(403, "Blocked");
            String path = uri.getPath();
            if (path == null || path.equals("/")) path = "/index.html";
            if (path.contains("..") || path.contains("\\") || path.contains("\u0000")) {
                return emptyResponse(403, "Blocked");
            }
            String asset = path.substring(1);
            try {
                WebResourceResponse response = new WebResourceResponse(mimeType(asset), "UTF-8",
                        getAssets().open(asset));
                java.util.HashMap<String, String> headers = new java.util.HashMap<>();
                headers.put("Cache-Control", "no-cache");
                headers.put("X-Content-Type-Options", "nosniff");
                response.setResponseHeaders(headers);
                return response;
            } catch (IOException e) {
                return emptyResponse(404, "Not Found");
            }
        }
    }

    private static boolean isLocalUri(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost());
    }

    private static WebResourceResponse emptyResponse(int status, String reason) {
        WebResourceResponse response = new WebResourceResponse("text/plain", "UTF-8",
                new ByteArrayInputStream(new byte[0]));
        response.setStatusCodeAndReasonPhrase(status, reason);
        return response;
    }

    private static String mimeType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".mp3")) return "audio/mpeg";
        if (lower.endsWith(".ogg")) return "audio/ogg";
        if (lower.endsWith(".wav")) return "audio/wav";
        if (lower.endsWith(".flac")) return "audio/flac";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".otf")) return "font/otf";
        if (lower.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }
}

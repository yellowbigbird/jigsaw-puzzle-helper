package com.piecewise.helper;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.JsResult;
import android.webkit.ConsoleMessage;
import android.webkit.WebResourceError;
import android.util.Log;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

/** A local-only Android host. No Internet permission, JS bridge, or remote content. */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;
    private static final int PICK = 40, CAMERA = 41;

    @Override public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debug);
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        webView.setBackgroundColor(0xfff7f8f2);
        webView.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!"https".equals(url.getScheme()) || !HOST.equals(url.getHost())) return blocked();
                String path = url.getPath();
                if (path == null || path.contains("..")) return blocked();
                if (path.equals("/")) path = "/index.html";
                String mime = "application/octet-stream";
                if (path.endsWith(".html")) mime = "text/html";
                else if (path.endsWith(".js")) mime = "text/javascript";
                else if (path.endsWith(".css")) mime = "text/css";
                else if (path.endsWith(".svg")) mime = "image/svg+xml";
                try {
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    headers.put("X-Content-Type-Options", "nosniff");
                    return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, getAssets().open("web" + path));
                } catch (IOException error) { Log.e("Piecewise", "Missing bundled resource: " + path); return blocked(); }
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                Log.e("Piecewise", "Resource error: " + error.getDescription());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !"https".equals(request.getUrl().getScheme()) || !HOST.equals(request.getUrl().getHost());
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage message) {
                if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR)
                    Log.e("Piecewise", message.message() + " at " + message.sourceId() + ":" + message.lineNumber());
                return true;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                finishPicker(null); fileCallback = callback;
                new AlertDialog.Builder(MainActivity.this).setTitle("导入拼图照片")
                    .setItems(new String[]{"从相册选择", "拍摄照片"}, (dialog, which) -> {
                        try {
                            if (which == 0) {
                                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                                pick.addCategory(Intent.CATEGORY_OPENABLE); pick.setType("image/*");
                                startActivityForResult(pick, PICK);
                            } else {
                                File file = new File(getCacheDir(), "capture.jpg");
                                if (file.exists()) file.delete();
                                cameraUri = Uri.parse("content://com.piecewise.helper.camera/capture.jpg");
                                Intent capture = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                                capture.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                                capture.setClipData(ClipData.newRawUri("拼图照片", cameraUri));
                                capture.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                                startActivityForResult(capture, CAMERA);
                            }
                        } catch (ActivityNotFoundException error) {
                            Toast.makeText(MainActivity.this, "未找到相机或相册应用，请安装后重试", Toast.LENGTH_LONG).show(); finishPicker(null);
                        } catch (RuntimeException error) {
                            Toast.makeText(MainActivity.this, "暂时无法打开照片，请从相册重试", Toast.LENGTH_LONG).show(); finishPicker(null);
                        }
                    }).setOnCancelListener(dialog -> finishPicker(null)).show();
                return true;
            }
            @Override public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton("确认", (d, w) -> result.confirm())
                    .setNegativeButton("取消", (d, w) -> result.cancel()).setOnCancelListener(d -> result.cancel()).show();
                return true;
            }
        });
        setContentView(webView);
        webView.loadUrl("https://" + HOST + "/index.html");
    }

    private static WebResourceResponse blocked() { return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0])); }
    private void finishPicker(Uri[] values) { if (fileCallback != null) { fileCallback.onReceiveValue(values); fileCallback = null; } }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK && request != CAMERA) return;
        Uri value = result != RESULT_OK ? null : request == CAMERA ? cameraUri : data == null ? null : data.getData();
        finishPicker(value == null ? null : new Uri[]{value});
    }
    @Override public void onBackPressed() {
        webView.evaluateJavascript("(() => { const d = document.querySelector('dialog[open]'); if (d) { d.close(); return true; } return false; })()", result -> {
            if (!"true".equals(result)) { if (webView.canGoBack()) webView.goBack(); else super.onBackPressed(); }
        });
    }
    @Override protected void onPause() { super.onPause(); webView.onPause(); }
    @Override protected void onResume() { super.onResume(); if (webView != null) webView.onResume(); }
    @Override protected void onDestroy() { finishPicker(null); webView.destroy(); super.onDestroy(); }
}

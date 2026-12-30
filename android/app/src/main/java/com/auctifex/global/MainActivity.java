package com.auctifex.global;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.Manifest;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.widget.Toast;

import java.io.OutputStream;

public class MainActivity extends Activity {
    private static final String HOME = "https://erelxjadei-ux.github.io/auctifex-global/";
    private static final String HOST = "erelxjadei-ux.github.io";
    private WebView web;
    // True only while our own site is showing; other pages may not use the file bridge
    private volatile boolean onOurSite;
    private static final int PICK_FILE = 41;
    private android.webkit.ValueCallback<Uri[]> chooser;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#08090b"));
        web.setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
        setContentView(web);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // keeps the user logged in
        web.setWebChromeClient(new WebChromeClient() { // shows confirm() boxes and lets the page pick a file (phone video upload)
            @Override
            public void onPermissionRequest(final android.webkit.PermissionRequest request) {
                // Only our own site may use the microphone (voiceover for photo clips)
                if (!onOurSite) { request.deny(); return; }
                runOnUiThread(() -> {
                    boolean wantsMic = false;
                    for (String r : request.getResources()) if (android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantsMic = true;
                    if (!wantsMic) { request.deny(); return; }
                    if (Build.VERSION.SDK_INT < 23 || checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[] {android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else {
                        pendingMic = request;
                        requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, 3);
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!onOurSite) { callback.onReceiveValue(null); return true; }
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                try {
                    startActivityForResult(params.createIntent(), PICK_FILE);
                } catch (Exception error) {
                    chooser = null;
                    callback.onReceiveValue(null);
                    tell("Could not open your files.");
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Files(), "AndroidFiles");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                Uri uri = Uri.parse(url);
                onOurSite = "https".equals(uri.getScheme()) && HOST.equals(uri.getHost());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if (!"https".equals(scheme) && !"http".equals(scheme)) {
                    openOutside(uri);
                    return true;
                }
                String host = String.valueOf(uri.getHost());
                String current = view.getUrl() == null ? HOME : view.getUrl();
                boolean leavingOurApp = HOST.equals(Uri.parse(current).getHost())
                        && !HOST.equals(host)
                        && !host.equals("flutterwave.com")
                        && !host.endsWith(".flutterwave.com");
                // Source links open in the browser; payment and bank pages stay here
                if (leavingOurApp) openOutside(uri);
                return leavingOurApp;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) return;
                String page = "<body style='background:#08090b;color:#f4f5f7;font-family:sans-serif;"
                        + "text-align:center;padding:40% 24px 0'><h3>You are offline</h3>"
                        + "<p style='color:#9298a3'>Check your connection, then try again.</p>"
                        + "<p><a style='display:inline-block;padding:12px 28px;border:1px solid #30343d;"
                        + "border-radius:10px;color:#f4f5f7;text-decoration:none' href='" + HOME
                        + "'>Try again</a></p></body>";
                view.loadDataWithBaseURL(HOME, page, "text/html", "utf-8", null);
            }
        });

        if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);
    }

    private class Files {
        @JavascriptInterface
        public void saveFile(String name, String mime, String base64, boolean share) {
            if (!onOurSite) return;
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                tell("Saving files needs Android 10 or newer.");
                return;
            }
            try {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, name.replaceAll("[/\\\\:*?\"<>|]", " "));
                values.put(MediaStore.Downloads.MIME_TYPE, mime);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri file = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                try (OutputStream out = getContentResolver().openOutputStream(file)) {
                    out.write(Base64.decode(base64, Base64.DEFAULT));
                }
                if (!share) {
                    tell("Saved to your Downloads folder.");
                    return;
                }
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, file);
                send.setClipData(ClipData.newRawUri(name, file));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(Intent.createChooser(send, "Share with"));
            } catch (Exception error) {
                tell("Could not save the file.");
            }
        }

        // Big files (videos) arrive in small pieces so the phone never holds the whole video in memory
        @JavascriptInterface
        public boolean beginSave(String name, String mime) {
            if (!onOurSite) return false;
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                tell("Saving files needs Android 10 or newer.");
                return false;
            }
            try {
                closeSave(true);
                boolean video = mime != null && mime.startsWith("video/");
                ContentValues values = new ContentValues();
                String clean = name.replaceAll("[/\\\\:*?\"<>|]", " ");
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, clean);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, video ? Environment.DIRECTORY_MOVIES + "/AUCTIFEX" : Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                saveIsVideo = video;
                saveMime = mime;
                saveName = clean;
                saveUri = getContentResolver().insert(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                saveOut = getContentResolver().openOutputStream(saveUri);
                return true;
            } catch (Exception error) {
                closeSave(true);
                tell("Could not save the file.");
                return false;
            }
        }

        @JavascriptInterface
        public boolean saveChunk(String base64) {
            if (!onOurSite || saveOut == null) return false;
            try {
                saveOut.write(Base64.decode(base64, Base64.DEFAULT));
                return true;
            } catch (Exception error) {
                closeSave(true);
                tell("Could not save the file.");
                return false;
            }
        }

        @JavascriptInterface
        public void finishSave(boolean share) {
            if (!onOurSite || saveOut == null) return;
            Uri file = saveUri;
            String mime = saveMime, name = saveName;
            boolean video = saveIsVideo;
            closeSave(false);
            saveUri = null;
            try {
                if (!share) {
                    tell(video ? "Saved to your Gallery, in the AUCTIFEX album." : "Saved to your Downloads folder.");
                    return;
                }
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, file);
                send.setClipData(ClipData.newRawUri(name, file));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(Intent.createChooser(send, "Share with"));
            } catch (Exception error) {
                tell("Saved, but sharing could not open.");
            }
        }

        @JavascriptInterface
        public void setReminders(String json) {
            if (!onOurSite || json == null || json.length() > 200000) return;
            try {
                Reminders.replaceAll(MainActivity.this, json);
            } catch (Exception error) {
                // A bad list is ignored; the next sync sends a fresh one
            }
        }

        @JavascriptInterface
        public void askNotifications() {
            if (!onOurSite) return;
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(
                        Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 2);
                } else {
                    tell("Notifications are allowed. If none arrive, check AUCTIFEX in your phone's notification settings.");
                }
            });
        }

        @JavascriptInterface
        public void toggleBubble() {
            if (!onOurSite) return;
            runOnUiThread(() -> switchBubble());
        }

        @JavascriptInterface
        public void shareText(String text) {
            if (!onOurSite) return;
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_TEXT, text);
            startActivity(Intent.createChooser(send, "Share with"));
        }
    }

    private OutputStream saveOut;
    private Uri saveUri;
    private String saveMime, saveName;
    private boolean saveIsVideo;
    private android.webkit.PermissionRequest pendingMic;

    // Finishes (or throws away) the file being saved in pieces
    private void closeSave(boolean discard) {
        try { if (saveOut != null) saveOut.close(); } catch (Exception ignored) { }
        saveOut = null;
        if (saveUri == null) return;
        try {
            if (discard) {
                getContentResolver().delete(saveUri, null, null);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContentResolver().update(saveUri, done, null, null);
            }
        } catch (Exception ignored) { }
        if (discard) saveUri = null;
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == 3 && pendingMic != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
                pendingMic.grant(new String[] {android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            } else {
                pendingMic.deny();
                tell("Microphone not allowed. Allow it in your phone settings to record a voiceover.");
            }
            pendingMic = null;
        }
    }

    private void switchBubble() {
        Intent service = new Intent(this, BubbleService.class);
        if (BubbleService.running) {
            stopService(service);
            tell("Floating button turned off.");
            return;
        }
        if (!Settings.canDrawOverlays(this)) {
            tell("Allow AUCTIFEX to display over other apps, then tap Floating button again.");
            startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getPackageName())));
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(service);
        else startService(service);
        tell("Floating button is on. Tap it over any app.");
    }

    private void tell(String message) {
        runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_LONG).show());
    }

    private void openOutside(Uri uri) {
        try {
            Intent intent = "intent".equals(uri.getScheme())
                    ? Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME)
                    : new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            intent.setComponent(null);
            intent.setSelector(null);
            startActivity(intent);
        } catch (Exception ignored) {
            // No app on the phone can open this link
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == PICK_FILE) {
            if (chooser != null) {
                Uri[] picked = WebChromeClient.FileChooserParams.parseResult(result, data);
                if ((picked == null || picked.length == 0) && result == RESULT_OK && data != null) picked = readPicked(data);
                chooser.onReceiveValue(picked);
                chooser = null;
            }
            return;
        }
        super.onActivityResult(request, result, data);
    }

    // Some gallery apps return several photos in ways the standard reader misses: collect them all by hand
    private Uri[] readPicked(Intent data) {
        java.util.ArrayList<Uri> list = new java.util.ArrayList<>();
        try {
            android.content.ClipData clip = data.getClipData();
            if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) { Uri u = clip.getItemAt(i).getUri(); if (u != null) list.add(u); }
            if (data.getData() != null && !list.contains(data.getData())) list.add(data.getData());
            Bundle extras = data.getExtras();
            if (extras != null) {
                for (String key : extras.keySet()) {
                    Object value = extras.get(key);
                    if (value instanceof Uri) { if (!list.contains(value)) list.add((Uri) value); }
                    else if (value instanceof java.util.List) {
                        for (Object item : (java.util.List<?>) value) if (item instanceof Uri && !list.contains(item)) list.add((Uri) item);
                    }
                }
            }
        } catch (Exception ignored) { }
        return list.isEmpty() ? null : list.toArray(new Uri[0]);
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        web.saveState(state);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}

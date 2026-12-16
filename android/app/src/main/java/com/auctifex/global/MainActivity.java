package com.auctifex.global;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private static final String HOME = "https://erelxjadei-ux.github.io/auctifex-global/";
    private static final String HOST = "erelxjadei-ux.github.io";
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#08090b"));
        setContentView(web);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // keeps the user logged in
        web.setWebChromeClient(new WebChromeClient()); // shows confirm() boxes
        web.setWebViewClient(new WebViewClient() {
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
                        + "text-align:center;padding-top:40%'><h3>No connection</h3>"
                        + "<p><a style='color:#c5c9d0' href='" + HOME + "'>Try again</a></p></body>";
                view.loadDataWithBaseURL(HOME, page, "text/html", "utf-8", null);
            }
        });

        if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);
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

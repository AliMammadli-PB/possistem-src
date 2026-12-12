package az.possistem.corek.owner;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private static final String HOME = "https://possistem.az/corekpos/mobil/";
    private static final int PICK_PHOTO = 102;
    private WebView web;
    private View offline;
    private ValueCallback<Uri[]> pendingPhoto;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        web.setBackgroundColor(0xfff5f8fb);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        root.addView(web);

        LinearLayout notice = new LinearLayout(this);
        notice.setOrientation(LinearLayout.VERTICAL);
        notice.setGravity(android.view.Gravity.CENTER);
        notice.setPadding(24, 24, 24, 24);
        notice.setBackgroundColor(0xfff5f8fb);
        TextView message = new TextView(this);
        message.setText("Panel açıla bilmədi. İnternet bağlantısını yoxlayın.");
        message.setGravity(android.view.Gravity.CENTER);
        notice.addView(message);
        Button retry = new Button(this);
        retry.setText("Yenidən yoxla");
        retry.setOnClickListener(view -> { offline.setVisibility(View.GONE); web.loadUrl(HOME); });
        notice.addView(retry);
        offline = notice;
        offline.setVisibility(View.GONE);
        root.addView(offline);

        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return insets;
            });
        }
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return request.isForMainFrame() && route(request.getUrl());
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) offline.setVisibility(View.VISIBLE);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingPhoto != null) pendingPhoto.onReceiveValue(null);
                pendingPhoto = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
                try { startActivityForResult(pick, PICK_PHOTO); }
                catch (ActivityNotFoundException ignored) { pendingPhoto.onReceiveValue(null); pendingPhoto = null; }
                return true;
            }
        });
        setContentView(root);
        if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);
    }

    private boolean route(Uri target) {
        String path = target.getPath();
        if ("https".equals(target.getScheme()) && "possistem.az".equals(target.getHost())
            && (target.getPort() == -1 || target.getPort() == 443) && path != null
            && (path.startsWith("/corekpos/mobil/") || path.startsWith("/pos/app/"))) return false;
        if ("https".equals(target.getScheme()) || "mailto".equals(target.getScheme()) || "tel".equals(target.getScheme())) {
            try { startActivity(new Intent(Intent.ACTION_VIEW, target)); }
            catch (ActivityNotFoundException ignored) {
                Toast.makeText(this, "Keçidi aça bilən tətbiq tapılmadı.", Toast.LENGTH_SHORT).show();
            }
        }
        return true;
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == PICK_PHOTO && pendingPhoto != null) {
            pendingPhoto.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            pendingPhoto = null;
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        web.saveState(state);
    }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}

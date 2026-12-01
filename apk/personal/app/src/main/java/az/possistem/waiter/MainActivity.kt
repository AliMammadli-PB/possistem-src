package az.possistem.waiter

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.webkit.JavascriptInterface
import android.widget.LinearLayout
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.app.AlertDialog
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** One WebView with the waiter UI (assets/www), served from the asset loader's https origin. */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var root: LinearLayout
    private val main = Handler(Looper.getMainLooper())
    private var pendingCamera: PermissionRequest? = null

    private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        pendingCamera?.let { if (ok) it.grant(it.resources) else it.deny() }; pendingCamera = null
    }
    private val notifyPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { askBattery() }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WaiterService.channels(this)
        val assets = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            setBackgroundColor(if (dark()) 0xFF141B27.toInt() else 0xFFF1F4F8.toInt())
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = assets.shouldInterceptRequest(request.url)
                // Nothing outside the app's own pages opens inside it.
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.host != "appassets.androidplatform.net"
            }
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    // The pairing scanner is the only thing that asks: the camera, nothing else.
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE !in request.resources) return request.deny()
                    main.post {
                        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                        else { pendingCamera = request; cameraPermission.launch(Manifest.permission.CAMERA) }
                    }
                }
            }
            addJavascriptInterface(Bridge(), "PsAndroid")
        }
        // A WebView ignores its own padding, so the insets go on a wrapper: the status bar sits on a
        // strip in the till's rail navy (#253C77), the page fills the rest.
        val statusStrip = View(this).apply { setBackgroundColor(0xFF253C77.toInt()) }
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(statusStrip, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0))
            addView(web, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        }
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val s = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            statusStrip.layoutParams = statusStrip.layoutParams.apply { height = s.top }
            v.setPadding(s.left, 0, s.right, s.bottom); WindowInsetsCompat.CONSUMED
        }
        bars(dark())
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("window.psBack && window.psBack()") { if (it != "true") moveTaskToBack(true) }
            }
        })
        if (BuildConfig.DEBUG && Store.pairing(this) == null) {
            intent.getStringExtra("labPairing")?.let(Store::parsePairing)?.let { pairing ->
                Store.savePairing(this, pairing)
            }
        }
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
        if (Store.session(this) != null) WaiterService.start(this)
        openTable(intent)
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); openTable(intent) }

    override fun onStart() {
        super.onStart()
        WaiterService.listener = { json -> main.post { web.evaluateJavascript("window.psEvent && window.psEvent(${JSONObject.quote(json)})", null) } }
    }

    override fun onResume() { super.onResume(); web.evaluateJavascript("window.psResume && window.psResume()", null) }

    /** Updater → the page's banner (null = hide). */
    fun updateStatus(text: String?) = main.post { web.evaluateJavascript("window.psUpdate && window.psUpdate(${if (text == null) "null" else JSONObject.quote(text)})", null) }

    override fun onStop() { WaiterService.listener = null; super.onStop() }

    private fun openTable(intent: Intent?) {
        val table = intent?.getStringExtra(WaiterService.EXTRA_TABLE).orEmpty()
        if (table.isNotEmpty()) main.postDelayed({ web.evaluateJavascript("window.psOpenTable && window.psOpenTable(${JSONObject.quote(table)})", null) }, 600)
    }

    private fun dark() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    private fun bars(dark: Boolean) {
        WindowCompat.getInsetsController(window, window.decorView).apply { isAppearanceLightStatusBars = false; isAppearanceLightNavigationBars = !dark }
        if (::root.isInitialized) root.setBackgroundColor(if (dark) 0xFF141B27.toInt() else 0xFFF1F4F8.toInt())
    }

    private fun askNotifications() {
        if (Build.VERSION.SDK_INT >= 33 && !WaiterService.canNotify(this)) notifyPermission.launch(Manifest.permission.POST_NOTIFICATIONS) else askBattery()
    }

    /** A dozing phone drops the Wi-Fi socket; the waiter is asked once to let the app run in the background. */
    @SuppressLint("BatteryLife")
    private fun askBattery() {
        val pm = getSystemService(PowerManager::class.java)
        val prefs = getSharedPreferences("asked", MODE_PRIVATE)
        if (pm.isIgnoringBatteryOptimizations(packageName) || prefs.getBoolean("battery", false)) return
        prefs.edit().putBoolean("battery", true).apply()
        runCatching { startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))) }
    }

    /** What the page may ask of the phone. Every method runs on the WebView's binder thread. */
    inner class Bridge {
        private val io = Executors.newFixedThreadPool(4)
        private val authIo = Executors.newSingleThreadExecutor()

        @JavascriptInterface fun state(): String {
            val p = Store.pairing(this@MainActivity); val s = Store.session(this@MainActivity)
            return JSONObject().put("paired", p != null).put("restaurant", p?.name ?: "")
                .put("platformAdminKey", p?.platformAdminKey.orEmpty())
                .put("session", if (s != null) "1" else "").put("user", if (s != null) JSONObject().put("id", s.userId).put("fullName", s.fullName).put("role", s.role) else JSONObject.NULL).toString()
        }

        @JavascriptInterface fun pair(text: String): String {
            val p = Store.parsePairing(text) ?: return JSONObject().put("ok", false).put("error", "Bu QR kod Personal tətbiqi üçün deyil. Kassada Parametrlər → Personal telefonları bölməsindəki kodu skan edin.").toString()
            WaiterService.stop(this@MainActivity)
            Store.savePairing(this@MainActivity, p)
            Lan.resetRoute()
            return JSONObject().put("ok", true).toString()
        }

        /** Kodla qoşul: finds the till on this Wi-Fi by the 6 digits under its QR; answered through psReply. */
        @JavascriptInterface fun pairCode(id: String, code: String) {
            io.execute {
                val out = runCatching { Lan.findTill(this@MainActivity, code.filter(Char::isDigit).take(6)) }
                    .getOrElse { JSONObject().put("ok", false).put("error", "Kassa axtarışı alınmadı.").toString() }
                main.post { web.evaluateJavascript("window.psReply(${JSONObject.quote(id)}, ${JSONObject.quote(out)})", null) }
            }
        }

        @JavascriptInterface fun unpair() { WaiterService.stop(this@MainActivity); Store.clear(this@MainActivity) }

        @JavascriptInterface fun setSession(token: String, user: String) {
            if (token.isEmpty()) { WaiterService.stop(this@MainActivity); Store.saveSession(this@MainActivity, null); return }
            val u = JSONObject(user)
            val current = Store.session(this@MainActivity)
            if (token == "1") {
                if (current != null && current.userId == u.getString("id")) {
                    Store.saveSession(this@MainActivity, current.copy(role = u.optString("role")))
                }
                return
            }
            Store.saveSession(this@MainActivity, Store.Session(token, u.getString("id"), u.getString("fullName"), u.optString("role")))
            WaiterService.start(this@MainActivity)
            main.post { askNotifications() }
        }

        @JavascriptInterface fun call(id: String, path: String, body: String) {
            if (path != "/rpc" && !path.startsWith("/events")) return
            val sessionToken = Store.session(this@MainActivity)?.token.orEmpty()
            val pairingKey = Store.pairing(this@MainActivity)?.key.orEmpty()
            val request = if (path == "/rpc") runCatching { JSONObject(body) }.getOrNull() else null
            val login = request?.optString("method") in setOf("auth.phonePin", "auth.phonePlatformPin")
            (if (login) authIo else io).execute {
                val out = try {
                    var send = body
                    // A wrong PIN locks this phone only: the till keys its lock on the installation id.
                    if (request?.optString("method") == "auth.phonePin") {
                        val model = android.os.Build.MANUFACTURER.replaceFirstChar { it.uppercase() } + " " + android.os.Build.MODEL
                        request.getJSONObject("payload").put("device", Store.installId(this@MainActivity)).put("model", model.take(60))
                        send = request.toString()
                    }
                    Lan.request(this@MainActivity, path, if (path == "/rpc") send else null,
                        login = login, sessionToken = sessionToken, pairingKey = pairingKey).also { text ->
                        runCatching {
                            JSONObject(text).optJSONObject("data")?.optJSONObject("cloud")?.let { cloud ->
                                Store.saveCloud(this@MainActivity, Store.cloudOf(cloud.optString("customerId"), cloud.optString("deviceId")), pairingKey)
                            }
                        }
                    }
                } catch (e: Lan.Unauthorized) {
                    if (e.sessionEnded) Lan.failure("E_SESSION_ENDED", "Kassa sessiyanı bağladı.")
                    else Lan.failure("E_KEY", "Kassa bu bağlantını tanımır. Qoşulma QR kodunu yenidən skan edin.")
                } catch (e: Exception) {
                    Lan.failure("E_NETWORK", (e as? Lan.Unreachable)?.message ?: "Kassaya qoşulmaq olmur.")
                }
                main.post { web.evaluateJavascript("window.psReply(${JSONObject.quote(id)}, ${JSONObject.quote(out)})", null) }
            }
        }

        /** "wifi" or "internet": how the last call reached the till. */
        @JavascriptInterface fun route(): String = Lan.route

        /** Bağlantını yoxla: answered through psReply like call(). */
        @JavascriptInterface fun diagnose(id: String) {
            io.execute {
                val out = runCatching { Lan.diagnose(this@MainActivity) }.getOrElse { JSONObject().put("steps", org.json.JSONArray()).put("verdict", it.message ?: "Yoxlama alınmadı").toString() }
                main.post { web.evaluateJavascript("window.psReply(${JSONObject.quote(id)}, ${JSONObject.quote(out)})", null) }
            }
        }

        @JavascriptInterface fun checkUpdate() { if (!BuildConfig.DEBUG) main.post { Updater.check(this@MainActivity) } }

        @JavascriptInterface fun notifications(): String = Store.notes(this@MainActivity)
        @JavascriptInterface fun markSeen() = Store.markSeen(this@MainActivity)
        @JavascriptInterface fun testAlert() {
            if (!WaiterService.canNotify(this@MainActivity)) { main.post { askNotifications() }; return }
            WaiterService.alert(this@MainActivity, 3, "ready", "Bildiriş işləyir", "Yemək hazır olanda telefon belə səslənəcək.", null)
        }
        @JavascriptInterface fun openNotificationSettings() {
            main.post { startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)) }
        }
        @JavascriptInterface fun setDark(dark: Boolean) { main.post { bars(dark); web.setBackgroundColor(if (dark) 0xFF141B27.toInt() else 0xFFF1F4F8.toInt()) } }
        @JavascriptInterface fun isLaboratory(): Boolean = BuildConfig.DEBUG

        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME
    }
}

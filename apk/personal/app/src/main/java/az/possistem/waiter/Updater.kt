package az.possistem.waiter

import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Only when the waiter taps «Yeniləməni yoxla» in Settings: reads latest.json and, for a newer
 * version, opens its APK in the browser so Android's own installer takes it from there - the same
 * way the app was installed the first time.
 *
 * It used to download and install itself silently on every launch. That needed
 * REQUEST_INSTALL_PACKAGES + UPDATE_PACKAGES_WITHOUT_USER_ACTION, the "app that installs apps"
 * pattern Play Protect and phone antiviruses flag as harmful, and the session install was then
 * blocked with a permission error on many phones.
 */
object Updater {
    private val busy = AtomicBoolean(false)
    private val io = Executors.newSingleThreadExecutor()

    fun check(a: MainActivity) {
        if (!busy.compareAndSet(false, true)) return
        a.updateStatus("Yeniləmə yoxlanır…")
        io.execute {
            try { run(a) } catch (e: Exception) { a.updateStatus("Yeniləmə yoxlanmadı: internet yoxdur."); Thread.sleep(3000); a.updateStatus(null) }
            finally { busy.set(false) }
        }
    }

    private fun run(a: MainActivity) {
        val j = JSONObject(get(BuildConfig.UPDATE_URL).decodeToString())
        val code = j.getInt("versionCode"); val url = j.getString("apkUrl"); val name = j.optString("versionName")
        val folder = BuildConfig.UPDATE_URL.substringBeforeLast("/") + "/"
        if (code <= BuildConfig.VERSION_CODE || !url.startsWith(folder)) {
            a.updateStatus("Ən son versiyadır (${BuildConfig.VERSION_NAME})."); Thread.sleep(3000); a.updateStatus(null)
            return
        }
        a.updateStatus(null)
        a.runOnUiThread {
            AlertDialog.Builder(a).setTitle("Yeni versiya: $name")
                .setMessage("«Yüklə» düyməsinə basın. Fayl yüklənəndə bildirişdən açın və «Quraşdır» seçin.\n\n" +
                    "Telefon xəbərdarlıq etsə (Play Protect): «Ətraflı» → «Hər halda quraşdır».\n" +
                    "Samsung-da quraşdırma bloklanırsa: Parametrlər → Təhlükəsizlik → Avtomatik bloklayıcı (Auto Blocker) müvəqqəti söndürün.\n\n" +
                    "Məlumatlarınız və qoşulma qalır.")
                .setPositiveButton("Yüklə") { _, _ ->
                    runCatching { a.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)) }
                        .onFailure { a.updateStatus("Brauzer açılmadı. Bu ünvanı açın: $url") }
                }
                .setNegativeButton("Sonra", null).show()
        }
    }

    private fun get(url: String): ByteArray {
        val c = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 6000; readTimeout = 8000; useCaches = false }
        try { if (c.responseCode != 200) throw IllegalStateException("HTTP ${c.responseCode}"); return c.inputStream.use { it.readBytes() } } finally { c.disconnect() }
    }
}

/** After an update the old process is gone: a signed-in waiter keeps getting notifications. */
class PackageReplacedReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        // Android does not let an app reopen itself from the background: the shift keeps ringing, and one tap opens it.
        if (Store.session(c) != null) runCatching { WaiterService.start(c) }
        WaiterService.channels(c)
        WaiterService.alert(c, 5, "info", "Personal yeniləndi · " + BuildConfig.VERSION_NAME, "Açmaq üçün toxunun.", null)
    }
}

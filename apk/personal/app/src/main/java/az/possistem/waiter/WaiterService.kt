package az.possistem.waiter

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

/**
 * Keeps the waiter on the till while their shift is signed in: long-polls the till's
 * /events (20 s server hold), forwards every event to the open screen, and rings the
 * phone — sound + vibration, on the lock screen too — for "waiter.notify": a dish
 * ready at the pass, a guest calling from the QR menu, a new QR order. No Firebase:
 * it only needs the restaurant's Wi-Fi.
 */
class WaiterService : Service() {
    companion object {
        const val CH_ALERT = "waiter-alerts-v1"
        const val CH_CALL = "waiter-calls-v1"
        const val CH_SHIFT = "waiter-shift"
        const val EXTRA_TABLE = "az.possistem.waiter.table"
        private const val ONGOING_ID = 1

        /** The open screen, if any: receives every till event as JSON. */
        @Volatile var listener: ((String) -> Unit)? = null
        @Volatile var running = false

        fun channels(c: Context) {
            val m = c.getSystemService(NotificationManager::class.java)
            val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val attrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
            fun alert(id: String, name: String, about: String, pattern: LongArray) = NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
                description = about; setSound(sound, attrs); enableVibration(true); vibrationPattern = pattern
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC; enableLights(true); lightColor = Color.rgb(37, 60, 119)
            }
            m.createNotificationChannels(listOf(
                alert(CH_ALERT, "Sifarişlər", "Yemək hazır olanda, QR sifariş gələndə, masa ödəniləndə", longArrayOf(0, 400, 200, 400)),
                alert(CH_CALL, "Qonaq çağırışı və hesab", "Qonaq ofisiant və ya hesab istəyəndə, QR ilə ödəməyə başlayanda", longArrayOf(0, 700, 250, 700, 250, 700)),
                NotificationChannel(CH_SHIFT, "Növbə", NotificationManager.IMPORTANCE_MIN).apply { description = "Tətbiq kassanı arxa planda dinləyir"; setShowBadge(false) },
            ))
        }

        fun start(c: Context) { channels(c); ContextCompat.startForegroundService(c, Intent(c, WaiterService::class.java)) }
        fun stop(c: Context) { c.stopService(Intent(c, WaiterService::class.java)) }

        fun canNotify(c: Context) = Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

        fun openIntent(c: Context, code: Int, table: String?): PendingIntent = PendingIntent.getActivity(
            c, code, Intent(c, MainActivity::class.java).putExtra(EXTRA_TABLE, table ?: "")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        /** Posts one alert; used by the service and by "Bildirişi yoxla". */
        @SuppressLint("MissingPermission")
        fun alert(c: Context, id: Int, kind: String, title: String, body: String, table: String?) {
            if (!canNotify(c)) return
            val n = NotificationCompat.Builder(c, if (kind == "call" || kind == "bill") CH_CALL else CH_ALERT)
                .setSmallIcon(R.drawable.ic_stat_waiter)
                .setColor(Color.rgb(37, 60, 119))
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setCategory(if (kind == "call" || kind == "bill") NotificationCompat.CATEGORY_CALL else NotificationCompat.CATEGORY_MESSAGE)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setContentIntent(openIntent(c, id, table))
                .build()
            c.getSystemService(NotificationManager::class.java).notify(id, n)
        }
    }

    @Volatile private var alive = false
    private var thread: Thread? = null
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null
    private var connected = true

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        channels(this)
        ServiceCompat.startForeground(this, ONGOING_ID, ongoing(true),
            if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING else 0)
        if (thread == null) {
            alive = true; running = true
            // ponytail: a partial wake lock for the whole shift costs some battery; it is what keeps
            // a pocketed phone ringing. Released on "Növbəni bitir".
            wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "possistem:waiter").apply { setReferenceCounted(false); acquire() }
            @Suppress("DEPRECATION")
            wifi = (applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager)
                .createWifiLock(if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF, "possistem:waiter").apply { setReferenceCounted(false); acquire() }
            thread = Thread(::loop, "waiter-events").also { it.start() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        alive = false; running = false
        thread?.interrupt(); thread = null
        runCatching { wake?.release() }; runCatching { wifi?.release() }
        super.onDestroy()
    }

    private fun ongoing(ok: Boolean): Notification {
        val who = Store.session(this)?.fullName ?: ""
        return NotificationCompat.Builder(this, CH_SHIFT)
            .setSmallIcon(R.drawable.ic_stat_waiter)
            .setContentTitle(if (ok) "Növbədəsiniz · $who" else "Kassaya qoşulmaq olmur")
            .setContentText(if (ok) "Hazır sifarişlər və qonaq çağırışları bura gələcək" else "Wi-Fi-ı yoxlayın. Yenidən qoşulmağa çalışırıq…")
            .setOngoing(true).setSilent(true)
            .setContentIntent(openIntent(this, 0, null))
            .build()
    }

    private fun setConnected(ok: Boolean) {
        if (ok == connected) return
        connected = ok
        getSystemService(NotificationManager::class.java).notify(ONGOING_ID, ongoing(ok))
    }

    private fun loop() {
        var seq = -1L
        var failures = 0
        while (alive) {
            val token = Store.session(this)?.token ?: break
            try {
                val text = Lan.request(this, "/events?since=$seq", null, readTimeoutMs = 30_000, sessionToken = token)
                if (Store.session(this)?.token != token) { seq = -1; continue }
                val res = JSONObject(text)
                val events = res.optJSONArray("events")
                if (seq >= 0 && events != null) for (i in 0 until events.length()) handle(events.getJSONObject(i))
                seq = res.optLong("seq", seq)
                failures = 0; setConnected(true)
                // Through the internet relay the till answers at once (no long-poll): ask again in a few seconds.
                if (Lan.route == "internet") Thread.sleep(4_000)
            } catch (e: Lan.Unauthorized) {
                if (e.sessionEnded && alive && Store.clearSessionIfCurrent(this, token)) {
                    listener?.invoke(JSONObject().put("event", "session.ended").toString())
                    alert(this, 2, "info", "Yenidən daxil olun", "Kassa sessiyanı bağladı. Növbəyə davam etmək üçün PIN-inizi yazın.", null)
                    break
                }
                setConnected(false)
                seq = -1
                try { Thread.sleep(4_000) } catch (_: InterruptedException) { return }
            } catch (e: InterruptedException) {
                return
            } catch (e: Exception) {
                failures += 1
                if (failures >= 2) setConnected(false)
                seq = -1 // events may have been dropped while away; the screen reloads the floor
                try { Thread.sleep(minOf(15_000L, 2_000L * failures)) } catch (_: InterruptedException) { return }
            }
        }
        stopSelf()
    }

    private fun handle(e: JSONObject) {
        listener?.invoke(e.toString())
        if (e.optString("event") != "waiter.notify") return
        val p = e.optJSONObject("payload") ?: return
        val table = p.optString("tableId").ifEmpty { null }
        Store.addNote(this, JSONObject().put("id", p.optString("id")).put("kind", p.optString("kind")).put("title", p.optString("title"))
            .put("body", p.optString("body")).put("tableId", table ?: JSONObject.NULL).put("at", p.optLong("at", System.currentTimeMillis())))
        alert(this, 100 + (p.optString("id").hashCode() and 0xffff), p.optString("kind"), p.optString("title"), p.optString("body"), table)
    }
}

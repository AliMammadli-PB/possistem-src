package az.possistem.waiter

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import java.util.zip.Inflater
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * How the phone reaches the till.
 *
 * 1. Restaurant Wi-Fi: POST /rpc and GET /events on the till's port 43180, HMAC-SHA256 of
 *    "<ms timestamp>.<body>" in x-ps-ts / x-ps-sig, x-ps-session after PIN sign-in. The socket is
 *    bound to the Wi-Fi network: when the Wi-Fi has no internet, Android sends ordinary traffic
 *    over mobile data, and a 192.168.x.x address can never be reached that way.
 * 2. Anywhere else: the same signed call goes to possistem.az, which hands it to the till as a
 *    licence-signed command; the till checks the phone's signature itself. Slower (1–5 s a call),
 *    so the Wi-Fi is tried again every 30 s.
 */
object Lan {
    class Unreachable(message: String) : Exception(message)
    class Unauthorized(val sessionEnded: Boolean) : Exception("unauthorized")

    /** "wifi", "internet" or "" (not reached yet). Shown on the floor screen. */
    @Volatile var route = ""
    @Volatile private var lanDownUntil = 0L

    fun sign(key: String, ts: String, body: String): String {
        val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(key.toByteArray(), "HmacSHA256")) }
        return mac.doFinal("$ts.$body".toByteArray()).joinToString("") { "%02x".format(it) }
    }

    /** The phone's Wi-Fi (or Ethernet) network, even when Android does not use it for the internet. */
    @Suppress("DEPRECATION")
    fun wifi(c: Context): Network? {
        val cm = c.getSystemService(ConnectivityManager::class.java)
        return cm.allNetworks.firstOrNull { n ->
            cm.getNetworkCapabilities(n)?.let { it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || it.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) } == true
        }
    }

    /** One call to the till: Wi-Fi first (each paired address), then the internet relay. Returns the response body. */
    fun request(c: Context, path: String, body: String?, readTimeoutMs: Int = 20_000, login: Boolean = false, sessionToken: String? = null, pairingKey: String? = null): String {
        val pairing = Store.pairing(c) ?: throw Unreachable("Telefon kassaya qoşulmayıb.")
        if (pairingKey != null && pairing.key != pairingKey) throw Unreachable("Kassa bağlantısı dəyişdi.")
        val session = sessionToken ?: Store.session(c)?.token.orEmpty()
        val net = wifi(c)
        var last: Exception = Unreachable(if (net == null) "Telefon Wi-Fi-a qoşulmayıb." else "Kassaya Wi-Fi ilə qoşulmaq olmur.")
        if (net != null && (pairing.cloud == null || System.currentTimeMillis() > lanDownUntil)) {
            val addresses = if (login && pairing.cloud != null) pairing.addresses.take(2) else pairing.addresses
            for (address in addresses) {
                try {
                    val text = lanCall(net, address, pairing.key, session, path, body, if (login) 8_000 else readTimeoutMs, if (login) 1_500 else 3_000)
                    Store.preferAddress(c, address, pairing.key)
                    route = "wifi"; lanDownUntil = 0
                    return text
                } catch (e: Unauthorized) {
                    if (e.sessionEnded) { route = "wifi"; throw e }
                    last = e
                } catch (e: SocketTimeoutException) {
                    if (login) throw Unreachable("Kassa vaxtında cavab vermədi. Bir az sonra yenidən yoxlayın.")
                    last = e
                } catch (e: Exception) {
                    if (last !is Unauthorized) last = e
                }
            }
            lanDownUntil = System.currentTimeMillis() + 30_000
        }
        if (pairing.cloud == null && last is Unauthorized) throw last
        val cloud = pairing.cloud ?: throw Unreachable(last.message ?: "Kassaya qoşulmaq olmur.")
        val text = cloudCall(cloud, pairing.key, session, path, body, login)
        route = "internet"
        return text
    }

    private fun lanCall(net: Network, address: String, key: String, session: String, path: String, body: String?, readTimeoutMs: Int, connectMs: Int): String {
        val ts = System.currentTimeMillis().toString()
        val payload = body ?: ""
        val conn = (net.openConnection(URL("http://$address$path")) as HttpURLConnection).apply {
            connectTimeout = connectMs
            readTimeout = readTimeoutMs
            requestMethod = if (body != null) "POST" else "GET"
            setRequestProperty("content-type", "application/json")
            setRequestProperty("x-ps-ts", ts)
            setRequestProperty("x-ps-sig", sign(key, ts, payload))
            setRequestProperty("x-ps-session", session)
            if (body != null) doOutput = true
        }
        try {
            try { conn.connect() } catch (_: SocketTimeoutException) {
                throw Unreachable("Kassanın bu şəbəkə ünvanına çatmaq olmur.")
            }
            if (body != null) conn.outputStream.use { it.write(payload.toByteArray()) }
            // The /events answer 401 with {"error":"session"} means the PIN session ended; any other 401 is a foreign key.
            if (conn.responseCode == 401) {
                val text = conn.errorStream?.bufferedReader()?.use { it.readText() }.orEmpty()
                throw unauthorized(text)
            }
            return conn.inputStream.bufferedReader().use { it.readText() }
        } finally { conn.disconnect() }
    }

    private fun unauthorized(body: String) =
        Unauthorized(runCatching { JSONObject(body).optString("error") == "session" }.getOrDefault(false))

    fun resetRoute() { lanDownUntil = 0; route = "" }

    private fun cloudCall(cloud: Store.Cloud, key: String, session: String, path: String, body: String?, login: Boolean = false): String {
        val ts = System.currentTimeMillis().toString()
        val payload = body ?: ""
        val req = JSONObject().put("customerId", cloud.customerId).put("deviceId", cloud.deviceId)
            .put("method", if (body != null) "POST" else "GET").put("path", path).put("ts", ts)
            .put("sig", sign(key, ts, payload)).put("session", session).put("body", payload).toString()
        val conn = try {
            (URL(BuildConfig.RELAY_URL).openConnection() as HttpURLConnection).apply {
                connectTimeout = if (login) 3_000 else 8_000
                readTimeout = if (login) 12_000 else 32_000
                requestMethod = "POST"; doOutput = true
                setRequestProperty("content-type", "application/json")
                outputStream.use { it.write(req.toByteArray()) }
            }
        } catch (e: Exception) { throw Unreachable("İnternet yoxdur: telefon nə Wi-Fi ilə, nə internetlə kassaya çatmır.") }
        try {
            val code = try { conn.responseCode } catch (e: SocketTimeoutException) { throw Unreachable("Kassa internetlə vaxtında cavab vermədi.") }
            val text = (if (code < 400) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code != 200) {
                val msg = runCatching { JSONObject(text).optString("error") }.getOrNull().orEmpty()
                throw Unreachable(msg.ifEmpty { "possistem.az cavab vermədi ($code)." })
            }
            val j = JSONObject(text)
            val decoded = inflate(j.getString("z"))
            if (j.optInt("status") == 401) throw unauthorized(decoded)
            return decoded
        } finally { conn.disconnect() }
    }

    fun inflate(z: String): String {
        val inf = Inflater(true).apply { setInput(Base64.decode(z, Base64.DEFAULT)) }
        val out = ByteArrayOutputStream(); val buf = ByteArray(8192)
        while (!inf.finished()) { val n = inf.inflate(buf); if (n == 0 && (inf.needsInput() || inf.needsDictionary())) break; out.write(buf, 0, n) }
        inf.end()
        return out.toString("UTF-8")
    }

    fun failure(code: String, message: String): String =
        JSONObject().put("success", false).put("error", JSONObject().put("code", code).put("message", message)).toString()

    // ---------------------------------------------------------------- "Bağlantını yoxla"
    /** Step-by-step check of both ways to the till, in words a waiter or owner can act on. */
    fun diagnose(c: Context): String {
        val steps = JSONArray()
        fun step(title: String, ok: Boolean?, detail: String) { steps.put(JSONObject().put("title", title).put("ok", ok ?: JSONObject.NULL).put("detail", detail)) }
        val pairing = Store.pairing(c)
        if (pairing == null) { step("Kassaya qoşulma", false, "Telefon heç bir kassaya qoşulmayıb. Kassada Parametrlər → Personal telefonları bölməsindəki QR kodu skan edin."); return JSONObject().put("steps", steps).toString() }
        val cm = c.getSystemService(ConnectivityManager::class.java)
        val net = wifi(c)
        val mine = mutableListOf<Pair<Inet4Address, Int>>()
        if (net == null) step("Wi-Fi", false, "Telefon Wi-Fi-a qoşulmayıb. Restoranın Wi-Fi-ına qoşulun (kassa kompüteri ilə eyni şəbəkə).")
        else {
            cm.getLinkProperties(net)?.linkAddresses?.forEach { la -> (la.address as? Inet4Address)?.let { mine += it to la.prefixLength } }
            val caps = cm.getNetworkCapabilities(net)
            val internet = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
            step("Wi-Fi", true, "Qoşulub. Telefonun ünvanı: " + (mine.joinToString { it.first.hostAddress + "/" + it.second }.ifEmpty { "yoxdur" }) +
                if (internet) ". Wi-Fi-da internet var." else ". Bu Wi-Fi-da internet yoxdur (kassaya qoşulmaq üçün lazım deyil).")
        }
        var lanOk = false
        if (net != null) for (address in pairing.addresses) {
            val host = address.substringBefore(":"); val port = address.substringAfter(":").toIntOrNull() ?: 43180
            val same = mine.any { (ip, prefix) -> sameSubnet(ip, host, prefix) }
            val t0 = System.currentTimeMillis()
            val tcp = runCatching { net.socketFactory.createSocket().use { it.connect(InetSocketAddress(host, port), 3_000) } }
            val ms = System.currentTimeMillis() - t0
            if (tcp.isSuccess) {
                val ping = runCatching { JSONObject(lanCall(net, address, pairing.key, "", "/rpc", JSONObject().put("method", "phone.ping").put("payload", JSONObject()).toString(), 5_000, 3_000)) }
                when {
                    ping.exceptionOrNull() is Unauthorized -> step("Kassa $address", false, "Kassa cavab verir ($ms ms), amma telefonun açarı qəbul olunmur: açar yenilənib və ya telefonlar söndürülüb. Kassadakı QR kodu yenidən skan edin.")
                    ping.getOrNull()?.optBoolean("success") == true -> { lanOk = true; step("Kassa $address", true, "Wi-Fi ilə qoşulur ($ms ms). Hər şey qaydasındadır.") }
                    else -> step("Kassa $address", false, "Port açıqdır, amma kassa proqramı cavab vermir: kassada Restoran POS-un açıq olduğunu və versiyasını yoxlayın.")
                }
            } else {
                val err = tcp.exceptionOrNull()
                val refused = err?.message?.contains("ECONNREFUSED") == true || err?.message?.contains("refused", true) == true
                step("Kassa $address", false, when {
                    !same -> "Telefon bu ünvanın şəbəkəsində deyil (telefon: ${mine.joinToString { it.first.hostAddress ?: "" }}). Telefonu kassa kompüteri ilə eyni Wi-Fi-a qoşun; qonaq (guest) Wi-Fi-ı ayrı şəbəkədir."
                    refused -> "Kompüter tapıldı, amma port $port bağlıdır: kassada Restoran POS açıq deyil və ya Personal telefonları söndürülüb."
                    else -> "Cavab yoxdur ($ms ms). Ən çox səbəb: kassa kompüterində Windows firewall (Parametrlər → Personal telefonları → «İcazə ver») və ya routerdə «AP/client isolation» (qonaq Wi-Fi) açıqdır. Kompüter yatıb və ya IP dəyişibsə, QR-ı yenidən skan edin."
                })
            }
        }
        val cloud = pairing.cloud
        val t1 = System.currentTimeMillis()
        val web = runCatching { (URL(BuildConfig.RELAY_URL).openConnection() as HttpURLConnection).apply { connectTimeout = 6_000; readTimeout = 6_000; requestMethod = "POST"; doOutput = true; setRequestProperty("content-type", "application/json"); outputStream.use { it.write("{}".toByteArray()) } }.let { it.responseCode.also { _ -> it.disconnect() } } }
        if (web.isFailure) step("İnternet", false, "possistem.az açılmır: telefonda internet (mobil internet və ya Wi-Fi) yoxdur.")
        else step("İnternet", true, "possistem.az ilə əlaqə var (${System.currentTimeMillis() - t1} ms).")
        if (cloud == null) step("İnternetlə kassa", null, "Hələ bilinmir: telefon bir dəfə Wi-Fi ilə PIN yazıb daxil olanda internet yolu da açılır.")
        else if (web.isSuccess) {
            val t2 = System.currentTimeMillis()
            val ping = runCatching { JSONObject(cloudCall(cloud, pairing.key, "", "/rpc", JSONObject().put("method", "phone.ping").put("payload", JSONObject()).toString())) }
            val ms = System.currentTimeMillis() - t2
            when {
                ping.getOrNull()?.optBoolean("success") == true -> step("İnternetlə kassa", true, "İşləyir ($ms ms). Wi-Fi olmasa da sifarişlər internetlə gedəcək (bir az yavaş).")
                ping.exceptionOrNull() is Unauthorized -> step("İnternetlə kassa", false, "Kassa telefonun açarını qəbul etmir. QR kodu yenidən skan edin.")
                else -> step("İnternetlə kassa", false, (ping.exceptionOrNull()?.message ?: "Alınmadı.") + " Kassa kompüterində internet olmalı və Restoran POS 1.10.37 və ya yeni olmalıdır.")
            }
        }
        val verdict = when {
            lanOk -> "Telefon kassaya Wi-Fi ilə qoşulur."
            steps.let { s -> (0 until s.length()).any { s.getJSONObject(it).optString("title") == "İnternetlə kassa" && s.getJSONObject(it).opt("ok") == true } } -> "Wi-Fi ilə alınmır, amma internetlə işləyir."
            else -> "Telefon kassaya çatmır. Qırmızı sətirlərdəki məsləhətə baxın."
        }
        return JSONObject().put("steps", steps).put("verdict", verdict).toString()
    }

    /**
     * Pair by the 6 digits under the till's QR: ask every address of this Wi-Fi for POST /pair on port 43180.
     * Only the till that shows this code answers 200 with the QR text. Answers {ok, pairing} or {ok:false, error}.
     */
    fun findTill(c: Context, code: String): String {
        fun no(error: String) = JSONObject().put("ok", false).put("error", error).toString()
        val net = wifi(c) ?: return no("Telefon Wi-Fi-a qoşulmayıb. Kassa kompüteri ilə eyni Wi-Fi-a qoşulun.")
        val la = c.getSystemService(ConnectivityManager::class.java).getLinkProperties(net)?.linkAddresses
            ?.firstOrNull { it.address is Inet4Address } ?: return no("Wi-Fi ünvanı yoxdur. Wi-Fi-ı söndürüb yandırın.")
        val mine = la.address.address.fold(0) { acc, b -> (acc shl 8) or (b.toInt() and 0xff) }
        // ponytail: scans the phone's own /24 at most; a till in another part of a /16 office network needs the QR.
        val bits = 32 - maxOf(la.prefixLength, 24)
        val base = mine and (-1 shl bits)
        val hosts = (1 until (1 shl bits) - 1).map { base or it }.filter { it != mine }
        val body = JSONObject().put("code", code).toString()
        val found = AtomicReference<String?>(null)
        val seen = java.util.concurrent.ConcurrentHashMap.newKeySet<Int>()
        val pool = Executors.newFixedThreadPool(64)
        for (h in hosts) pool.execute {
            if (found.get() != null) return@execute
            val ip = "${h ushr 24 and 255}.${h ushr 16 and 255}.${h ushr 8 and 255}.${h and 255}"
            runCatching {
                val conn = (net.openConnection(URL("http://$ip:43180/pair")) as HttpURLConnection).apply {
                    connectTimeout = 800; readTimeout = 4_000; requestMethod = "POST"; doOutput = true
                    setRequestProperty("content-type", "application/json")
                }
                try {
                    conn.outputStream.use { it.write(body.toByteArray()) }
                    val status = conn.responseCode
                    seen += status
                    if (status == 200) found.compareAndSet(null, JSONObject(conn.inputStream.bufferedReader().use { it.readText() }).getString("pairing"))
                } finally { conn.disconnect() }
            }
        }
        pool.shutdown()
        val until = System.currentTimeMillis() + 20_000
        while (!pool.awaitTermination(100, TimeUnit.MILLISECONDS) && found.get() == null && System.currentTimeMillis() < until) Unit
        pool.shutdownNow()
        found.get()?.let { return JSONObject().put("ok", true).put("pairing", it).toString() }
        return no(when {
            429 in seen -> "Çox səhv kod yazıldı. 5 dəqiqə sonra yenidən yoxlayın."
            403 in seen -> "Kod səhvdir və ya vaxtı keçib. Kassadakı (Parametrlər → Personal telefonları) yeni kodu yazın."
            401 in seen -> "Kassa tapıldı, amma kodla qoşulmanı bilmir: kassada Restoran POS-u yeniləyin və ya QR kodu skan edin."
            404 in seen -> "Kassada Personal telefonları söndürülüb. Parametrlər → Personal telefonları bölməsində açın."
            else -> "Bu Wi-Fi-da kassa tapılmadı. Telefon kassa kompüteri ilə eyni Wi-Fi-da olmalıdır (qonaq Wi-Fi-ı ayrı şəbəkədir) və kassada Restoran POS açıq olmalıdır."
        })
    }

    private fun sameSubnet(ip: Inet4Address, host: String, prefix: Int): Boolean = runCatching {
        val a = ip.address.fold(0L) { acc, b -> (acc shl 8) or (b.toLong() and 0xff) }
        val b = host.split(".").map { it.toLong() }.fold(0L) { acc, x -> (acc shl 8) or x }
        val mask = if (prefix <= 0) 0L else (0xffffffffL shl (32 - prefix)) and 0xffffffffL
        (a and mask) == (b and mask)
    }.getOrDefault(false)
}

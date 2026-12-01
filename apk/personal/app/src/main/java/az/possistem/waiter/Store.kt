package az.possistem.waiter

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * What this phone keeps: the till it is paired with (name, LAN addresses, phone key)
 * and the signed-in waiter's session. The key and the session token are sealed with
 * an AES key that never leaves the Android Keystore.
 */
object Store {
    private const val ALIAS = "possistem-waiter-pairing"
    private const val PREFS = "waiter"
    private val ADDRESS = Regex("""^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}):\d{2,5}$""")

    private val PLATFORM_KEY = Regex("^[A-Za-z0-9+/]{392}$")
    private val UUID_RE = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

    /** The till on possistem.az (customer + device ids): lets the phone reach it through the internet relay. */
    data class Cloud(val customerId: String, val deviceId: String)
    data class Pairing(val name: String, val addresses: List<String>, val key: String, val cloud: Cloud? = null, val platformAdminKey: String = "")
    data class Session(val token: String, val userId: String, val fullName: String, val role: String = "")

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    @Synchronized private fun secret(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }

    private fun seal(text: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, secret()) }
        val out = cipher.doFinal(text.toByteArray())
        return Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + "." + Base64.encodeToString(out, Base64.NO_WRAP)
    }

    private fun open(sealed: String?): String? = runCatching {
        val (iv, data) = (sealed ?: return null).split(".", limit = 2)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
        String(cipher.doFinal(Base64.decode(data, Base64.NO_WRAP)))
    }.getOrNull()

    /** Reads the till's pairing QR. Returns null when it is not one (wrong app, foreign address, bad key). */
    fun parsePairing(text: String): Pairing? = runCatching {
        val j = JSONObject(text)
        if (j.optString("t") != "possistem-waiter" || j.optInt("v") !in 1..2) return null
        val key = j.getString("k")
        if (!Regex("^[0-9a-f]{64}$").matches(key)) return null
        val list = j.getJSONArray("a")
        val addresses = (0 until list.length()).map { list.getString(it) }.filter { ADDRESS.matches(it) }.take(6)
        if (addresses.isEmpty()) return null
        Pairing(j.optString("n").take(80), addresses, key,
            cloudOf(j.optString("c"), j.optString("d")),
            j.optString("ak").takeIf(PLATFORM_KEY::matches).orEmpty())
    }.getOrNull()

    fun cloudOf(customerId: String?, deviceId: String?): Cloud? =
        if (customerId != null && deviceId != null && UUID_RE.matches(customerId) && UUID_RE.matches(deviceId)) Cloud(customerId, deviceId) else null

    /** Sign-in and phone.me tell the phone which till this is on possistem.az (phones paired before 1.0.1 learn it here). */
    @Synchronized fun saveCloud(c: Context, cloud: Cloud?, pairingKey: String) {
        val current = pairing(c) ?: return
        if (cloud == null || current.key != pairingKey || current.cloud == cloud) return
        prefs(c).edit().putString("cloudCustomer", cloud.customerId).putString("cloudDevice", cloud.deviceId).apply()
    }

    /** One id per installation: a wrong PIN locks this phone, not every phone of the restaurant. */
    fun installId(c: Context): String {
        val p = c.getSharedPreferences("install", Context.MODE_PRIVATE)
        return p.getString("id", null) ?: java.util.UUID.randomUUID().toString().also { p.edit().putString("id", it).apply() }
    }

    @Synchronized fun savePairing(c: Context, p: Pairing) {
        prefs(c).edit().clear()
            .putString("name", p.name).putString("addresses", JSONArray(p.addresses).toString()).putString("key", seal(p.key))
            .putString("cloudCustomer", p.cloud?.customerId).putString("cloudDevice", p.cloud?.deviceId)
            .putString("platformAdminKey", p.platformAdminKey)
            .apply()
    }

    fun pairing(c: Context): Pairing? {
        val p = prefs(c)
        val key = open(p.getString("key", null)) ?: return null
        val list = JSONArray(p.getString("addresses", "[]"))
        return Pairing(p.getString("name", "") ?: "", (0 until list.length()).map { list.getString(it) }, key,
            cloudOf(p.getString("cloudCustomer", null), p.getString("cloudDevice", null)), p.getString("platformAdminKey", "").orEmpty())
    }

    /** The address that answered last goes first next time (a till's DHCP lease can move between its NICs). */
    @Synchronized fun preferAddress(c: Context, address: String, pairingKey: String) {
        val p = pairing(c) ?: return
        // A call still in flight from an earlier pairing must not bring that till's address back.
        if (p.key != pairingKey || p.addresses.firstOrNull() == address || address !in p.addresses) return
        prefs(c).edit().putString("addresses", JSONArray(listOf(address) + (p.addresses - address)).toString()).apply()
    }

    @Synchronized fun saveSession(c: Context, s: Session?) {
        val e = prefs(c).edit()
        if (s == null) e.remove("session") else e.putString("session", seal(JSONObject().put("token", s.token).put("userId", s.userId).put("fullName", s.fullName).put("role", s.role).toString()))
        e.apply()
    }

    fun session(c: Context): Session? = open(prefs(c).getString("session", null))?.let {
        val j = JSONObject(it); Session(j.getString("token"), j.getString("userId"), j.getString("fullName"), j.optString("role"))
    }

    @Synchronized fun clearSessionIfCurrent(c: Context, expected: String): Boolean {
        if (session(c)?.token != expected) return false
        saveSession(c, null)
        return true
    }

    @Synchronized fun clear(c: Context) { prefs(c).edit().clear().apply(); c.getSharedPreferences("notes", Context.MODE_PRIVATE).edit().clear().apply() }

    // ---- notification history (newest first, last 50) ----
    fun addNote(c: Context, note: JSONObject) {
        val p = c.getSharedPreferences("notes", Context.MODE_PRIVATE)
        val old = JSONArray(p.getString("list", "[]"))
        val next = JSONArray().put(note.put("seen", false))
        for (i in 0 until minOf(old.length(), 49)) next.put(old.get(i))
        p.edit().putString("list", next.toString()).apply()
    }

    fun notes(c: Context): String = c.getSharedPreferences("notes", Context.MODE_PRIVATE).getString("list", "[]") ?: "[]"

    fun markSeen(c: Context) {
        val p = c.getSharedPreferences("notes", Context.MODE_PRIVATE)
        val list = JSONArray(p.getString("list", "[]"))
        for (i in 0 until list.length()) list.getJSONObject(i).put("seen", true)
        p.edit().putString("list", list.toString()).apply()
    }
}

package az.possistem.waiter

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class PairingTest {
    private val key = "a".repeat(64)

    @Test fun signsLikeTheTill() {
        // Same vector as Node: createHmac('sha256', key).update(ts + '.' + body) in waiter/phones.cjs.
        assertEquals("b1bffcf1d183b7f841ed3b2ea409f59af96ba2a5f60734201be177a13469cd46",
            Lan.sign(key, "1700000000000", """{"method":"tables.list","payload":{}}"""))
    }

    @Test fun readsTheTillQr() {
        val p = Store.parsePairing("""{"t":"possistem-waiter","v":1,"n":"Dadlı","a":["192.168.1.20:43180","8.8.8.8:43180","10.0.2.2:43180"],"k":"$key"}""")
        assertNotNull(p)
        assertEquals(listOf("192.168.1.20:43180", "10.0.2.2:43180"), p!!.addresses) // public addresses are dropped
        assertEquals("Dadlı", p.name)
    }

    @Test fun refusesOtherQrCodes() {
        assertNull(Store.parsePairing("https://possistem.az/qr/abc/def/"))
        assertNull(Store.parsePairing("""{"t":"possistem-waiter","v":1,"a":["192.168.1.2:43180"],"k":"short"}"""))
        assertNull(Store.parsePairing("""{"t":"possistem-waiter","v":1,"a":["1.2.3.4:43180"],"k":"$key"}"""))
        assertNull(Store.parsePairing("""{"t":"other","v":1,"a":["192.168.1.2:43180"],"k":"$key"}"""))
    }
}

package expo.modules.phonepairing

import java.io.IOException
import java.net.Proxy
import java.net.Socket
import java.net.URI
import java.nio.ByteBuffer
import kotlin.concurrent.thread
import org.java_websocket.client.WebSocketClient
import org.java_websocket.drafts.Draft_6455
import org.java_websocket.exceptions.WebsocketNotConnectedException
import org.java_websocket.extensions.IExtension
import org.java_websocket.handshake.ServerHandshake

private const val TIMEOUT_MS = 10_000
private const val CLOSE_TIMEOUT_MS = 1_000L
// A Noise message has at most 65535 bytes.
private const val MAX_MESSAGE = 128 * 1024

/**
 * ws:// to a computer on the local network. OkHttp refuses it unless the whole app allows cleartext.
 * Only Noise messages go through here, and only to private addresses. The client follows no redirect
 * and sends no cookies or credentials.
 */
internal class LanSocket(url: String, private val listener: TransportListener) : Transport {
  // Ours, so that close() can also interrupt connecting. A plain Socket() could use a system proxy.
  private val socket = Socket(Proxy.NO_PROXY).apply { soTimeout = TIMEOUT_MS }
  private val client = Client(requireLanUri(url))

  override fun start() = client.connect()

  override fun send(data: ByteArray) {
    try {
      client.send(data)
    } catch (_: WebsocketNotConnectedException) {
      // The end of the connection is reported on its own.
    }
  }

  override fun close() {
    if (!client.isOpen) return closeSocket()
    client.close()
    // A peer that does not answer the close must not keep the socket and its threads.
    thread(name = "phone-lan-close", isDaemon = true) {
      Thread.sleep(CLOSE_TIMEOUT_MS)
      closeSocket()
    }
  }

  private fun closeSocket() {
    try {
      socket.close()
    } catch (_: IOException) {
    }
  }

  private inner class Client(uri: URI) :
    WebSocketClient(uri, Draft_6455(emptyList<IExtension>(), MAX_MESSAGE), null, TIMEOUT_MS) {
    private var opened = false
    private var failure: String? = null

    init {
      @Suppress("DEPRECATION")
      setSocket(this@LanSocket.socket)
      isTcpNoDelay = true
      isDaemon = true
      // The channel has its own heartbeat, and the computer sends pings.
      connectionLostTimeout = 0
    }

    override fun onOpen(handshake: ServerHandshake) {
      opened = true
      try {
        // The timeout was for the upgrade only.
        this@LanSocket.socket.soTimeout = 0
      } catch (_: IOException) {
        return // Already closed; onClose follows.
      }
      listener.onOpen()
    }

    override fun onMessage(bytes: ByteBuffer) {
      listener.onMessage(ByteArray(bytes.remaining()).also { bytes.get(it) })
    }

    override fun onMessage(message: String) {
      listener.onEnd(ABNORMAL_CLOSURE, "Unexpected text message")
      closeSocket()
    }

    override fun onError(error: Exception) {
      failure = error.message
    }

    override fun onClose(code: Int, reason: String?, remote: Boolean) {
      // Only a code the computer sent has a meaning for the channel.
      val received = if (opened && remote) code else ABNORMAL_CLOSURE
      listener.onEnd(received, reason?.ifEmpty { null } ?: failure ?: "")
      closeSocket()
    }
  }
}

private const val OCTET = "(0|[1-9]\\d{0,2})"
private val lanUrl = Regex("ws://$OCTET\\.$OCTET\\.$OCTET\\.$OCTET:([1-9]\\d{0,4})")

/** Private and link-local IPv4 only, so this can never become a general cleartext client. */
private fun requireLanUri(url: String): URI {
  val match = requireNotNull(lanUrl.matchEntire(url)) { "Not a local network address" }
  val numbers = match.groupValues.drop(1).map { it.toInt() }
  val octets = numbers.take(4)
  val (first, second) = octets
  val local = first == 10 ||
    (first == 172 && second in 16..31) ||
    (first == 192 && second == 168) ||
    (first == 169 && second == 254)
  require(local && octets.all { it <= 255 } && numbers[4] <= 65535) { "Not a local network address" }
  return URI(url)
}

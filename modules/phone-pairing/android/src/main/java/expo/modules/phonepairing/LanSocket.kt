package expo.modules.phonepairing

import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.experimental.xor

private const val TIMEOUT_MS = 10_000
private const val MAX_HEAD = 8 * 1024
// A Noise message has at most 65535 bytes.
private const val MAX_MESSAGE = 128 * 1024

private const val CONTINUATION = 0
private const val BINARY = 2
private const val CLOSE = 8
private const val PING = 9
private const val PONG = 10

/**
 * A WebSocket client (RFC 6455) for a computer on the local network. OkHttp refuses ws:// unless the
 * whole app allows cleartext. This socket carries only Noise messages, and only to private addresses.
 */
internal class LanSocket(url: String, private val listener: TransportListener) : Transport {
  private val address = parseLanUrl(url)
  private val socket = Socket()
  private val random = SecureRandom()
  private val writer = Executors.newSingleThreadExecutor()
  @Volatile private var opened = false

  override fun start() {
    thread(name = "phone-lan-socket", isDaemon = true) {
      try {
        run()
      } catch (e: Exception) {
        listener.onEnd(ABNORMAL_CLOSURE, e.message ?: "Connection failed")
      } finally {
        closeSocket()
      }
    }
  }

  override fun send(data: ByteArray) = write(BINARY, data)

  override fun close() {
    if (!opened) return closeSocket()
    write(CLOSE, closePayload(1000))
    writer.shutdown()
    // A peer that stopped reading must not keep the socket open.
    thread(name = "phone-lan-close", isDaemon = true) {
      writer.awaitTermination(1, TimeUnit.SECONDS)
      closeSocket()
    }
  }

  private fun closeSocket() {
    try {
      socket.close()
    } catch (_: IOException) {
    }
    writer.shutdownNow()
  }

  private fun run() {
    socket.tcpNoDelay = true
    socket.connect(address, TIMEOUT_MS)
    socket.soTimeout = TIMEOUT_MS
    val input = DataInputStream(socket.getInputStream().buffered())
    upgrade(input)
    socket.soTimeout = 0
    opened = true
    listener.onOpen()
    receive(input)
  }

  private fun upgrade(input: DataInputStream) {
    val key = Base64.encodeToString(ByteArray(16).also(random::nextBytes), Base64.NO_WRAP)
    val request = "GET / HTTP/1.1\r\n" +
      "Host: ${address.address.hostAddress}:${address.port}\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      "Sec-WebSocket-Key: $key\r\n" +
      "Sec-WebSocket-Version: 13\r\n\r\n"
    socket.getOutputStream().run {
      write(request.toByteArray(Charsets.US_ASCII))
      flush()
    }

    val lines = readHead(input).split("\r\n")
    if (!Regex("HTTP/1\\.1 101( .*)?").matches(lines[0])) {
      throw IOException("Expected HTTP 101 response but was '${lines[0].take(100)}'")
    }
    val headers = lines.drop(1).filter { ':' in it }.associate {
      it.substringBefore(':').trim().lowercase() to it.substringAfter(':').trim()
    }
    val accept = Base64.encodeToString(
      MessageDigest.getInstance("SHA-1")
        .digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray(Charsets.US_ASCII)),
      Base64.NO_WRAP
    )
    val upgraded = headers["upgrade"].equals("websocket", ignoreCase = true) &&
      headers["connection"].orEmpty().split(',').any { it.trim().equals("upgrade", ignoreCase = true) } &&
      headers["sec-websocket-accept"] == accept
    if (!upgraded) throw IOException("Expected a WebSocket upgrade")
  }

  private fun readHead(input: DataInputStream): String {
    val head = StringBuilder()
    while (!head.endsWith("\r\n\r\n")) {
      if (head.length >= MAX_HEAD) throw IOException("The response head is too long")
      val next = input.read()
      if (next < 0) throw EOFException("The connection closed during the upgrade")
      head.append(next.toChar())
    }
    return head.toString()
  }

  private fun receive(input: DataInputStream) {
    var message: ByteArrayOutputStream? = null
    while (true) {
      val first = input.readUnsignedByte()
      val second = input.readUnsignedByte()
      val last = first and 0x80 != 0
      val opcode = first and 0x0f
      // No extension was negotiated, and a server never masks its frames.
      if (first and 0x70 != 0 || second and 0x80 != 0) throw IOException("Invalid WebSocket frame")
      val length = when (val short = second and 0x7f) {
        126 -> input.readUnsignedShort().toLong()
        127 -> input.readLong()
        else -> short.toLong()
      }
      if (length < 0 || length > MAX_MESSAGE) throw IOException("The WebSocket frame is too long")
      if (opcode >= CLOSE && (!last || length > 125)) throw IOException("Invalid WebSocket control frame")
      val payload = ByteArray(length.toInt()).also(input::readFully)

      when (opcode) {
        BINARY, CONTINUATION -> {
          if ((opcode == BINARY) != (message == null)) throw IOException("Unexpected WebSocket frame")
          val parts = message ?: ByteArrayOutputStream().also { message = it }
          if (parts.size() + payload.size > MAX_MESSAGE) throw IOException("The WebSocket message is too long")
          parts.write(payload)
          if (last) {
            message = null
            listener.onMessage(parts.toByteArray())
          }
        }
        PING -> write(PONG, payload)
        PONG -> Unit
        CLOSE -> {
          val code = if (payload.size >= 2) ByteBuffer.wrap(payload).short.toInt() and 0xffff else 1005
          val reason = if (payload.size > 2) String(payload, 2, payload.size - 2, Charsets.UTF_8) else ""
          listener.onEnd(code, reason)
          close()
          // Let the reply go out before the caller closes the socket.
          writer.awaitTermination(1, TimeUnit.SECONDS)
          return
        }
        else -> throw IOException("Unexpected WebSocket frame")
      }
    }
  }

  private fun closePayload(code: Int) = byteArrayOf((code shr 8).toByte(), code.toByte())

  private fun write(opcode: Int, payload: ByteArray) {
    val frame = encodeFrame(opcode, payload)
    try {
      writer.execute {
        try {
          socket.getOutputStream().run {
            write(frame)
            flush()
          }
        } catch (e: IOException) {
          listener.onEnd(ABNORMAL_CLOSURE, e.message ?: "Could not send")
          closeSocket()
        }
      }
    } catch (_: RejectedExecutionException) {
      // The socket is already closing.
    }
  }

  private fun encodeFrame(opcode: Int, payload: ByteArray): ByteArray {
    val mask = ByteArray(4).also(random::nextBytes)
    val size = payload.size
    val out = ByteBuffer.allocate(size + 14)
    out.put((0x80 or opcode).toByte())
    when {
      size < 126 -> out.put((0x80 or size).toByte())
      size <= 0xffff -> out.put((0x80 or 126).toByte()).putShort(size.toShort())
      else -> out.put((0x80 or 127).toByte()).putLong(size.toLong())
    }
    out.put(mask)
    for (i in payload.indices) out.put(payload[i] xor mask[i and 3])
    return out.array().copyOf(out.position())
  }
}

private val lanUrl = Regex("ws://(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3}):(\\d{1,5})/?")

/** Private and link-local IPv4 only, so this can never become a general cleartext client. */
private fun parseLanUrl(url: String): InetSocketAddress {
  val match = requireNotNull(lanUrl.matchEntire(url)) { "Not a local network address" }
  val numbers = match.groupValues.drop(1).map { it.toInt() }
  val octets = numbers.take(4)
  val port = numbers[4]
  val (first, second) = octets
  val local = first == 10 ||
    (first == 172 && second in 16..31) ||
    (first == 192 && second == 168) ||
    (first == 169 && second == 254)
  require(local && octets.all { it <= 255 } && port in 1..65535) { "Not a local network address" }
  return InetSocketAddress(InetAddress.getByAddress(ByteArray(4) { octets[it].toByte() }), port)
}

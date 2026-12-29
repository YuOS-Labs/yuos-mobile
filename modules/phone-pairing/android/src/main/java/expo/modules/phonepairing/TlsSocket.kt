package expo.modules.phonepairing

import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString

/** wss:// with the system's certificate checks. Unlike React Native's client it follows no redirect. */
internal class TlsSocket(private val url: String, private val listener: TransportListener) : Transport {
  @Volatile private var socket: WebSocket? = null
  @Volatile private var opened = false
  @Volatile private var closed = false

  override fun start() {
    val created = client.newWebSocket(
      Request.Builder().url(url).build(),
      object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
          opened = true
          if (closed) webSocket.cancel() else listener.onOpen()
        }

        override fun onMessage(webSocket: WebSocket, bytes: ByteString) = listener.onMessage(bytes.toByteArray())

        override fun onMessage(webSocket: WebSocket, text: String) {
          listener.onEnd(ABNORMAL_CLOSURE, "Unexpected text message")
          webSocket.cancel()
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
          listener.onEnd(code, reason)
          webSocket.close(1000, null)
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) =
          listener.onEnd(ABNORMAL_CLOSURE, t.message ?: "Connection failed")
      }
    )
    socket = created
    if (closed) created.cancel()
  }

  override fun send(data: ByteArray) {
    socket?.send(data.toByteString())
  }

  override fun close() {
    closed = true
    if (opened) socket?.close(1000, null) else socket?.cancel()
  }

  companion object {
    private val client by lazy {
      OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(10, TimeUnit.SECONDS)
        .writeTimeout(10, TimeUnit.SECONDS)
        // Applies to the upgrade only. OkHttp lifts it once the WebSocket is open.
        .readTimeout(10, TimeUnit.SECONDS)
        .build()
    }
  }
}

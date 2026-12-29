package expo.modules.phonepairing

import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.sharedobjects.SharedObject
import expo.modules.kotlin.typedarray.Uint8Array
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

internal const val ABNORMAL_CLOSURE = 1006

class PhonePairingModule : Module() {
  private val sockets: MutableSet<PhoneSocket> = ConcurrentHashMap.newKeySet()

  override fun definition() = ModuleDefinition {
    Name("PhonePairing")

    OnDestroy {
      sockets.toList().forEach { it.dispose() }
    }

    Class("PhoneSocket", PhoneSocket::class) {
      Constructor { url: String ->
        PhoneSocket(appContext, url) { sockets.remove(it) }
      }

      Function("start") { socket: PhoneSocket ->
        sockets.add(socket)
        socket.start()
      }

      Function("send") { socket: PhoneSocket, data: Uint8Array ->
        val bytes = ByteArray(data.byteLength)
        if (bytes.isNotEmpty()) data.toDirectBuffer().get(bytes)
        socket.send(bytes)
      }

      Function("close") { socket: PhoneSocket ->
        socket.close()
      }
    }
  }
}

/** Connects on its own thread. Every call returns at once. */
internal interface Transport {
  fun start()
  fun send(data: ByteArray)
  fun close()
}

internal interface TransportListener {
  fun onOpen()
  fun onMessage(data: ByteArray)
  fun onEnd(code: Int, reason: String)
}

internal class PhoneSocket(
  appContext: AppContext,
  url: String,
  private val onEnded: (PhoneSocket) -> Unit
) : SharedObject(appContext), TransportListener {
  private val transport: Transport =
    if (url.startsWith("wss://")) TlsSocket(url, this) else LanSocket(url, this)
  private val ended = AtomicBoolean()

  fun start() = transport.start()

  fun send(data: ByteArray) {
    if (!ended.get()) transport.send(data)
  }

  fun close() {
    onEnd(1000, "")
    transport.close()
  }

  override fun onOpen() {
    if (!ended.get()) emit("open")
  }

  override fun onMessage(data: ByteArray) {
    if (!ended.get()) emit("message", data)
  }

  override fun onEnd(code: Int, reason: String) {
    if (!ended.compareAndSet(false, true)) return
    onEnded(this)
    emit("closed", code, reason)
  }

  /** Closes without an event: JavaScript has released the object or is reloading. */
  fun dispose() {
    ended.set(true)
    onEnded(this)
    transport.close()
  }

  override fun sharedObjectDidRelease() = dispose()
}

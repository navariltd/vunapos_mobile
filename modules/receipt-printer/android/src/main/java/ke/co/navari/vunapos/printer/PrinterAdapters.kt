package ke.co.navari.vunapos.printer

import android.content.*
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.os.IBinder
import com.ciontek.ciontekposservice.ICiontekPosService
import com.ciontek.hardware.aidl.DeviceProvide
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit

/** Transport contract, independent of invoices, device serials and UI. */
interface ReceiptPrinter : AutoCloseable {
  val id: String
  val width: Int
  fun status(): Int
  fun init(): Int
  fun bitmap(value: Bitmap): Int
  fun start(): Int
}

object PrinterAdapters {
  private const val LEGACY_PACKAGE = "com.ciontek.ciontekposservice"

  // Only system vendor services may receive receipt data. No arbitrary app
  // advertising a compatible intent can intercept a customer's receipt.
  fun connect(context: Context): ReceiptPrinter? {
    val legacy = ComponentName(LEGACY_PACKAGE, "$LEGACY_PACKAGE.CiontekPosService")
    val candidates = mutableListOf(legacy)
    candidates += context.packageManager.queryIntentServices(Intent("pos.intent.action.PAY_HARDWARE"), 0)
      .map { ComponentName(it.serviceInfo.packageName, it.serviceInfo.name) }
    for (component in candidates.distinct()) {
      val info = try { context.packageManager.getServiceInfo(component, 0) }
        catch (_: android.content.pm.PackageManager.NameNotFoundException) { continue }
      if (!info.enabled || !info.exported || info.applicationInfo.flags and
        (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0) continue
      val queue = ArrayBlockingQueue<IBinder>(1)
      val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, binder: IBinder) { queue.offer(binder) }
        override fun onServiceDisconnected(name: ComponentName) {}
      }
      val bound = try { context.bindService(Intent().setComponent(component), connection, Context.BIND_AUTO_CREATE) }
        catch (_: SecurityException) { false }
      if (!bound) continue
      var retained = false
      try {
        val binder = queue.poll(5, TimeUnit.SECONDS) ?: continue
        val release = { context.unbindService(connection) }
        val printer = when (binder.interfaceDescriptor) {
          "com.ciontek.ciontekposservice.ICiontekPosService" -> {
            val api = ICiontekPosService.Stub.asInterface(binder)
            object : ReceiptPrinter {
              override val id = "ciontek-pos-service"
              override val width = 384
              override fun status() = api.Lib_PrnCheckStatus()
              override fun init() = api.Lib_PrnInit()
              override fun bitmap(value: Bitmap) = api.Lib_PrnBmp(value)
              override fun start() = api.Lib_PrnStart()
              override fun close() = release()
            }
          }
          "com.ciontek.hardware.aidl.DeviceProvide" -> {
            val api = DeviceProvide.Stub.asInterface(binder).printerOpt ?: continue
            if (api.asBinder().interfaceDescriptor != "com.ciontek.hardware.aidl.print.PrinterOpt") continue
            object : ReceiptPrinter {
              override val id = "ciontek-hardware-service"
              override val width = 384
              override fun status() = api.PrnCheckStatus()
              override fun init() = api.PrnInit()
              override fun bitmap(value: Bitmap) = api.PrnBmp(value)
              override fun start() = api.PrnStart()
              override fun close() = release()
            }
          }
          else -> null
        }
        if (printer != null) { retained = true; return printer }
      } finally { if (!retained) context.unbindService(connection) }
    }
    return null
  }
}

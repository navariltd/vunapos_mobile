package ke.co.navari.vunapos.printer

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

class ReceiptPrinterModule : Module() {
  companion object { private val printing = AtomicBoolean(false) }
  override fun definition() = ModuleDefinition {
    Name("ReceiptPrinter")
    AsyncFunction("capabilities") {
      PrinterAdapters.connect(requireNotNull(appContext.reactContext))?.use {
        mapOf("adapter" to it.id, "width" to it.width, "status" to it.status())
      }
    }
    AsyncFunction("printPdf") { encoded: String ->
      check(printing.compareAndSet(false, true)) { "A receipt is already printing." }
      try {
        require(encoded.length in 1..28_000_000) { "Receipt PDF is empty or too large." }
        val context = requireNotNull(appContext.reactContext)
        val printer = PrinterAdapters.connect(context) ?: error("No supported built-in printer is available.")
        printer.use {
          checkResult(it.status())
          val file = File.createTempFile("receipt-", ".pdf", context.cacheDir)
          try {
            file.writeBytes(Base64.decode(encoded, Base64.DEFAULT))
            ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
              PdfRenderer(descriptor).use { pdf ->
                require(pdf.pageCount in 1..100) { "Receipt page count is invalid." }
                for (index in 0 until pdf.pageCount) pdf.openPage(index).use { page -> printPage(page, it) }
              }
            }
          } finally { file.delete() }
          mapOf("adapter" to it.id, "accepted" to true)
        }
      } finally { printing.set(false) }
    }
  }

  private fun printPage(page: PdfRenderer.Page, printer: ReceiptPrinter) {
    val width = printer.width
    val height = (width.toLong() * page.height / page.width).coerceAtLeast(1)
    require(height <= 20000) { "Receipt page is too tall." }
    val bitmap = Bitmap.createBitmap(width, height.toInt(), Bitmap.Config.ARGB_8888)
    try {
      bitmap.eraseColor(Color.WHITE)
      page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)
      val row = IntArray(width)
      // Convert in place, one row at a time, without another full-page allocation.
      for (y in 0 until bitmap.height) {
        bitmap.getPixels(row, 0, width, 0, y, width, 1)
        ThermalRaster.convertRow(row)
        bitmap.setPixels(row, 0, width, 0, y, width, 1)
      }
      var end = bitmap.height
      while (end > 0) {
        bitmap.getPixels(row, 0, width, 0, end - 1, width, 1)
        if (row.any { Color.red(it) < 245 || Color.green(it) < 245 || Color.blue(it) < 245 }) break
        end--
      }
      if (end == 0) return
      checkResult(printer.init())
      var top = 0
      while (top < end) {
        val stripHeight = minOf(128, end - top)
        val strip = Bitmap.createBitmap(bitmap, 0, top, width, stripHeight)
        try { checkResult(printer.bitmap(strip)) }
        finally { if (strip !== bitmap) strip.recycle() }
        top += stripHeight
      }
      checkResult(printer.start())
    } finally { bitmap.recycle() }
  }

  private fun checkResult(status: Int) {
    when (status) {
      0 -> return
      -4001, 2 -> error("Printer is busy. Check the receipt before reprinting.")
      -4002, -1, 3 -> error("Check the paper roll and close the printer cover.")
      -4005, -2, 4 -> error("Let the printer cool down before reprinting.")
      -3, 5 -> error("Charge the POS before reprinting.")
      else -> error("Printer returned $status. Check the receipt before reprinting.")
    }
  }
}

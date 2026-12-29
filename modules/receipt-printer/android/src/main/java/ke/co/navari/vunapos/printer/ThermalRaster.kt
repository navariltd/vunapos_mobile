package ke.co.navari.vunapos.printer

/** Deterministic, opaque black/white output; leave dot placement and dimensions intact. */
internal object ThermalRaster {
  // Retain antialiased text edges without relying on vendor-specific gray dithering.
  private const val THRESHOLD = 192

  fun monochrome(pixel: Int): Int {
    val alpha = pixel ushr 24
    val red = (pixel ushr 16) and 255
    val green = (pixel ushr 8) and 255
    val blue = pixel and 255
    val luminance = (299 * red + 587 * green + 114 * blue + 500) / 1000
    val onWhite = (luminance * alpha + 255 * (255 - alpha) + 127) / 255
    return if (onWhite < THRESHOLD) 0xFF000000.toInt() else 0xFFFFFFFF.toInt()
  }

  fun convertRow(row: IntArray) {
    for (index in row.indices) row[index] = monochrome(row[index])
  }
}

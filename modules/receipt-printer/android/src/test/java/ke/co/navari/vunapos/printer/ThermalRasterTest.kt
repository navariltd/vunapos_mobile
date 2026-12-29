package ke.co.navari.vunapos.printer

import org.junit.Assert.assertEquals
import org.junit.Assert.assertArrayEquals
import org.junit.Test

class ThermalRasterTest {
  @Test fun preservesSolidBlackAndWhite() {
    assertEquals(0xFF000000.toInt(), ThermalRaster.monochrome(0xFF000000.toInt()))
    assertEquals(0xFFFFFFFF.toInt(), ThermalRaster.monochrome(0xFFFFFFFF.toInt()))
  }

  @Test fun retainsGrayTextEdgesButNotNearWhiteBackground() {
    assertEquals(0xFF000000.toInt(), ThermalRaster.monochrome(0xFFBFBFBF.toInt()))
    assertEquals(0xFFFFFFFF.toInt(), ThermalRaster.monochrome(0xFFC0C0C0.toInt()))
    assertEquals(0xFFFFFFFF.toInt(), ThermalRaster.monochrome(0xFFF5F5F5.toInt()))
  }

  @Test fun compositesTransparencyOnWhite() {
    assertEquals(0xFFFFFFFF.toInt(), ThermalRaster.monochrome(0x00000000))
    assertEquals(0xFFFFFFFF.toInt(), ThermalRaster.monochrome(0x20000000))
    assertEquals(0xFF000000.toInt(), ThermalRaster.monochrome(0x80000000.toInt()))
  }

  @Test fun keepsBinaryPatternsAndPositionsUnchanged() {
    val row = intArrayOf(-1, 0xFF000000.toInt(), -1, 0xFF000000.toInt())
    val expected = row.copyOf()
    ThermalRaster.convertRow(row)
    assertArrayEquals(expected, row)
  }
}

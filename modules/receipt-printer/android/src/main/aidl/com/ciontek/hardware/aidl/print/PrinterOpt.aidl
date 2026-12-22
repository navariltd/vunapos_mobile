package com.ciontek.hardware.aidl.print;
import android.graphics.Bitmap;
interface PrinterOpt {
  int PrnInit() = 0;
  int PrnBmp(in Bitmap bitmap) = 8;
  int PrnStart() = 14;
  int PrnCheckStatus() = 22;
}

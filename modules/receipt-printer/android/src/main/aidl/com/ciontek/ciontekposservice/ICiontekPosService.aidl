package com.ciontek.ciontekposservice;
import android.graphics.Bitmap;

// Printer-only subset. Explicit AIDL IDs are binder transaction codes minus 1.
// Verified against CiontekPosService 1.0.7 on CS20; no card or payment APIs.
interface ICiontekPosService {
  int Lib_PrnInit() = 15;
  int Lib_PrnBmp(in Bitmap bitmap) = 23;
  int Lib_PrnStart() = 29;
  int Lib_PrnCheckStatus() = 37;
}

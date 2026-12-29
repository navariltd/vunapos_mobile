# Native receipt printing

Receipt content and printer transport are separate. Checkout calls the shared receipt service only for submitted Sales/POS Invoices. Queued invoices are checked for authoritative submission for a bounded period; failed, cancelled, draft and Sales Order documents do not auto-print.

## Transports

- Ciontek POS service: runtime detection of the exported, system-installed service and its binder interface; verified on a CS20 using a labelled diagnostic receipt on 18 December 2026.
- Ciontek hardware service: adapter compiled, not physically verified.
- Unsupported hardware: manual Print receipt uses Android printing. Automatic printing reports unsupported hardware instead of opening an unexpected dialog.

No terminal serial number is hardcoded. Other vendors need adapters for their documented printer interface; Android does not provide a universal silent-print API.

The native module accepts a server-rendered PDF, rasterizes it at the adapter's printer width and sends bitmap strips. The backend must deploy `vunapos.api.print.render_thermal_receipt`; it reuses invoice read permissions and the configured print format. No authentication credentials are passed to the printer service.

## Thermal contrast

Before delivery, the raster is composited onto white and converted to opaque
black/white using luminance threshold 192. This keeps darker antialiased edges
without depending on vendor gray dithering. It does not resize, dilate, sharpen,
or change printer heat settings. Pale artwork is intentionally dropped; check
logos and QR readability on the physical printer before release.

The source PDF and its content still come from the server print format.
Receipt layout changes belong in that format, not a replacement APK template.
The local Ruiru test format uses a 48 mm page for the 384-dot adapter, a smaller
heading and stronger body text; the original MD format is unchanged.

Use `modules/receipt-printer/diagnostics/contrast.html` for a labelled,
non-transaction diagnostic. Render it to a 48 mm PDF and deliver through the
same native `printPdf` path. Compare regular/bold text and thin rules with the
printer's own diagnostic. On 28 December 2026, the user reported excellent
physical output after installing the updated VunaPOS debug APK on the CS20
against the local server exposed through mwendwa.coiledcoder.dev. This is
user-confirmed receipt readability, not independent QR scanning verification
or physical validation of the VMS Sales APK. Do not infer print quality from
a successful SDK response alone.

The server-side change is local configuration, not an automatically deployed
fixture: Ruiru Depot uses `MD Thermal Printer Sales Invoice - Ruiru POS Test`
on `meru-dairy.localhost`. It restores the original format's commented
stylesheet, uses a 48 mm by 205 mm page, 11 px bold body text, and a 12 px
company heading. To undo that profile assignment, restore its previous
`Test Thermal` print format. No other profile or the original MD format was
changed; deploy site-specific print formats separately from the APK.

## Safety

Only one print job can run at a time. A checkout callback is deduplicated in its active session/profile scope. Signing out, changing profile or unmounting cancels pending work before printer delivery. The implementation never retries after possible printer delivery, never falls back after a direct-print failure and never resubmits an invoice. The cashier can explicitly reprint from Sales after checking the paper.

A successful transport response means the printer accepted the job, not proof that every line physically printed. Do not automatically retry timeouts, paper errors or uncertain outcomes.

## Validation boundary

The CS20 adapter test printed readable paper without Android's print dialog. It did not create a sale. Full production invoice PDF rendering, long receipts, paper-out recovery and checkout-to-paper behavior still require device acceptance testing. The existing installed POS application was not replaced for that diagnostic.

Public Android version names now use semantic versions; internal version codes remain separate for update ordering.

# Native receipt printing

Receipt content and printer transport are separate. Checkout calls the shared receipt service only for submitted Sales/POS Invoices. Queued invoices are checked for authoritative submission for a bounded period; failed, cancelled, draft and Sales Order documents do not auto-print.

## Transports

- Ciontek POS service: runtime detection of the exported, system-installed service and its binder interface; verified on a CS20 using a labelled diagnostic receipt on 18 December 2026.
- Ciontek hardware service: adapter compiled, not physically verified.
- Unsupported hardware: manual Print receipt uses Android printing. Automatic printing reports unsupported hardware instead of opening an unexpected dialog.

No terminal serial number is hardcoded. Other vendors need adapters for their documented printer interface; Android does not provide a universal silent-print API.

The native module accepts a server-rendered PDF, rasterizes it at the adapter's printer width and sends bitmap strips. The backend must deploy `vunapos.api.print.render_thermal_receipt`; it reuses invoice read permissions and the configured print format. No authentication credentials are passed to the printer service.

## Safety

Only one print job can run at a time. A checkout callback is deduplicated in its active session/profile scope. Signing out, changing profile or unmounting cancels pending work before printer delivery. The implementation never retries after possible printer delivery, never falls back after a direct-print failure and never resubmits an invoice. The cashier can explicitly reprint from Sales after checking the paper.

A successful transport response means the printer accepted the job, not proof that every line physically printed. Do not automatically retry timeouts, paper errors or uncertain outcomes.

## Validation boundary

The CS20 adapter test printed readable paper without Android's print dialog. It did not create a sale. Full production invoice PDF rendering, long receipts, paper-out recovery and checkout-to-paper behavior still require device acceptance testing. The existing installed POS application was not replaced for that diagnostic.

Public Android version names now use semantic versions; internal version codes remain separate for update ordering.

# Native Transport return requests

Customer and depot return requests use the optional VunaPOS/Vuna Transport backend integration. Deploy the backend return-request API and run its normal migration/custom-field setup before enabling either POS Profile switch:

- `vunapos_allow_customer_return_requests`
- `vunapos_allow_depot_return_requests`

Both default off. The user also needs the relevant source document and Return Request permissions. Enabling a profile setting does not grant a role.

## Entry points

- Submitted, non-return Sales Invoice details: customer return requests.
- Eligible submitted Stock Entry or received-stock details: depot return requests.

The server checks source ownership/profile/company and eligibility before exposing these controls. POS Invoice requests are not supported by Transport and are not exposed. Existing immediate invoice returns remain separate.

## Shared behavior

Return request item selection now follows the stock catalogue/cart flow. Only
eligible source lines appear, with separate identity for repeated items/batches.
The shared product grid/list, floating cart, cart drawer and quantity stepper are
reused without selling prices or customer checkout controls. Quantities above
the available limit are refused; serial selections must match stock-unit quantity.
Scanning matches source item codes/serials, not a general inventory lookup.

Confirm items updates only the parent editor. Cancel discards unconfirmed item
changes. Edit items restores the last confirmed selection while retaining the
request's logistics and reasons. The editor displays a compact item summary,
with Save separate from submission and approval.

`src/features/returns/ReturnRequests.tsx` provides request listing, a full-screen editor, request details and permitted workflow actions. `model.ts` preserves selection identity, reasons, logistics fields and draft revision tokens. Item quantities, UOMs, batch/serial identities and remaining eligibility are checked by Transport when saving.

Save only saves a draft. Submission and approval use the existing backend lifecycle, with no automatic refund or stock posting by this editor. Ordinary permitted workflow transitions execute immediately; cancellation transitions require confirmation.

The editor uses shared document sections, native Link pickers, keyboard-aware scrolling, safe areas and semantic theme tokens. VMS Sales keeps its own branding. The optional Link search loader does not replace checkout's existing search API.

Actions are unavailable offline and during processing. Failed saves retain their request key for retrying while the form remains open. Failed workflow calls trigger a status reload without automatically repeating the transition. These are online requests, not an offline submission queue.

## Checks

The dedicated **Return Requests** navigation workspace shows all statuses
by default. Status filtering offers only Draft, Submitted and Cancelled using the
shared sheet. Clear removes the filter; Apply commits it. Server-side search and incremental loading
are retained. Opening a
request reuses the existing details/editor and preserves the history behind it.

New return request opens customer/depot context selection and eligible source
search before the shared catalogue/cart. One source is retained per request;
Confirm items updates only the unsaved editor. Save and permitted submission
remain separate. Return navigation follows its own POS Profile capabilities,
independently of Stock navigation. This increment passed 21 targeted tests,
TypeScript and lint; no new APK was installed.

Eligible submitted depot requests offer **Create stock entry** using Transport's
existing Desk draft creator. Linked Stock Entries show status and open the
existing stock details screen where profile/warehouse permissions allow it.
Creation does not submit stock. A single accessible draft opens the existing
Stock Entry editor; multiple drafts require explicit selection. Mapped saves retain
existing row identities, source links, routing, UOMs, tracking and valuation.
Untracked quantities and remarks can be edited; tracked quantities remain locked.
Customer Sales Returns are not substituted with Stock Entries.

The history/action increment passed 43 targeted native tests, TypeScript and
targeted ESLint in each native repository. No APK installation or live stock
submission was performed for this increment.

92 targeted stock-flow regression tests pass across TransportReturnModel,
TransportReturnRequests, TransportReturnSelector, PosInvoiceDetailsScreen,
TransferScreen, StockLauncher, PosCartDrawer and stockWorkspace. Earlier scoped
link-loading and checkout-field checks also passed. TypeScript and targeted
ESLint checks pass.

Production Android JavaScript/Hermes export passes with one Metro worker. This is a bundle check, not a Gradle APK build or device installation.

Physical-device and light/dark visual review, real restricted-user approval tests and downstream return logistics remain to be verified. No device was connected during these implementation checks. No existing app installation was replaced.

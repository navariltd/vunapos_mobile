import {profileAccess} from "@/features/shell/navigation";
import { Redirect, router, Stack, useLocalSearchParams } from "expo-router";
import { PosCustomersScreen } from "@/features/pos/screens/PosCustomersScreen";
import { PosCustomerDetailsScreen } from "@/features/pos/screens/PosCustomerDetailsScreen";
import { PosInvoicesScreen } from "@/features/pos/screens/PosInvoicesScreen";
import { PosInvoiceDetailsScreen } from "@/features/pos/screens/PosInvoiceDetailsScreen";
import { PosPaymentsScreen } from "@/features/pos/screens/PosPaymentsScreen";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { moreDestinations } from "@/features/restaurant/navigation";
import { useToast } from "@/components/feedback/ToastProvider";
import type { PosSaleCustomer } from "@/features/pos/types";
import { newOrderDraft } from "@/features/restaurant/logic/orderDraft";
import { newId } from "@/features/restaurant/logic/ids";
import { customerSaleBlocker } from "@/features/restaurant/logic/customerSale";

/** Reuse the retail records screens without mounting a second selling workspace or cart. */
export default function RestaurantRecords() {
  const r = useRestaurant();
  const toast = useToast();
  const allowed = moreDestinations(r);
  const access=profileAccess(r.profile,"Restaurant",r.canTakePayment);
  const { page, name, doctype, receiveCustomer, receiveCustomerName, receiveInvoice } = useLocalSearchParams<{
    page: string; name?: string; doctype?: string; receiveCustomer?: string; receiveCustomerName?: string; receiveInvoice?: string;
  }>();
  const receive = access.receive ? (selected: PosSaleCustomer, invoice?: string) => router.push({
    pathname: "/(restaurant)/more/[page]", params: { page: "payments", receiveCustomer: selected.customer,
      receiveCustomerName: selected.customerName, ...(invoice ? { receiveInvoice: invoice } : {}) },
  }) : undefined;
  const startSale = !r.kitchenOnly ? (selected: PosSaleCustomer) => {
    if (!r.shiftReady || !r.cartStore) { toast.error("Open your shift before starting a sale."); return; }
    const current = r.cartStore.getState().draft;
    const blocker = customerSaleBlocker(current);
    if (blocker) { toast.error(blocker); return; }
    const service = r.settings.service_types.find(row => row.is_default) ?? r.settings.service_types[0];
    if (!service) { toast.error("No service type is available for this POS Profile."); return; }
    r.cartStore.setDraft({ ...newOrderDraft({ pos_profile: r.posProfile, service_type: service.name,
      customer: selected.customer, customer_name: selected.customerName, idempotency_key: newId() }),
      can_scan_receipt_pin: Boolean(selected.isWalkin && !selected.taxId?.trim()) });
    router.navigate({ pathname: "/(restaurant)/sell", params: { session: "", view: "" } });
  } : undefined;
  const invoice = (row: { name: string; doctype?: string }) => router.push({
    pathname: "/(restaurant)/more/[page]", params: { page: "invoice", name: row.name, ...(row.doctype && { doctype: row.doctype }) },
  });
  const customer = (id: string) => router.push({
    pathname: "/(restaurant)/more/[page]", params: { page: "customer", name: id },
  });
  const back = () => router.canGoBack() ? router.back() : router.replace("/(restaurant)/more");
  if (page === "sales" && allowed.sales) return <>
    <Stack.Screen options={{ title: "Sales" }} />
    <PosInvoicesScreen posProfile={r.posProfile} onOpenInvoice={invoice} />
  </>;
  if (page === "customers" && allowed.customers) return <>
    <Stack.Screen options={{ title: "Customers" }} />
    <PosCustomersScreen allowCustomerCreation={Boolean(r.profile?.allow_customer_creation)} customerManagementEnabled posProfile={r.posProfile} currencyPrecision={r.currencyPrecision} onOpenCustomer={customer} />
  </>;
  if (page === "payments" && allowed.payments) return <>
    <Stack.Screen options={{ title: "Payments" }} />
    <PosPaymentsScreen allowInvoiceDetails={allowed.sales} allowReceive={access.receive} allowHistory={access.history}
      allowReconciliation={access.reconcile} posProfile={r.posProfile}
      initialReceiveCustomer={access.receive && receiveCustomer ? { customer: receiveCustomer, customerName: receiveCustomerName || receiveCustomer } : undefined}
      initialReceiveInvoice={access.receive ? receiveInvoice : undefined}
      paymentModes={r.paymentModes} currency={r.currency} currencyPrecision={r.currencyPrecision} />
  </>;
  if (page === "customer" && allowed.customers && name) return <>
    <Stack.Screen options={{ headerShown: false }} />
    <PosCustomerDetailsScreen customer={name} onBack={back} onOpenInvoice={allowed.sales ? invoice : undefined}
      onStartSale={startSale} onReceivePayment={receive} />
  </>;
  if (page === "invoice" && allowed.sales && name) return <>
    <Stack.Screen options={{ headerShown: false }} />
    <PosInvoiceDetailsScreen invoiceName={name} invoiceDoctype={doctype} onBack={back}
      onStartSale={startSale} onReceivePayment={receive}
      onOpenReturn={row => invoice({ name: row.name, doctype })} onOpenCustomer={allowed.customers ? customer : undefined} />
  </>;
  return <Redirect href="/(restaurant)/more" />;
}

import {profileAccess} from "@/features/shell/navigation";
import { Redirect, router, Stack, useLocalSearchParams } from "expo-router";
import { PosCustomersScreen } from "@/features/pos/screens/PosCustomersScreen";
import { PosCustomerDetailsScreen } from "@/features/pos/screens/PosCustomerDetailsScreen";
import { PosInvoicesScreen } from "@/features/pos/screens/PosInvoicesScreen";
import { PosInvoiceDetailsScreen } from "@/features/pos/screens/PosInvoiceDetailsScreen";
import { PosPaymentsScreen } from "@/features/pos/screens/PosPaymentsScreen";
import { useRestaurant } from "@/features/restaurant/context/RestaurantContext";
import { moreDestinations } from "@/features/restaurant/navigation";

/** Reuse the retail records screens without mounting a second selling workspace or cart. */
export default function RestaurantRecords() {
  const r = useRestaurant();
  const allowed = moreDestinations(r);
  const access=profileAccess(r.profile,"Restaurant",r.canTakePayment);
  const { page, name, doctype } = useLocalSearchParams<{ page: string; name?: string; doctype?: string }>();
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
      paymentModes={r.paymentModes} currency={r.currency} currencyPrecision={r.currencyPrecision} />
  </>;
  if (page === "customer" && allowed.customers && name) return <>
    <Stack.Screen options={{ headerShown: false }} />
    <PosCustomerDetailsScreen customer={name} onBack={back} onOpenInvoice={invoice} />
  </>;
  if (page === "invoice" && allowed.sales && name) return <>
    <Stack.Screen options={{ headerShown: false }} />
    <PosInvoiceDetailsScreen invoiceName={name} invoiceDoctype={doctype} onBack={back}
      onOpenReturn={row => invoice({ name: row.name, doctype })} onOpenCustomer={allowed.customers ? customer : undefined} />
  </>;
  return <Redirect href="/(restaurant)/more" />;
}

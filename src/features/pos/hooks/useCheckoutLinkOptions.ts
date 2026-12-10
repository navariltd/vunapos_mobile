import { useEffect, useState } from "react";

import { useAppSession } from "@/features/auth/AppSessionProvider";
import { PosCheckoutFieldDefinition } from "@/features/pos/types";
import { FrappeClientError, getVunaMethod, postFrappeJsonMethod } from "@/services/frappeClient";
export type SearchField = PosCheckoutFieldDefinition | (Omit<PosCheckoutFieldDefinition, "doctype"> & {doctype: "Address"});

export type PosCheckoutLinkOption = { label: string; value: string };

/** Searches only Link values approved by the VunaPOS checkout-field endpoint. */
export function useCheckoutLinkOptions(
  field: SearchField | undefined,
  query: string,
  filters = "{}",
) {
  const { companyUrl, invalidateSession, sessionId } = useAppSession();
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    error: string | null;
    key: string | null;
    options: PosCheckoutLinkOption[];
  }>({ error: null, key: null, options: [] });
  const isLink = field?.fieldtype === "Link";
  const doctype = field?.doctype;
  const fieldname = field?.fieldname;
  const target = field?.options;
  const requestKey =
    isLink && companyUrl && sessionId && doctype && fieldname
      ? JSON.stringify([companyUrl, sessionId, doctype, fieldname, target, filters, debouncedQuery, attempt])
      : null;

  useEffect(() => {
    if (!isLink) return;
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [isLink, query]);

  useEffect(() => {
    if (!doctype || !fieldname || !companyUrl || !sessionId || !requestKey)
      return;
    const controller = new AbortController();
    const request = doctype === "Address"
      ? postFrappeJsonMethod<{value: string; label?: string}[]>(companyUrl, sessionId, "frappe.desk.search.search_link", {
          doctype: target, txt: debouncedQuery, filters: JSON.parse(filters), reference_doctype: "Address", link_fieldname: fieldname,
        }, controller.signal).then(rows => rows.map(row => ({value: row.value, label: row.label || row.value})))
      : getVunaMethod<PosCheckoutLinkOption[]>(
      companyUrl,
      sessionId,
      "vunapos.api.profile.search_checkout_link_options",
      {
        doctype,
        fieldname,
        query: debouncedQuery,
      },
      controller.signal,
    );
    void request.then((options) => { if (!controller.signal.aborted) setState({ error: null, key: requestKey, options }); })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return;
        if (
          requestError instanceof FrappeClientError &&
          requestError.code === "session"
        ) {
          void invalidateSession();
          return;
        }
        setState({
          error:
            requestError instanceof Error
              ? requestError.message
              : "Could not find matching records.",
          key: requestKey,
          options: [],
        });
      });
    return () => controller.abort();
  }, [
    companyUrl,
    debouncedQuery,
    doctype,
    fieldname,
    filters,
    target,
    invalidateSession,
    requestKey,
    sessionId,
  ]);

  return {
    retry: () => setAttempt(n => n + 1),
    error: state.key === requestKey ? state.error : null,
    isLoading: Boolean(requestKey && (query.trim() !== debouncedQuery || state.key !== requestKey)),
    options: query.trim() === debouncedQuery && state.key === requestKey ? state.options : [],
  };
}

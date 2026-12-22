import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';

import { useAppSession } from '@/features/auth/AppSessionProvider';
import { FrappeClientError } from '@/services/frappeClient';
import { renderReceipt, printSaleReceipt } from '@/features/pos/saleReceipt';

type ReceiptRequest = {
  invoiceDoctype: string;
  invoiceName: string;
  printFormat?: string | null;
};

type UseInvoiceReceiptResult = {
  activeAction: 'print' | 'share' | null;
  error: string | null;
  isWorking: boolean;
  printReceipt: (request: ReceiptRequest) => Promise<void>;
  shareReceipt: (request: ReceiptRequest) => Promise<void>;
};

function messageFor(error: unknown) {
  return error instanceof Error ? error.message : 'Could not prepare this receipt.';
}

/** Requests the server's receipt HTML, then hands it to the platform print or share UI. */
export function useInvoiceReceipt(): UseInvoiceReceiptResult {
  const { companyUrl, invalidateSession, sessionId } = useAppSession();
  const [error, setError] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<'print' | 'share' | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  async function perform(request: ReceiptRequest, action: 'print' | 'share') {
    if (isWorking) return;
    setError(null);
    setActiveAction(action);
    setIsWorking(true);

    try {
      if (!companyUrl || !sessionId) throw new Error('Your session has expired. Sign in again to continue.');
      if (action === 'print') {
        await printSaleReceipt(companyUrl, sessionId, request);
        return;
      }

      const html = await renderReceipt(companyUrl, sessionId, request);

      if (!await Sharing.isAvailableAsync()) {
        throw new Error('Sharing is not available on this device.');
      }
      const file = await Print.printToFileAsync({ html });
      await Sharing.shareAsync(file.uri, { UTI: 'com.adobe.pdf', mimeType: 'application/pdf' });
    } catch (requestError) {
      if (requestError instanceof FrappeClientError && requestError.code === 'session') {
        await invalidateSession();
        return;
      }
      setError(messageFor(requestError));
    } finally {
      setActiveAction(null);
      setIsWorking(false);
    }
  }

  return {
    activeAction,
    error,
    isWorking,
    printReceipt: (request) => perform(request, 'print'),
    shareReceipt: (request) => perform(request, 'share'),
  };
}

import { serverMessage } from "../i18n/serverMessages";
import { tr } from "../i18n/translate";
import { serverUrl } from "../utils/constants";

/**
 * Asks the server for the current token of a recorded sale. This is the
 * authorization of every extra copy: the server checks the session, the
 * reprint permission, voided / corrected sales and pending edits, and records
 * the request in the audit log (receipt.token_read).
 */
export async function requestReceiptToken(saleId: string, authToken: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${serverUrl}/sales/${encodeURIComponent(saleId)}/receipt-token`, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
  } catch {
    throw new Error(tr("printing.error.reprintOffline", "Une copie supplémentaire doit être autorisée par le serveur. Vérifiez la connexion puis réessayez."));
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.receiptToken) {
    throw new Error(serverMessage(data.message, tr("salesHistory.qrUnavailable", "QR du reçu indisponible")));
  }
  return data.receiptToken;
}

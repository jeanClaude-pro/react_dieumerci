import type { TFunction } from "i18next";
import { formatDateTime } from "../i18n/format";
import type { Transfer } from "../stockTransfers/api";
import { formatQuantity } from "../utils/inventoryFormat";
import { escapeHtml } from "./html";
import type { PrintDocument } from "./printDocument";
import { line, pair, shopHeader, thermalPage, type ShopIdentity } from "./receiptParts";
import { qrImageHtml, type QrImage } from "./receiptQr";

/**
 * Slip of a confirmed transfer. It travels with the goods and is scanned once
 * in "Contrôle sortie". It names the quantities that leave, never the stock.
 */
export function buildTransferDocument(t: TFunction, shop: ShopIdentity, transfer: Transfer, qr: QrImage): PrintDocument {
  const copy = transfer.exit?.prints ?? 1;
  const html = `${shopHeader(shop, t("receipt.tel"))}
      <div class="receipt-info shop-details">
        ${line(t("receipt.date"), formatDateTime(transfer.reviewedAt))}
        ${line(t("transfers.slip.number"), transfer.number)}
      </div>
      <div class="title-bar is-strong">${escapeHtml(t("transfers.slip.heading"))}</div>
      ${pair("total-row", t("transfers.slip.to"), transfer.shopName.toUpperCase())}
      <div class="title-bar">${escapeHtml(t("transfers.slip.items"))}</div>
      ${transfer.items.map((item) => pair("detail-row", item.name, `${formatQuantity(item.quantity)} ${item.unit}`)).join("")}
      <div class="box is-centered">
        ${line(t("transfers.slip.requestedBy"), transfer.requestedByName)}
        ${line(t("transfers.slip.approvedBy"), transfer.reviewedByName)}
      </div>
      <div class="receipt-qr">
        ${qrImageHtml(qr, t("transfers.slip.qrAlt"))}
        <div class="qr-promo">
          <div>${escapeHtml(t("transfers.slip.scan"))}</div>
          <div>${escapeHtml(t("transfers.slip.once"))}</div>
        </div>
      </div>
      ${copy > 1 ? `<div class="box is-centered">${escapeHtml(t("transfers.slip.copy", { number: copy }))}</div>` : ""}`;
  return { title: t("transfers.slip.title"), format: "thermal", sections: [{ id: "slip", html: thermalPage(html, { large: true }), requiresQr: true }] };
}

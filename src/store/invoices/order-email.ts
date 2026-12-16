import type { InvoiceDocument } from './invoice-document';

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export interface OrderEmailContent {
  subject: string;
  html: string;
  text: string;
}

/**
 * Order confirmation in the invoice's language: the summary in the body
 * (HTML plus a plain-text alternative); the PDF is attached by the caller.
 * Built from the same InvoiceDocument as the PDF, so both always agree.
 */
export function buildOrderConfirmationEmail(
  invoice: InvoiceDocument,
  input: { orderNumber: string; customerName: string },
): OrderEmailContent {
  const { copy } = invoice;
  const e = copy.email;
  const firstName = input.customerName.trim().split(/\s+/)[0] || '';
  const greeting = e.greeting(firstName).replace(/\s+,$/, ',');
  const supportEmail = invoice.seller.email;
  const storeName = invoice.seller.name;

  // If the order was cancelled/refunded before this email went out (e.g. it
  // was delayed by retries), say so up front, not only inside the PDF.
  const mark = invoice.statusMark;

  const text = [
    greeting,
    '',
    ...(mark ? [`${mark.mark}: ${mark.notice}`, ''] : []),
    e.intro(input.orderNumber),
    e.attachment,
    '',
    `${e.summary}`,
    '-'.repeat(e.summary.length),
    ...invoice.lines.map(
      (line) =>
        `${line.quantity} × ${line.name} (${line.sku}) — ${line.lineTotal}`,
    ),
    '',
    ...invoice.totals.map((row) => `${row.label}: ${row.value}`),
    '',
    ...invoice.payment.map((row) => `${row.label}: ${row.value}`),
    '',
    `${invoice.shipTo.heading}:`,
    ...invoice.shipTo.lines,
    '',
    ...(supportEmail ? [e.contact(supportEmail), ''] : []),
    e.signOff(storeName),
  ].join('\n');

  const cell = 'padding:6px 8px;border-bottom:1px solid #eee;';
  const right = `${cell}text-align:right;white-space:nowrap;`;
  const html = `<!DOCTYPE html>
<html lang="${invoice.locale}">
<head><meta charset="utf-8"><title>${escapeHtml(e.subject(input.orderNumber))}</title></head>
<body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#1d2939;">
<div style="max-width:600px;margin:0 auto;background:#fff;border-radius:8px;padding:24px;">
<h2 style="margin:0 0 16px;font-size:20px;">${escapeHtml(storeName)}</h2>
<p>${escapeHtml(greeting)}</p>
${mark ? `<p style="padding:12px;border:1px solid #B42318;background:#FEF3F2;color:#B42318;border-radius:6px;"><strong>${escapeHtml(mark.mark)}</strong><br>${escapeHtml(mark.notice)}</p>` : ''}
<p>${escapeHtml(e.intro(input.orderNumber))}<br>${escapeHtml(e.attachment)}</p>
<h3 style="font-size:16px;margin:24px 0 8px;">${escapeHtml(e.summary)}</h3>
<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;">
<thead><tr>
<th style="${cell}text-align:left;">${escapeHtml(invoice.columns.item)}</th>
<th style="${right}">${escapeHtml(invoice.columns.quantity)}</th>
<th style="${right}">${escapeHtml(invoice.columns.unitPrice)}</th>
<th style="${right}">${escapeHtml(invoice.columns.lineTotal)}</th>
</tr></thead>
<tbody>
${invoice.lines
  .map(
    (line) => `<tr>
<td style="${cell}">${escapeHtml(line.name)}<br><span style="color:#667085;font-size:12px;">${escapeHtml(line.sku)}</span></td>
<td style="${right}">${escapeHtml(line.quantity)}</td>
<td style="${right}">${escapeHtml(line.unitPrice)}</td>
<td style="${right}">${escapeHtml(line.lineTotal)}</td>
</tr>`,
  )
  .join('\n')}
</tbody>
</table>
<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;margin-top:8px;">
${invoice.totals
  .map(
    (row) => `<tr>
<td style="padding:4px 8px;text-align:right;${row.strong ? 'font-weight:bold;font-size:16px;' : ''}">${escapeHtml(row.label)}</td>
<td style="padding:4px 8px;text-align:right;white-space:nowrap;width:120px;${row.strong ? 'font-weight:bold;font-size:16px;' : ''}">${escapeHtml(row.value)}</td>
</tr>`,
  )
  .join('\n')}
</table>
<p style="font-size:14px;margin-top:20px;">${invoice.payment
    .map(
      (row) =>
        `${escapeHtml(row.label)}: <strong>${escapeHtml(row.value)}</strong>`,
    )
    .join('<br>')}</p>
<p style="font-size:14px;"><strong>${escapeHtml(invoice.shipTo.heading)}</strong><br>${invoice.shipTo.lines
    .map(escapeHtml)
    .join('<br>')}</p>
${supportEmail ? `<p style="font-size:13px;color:#667085;">${escapeHtml(e.contact(supportEmail))}</p>` : ''}
<p style="font-size:14px;">${escapeHtml(e.signOff(storeName))}</p>
</div>
</body>
</html>`;

  return { subject: e.subject(input.orderNumber), html, text };
}

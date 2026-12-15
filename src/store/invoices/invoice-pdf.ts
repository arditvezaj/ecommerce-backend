import PDFDocument from 'pdfkit';
import type { InvoiceDocument } from './invoice-document';

// DejaVu covers Latin Extended (ë, ç, č, ć, đ, š, ž) and Cyrillic; the PDF
// standard fonts do not, so Serbian and Albanian text needs an embedded font.
const FONT_REGULAR = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
const FONT_BOLD = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');

const PAGE_MARGIN = 50;
const MUTED = '#555555';
const RULE = '#DDDDDD';
const ALERT = '#B42318';

type Doc = PDFKit.PDFDocument;

/**
 * Renders an invoice to PDF. Output is deterministic for the same input
 * (metadata dates are the issue date), so a regenerated invoice is the same
 * file. `logo` is PNG or JPEG bytes; it is skipped when missing or invalid.
 */
export function renderInvoicePdf(
  invoice: InvoiceDocument,
  logo?: Buffer | null,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: PAGE_MARGIN,
      bufferPages: true,
      info: {
        Title: `${invoice.title} ${invoice.number}`,
        Author: invoice.seller.name,
        Subject: invoice.title,
        CreationDate: invoice.issuedAt,
        ModDate: invoice.issuedAt,
      },
      lang: invoice.locale,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    try {
      doc.registerFont('regular', FONT_REGULAR);
      doc.registerFont('bold', FONT_BOLD);
      draw(doc, invoice, logo ?? null);
      doc.end();
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

function draw(doc: Doc, invoice: InvoiceDocument, logo: Buffer | null) {
  const left = PAGE_MARGIN;
  const right = doc.page.width - PAGE_MARGIN;
  const width = right - left;
  const bottom = doc.page.height - PAGE_MARGIN - 20; // room for the footer

  // Header: logo + seller on the left, title + invoice meta on the right.
  let y = PAGE_MARGIN;
  if (logo) {
    try {
      doc.image(logo, left, y, { fit: [140, 60] });
      y += 70;
    } catch {
      // Not a PNG/JPEG we can embed: the invoice is still valid without it.
    }
  }
  doc.font('bold').fontSize(13).fillColor('black');
  doc.text(invoice.seller.name, left, y, { width: width / 2 });
  doc.font('regular').fontSize(9).fillColor(MUTED);
  for (const line of invoice.seller.lines) doc.text(line, { width: width / 2 });
  const sellerBottom = doc.y;

  doc.font('bold').fontSize(22).fillColor('black');
  doc.text(invoice.title.toUpperCase(), left + width / 2, PAGE_MARGIN, {
    width: width / 2,
    align: 'right',
  });
  doc.moveDown(0.4);
  for (const row of invoice.meta) {
    const rowY = doc.y;
    doc.font('regular').fontSize(9).fillColor(MUTED);
    doc.text(row.label, left + width / 2, rowY, { width: 110, align: 'left' });
    doc.font('bold').fillColor('black');
    doc.text(row.value, left + width / 2 + 110, rowY, {
      width: width / 2 - 110,
      align: 'right',
    });
  }
  y = Math.max(sellerBottom, doc.y) + 18;

  // Cancelled / refunded orders stay downloadable but are clearly marked.
  if (invoice.statusMark) {
    doc.save();
    doc.rect(left, y, width, 38).fillAndStroke('#FEF3F2', ALERT);
    doc.restore();
    doc.font('bold').fontSize(13).fillColor(ALERT);
    doc.text(invoice.statusMark.mark, left + 12, y + 6, { width: width - 24 });
    doc.font('regular').fontSize(9);
    doc.text(invoice.statusMark.notice, left + 12, y + 23, {
      width: width - 24,
    });
    y += 52;
  }

  // Bill to / ship to.
  const blockWidth = width / 2 - 10;
  const blockTop = y;
  const block = (x: number, heading: string, lines: string[]) => {
    doc.font('bold').fontSize(9).fillColor(MUTED);
    doc.text(heading.toUpperCase(), x, blockTop, { width: blockWidth });
    doc.font('regular').fontSize(10).fillColor('black');
    for (const line of lines) doc.text(line, x, doc.y, { width: blockWidth });
    return doc.y;
  };
  y =
    Math.max(
      block(left, invoice.billTo.heading, invoice.billTo.lines),
      block(
        left + width / 2 + 10,
        invoice.shipTo.heading,
        invoice.shipTo.lines,
      ),
    ) + 18;

  // Line items.
  const cols = [
    { key: 'name', x: left, w: 200, align: 'left' as const },
    { key: 'sku', x: left + 205, w: 85, align: 'left' as const },
    { key: 'quantity', x: left + 295, w: 40, align: 'right' as const },
    { key: 'unitPrice', x: left + 340, w: 75, align: 'right' as const },
    {
      key: 'lineTotal',
      x: left + 420,
      w: width - 420,
      align: 'right' as const,
    },
  ];
  const header = () => {
    const labels = [
      invoice.columns.item,
      invoice.columns.sku,
      invoice.columns.quantity,
      invoice.columns.unitPrice,
      invoice.columns.lineTotal,
    ];
    doc.font('bold').fontSize(9);
    // Labels may wrap ("Jedinična cena"): size the band to the tallest one.
    const height =
      Math.max(
        ...cols.map((col, i) =>
          doc.heightOfString(labels[i], { width: col.w - 8 }),
        ),
      ) + 12;
    doc.save();
    doc.rect(left, y, width, height).fill('#F2F4F7');
    doc.restore();
    doc.fillColor('black');
    cols.forEach((col, i) =>
      doc.text(labels[i], col.x + 4, y + 6, {
        width: col.w - 8,
        align: col.align,
      }),
    );
    y += height + 4;
  };
  header();

  doc.font('regular').fontSize(9);
  for (const line of invoice.lines) {
    const values = [
      line.name,
      line.sku,
      line.quantity,
      line.unitPrice,
      line.lineTotal,
    ];
    const height =
      Math.max(
        ...cols.map((col, i) =>
          doc.heightOfString(values[i], { width: col.w - 8 }),
        ),
      ) + 8;
    if (y + height > bottom) {
      doc.addPage();
      y = PAGE_MARGIN;
      header();
      doc.font('regular').fontSize(9);
    }
    doc.fillColor('black');
    cols.forEach((col, i) =>
      doc.text(values[i], col.x + 4, y + 4, {
        width: col.w - 8,
        align: col.align,
      }),
    );
    y += height;
    doc
      .moveTo(left, y)
      .lineTo(right, y)
      .lineWidth(0.5)
      .strokeColor(RULE)
      .stroke();
  }

  // Totals (right) and payment details (left), kept together on one page.
  const totalsHeight = invoice.totals.length * 18 + 20;
  const paymentHeight =
    invoice.payment.length * 14 + (invoice.note ? 60 : 0) + 20;
  if (y + Math.max(totalsHeight, paymentHeight) + 12 > bottom) {
    doc.addPage();
    y = PAGE_MARGIN;
  }
  y += 12;
  const totalsLeft = left + width - 230;
  let ty = y;
  for (const row of invoice.totals) {
    if (row.strong) {
      doc
        .moveTo(totalsLeft, ty)
        .lineTo(right, ty)
        .lineWidth(1)
        .strokeColor('black')
        .stroke();
      ty += 5;
    }
    doc.font(row.strong ? 'bold' : 'regular').fontSize(row.strong ? 11 : 9);
    doc.fillColor('black');
    doc.text(row.label, totalsLeft, ty, { width: 120 });
    doc.text(row.value, totalsLeft + 120, ty, { width: 110, align: 'right' });
    ty += row.strong ? 20 : 16;
  }

  let py = y;
  for (const row of invoice.payment) {
    doc.font('regular').fontSize(9).fillColor(MUTED);
    doc.text(`${row.label}:`, left, py, { width: 100 });
    doc.font('bold').fillColor('black');
    doc.text(row.value, left + 100, py, { width: 140 });
    py = doc.y + 2;
  }
  if (invoice.note) {
    py += 8;
    doc.font('bold').fontSize(9).fillColor(MUTED);
    doc.text(invoice.note.label, left, py, { width: 240 });
    doc.font('regular').fillColor('black');
    doc.text(invoice.note.text, { width: 240 });
  }

  // Page footer on every page.
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // Writing inside the bottom margin would otherwise start a new page.
    doc.page.margins.bottom = 0;
    doc.font('regular').fontSize(8).fillColor(MUTED);
    doc.text(
      `${invoice.title} ${invoice.number} · ${invoice.copy.page(i + 1, range.count)}`,
      left,
      doc.page.height - PAGE_MARGIN,
      { width, align: 'center', lineBreak: false },
    );
  }
}

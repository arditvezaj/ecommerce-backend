import { inflateSync } from 'zlib';
import { buildInvoiceDocument, type InvoiceOrder } from './invoice-document';
import { renderInvoicePdf } from './invoice-pdf';
import { parseLocale, resolveLocale } from '../../common/i18n/locale';
import { buildOrderConfirmationEmail } from './order-email';

/** Stored order as Prisma returns it (Decimal-like strings). */
const order = (overrides: Partial<InvoiceOrder> = {}): InvoiceOrder => ({
  number: 'ORD-20261215-ABC123',
  createdAt: new Date('2026-12-15T09:30:00Z'),
  status: 'PENDING',
  paymentStatus: 'PENDING',
  subtotal: '200.00',
  discountTotal: '20.00',
  taxTotal: '36.00',
  shippingTotal: '0.00',
  grandTotal: '216.00',
  couponCode: 'FREESHIP10',
  customerNote: null,
  shippingAddress: {
    name: 'Đorđe Petrović',
    line1: 'Čika Ljubina 15',
    city: 'Beograd',
    postalCode: '11000',
    country: 'RS',
    phone: '+381 64 123 4567',
  },
  items: [
    {
      name: 'Hoodie (XL)',
      sku: 'HD-XL',
      quantity: 2,
      unitPrice: '50.00',
      totalPrice: '100.00',
    },
    {
      name: 'Rain jacket',
      sku: 'RJ-1',
      quantity: 1,
      unitPrice: '100.00',
      totalPrice: '100.00',
    },
  ],
  ...overrides,
});

const invoice = (locale = 'en', currency = 'EUR') => ({
  number: 'INV-000042',
  issuedAt: new Date('2026-12-15T09:30:05Z'),
  locale,
  currency,
  seller: {
    name: 'AG Market',
    address: 'Rruga Agim Ramadani 12\n10000 Prishtinë',
    taxNumber: '811234567',
    email: 'support@ag-market.com',
    timezone: 'Europe/Belgrade',
  },
  buyer: { name: 'Đorđe Petrović', email: 'djordje@ag-market.com' },
});

/** Intl separates amount and symbol with (narrow) no-break spaces. */
const plain = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value).replace(/[\u00a0\u202f]/g, ' '), (key, v) =>
    key === 'issuedAt' ? new Date(v) : v,
  );

const build = (locale = 'en', overrides: Partial<InvoiceOrder> = {}) => {
  const doc = buildInvoiceDocument({
    invoice: invoice(locale),
    order: order(overrides),
    paymentMethodName: 'Cash on delivery',
    shippingMethodName: 'Standard',
  });
  // Keep the translation functions (lost by the JSON round trip).
  return { ...plain(doc), copy: doc.copy };
};

const totals = (doc: ReturnType<typeof build>) =>
  Object.fromEntries(doc.totals.map((row) => [row.key, row]));

/** Concatenated, inflated content streams: enough to find drawn glyph runs. */
const pageStreams = (pdf: Buffer) => {
  const out: string[] = [];
  const re = /stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(pdf.toString('latin1')))) {
    const start = match.index + match[0].length;
    const end = pdf.indexOf('endstream', start);
    try {
      out.push(inflateSync(pdf.subarray(start, end)).toString('latin1'));
    } catch {
      // not a deflated stream (e.g. font program): ignore
    }
  }
  return out.join('\n');
};

describe('invoice document', () => {
  describe('totals', () => {
    it('uses the stored amounts exactly, with discount (coupon), tax and free shipping', () => {
      const t = totals(build('en'));
      expect(t.subtotal.amount).toBe(200);
      expect(t.discount.amount).toBe(-20);
      expect(t.discount.label).toBe('Discount (FREESHIP10)');
      expect(t.shipping.amount).toBe(0);
      expect(t.shipping.value).toBe('Free');
      expect(t.tax.amount).toBe(36);
      expect(t.total.amount).toBe(216);
      expect(t.total.value).toBe('€216.00');
      expect(t.total.strong).toBe(true);
      expect(build('en').totals.map((r) => r.key)).toEqual([
        'subtotal',
        'discount',
        'shipping',
        'tax',
        'total',
      ]);
    });

    it('never recomputes: a stored total that differs from the sum is printed as stored', () => {
      // e.g. rounding done at checkout; the invoice must match the charge.
      const t = totals(build('en', { grandTotal: '216.01' }));
      expect(t.total.amount).toBe(216.01);
    });

    it('omits the discount row without a discount and prices paid shipping', () => {
      const doc = build('en', {
        discountTotal: '0',
        couponCode: null,
        shippingTotal: '4.99',
        grandTotal: '240.99',
      });
      const t = totals(doc);
      expect(t.discount).toBeUndefined();
      expect(t.shipping.value).toBe('€4.99');
      expect(t.total.value).toBe('€240.99');
    });

    it('labels a discount without a coupon code plainly', () => {
      expect(totals(build('en', { couponCode: null })).discount.label).toBe(
        'Discount',
      );
    });

    it('formats line items from the stored prices', () => {
      expect(build('en').lines).toEqual([
        {
          name: 'Hoodie (XL)',
          sku: 'HD-XL',
          quantity: '2',
          unitPrice: '€50.00',
          lineTotal: '€100.00',
        },
        {
          name: 'Rain jacket',
          sku: 'RJ-1',
          quantity: '1',
          unitPrice: '€100.00',
          lineTotal: '€100.00',
        },
      ]);
    });
  });

  describe('languages', () => {
    it('English', () => {
      const doc = build('en');
      expect(doc.title).toBe('Invoice');
      expect(doc.meta).toEqual([
        { label: 'Invoice number', value: 'INV-000042' },
        { label: 'Invoice date', value: 'December 15, 2026' },
        { label: 'Order number', value: 'ORD-20261215-ABC123' },
        { label: 'Order date', value: 'December 15, 2026' },
      ]);
      expect(doc.seller.lines).toContain('Tax no.: 811234567');
      expect(doc.payment).toContainEqual({
        label: 'Payment status',
        value: 'Pending',
      });
    });

    it('Albanian', () => {
      const doc = build('sq');
      const t = totals(doc);
      expect(doc.title).toBe('Faturë');
      expect(doc.meta[1]).toEqual({
        label: 'Data e faturës',
        value: '15 dhjetor 2026',
      });
      expect(t.subtotal).toMatchObject({
        label: 'Nëntotali',
        value: '200,00 €',
      });
      expect(t.discount.label).toBe('Zbritja (FREESHIP10)');
      expect(t.shipping.value).toBe('Falas');
      expect(t.tax.label).toBe('TVSH');
      expect(t.total).toMatchObject({ label: 'Totali', value: '216,00 €' });
      expect(doc.seller.lines).toContain('Nr. fiskal: 811234567');
    });

    it('German', () => {
      const doc = build('de', {
        subtotal: '1250',
        grandTotal: '1350',
        discountTotal: '0',
      });
      const t = totals(doc);
      expect(doc.title).toBe('Rechnung');
      expect(doc.meta[1]).toEqual({
        label: 'Rechnungsdatum',
        value: '15. Dezember 2026',
      });
      expect(t.subtotal).toMatchObject({
        label: 'Zwischensumme',
        value: '1.250,00 €',
      });
      expect(t.shipping.value).toBe('Kostenlos');
      expect(t.tax.label).toBe('MwSt.');
      expect(doc.payment).toContainEqual({
        label: 'Zahlungsstatus',
        value: 'Ausstehend',
      });
    });

    it('Serbian, in Latin script', () => {
      const doc = build('sr', {
        subtotal: '1250',
        grandTotal: '1350',
        discountTotal: '0',
      });
      const t = totals(doc);
      expect(doc.title).toBe('Faktura');
      expect(doc.meta[1]).toEqual({
        label: 'Datum fakture',
        value: '15. decembar 2026.',
      });
      expect(t.subtotal).toMatchObject({
        label: 'Međuzbir',
        value: '1.250,00 €',
      });
      expect(t.shipping.value).toBe('Besplatno');
      expect(t.tax.label).toBe('PDV');
      expect(doc.payment).toContainEqual({
        label: 'Status plaćanja',
        value: 'Na čekanju',
      });
      // No Cyrillic anywhere in the Serbian invoice.
      expect(JSON.stringify(doc)).not.toMatch(/[Ѐ-ӿ]/);
    });

    it('resolves the language from the order, then the store default, then English', () => {
      expect(parseLocale('sr-Latn-RS,sr;q=0.9,en;q=0.8')).toBe('sr');
      expect(parseLocale('fr-FR,sq;q=0.7,en;q=0.9')).toBe('en');
      expect(parseLocale('de-AT,de;q=0.9,en;q=0.8')).toBe('de');
      expect(parseLocale('sq')).toBe('sq');
      expect(parseLocale('it, fr')).toBeNull();
      expect(parseLocale('')).toBeNull();
      expect(resolveLocale(null, 'sq')).toBe('sq');
      expect(resolveLocale('sr', 'sq')).toBe('sr');
      expect(resolveLocale(undefined, null)).toBe('sq');
    });
  });

  describe('cancelled and refunded orders', () => {
    it('marks a cancelled order', () => {
      expect(build('en', { status: 'CANCELLED' }).statusMark).toEqual({
        mark: 'CANCELLED',
        notice: expect.stringContaining('cancelled'),
      });
      expect(build('sq', { status: 'CANCELLED' }).statusMark?.mark).toBe(
        'ANULUAR',
      );
    });

    it('marks a refunded order', () => {
      expect(
        build('sr', { status: 'REFUNDED', paymentStatus: 'REFUNDED' })
          .statusMark?.mark,
      ).toBe('REFUNDIRANO');
    });

    it('leaves open orders unmarked', () => {
      expect(build('en').statusMark).toBeNull();
    });
  });
});

describe('invoice payment status', () => {
  // The invoice is issued at checkout but the PDF is always built from the
  // stored order, so a card payment confirmed later by the Stripe webhook
  // (or a failed one) shows up on the next download.
  it.each([
    ['PENDING', 'Pending'],
    ['PAID', 'Paid'],
    ['FAILED', 'Failed'],
  ])('shows %s as %s, without a status mark', (paymentStatus, label) => {
    const doc = build('en', { paymentStatus });
    expect(doc.payment).toContainEqual({
      label: 'Payment status',
      value: label,
    });
    expect(doc.statusMark).toBeNull();
  });

  it('marks a refunded card payment', () => {
    const doc = build('en', { paymentStatus: 'REFUNDED' });
    expect(doc.statusMark?.mark).toBe('REFUNDED');
  });
});

describe('invoice PDF', () => {
  it.each(['en', 'sq', 'sr'])('renders a valid PDF in %s', async (locale) => {
    const pdf = await renderInvoicePdf(build(locale));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.subarray(-6).toString()).toContain('%%EOF');
    expect(pdf.toString('latin1')).toContain('/FontFile2'); // embedded font
  });

  it('is byte-identical when regenerated', async () => {
    const first = await renderInvoicePdf(build('sr', { status: 'CANCELLED' }));
    const second = await renderInvoicePdf(build('sr', { status: 'CANCELLED' }));
    expect(first.equals(second)).toBe(true);
  });

  it('paginates long orders and numbers every page', async () => {
    const items = Array.from({ length: 60 }, (_, i) => ({
      name: `Item ${i + 1}`,
      sku: `SKU-${i + 1}`,
      quantity: 1,
      unitPrice: '1.00',
      totalPrice: '1.00',
    }));
    const pdf = await renderInvoicePdf(build('en', { items }));
    const pages = pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThan(1);
    expect(pageStreams(pdf)).toMatch(/\bT[jJ]\b/); // text was drawn
  });

  it('renders without a logo when the logo bytes are not an image', async () => {
    const pdf = await renderInvoicePdf(
      build('en'),
      Buffer.from('not an image'),
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('order confirmation email', () => {
  const email = (locale: string, overrides: Partial<InvoiceOrder> = {}) =>
    plain(
      buildOrderConfirmationEmail(build(locale, overrides), {
        orderNumber: 'ORD-20261215-ABC123',
        customerName: 'Đorđe Petrović',
      }),
    );

  it.each([
    [
      'en',
      'We received your order ORD-20261215-ABC123',
      'Hi Đorđe,',
      '€216.00',
    ],
    [
      'sq',
      'Porosia juaj ORD-20261215-ABC123 u pranua',
      'Përshëndetje Đorđe,',
      '216,00 €',
    ],
    [
      'sr',
      'Primili smo vašu porudžbinu ORD-20261215-ABC123',
      'Zdravo Đorđe,',
      '216,00 €',
    ],
  ])(
    'is written in %s with a plain-text alternative',
    (locale, subject, greeting, total) => {
      const mail = email(locale);
      expect(mail.subject).toBe(subject);
      expect(mail.text).toContain(greeting);
      expect(mail.text).toContain(total);
      expect(mail.text).not.toMatch(/<[a-z]/i);
      expect(mail.html).toContain(`<html lang="${locale}">`);
      expect(mail.html).toContain(total);
    },
  );

  it('carries the same totals as the invoice', () => {
    const mail = email('en');
    for (const row of build('en').totals) {
      expect(mail.text).toContain(`${row.label}: ${row.value}`);
    }
  });

  it('states a cancellation that happened before the email was sent', () => {
    const mail = email('sq', { status: 'CANCELLED' });
    expect(mail.text).toContain('ANULUAR: Kjo porosi është anuluar.');
    expect(mail.text.indexOf('ANULUAR')).toBeLessThan(
      mail.text.indexOf('Faleminderit'),
    );
    expect(mail.html).toContain('<strong>ANULUAR</strong>');
    expect(email('sq').text).not.toContain('ANULUAR');
  });

  it('escapes customer-controlled text in the HTML body', () => {
    const mail = buildOrderConfirmationEmail(
      build('en', {
        items: [
          {
            name: '<script>alert(1)</script>',
            sku: 'X',
            quantity: 1,
            unitPrice: '1',
            totalPrice: '1',
          },
        ],
      }),
      { orderNumber: 'ORD-1', customerName: '<b>Eve</b>' },
    );
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.html).not.toContain('<b>Eve');
  });
});

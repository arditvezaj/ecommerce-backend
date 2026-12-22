import type { StoreLocale } from '../../common/i18n/locale';

export interface InvoiceCopy {
  invoice: string;
  invoiceNumber: string;
  invoiceDate: string;
  orderNumber: string;
  orderDate: string;
  taxNumber: string;
  billTo: string;
  shipTo: string;
  item: string;
  sku: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  subtotal: string;
  discount: string;
  /** Discount label with the coupon code, e.g. "Discount (SAVE10)". */
  discountWithCode: (code: string) => string;
  shipping: string;
  free: string;
  tax: string;
  grandTotal: string;
  paymentMethod: string;
  paymentStatus: string;
  shippingMethod: string;
  note: string;
  page: (current: number, total: number) => string;
  orderStatus: Record<string, string>;
  paymentStatuses: Record<string, string>;
  /** Large mark and explanation for orders that are no longer payable. */
  cancelledMark: string;
  cancelledNotice: string;
  refundedMark: string;
  refundedNotice: string;
  email: {
    subject: (orderNumber: string) => string;
    greeting: (name: string) => string;
    intro: (orderNumber: string) => string;
    attachment: string;
    summary: string;
    contact: (email: string) => string;
    signOff: (storeName: string) => string;
  };
}

const en: InvoiceCopy = {
  invoice: 'Invoice',
  invoiceNumber: 'Invoice number',
  invoiceDate: 'Invoice date',
  orderNumber: 'Order number',
  orderDate: 'Order date',
  taxNumber: 'Tax no.',
  billTo: 'Bill to',
  shipTo: 'Ship to',
  item: 'Item',
  sku: 'SKU',
  quantity: 'Qty',
  unitPrice: 'Unit price',
  lineTotal: 'Amount',
  subtotal: 'Subtotal',
  discount: 'Discount',
  discountWithCode: (code) => `Discount (${code})`,
  shipping: 'Shipping',
  free: 'Free',
  tax: 'Tax',
  grandTotal: 'Total',
  paymentMethod: 'Payment method',
  paymentStatus: 'Payment status',
  shippingMethod: 'Shipping method',
  note: 'Note',
  page: (current, total) => `Page ${current} of ${total}`,
  orderStatus: {
    PENDING: 'Pending',
    PROCESSING: 'Processing',
    SHIPPED: 'Shipped',
    DELIVERED: 'Delivered',
    CANCELLED: 'Cancelled',
    REFUNDED: 'Refunded',
  },
  paymentStatuses: {
    PENDING: 'Pending',
    PAID: 'Paid',
    FAILED: 'Failed',
    REFUNDED: 'Refunded',
  },
  cancelledMark: 'CANCELLED',
  cancelledNotice: 'This order was cancelled. Nothing is owed on this invoice.',
  refundedMark: 'REFUNDED',
  refundedNotice: 'This order was refunded in full.',
  email: {
    subject: (n) => `We received your order ${n}`,
    greeting: (name) => `Hi ${name},`,
    intro: (n) => `Thank you for your order. We have received order ${n}.`,
    attachment: 'Your invoice is attached to this email as a PDF.',
    summary: 'Order summary',
    contact: (email) => `Questions about your order? Write to us at ${email}.`,
    signOff: (store) => `${store}`,
  },
};

const sq: InvoiceCopy = {
  invoice: 'Faturë',
  invoiceNumber: 'Numri i faturës',
  invoiceDate: 'Data e faturës',
  orderNumber: 'Numri i porosisë',
  orderDate: 'Data e porosisë',
  taxNumber: 'Nr. fiskal',
  billTo: 'Klienti',
  shipTo: 'Adresa e dërgesës',
  item: 'Artikulli',
  sku: 'Kodi',
  quantity: 'Sasia',
  unitPrice: 'Çmimi për njësi',
  lineTotal: 'Vlera',
  subtotal: 'Nëntotali',
  discount: 'Zbritja',
  discountWithCode: (code) => `Zbritja (${code})`,
  shipping: 'Transporti',
  free: 'Falas',
  tax: 'TVSH',
  grandTotal: 'Totali',
  paymentMethod: 'Mënyra e pagesës',
  paymentStatus: 'Statusi i pagesës',
  shippingMethod: 'Mënyra e dërgesës',
  note: 'Shënim',
  page: (current, total) => `Faqja ${current} nga ${total}`,
  orderStatus: {
    PENDING: 'Në pritje',
    PROCESSING: 'Në përpunim',
    SHIPPED: 'E dërguar',
    DELIVERED: 'E dorëzuar',
    CANCELLED: 'E anuluar',
    REFUNDED: 'E rimbursuar',
  },
  paymentStatuses: {
    PENDING: 'Në pritje',
    PAID: 'E paguar',
    FAILED: 'E dështuar',
    REFUNDED: 'E rimbursuar',
  },
  cancelledMark: 'ANULUAR',
  cancelledNotice:
    'Kjo porosi është anuluar. Për këtë faturë nuk keni asgjë për të paguar.',
  refundedMark: 'RIMBURSUAR',
  refundedNotice: 'Shuma e kësaj porosie është rimbursuar plotësisht.',
  email: {
    subject: (n) => `Porosia juaj ${n} u pranua`,
    greeting: (name) => `Përshëndetje ${name},`,
    intro: (n) => `Faleminderit për porosinë! E kemi pranuar porosinë ${n}.`,
    attachment: 'Fatura juaj është bashkëngjitur në këtë email si PDF.',
    summary: 'Përmbledhja e porosisë',
    contact: (email) => `Keni pyetje për porosinë? Na shkruani në ${email}.`,
    signOff: (store) => `${store}`,
  },
};

const sr: InvoiceCopy = {
  invoice: 'Faktura',
  invoiceNumber: 'Broj fakture',
  invoiceDate: 'Datum fakture',
  orderNumber: 'Broj porudžbine',
  orderDate: 'Datum porudžbine',
  taxNumber: 'PIB',
  billTo: 'Kupac',
  shipTo: 'Adresa za isporuku',
  item: 'Artikal',
  sku: 'Šifra',
  quantity: 'Kol.',
  unitPrice: 'Jedinična cena',
  lineTotal: 'Iznos',
  subtotal: 'Međuzbir',
  discount: 'Popust',
  discountWithCode: (code) => `Popust (${code})`,
  shipping: 'Dostava',
  free: 'Besplatno',
  tax: 'PDV',
  grandTotal: 'Ukupno',
  paymentMethod: 'Način plaćanja',
  paymentStatus: 'Status plaćanja',
  shippingMethod: 'Način dostave',
  note: 'Napomena',
  page: (current, total) => `Strana ${current} od ${total}`,
  orderStatus: {
    PENDING: 'Na čekanju',
    PROCESSING: 'U obradi',
    SHIPPED: 'Poslato',
    DELIVERED: 'Isporučeno',
    CANCELLED: 'Otkazano',
    REFUNDED: 'Refundirano',
  },
  paymentStatuses: {
    PENDING: 'Na čekanju',
    PAID: 'Plaćeno',
    FAILED: 'Neuspešno',
    REFUNDED: 'Refundirano',
  },
  cancelledMark: 'OTKAZANO',
  cancelledNotice:
    'Ova porudžbina je otkazana. Po ovoj fakturi ništa ne dugujete.',
  refundedMark: 'REFUNDIRANO',
  refundedNotice: 'Iznos ove porudžbine je u celosti refundiran.',
  email: {
    subject: (n) => `Primili smo vašu porudžbinu ${n}`,
    greeting: (name) => `Zdravo ${name},`,
    intro: (n) => `Hvala na porudžbini! Primili smo porudžbinu ${n}.`,
    attachment: 'Faktura je priložena uz ovaj email u PDF formatu.',
    summary: 'Pregled porudžbine',
    contact: (email) => `Imate pitanja o porudžbini? Pišite nam na ${email}.`,
    signOff: (store) => `${store}`,
  },
};

const de: InvoiceCopy = {
  invoice: 'Rechnung',
  invoiceNumber: 'Rechnungsnummer',
  invoiceDate: 'Rechnungsdatum',
  orderNumber: 'Bestellnummer',
  orderDate: 'Bestelldatum',
  taxNumber: 'Steuernr.',
  billTo: 'Rechnungsempfänger',
  shipTo: 'Lieferadresse',
  item: 'Artikel',
  sku: 'Art.-Nr.',
  quantity: 'Menge',
  unitPrice: 'Einzelpreis',
  lineTotal: 'Betrag',
  subtotal: 'Zwischensumme',
  discount: 'Rabatt',
  discountWithCode: (code) => `Rabatt (${code})`,
  shipping: 'Versand',
  free: 'Kostenlos',
  tax: 'MwSt.',
  grandTotal: 'Gesamt',
  paymentMethod: 'Zahlungsart',
  paymentStatus: 'Zahlungsstatus',
  shippingMethod: 'Versandart',
  note: 'Hinweis',
  page: (current, total) => `Seite ${current} von ${total}`,
  orderStatus: {
    PENDING: 'Ausstehend',
    PROCESSING: 'In Bearbeitung',
    SHIPPED: 'Versandt',
    DELIVERED: 'Zugestellt',
    CANCELLED: 'Storniert',
    REFUNDED: 'Erstattet',
  },
  paymentStatuses: {
    PENDING: 'Ausstehend',
    PAID: 'Bezahlt',
    FAILED: 'Fehlgeschlagen',
    REFUNDED: 'Erstattet',
  },
  cancelledMark: 'STORNIERT',
  cancelledNotice:
    'Diese Bestellung wurde storniert. Aus dieser Rechnung ist nichts zu zahlen.',
  refundedMark: 'ERSTATTET',
  refundedNotice: 'Der Betrag dieser Bestellung wurde vollständig erstattet.',
  email: {
    subject: (n) => `Wir haben Ihre Bestellung ${n} erhalten`,
    greeting: (name) => `Hallo ${name},`,
    intro: (n) =>
      `Vielen Dank für Ihre Bestellung! Wir haben die Bestellung ${n} erhalten.`,
    attachment: 'Ihre Rechnung ist dieser E-Mail als PDF beigefügt.',
    summary: 'Bestellübersicht',
    contact: (email) =>
      `Fragen zu Ihrer Bestellung? Schreiben Sie uns an ${email}.`,
    signOff: (store) => `${store}`,
  },
};

export const INVOICE_COPY: Record<StoreLocale, InvoiceCopy> = {
  en,
  sq,
  sr,
  de,
};

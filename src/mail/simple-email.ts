import type { StoreLocale } from '../common/i18n/locale';
import { t } from '../common/i18n/translate';

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export interface SimpleEmailInput {
  locale: StoreLocale;
  storeName: string;
  customerName: string;
  subject: string;
  paragraphs: string[];
  /** Label/value rows, e.g. carrier and tracking number. */
  rows?: Array<{ label: string; value: string }>;
  /** Bulleted lines, e.g. products. */
  list?: string[];
  button?: { label: string; url: string };
}

/** Plain transactional email: greeting, text, optional details and one button. */
export function buildSimpleEmail(input: SimpleEmailInput) {
  const { locale, subject, paragraphs, rows = [], list = [], button } = input;
  const firstName = input.customerName.trim().split(/\s+/)[0] ?? '';
  const greeting = firstName
    ? t('email.greeting', { name: firstName }, locale)
    : t('email.greetingNoName', {}, locale);
  const signOff = t('email.signOff', { store: input.storeName }, locale);

  const text = [
    greeting,
    '',
    ...paragraphs.flatMap((paragraph) => [paragraph, '']),
    ...rows.map((row) => `${row.label}: ${row.value}`),
    ...list.map((line) => `- ${line}`),
    ...(rows.length || list.length ? [''] : []),
    ...(button ? [`${button.label}: ${button.url}`, ''] : []),
    signOff,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="${locale}">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#1d2939;">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px;">
<h2 style="margin:0 0 16px;font-size:20px;">${escapeHtml(input.storeName)}</h2>
<p>${escapeHtml(greeting)}</p>
${paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`).join('\n')}
${rows.length ? `<p style="font-size:14px;">${rows.map((row) => `${escapeHtml(row.label)}: <strong>${escapeHtml(row.value)}</strong>`).join('<br>')}</p>` : ''}
${list.length ? `<ul style="font-size:14px;">${list.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>` : ''}
${button ? `<p style="text-align:center;margin:24px 0;"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;padding:12px 24px;border-radius:6px;font-weight:bold;">${escapeHtml(button.label)}</a></p>` : ''}
<p style="font-size:14px;">${escapeHtml(signOff)}</p>
</div>
</body>
</html>`;
  return { subject, html, text };
}

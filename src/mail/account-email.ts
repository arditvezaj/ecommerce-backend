import type { StoreLocale } from '../common/i18n/locale';
import { t } from '../common/i18n/translate';

export type AccountEmailKind = 'reset' | 'verify';

export interface AccountEmailInput {
  kind: AccountEmailKind;
  locale: StoreLocale;
  storeName: string;
  customerName: string;
  /** The 6-digit code the customer types in the app. */
  code: string;
  /** Deep link that does the same in one tap. */
  link: string;
  /** How long the code and link stay valid. */
  minutes: number;
}

export interface AccountEmailContent {
  subject: string;
  html: string;
  text: string;
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Password-reset and email-confirmation emails: the same layout, a large code
 * to type plus a button with the app's deep link, in the customer's language.
 */
export function buildAccountEmail(
  input: AccountEmailInput,
): AccountEmailContent {
  const { locale, storeName: store, code, link, minutes } = input;
  const say = (key: Parameters<typeof t>[0], params = {}) =>
    t(key, { store, code, minutes, ...params }, locale);
  const firstName = input.customerName.trim().split(/\s+/)[0] ?? '';
  const greeting = firstName
    ? say('email.greeting', { name: firstName })
    : say('email.greetingNoName');
  const prefix = input.kind === 'reset' ? 'email.reset' : 'email.verify';
  const subject = say(`${prefix}.subject` as const);
  const intro = say(`${prefix}.intro` as const);
  const button = say(`${prefix}.button` as const);
  const ignore = say(`${prefix}.ignore` as const);
  const orTap = say('email.orTap');
  const expiry =
    minutes >= 120 && minutes % 60 === 0
      ? say('email.expiryHours', { hours: minutes / 60 })
      : say('email.expiry');
  const signOff = say('email.signOff');

  const text = [
    greeting,
    '',
    intro,
    '',
    `    ${code}`,
    '',
    orTap,
    link,
    '',
    expiry,
    ignore,
    '',
    signOff,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="${locale}">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#1d2939;">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:8px;padding:24px;">
<h2 style="margin:0 0 16px;font-size:20px;">${escapeHtml(store)}</h2>
<p>${escapeHtml(greeting)}</p>
<p>${escapeHtml(intro)}</p>
<p style="font-size:32px;letter-spacing:8px;font-weight:bold;text-align:center;margin:24px 0;font-family:'Courier New',monospace;">${escapeHtml(code)}</p>
<p>${escapeHtml(orTap)}</p>
<p style="text-align:center;margin:24px 0;"><a href="${escapeHtml(link)}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;padding:12px 24px;border-radius:6px;font-weight:bold;">${escapeHtml(button)}</a></p>
<p style="font-size:13px;color:#667085;">${escapeHtml(expiry)}<br>${escapeHtml(ignore)}</p>
<p style="font-size:14px;">${escapeHtml(signOff)}</p>
</div>
</body>
</html>`;

  return { subject, html, text };
}

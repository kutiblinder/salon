export interface OutgoingEmail {
  /** ID reda u email_outbox; Resend po njemu odbacuje duplo slanje */
  id: string;
  to: string;
  replyTo: string | null;
  subject: string;
  text: string;
}

/** 'skipped' = nema RESEND_API_KEY, poruka nije poslata. Greska pri slanju se baca. */
export type SendEmail = (message: OutgoingEmail) => Promise<'sent' | 'skipped'>;

export const sendEmail: SendEmail = async (message) => {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === 'production') {
      console.warn(`[email] RESEND_API_KEY nije postavljen; poruka ${message.id} nije poslata.`);
    } else {
      console.info([`[email] (dev, nije poslato) Za: ${message.to}`, `  ${message.subject}`, message.text].join('\n'));
    }
    return 'skipped';
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `salon-outbox-${message.id}`,
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? 'Salon <noreply@localhost>',
      to: message.to,
      subject: message.subject,
      text: message.text,
      ...(message.replyTo ? { reply_to: message.replyTo } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
  return 'sent';
};

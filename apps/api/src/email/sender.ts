// How sign-in email leaves the API. Which sender is used is chosen in config.ts.
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Email = { to: string; subject: string; text: string };
export type EmailSender = { send(mail: Email): Promise<void> };

/** Sends nothing. Saves each message in a folder and prints its text, so you can open the link. */
export function localEmailSender(dir: string, print: (line: string) => void = console.log): EmailSender {
  return {
    async send({ to, subject, text }) {
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${Date.now()}-${randomUUID()}.txt`);
      // Owner-only: the file holds an address and a working sign-in link.
      writeFileSync(file, `To: ${to}\nSubject: ${subject}\n\n${text}\n`, { mode: 0o600 });
      // The address stays out of the console (Part 9.6: no personal data in logs).
      print(`Email not sent (local only). Saved to ${file}\n${text}`);
    },
  };
}

/** Sends through Resend (https://resend.com/docs/api-reference/emails/send-email). */
export function resendEmailSender({ apiKey, from }: { apiKey: string; from: string }, fetcher: typeof fetch = fetch): EmailSender {
  return {
    async send({ to, subject, text }) {
      const res = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to, subject, text }),
        signal: AbortSignal.timeout(10_000),
      });
      // The reply body can repeat the address, so only the status is kept. The route logs the name.
      if (!res.ok) {
        const error = new Error('The email service refused the message.');
        error.name = `ResendError ${res.status}`;
        throw error;
      }
    },
  };
}

// How sign-in email leaves the API. A real provider is another EmailSender, chosen in config.ts.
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

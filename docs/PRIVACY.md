# Privacy

What Regulars keeps, who else gets to see some of it, and how to get it back or remove it.
Written 2026-12-29 for the app as its owner runs it: hosted on Vercel, for the owner only.

## In short
- It works from your daily sales and order counts. It needs nothing about your customers.
- You can download everything, or delete everything, from Settings.
- Regulars does not sell your data or share it for advertising, and has no trackers or analytics of its own.
- The free hosting plan lets Vercel use it to train AI models unless you opt out. See "One thing to switch off".

## What is kept
- Your email address, to sign you in.
- Your businesses, trucks and locations, with any address and notes you add.
- Every stop you log or import: date, times, sales, order count, weather, events and notes.
- Your what-if plans, their results, and how well the model did on your past weeks.
- Card codes, only if you tick the box when you import (see below).

A home address can be swapped for a general area: tick "Keep a general area only" on a location, and the app
saves a point within about a kilometer. The address you typed is not saved. The server does this itself, so an
address or exact point sent for a general area is dropped.

A sales file you import is read and not kept. Only the figures above come out of it.

On your device, the browser keeps a copy of your records, any changes not sent yet, and the app's own pages, so it
works with no signal. Signing out or deleting your data clears the records. There is one cookie, which keeps you
signed in for up to 90 days.

## Card codes
Off unless you tick the box for an import. For each card sale the app keeps the time, the amount and a scrambled code
made from the card type and last 4 digits with a secret held outside the database. No name, phone number, email
address or full card number is kept. The same card gets the same code, which is how repeat visits are counted, so
treat the codes as customer data. Settings shows what is kept and deletes it.

## Who else receives something
| Who | What they get | When |
|---|---|---|
| Vercel | Runs the app, so everything passes through it. Its request logs are kept 1 hour on the free plan | Always |
| Neon | Holds the database | Always |
| Resend | Your email address and the sign-in link. Keeps the email 30 days on the free plan | When you ask to sign in |
| Open-Meteo | A place rounded to about 1 km, a date and your timezone | When a stop needs weather. Can be switched off |
| A language model provider, if one is set up | The result in words: your plan, the figures and your location names. Never your stop rows or addresses | When a simulation finishes. Can be switched off |
| OpenStreetMap (Nominatim) | The address you typed, sent by your browser | When you press "Find it" |
| OpenFreeMap | Which area of the map is on screen, sent by your browser | While a map is shown |

The app's own logs record the kind of an error, not names, addresses or sales.

### One thing to switch off
Vercel's terms for the free (Hobby) plan let it use what you host to train AI models, its own and others', unless
you opt out in your Vercel team settings (https://vercel.com/legal/terms, section 3, read 2026-12-29). That is
outside what the app controls. The build prompt asks that your data train no third-party model, so opt out before
putting real sales on the hosted app.

## Download everything
Settings has one button. You get a zip of CSV files with a note saying what each holds. `stops.csv` can be imported
again. Sign-in secrets and the model's working figures are not in it; the note lists what is left out.

## Delete everything
Settings has one button, after a confirmation that says what will be lost. It removes your account, every record
above and saved weather, and signs you out on every device. It cannot be undone, so download first if you may want
the data.

Copies can remain for a short while elsewhere, and are gone **within 30 days**:
- Neon can restore a database to an earlier moment for up to 6 hours on the free plan.
- Resend keeps sent emails, with your address, for 30 days.

Another device that was signed in keeps its copy until you sign in on it again or clear the browser's data for the
site. The outside services in the table have their own rules for what they were already sent.

## Running it on your own computer
The database is a folder, `apps/api/data/`. No email is sent: sign-in messages, with your address, are saved in
`apps/api/data/outbox/`, which deleting everything does not clear. Delete that folder yourself.

This is not legal advice. Opening the app to other people needs this page reviewed first (see `HOSTING.md`).

// Removing a business, or a whole account. Every row goes; the order is what the foreign keys and
// the job worker need.
import { eq, sql } from 'drizzle-orm';
import type { Owner } from '@regulars/contracts';
import type { Db, Tx } from '../db/client.ts';
import { calibrationRecords, jobs, owners, scenarios, signInLinks, stops, vendors, weatherCache } from '../db/schema.ts';

export async function eraseVendor(tx: Tx, id: string) {
  // Jobs first, the order the worker takes them in, so the two can't deadlock.
  await tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.vendor_id, id)).for('update');
  // Order matters: stops point at trucks and locations, results point at calibration records.
  await tx.delete(stops).where(eq(stops.vendor_id, id));
  await tx.delete(scenarios).where(eq(scenarios.vendor_id, id));
  await tx.delete(calibrationRecords).where(eq(calibrationRecords.vendor_id, id));
  // Takes trucks, locations, card visits, customer groups and jobs with it.
  await tx.delete(vendors).where(eq(vendors.id, id));
}

/** The account and everything under it. Nothing of it can be brought back from this database. */
export async function eraseAccount(db: Db, owner: Owner) {
  await db.transaction(async (tx) => {
    // The lock a run request holds, so none is half way through while its scenario goes.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`run:${owner.id}`}))`);
    // Holds back a business being created for this account until it is gone, when it fails.
    await tx.select({ id: owners.id }).from(owners).where(eq(owners.id, owner.id)).for('update');
    for (const { id } of await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.owner_id, owner.id))) {
      await eraseVendor(tx, id);
    }
    // Saved weather carries no owner, only places and dates, so all of it goes. It is fetched again when needed.
    await tx.delete(weatherCache);
    await tx.delete(signInLinks).where(eq(signInLinks.email, owner.email));
    // Takes every session and the run counter with it.
    await tx.delete(owners).where(eq(owners.id, owner.id));
  });
}

import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrationsFolder } from '../src/db/local.ts';
import { seedVendor, setup } from './helpers.ts';

describe('vendors, trucks and locations', () => {
  it('keeps no address and only a rough point for a general area, whatever is sent', async () => {
    const { call, query } = await setup();
    const spot = { address: '12 Oak Street', lat: 41.892371, lng: -87.645182 };
    const { base, location } = await seedVendor(call, { ...spot, area_only: true });
    const saved = async () => (await query(`select address, area_only, lat, lng from locations where id = '${location.id}'`))[0];
    const rough = { address: null, area_only: true, lat: 41.89, lng: -87.65 };
    expect(await saved()).toEqual(rough);

    // An address or an exact point sent later is dropped too.
    const changed = await call('PATCH', `${base}/locations/${location.id}`, spot);
    expect(changed.body).toMatchObject(rough);
    expect(await saved()).toEqual(rough);

    // An exact location that becomes a general area loses what it had.
    await call('PATCH', `${base}/locations/${location.id}`, { ...spot, area_only: false });
    expect(await saved()).toEqual({ ...spot, area_only: false });
    await call('PATCH', `${base}/locations/${location.id}`, { area_only: true });
    expect(await saved()).toEqual(rough);
  });

  it('cleans general areas that were saved with an address', async () => {
    const { call, query } = await setup();
    const spot = { address: '12 Oak Street', lat: 41.892371, lng: -87.645182 };
    const a = await seedVendor(call, spot);
    const b = await seedVendor(call, spot);
    await query(`update locations set area_only = true where id = '${a.location.id}'`);
    await query(readFileSync(join(migrationsFolder, '0003_general_area.sql'), 'utf8'));
    const rows = await query('select id, address, lat, lng from locations');
    expect(rows.find((r) => r.id === a.location.id)).toMatchObject({ address: null, lat: 41.89, lng: -87.65 });
    expect(rows.find((r) => r.id === b.location.id)).toMatchObject(spot);
  });

  it('creates, reads, updates and lists a vendor', async () => {
    const { call } = await setup();
    const vendor = { id: randomUUID(), name: 'Test Tacos', timezone: 'America/Chicago', currency: 'USD' };
    const created = await call('POST', '/api/vendors', vendor);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ ...vendor, default_menu_currency: 'USD', commissary_address: null });
    expect(created.body).not.toHaveProperty('create_hash');
    expect((await call('PATCH', `/api/vendors/${vendor.id}`, { name: 'Tacos Two' })).body.name).toBe('Tacos Two');
    expect((await call('GET', `/api/vendors/${vendor.id}`)).body.name).toBe('Tacos Two');
    expect((await call('GET', '/api/vendors')).body.items).toHaveLength(1);
  });

  it('treats a repeated create as the same record, even after an edit', async () => {
    const { call } = await setup();
    const { vendor } = await seedVendor(call);
    await call('PATCH', `/api/vendors/${vendor.id}`, { name: 'Renamed' });
    const replay = await call('POST', '/api/vendors', vendor);
    expect(replay.status).toBe(200);
    expect(replay.body.name).toBe('Renamed');
    expect((await call('GET', '/api/vendors')).body.items).toHaveLength(1);
    const clash = await call('POST', '/api/vendors', { ...vendor, name: 'Someone else' });
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe('id_conflict');
  });

  it('rejects bad input with a plain message per field', async () => {
    const { call } = await setup();
    const res = await call('POST', '/api/vendors', { id: randomUUID(), name: ' ', timezone: 'Mars/Base', currency: 'XX', extra: 1 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('invalid_request');
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(['name', 'timezone', 'currency']));
  });

  it('keeps the same location id when its name and address change', async () => {
    const { call } = await setup();
    const { base, location } = await seedVendor(call);
    const res = await call('PATCH', `${base}/locations/${location.id}`, { name: 'North lot', address: '1 New St' });
    expect(res.body).toMatchObject({ id: location.id, name: 'North lot', type: 'office', permit_status: 'unknown' });
    expect((await call('GET', `${base}/locations`)).body.items).toHaveLength(1);
  });

  it('needs both coordinates or neither', async () => {
    const { call } = await setup();
    const { base, location } = await seedVendor(call);
    const res = await call('PATCH', `${base}/locations/${location.id}`, { lat: null });
    expect(res.status).toBe(400);
  });

  it('does not delete a location or truck that has stops, but can archive it', async () => {
    const { call } = await setup();
    const { base, location, truck, stop } = await seedVendor(call);
    await call('POST', `${base}/stops`, stop());
    for (const path of [`${base}/locations/${location.id}`, `${base}/trucks/${truck.id}`]) {
      const res = await call('DELETE', path);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('in_use');
      expect((await call('PATCH', path, { active: false })).body.active).toBe(false);
    }
  });

  it("never exposes one vendor's records through another vendor", async () => {
    const { call } = await setup();
    const a = await seedVendor(call);
    const b = await seedVendor(call);
    const stop = a.stop();
    await call('POST', `${a.base}/stops`, stop);
    for (const path of [`locations/${a.location.id}`, `trucks/${a.truck.id}`, `stops/${stop.id}`]) {
      expect((await call('GET', `${b.base}/${path}`)).status).toBe(404);
    }
    expect((await call('POST', `${b.base}/stops`, b.stop({ location_id: a.location.id }))).status).toBe(400);
  });

  it('deletes a vendor and everything under it', async () => {
    const { call, query } = await setup();
    const { base, stop } = await seedVendor(call);
    await call('POST', `${base}/stops`, stop());
    const v = (await query('select id from vendors'))[0]!.id;
    await query(`insert into calibration_records (id,vendor_id,run_at,seed,holdout_weeks,data_stops_used,data_locations_used,status)
      values ('c','${v}','2026-12-01',1,8,0,0,'learning')`);
    await query(`insert into scenarios (id,vendor_id,name,base_period_from,base_period_to,changes,created_at)
      values ('s','${v}','x','2026-01-01','2026-02-01','[]','2026-12-01')`);
    await query(`insert into results (id,scenario_id,calibration_snapshot_id,seed,draws,input_snapshot,baseline_forecast,scenario_forecast,delta,by_segment,by_location,assumptions,created_at)
      values ('r','s','c',1,500,'{}','{}','{}','{}','{}','{}','[]','2026-12-01')`);
    await query("update scenarios set result_id='r' where id='s'");
    expect((await call('DELETE', base)).status).toBe(204);
    for (const table of ['vendors', 'trucks', 'locations', 'stops', 'calibration_records', 'scenarios', 'results']) {
      expect(await query(`select * from ${table}`), table).toEqual([]);
    }
  });
});

describe('stops', () => {
  it('logs a stop with typical hours, the local offset and empty defaults', async () => {
    const { call } = await setup();
    const { base, stop } = await seedVendor(call);
    const res = await call('POST', `${base}/stops`, stop());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      start_time: '11:30', end_time: '14:00', utc_offset: '-06:00', gross_sales_cents: 54_300,
      event_flag: 'none', cancelled: false, weather: { temp_c: null, source: null },
    });
  });

  it('uses the summer offset in summer', async () => {
    const { call } = await setup();
    const { base, stop } = await seedVendor(call);
    expect((await call('POST', `${base}/stops`, stop({ date: '2026-07-06' }))).body.utc_offset).toBe('-05:00');
  });

  it('adds nothing when the same create is sent twice', async () => {
    const { call } = await setup();
    const { base, stop } = await seedVendor(call);
    const body = stop();
    expect((await call('POST', `${base}/stops`, body)).status).toBe(201);
    expect((await call('POST', `${base}/stops`, body)).status).toBe(200);
    expect((await call('GET', `${base}/stops`)).body.total).toBe(1);
  });

  it('refuses a second stop for the same truck, place, day and start', async () => {
    const { call } = await setup();
    const { base, stop } = await seedVendor(call);
    const first = stop();
    await call('POST', `${base}/stops`, first);
    const res = await call('POST', `${base}/stops`, stop());
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'duplicate_stop', existing_id: first.id });
  });

  it('also refuses duplicates when there is no start time', async () => {
    const { call } = await setup();
    const { base, stop } = await seedVendor(call, { typical_start: null, typical_end: null });
    await call('POST', `${base}/stops`, stop());
    expect((await call('POST', `${base}/stops`, stop())).body.error.code).toBe('duplicate_stop');
  });

  it.each([
    ['sales are missing', { gross_sales_cents: undefined }, 'gross_sales_cents'],
    ['money has a fraction of a cent', { gross_sales_cents: 10.5 }, 'gross_sales_cents'],
    ['the date does not exist', { date: '2026-02-30' }, 'date'],
    ['the date is in the future', { date: '2026-12-30' }, 'date'],
    ['a cancel reason is given for a stop that ran', { cancel_reason: 'weather' }, 'cancel_reason'],
    ['a cancelled stop has sales', { cancelled: true }, 'gross_sales_cents'],
  ])('rejects a stop when %s', async (_why, over, field) => {
    const { call } = await setup();
    const { base, stop } = await seedVendor(call);
    const res = await call('POST', `${base}/stops`, stop(over));
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toHaveProperty(field);
  });

  it('logs a cancelled stop without sales, and sales without an order count', async () => {
    const { call } = await setup();
    const { base, stop } = await seedVendor(call);
    const cancelled = stop({ cancelled: true, cancel_reason: 'weather', gross_sales_cents: undefined, transactions_count: undefined });
    expect((await call('POST', `${base}/stops`, cancelled)).body).toMatchObject({ cancelled: true, gross_sales_cents: null });
    const noCount = stop({ date: '2026-12-22', transactions_count: null });
    expect((await call('POST', `${base}/stops`, noCount)).status).toBe(201);
  });

  it('checks the whole stop after a partial edit', async () => {
    const { call } = await setup();
    const { base, stop } = await seedVendor(call);
    const body = stop();
    await call('POST', `${base}/stops`, body);
    expect((await call('PATCH', `${base}/stops/${body.id}`, { gross_sales_cents: null })).status).toBe(400);
    const ok = await call('PATCH', `${base}/stops/${body.id}`, { cancelled: true, cancel_reason: 'equipment', gross_sales_cents: null, transactions_count: null });
    expect(ok.body).toMatchObject({ cancelled: true, cancel_reason: 'equipment', gross_sales_cents: null });
  });

  it('lists newest first and filters by place and date', async () => {
    const { call } = await setup();
    const { base, stop, location } = await seedVendor(call);
    for (const date of ['2026-11-02', '2026-12-07', '2026-12-14']) await call('POST', `${base}/stops`, stop({ date }));
    const all = await call('GET', `${base}/stops?limit=2`);
    expect(all.body.total).toBe(3);
    expect(all.body.items.map((s: any) => s.date)).toEqual(['2026-12-14', '2026-12-07']);
    const month = await call('GET', `${base}/stops?from=2026-11-01&to=2026-11-30&location_id=${location.id}`);
    expect(month.body.items.map((s: any) => s.date)).toEqual(['2026-11-02']);
    expect((await call('GET', `${base}/stops?from=yesterday`)).status).toBe(400);
  });

  it('can delete twice and bring a stop back with the same create (undo)', async () => {
    const { call } = await setup();
    const { base, stop } = await seedVendor(call);
    const body = stop();
    await call('POST', `${base}/stops`, body);
    expect((await call('DELETE', `${base}/stops/${body.id}`)).status).toBe(204);
    expect((await call('DELETE', `${base}/stops/${body.id}`)).status).toBe(204);
    expect((await call('POST', `${base}/stops`, body)).status).toBe(201);
  });
});

describe('local-only safeguards', () => {
  it('refuses requests addressed to another host name', async () => {
    const { call } = await setup();
    expect((await call('GET', '/api/vendors', undefined, { host: 'attacker.example' })).status).toBe(403);
  });

  it('refuses writes that are not JSON, so other web pages cannot post forms', async () => {
    const { call } = await setup();
    expect((await call('POST', '/api/vendors', 'name=x', { 'content-type': 'text/plain' })).status).toBe(415);
  });

  it('answers broken JSON and unknown routes in the same error shape', async () => {
    const { call } = await setup();
    expect((await call('POST', '/api/vendors', '{')).body.error.code).toBe('invalid_request');
    expect((await call('GET', '/api/nothing')).body.error.code).toBe('not_found');
  });
});

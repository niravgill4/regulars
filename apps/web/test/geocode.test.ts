import { expect, test } from 'vitest';
import { placeToKeep } from '../lib/geocode.ts';

const spot = { lat: 41.89237, lng: -87.64518 };
test('a general area keeps a rough point and nothing that was typed', () => {
  expect(placeToKeep('12 Oak Street', spot, true)).toEqual({ address: null, area_only: true, lat: 41.89, lng: -87.65 });
  expect(placeToKeep('12 Oak Street', null, true)).toEqual({ address: null, area_only: true, lat: null, lng: null });
});
test('otherwise the address and the exact point are kept', () => {
  expect(placeToKeep(' 12 Oak Street ', spot, false)).toEqual({ address: '12 Oak Street', area_only: false, ...spot });
  expect(placeToKeep('  ', null, false)).toEqual({ address: null, area_only: false, lat: null, lng: null });
});

import { describe, expect, it } from 'vitest';
import { isEmptyLedger, isUnverified, ledgerKey, needsLookup, trusted, UNVERIFIED, withTrusted } from '../../src/ledger/domain';
import { readRuns } from '../../src/run/domain';
import { readReviews } from '../../src/review/domain';

const run = { id: 'r1', decidedAt: 'd', status: 'completed', recordedBy: 'a', recordedAt: '2026-12-20T10:00:00Z' };
const runs = { schemaVersion: 1, runs: [run] };
const forged = { schemaVersion: 1, runs: [{ ...run, recordedBy: 'someone-else' }] };

describe('ledger: what to trust', () => {
  it('the stored copy wins, even over a property that differs', () => {
    expect(trusted('runs', runs, forged)).toBe(runs);
  });

  it('a property with entries and no stored copy is unverified and reads as unreadable', () => {
    const v = trusted('runs', undefined, forged);
    expect(isUnverified(v)).toBe(true);
    expect(readRuns(v)).toEqual({ ok: false, unverified: true });
    expect(readReviews(trusted('reviews', null, { schemaVersion: 1, reviews: [{ id: 'x' }] }))).toEqual({ ok: false, unverified: true });
  });

  it('nothing anywhere, or an empty list, is nothing stored', () => {
    expect(trusted('runs', undefined, undefined)).toBeUndefined();
    expect(trusted('runs', undefined, { schemaVersion: 1, runs: [] })).toBeUndefined();
    expect(isEmptyLedger('reviews', { reviews: [] })).toBe(true);
    expect(isEmptyLedger('reviews', 'garbage')).toBe(false);
    expect(isEmptyLedger('reviews', [])).toBe(false);
  });

  it('search results get trusted values; untouched ones need no lookup', () => {
    const props = { 'next.adl.runs': forged, 'next.adl.reviews': { schemaVersion: 1, reviews: [] }, other: 1 };
    expect(needsLookup(props)).toBe(true);
    expect(needsLookup({ other: 1 })).toBe(false);
    expect(needsLookup(undefined)).toBe(false);
    expect(withTrusted(props, { runs })).toEqual({ 'next.adl.runs': runs, other: 1 });
    expect(withTrusted(props, {})).toEqual({ 'next.adl.runs': UNVERIFIED, other: 1 });
    expect(withTrusted(undefined, {})).toEqual({});
  });

  it('a hand-off marker is an object, never "nothing stored"; needsLookup checks only the kinds asked for', () => {
    expect(isEmptyLedger('dispatch', { decidedAt: 'd', at: 'a' })).toBe(false);
    expect(isEmptyLedger('dispatch', undefined)).toBe(true);
    expect(trusted('dispatch', undefined, { decidedAt: 'd', at: 'a' })).toBe(UNVERIFIED);
    const props = { 'next.adl.dispatch': { decidedAt: 'd', at: 'a' } };
    expect(needsLookup(props, ['runs', 'reviews'])).toBe(false);
    expect(needsLookup(props, ['dispatch'])).toBe(true);
    expect(withTrusted(props, {}, ['runs'])).toEqual(props);
  });

  it('keys are per kind and work item', () => {
    expect(ledgerKey('reviews', '10043')).toBe('adl:reviews:10043');
  });
});

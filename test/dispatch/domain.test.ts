import { describe, expect, it } from 'vitest';
import { readDispatch, toDispatch, viaText } from '../../src/dispatch/domain';

describe('dispatch marker', () => {
  const d = toDispatch({ decidedAt: 'd1', lane: 'tests', at: 't', by: 'acc', via: 'marked' });

  it('round-trips and reads a missing marker as none', () => {
    expect(d).toEqual({ schemaVersion: 1, decidedAt: 'd1', lane: 'tests', at: 't', by: 'acc', via: 'marked' });
    expect(readDispatch(JSON.parse(JSON.stringify(d)))).toEqual({ ok: true, dispatch: d });
    expect(readDispatch(undefined)).toEqual({ ok: true, dispatch: null });
    expect(toDispatch({ decidedAt: 'd1', at: 't', by: 'a', via: 'brief-comment' }).lane).toBeNull();
  });

  it('refuses garbled or newer data, and tolerates an unknown via', () => {
    expect(readDispatch('x')).toEqual({ ok: false });
    expect(readDispatch([])).toEqual({ ok: false });
    expect(readDispatch({ schemaVersion: 2, decidedAt: 'd', at: 't' })).toEqual({ ok: false });
    expect(readDispatch({ schemaVersion: 1, at: 't' })).toEqual({ ok: false });
    expect(readDispatch({ decidedAt: 'd', at: 't' })).toMatchObject({ ok: true, dispatch: { via: 'other', lane: null, by: '' } });
    expect([viaText('brief-comment'), viaText('marked'), viaText('relay')]).toEqual(['brief added as a comment', 'marked as dispatched', 'dispatched']);
  });
});

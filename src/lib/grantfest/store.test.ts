import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GrantFestStore, openStore } from './store';
import { createRegistrant } from './registrations';
import type { ClickTxn, Registrant } from './types';

/**
 * The store is where a payment becomes true, so these tests are about the
 * failure modes rather than the happy path: a crash mid-append, a write that
 * throws halfway, two writes racing, a reader mutating what it was handed.
 */

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'gf-store-'));
  file = path.join(dir, 'grantfest.jsonl');
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const tokenFor = (id: string) => `T${id}`.padEnd(22, 'x');

function reg(id: string, over: Partial<Registrant> = {}): Registrant {
  return {
    id,
    token: tokenFor(id),
    fullName: 'Test Person',
    telegram: `user${id}`,
    age: 17,
    locale: 'en',
    createdAt: '2026-10-10T09:00:00.000Z',
    updatedAt: '2026-10-10T09:00:00.000Z',
    amount: 49_000,
    status: 'unpaid',
    invites: [],
    ...over,
  };
}

function txn(clickTransId: string, registrantId: string, prepareId: number, over: Partial<ClickTxn> = {}): ClickTxn {
  return {
    clickTransId,
    clickPaydocId: `9${clickTransId}`,
    registrantId,
    prepareId,
    amount: '49000',
    status: 'prepared',
    signTime: '2026-10-10 14:00:00',
    preparedAt: '2026-10-10T09:00:00.000Z',
    ...over,
  };
}

const lines = () => readFileSync(file, 'utf8').split('\n').filter(Boolean);

async function fresh(): Promise<GrantFestStore> {
  const store = new GrantFestStore(file);
  await store.ready();
  return store;
}

describe('GrantFestStore — persistence', () => {
  it('starts empty without creating the file until the first write', async () => {
    const store = await fresh();
    expect(store.registrants()).toEqual([]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('survives a reload: what was committed is what comes back', async () => {
    const a = await fresh();
    await a.write((w) => w.putRegistrant(reg('1000001')));
    await a.write((w) => w.putRegistrant(reg('1000001', { status: 'paid', paidAt: '2026-10-10T10:00:00.000Z' })));

    const b = await fresh();
    expect(b.registrant('1000001')?.status).toBe('paid');
    expect(b.registrants()).toHaveLength(1);
  });

  it('writes a registrant and a transaction together as ONE line', async () => {
    const store = await fresh();
    await store.write((w) => {
      w.putTxn(txn('5001', '1000001', w.nextPrepareId(), { status: 'completed' }));
      w.putRegistrant(reg('1000001', { status: 'paid', paidTxn: '5001' }));
    });
    const all = lines();
    expect(all).toHaveLength(1);
    const batch = JSON.parse(all[0]);
    expect(batch.regs).toHaveLength(1);
    expect(batch.txns).toHaveLength(1);
    expect(typeof batch.at).toBe('string');
  });

  it('writes nothing when the callback stages nothing', async () => {
    const store = await fresh();
    const out = await store.write((w) => w.registrants().length);
    expect(out).toBe(0);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('replays last-write-wins per key', async () => {
    const a = await fresh();
    await a.write((w) => w.putRegistrant(reg('1000001', { fullName: 'First Name' })));
    await a.write((w) => w.putRegistrant(reg('1000001', { fullName: 'Second Name' })));
    await a.write((w) => w.putRegistrant(reg('1000002')));
    const b = await fresh();
    expect(b.registrant('1000001')?.fullName).toBe('Second Name');
    expect(b.registrants().map((r) => r.id)).toEqual(['1000001', '1000002']);
  });
});

describe('GrantFestStore — torn and damaged files', () => {
  it('sets aside a torn final line, keeps everything before it, and appends cleanly after', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const a = await fresh();
    await a.write((w) => w.putRegistrant(reg('1000001')));
    await a.write((w) => w.putRegistrant(reg('1000002')));
    appendFileSync(file, '{"at":"2026-10-10T09:00:00.000Z","regs":[{"id":"10000');

    const b = await fresh();
    expect(b.registrants().map((r) => r.id)).toEqual(['1000001', '1000002']);
    expect(readFileSync(file, 'utf8').endsWith('\n')).toBe(true);
    expect(lines()).toHaveLength(2);

    const aside = readdirSync(dir).filter((f) => f.startsWith('grantfest.jsonl.torn-'));
    expect(aside).toHaveLength(1);
    expect(readFileSync(path.join(dir, aside[0]), 'utf8')).toContain('"regs":[{"id":"10000');
    expect(err).toHaveBeenCalled();

    await b.write((w) => w.putRegistrant(reg('1000003')));
    const c = await fresh();
    expect(c.registrants().map((r) => r.id)).toEqual(['1000001', '1000002', '1000003']);
  });

  it('keeps an intact final line that merely lost its newline', async () => {
    const batch = { at: '2026-10-10T09:00:00.000Z', regs: [reg('1000001')] };
    writeFileSync(file, JSON.stringify(batch));
    const store = await fresh();
    expect(store.registrant('1000001')).toBeDefined();
    expect(readFileSync(file, 'utf8').endsWith('\n')).toBe(true);
    expect(readdirSync(dir).filter((f) => f.includes('.torn-'))).toEqual([]);

    await store.write((w) => w.putRegistrant(reg('1000002')));
    expect(lines()).toHaveLength(2);
  });

  it('skips a corrupt line in the middle and loads the rest', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const one = { at: '2026-10-10T09:00:00.000Z', regs: [reg('1000001')] };
    const two = { at: '2026-10-10T09:00:01.000Z', regs: [reg('1000002')] };
    writeFileSync(file, `${JSON.stringify(one)}\nnot json at all\n{"no":"at"}\n${JSON.stringify(two)}\n`);
    const store = await fresh();
    expect(store.registrants().map((r) => r.id)).toEqual(['1000001', '1000002']);
    expect(err).toHaveBeenCalledTimes(2);
  });
});

describe('GrantFestStore — writes', () => {
  it('commits nothing when the callback throws, and the queue keeps working', async () => {
    const store = await fresh();
    await expect(
      store.write((w) => {
        w.putRegistrant(reg('1000001'));
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(store.registrant('1000001')).toBeUndefined();

    await store.write((w) => w.putRegistrant(reg('1000002')));
    expect(store.registrants().map((r) => r.id)).toEqual(['1000002']);
    expect(lines()).toHaveLength(1);
  });

  it('refuses an async callback and writes nothing', async () => {
    const store = await fresh();
    await expect(
      store.write(async (w) => {
        w.putRegistrant(reg('1000001'));
      }),
    ).rejects.toThrow(/synchronous/);
    expect(store.registrant('1000001')).toBeUndefined();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('lets a callback read its own staged changes, and nobody else until commit', async () => {
    const store = await fresh();
    await store.write((w) => {
      w.putRegistrant(reg('1000001', { telegram: 'MixedCase', tgUserId: 77 }));
      expect(w.registrant('1000001')?.telegram).toBe('MixedCase');
      expect(w.registrantByToken(tokenFor('1000001'))?.id).toBe('1000001');
      expect(w.registrantsByTelegram('mixedcase').map((r) => r.id)).toEqual(['1000001']);
      expect(w.registrantsByTgUserId(77).map((r) => r.id)).toEqual(['1000001']);
      expect(w.registrants()).toHaveLength(1);
      expect(store.registrant('1000001')).toBeUndefined();
    });
    expect(store.registrant('1000001')).toBeDefined();
  });

  it('sees a staged token change before the committed index does', async () => {
    const store = await fresh();
    await store.write((w) => w.putRegistrant(reg('1000001')));
    const moved = 'M'.padEnd(22, 'm');
    await store.write((w) => {
      w.putRegistrant(reg('1000001', { token: moved }));
      expect(w.registrantByToken(tokenFor('1000001'))).toBeUndefined();
      expect(w.registrantByToken(moved)?.id).toBe('1000001');
      // The old token is free again inside this same write.
      w.putRegistrant(reg('1000002', { token: tokenFor('1000001') }));
    });
    expect(store.registrantByToken(moved)?.id).toBe('1000001');
    expect(store.registrantByToken(tokenFor('1000001'))?.id).toBe('1000002');
  });

  it('refuses a token that belongs to somebody else', async () => {
    const store = await fresh();
    await store.write((w) => w.putRegistrant(reg('1000001')));
    await expect(
      store.write((w) => w.putRegistrant(reg('1000002', { token: tokenFor('1000001') }))),
    ).rejects.toThrow(/token collision/);
    expect(store.registrant('1000002')).toBeUndefined();
  });

  it('validates shapes before staging them', async () => {
    const store = await fresh();
    await expect(store.write((w) => w.putRegistrant(reg('0123456')))).rejects.toThrow(/bad registrant id/);
    await expect(store.write((w) => w.putRegistrant(reg('1000001', { token: 'short' })))).rejects.toThrow(/bad token/);
    await expect(store.write((w) => w.putRegistrant(reg('1000001', { amount: 0 })))).rejects.toThrow(/bad amount/);
    await expect(store.write((w) => w.putTxn(txn('abc', '1000001', 100_001)))).rejects.toThrow(/click_trans_id/);
    await expect(store.write((w) => w.putTxn(txn('5001', '1000001', 0)))).rejects.toThrow(/prepare id/);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('hands out copies: mutating a read changes nothing', async () => {
    const store = await fresh();
    const original = reg('1000001');
    await store.write((w) => w.putRegistrant(original));
    original.fullName = 'Mutated After Put';
    const copy = store.registrant('1000001')!;
    copy.fullName = 'Mutated After Read';
    copy.invites.push({ link: 'x', name: 'x', createdAt: 'x', expiresAt: 'x' });
    expect(store.registrant('1000001')?.fullName).toBe('Test Person');
    expect(store.registrant('1000001')?.invites).toEqual([]);
  });

  it('serialises racing writes: 25 concurrent registrations, 25 lines, 25 distinct ids and tokens', async () => {
    const store = await fresh();
    const data = { fullName: 'Race Person', telegram: 'racer', age: 18 };
    const made = await Promise.all(
      Array.from({ length: 25 }, () => store.write((w) => createRegistrant(w, data, { locale: 'en' }))),
    );
    expect(new Set(made.map((r) => r.id)).size).toBe(25);
    expect(new Set(made.map((r) => r.token)).size).toBe(25);
    expect(store.registrants()).toHaveLength(25);
    expect(store.registrantsByTelegram('RACER')).toHaveLength(25);
    expect(lines()).toHaveLength(25);
  });

  it('refuses reads before ready()', () => {
    const store = new GrantFestStore(file);
    expect(() => store.registrants()).toThrow(/ready/);
  });
});

describe('GrantFestStore — indexes', () => {
  it('moves a registrant between Telegram-account and handle indexes when they change', async () => {
    const store = await fresh();
    await store.write((w) => w.putRegistrant(reg('1000001', { telegram: 'OldName', tgUserId: 111 })));
    await store.write((w) => w.putRegistrant(reg('1000001', { telegram: 'NewName', tgUserId: 222 })));
    expect(store.registrantsByTgUserId(111)).toEqual([]);
    expect(store.registrantsByTgUserId(222).map((r) => r.id)).toEqual(['1000001']);
    expect(store.registrantsByTelegram('oldname')).toEqual([]);
    expect(store.registrantsByTelegram('NEWNAME').map((r) => r.id)).toEqual(['1000001']);
  });

  it('finds the owner of an invite link, current or historical', async () => {
    const store = await fresh();
    const invite = (link: string) => ({
      link,
      name: '1000001',
      createdAt: '2026-10-10T10:00:00.000Z',
      expiresAt: '2026-10-13T10:00:00.000Z',
    });
    await store.write((w) =>
      w.putRegistrant(
        reg('1000001', {
          invites: [{ ...invite('https://t.me/+old'), revokedAt: '2026-10-10T11:00:00.000Z' }, invite('https://t.me/+new')],
        }),
      ),
    );
    expect(store.registrantByInviteLink('https://t.me/+old')?.id).toBe('1000001');
    expect(store.registrantByInviteLink('https://t.me/+new')?.id).toBe('1000001');
    expect(store.registrantByInviteLink('https://t.me/+nobody')).toBeUndefined();
  });

  it('issues increasing prepare ids above the floor, and keeps increasing after a reload', async () => {
    const a = await fresh();
    const first = await a.write((w) => {
      const id = w.nextPrepareId();
      w.putTxn(txn('5001', '1000001', id));
      return id;
    });
    expect(first).toBeGreaterThan(100_000);
    const second = await a.write((w) => {
      const id = w.nextPrepareId();
      w.putTxn(txn('5002', '1000001', id));
      return id;
    });
    expect(second).toBe(first + 1);

    const b = await fresh();
    const third = await b.write((w) => w.nextPrepareId());
    expect(third).toBe(second + 1);
    expect(b.txnsFor('1000001').map((t) => t.clickTransId)).toEqual(['5001', '5002']);
    expect(b.txnByPrepareId(first)?.clickTransId).toBe('5001');
  });

  it('refuses a prepare id that another transaction already holds', async () => {
    const store = await fresh();
    await store.write((w) => w.putTxn(txn('5001', '1000001', 100_001)));
    await expect(store.write((w) => w.putTxn(txn('5002', '1000001', 100_001)))).rejects.toThrow(/already used/);
    // Re-putting the same transaction under its own prepare id is an update, not a clash.
    await store.write((w) => w.putTxn(txn('5001', '1000001', 100_001, { status: 'completed' })));
    expect(store.txn('5001')?.status).toBe('completed');
  });
});

describe('openStore', () => {
  it('returns one instance per resolved path', () => {
    const a = openStore(file);
    const b = openStore(path.join(dir, '.', 'grantfest.jsonl'));
    expect(a).toBe(b);
    expect(openStore(path.join(dir, 'other.jsonl'))).not.toBe(a);
  });
});

import 'server-only';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { dataDir } from './env';
import { handleKey } from './handle';
import { isAccessToken, isRegistrantId } from './ids';
import type { ClickTxn, Registrant } from './types';

/**
 * The Grant Fest database: one append-only JSONL file, replayed into memory.
 *
 * Why a file and not the Google Sheet the camp used: a payment is money, and
 * the write that records it has to be durable before we tell Click "done".
 * A local append + fsync is that, with no network in the way. Registrations
 * number in the hundreds, so the whole history fits in memory many times over.
 *
 * Format: every committed write is ONE line,
 *
 *   {"at":"2026-10-10T09:15:02.311Z","regs":[Registrant…],"txns":[ClickTxn…]}
 *
 * so a write that touches a transaction and a registrant together (Click's
 * Complete) is atomic: a crash mid-append tears that one line, and the loader
 * drops a torn final line whole. Replay is last-write-wins per key.
 *
 * Concurrency: writes are serialised through a promise chain. A write callback
 * is SYNCHRONOUS and sees its own staged changes over the committed state; the
 * batch is appended and fsynced, and only then applied to memory. So nothing a
 * caller reads can be ahead of the disk. Never call the network from inside a
 * write — do it before, or after, with a fresh write.
 *
 * Reads hand out structuredClone copies. Mutating one changes nothing until it
 * is passed back through `putRegistrant` / `putTxn` inside a write.
 */

type Batch = { at: string; regs?: Registrant[]; txns?: ClickTxn[] };

/** Prepare ids start above this, so they never look like a small count. */
const PREPARE_ID_FLOOR = 100_000;

export interface StoreReader {
  registrant(id: string): Registrant | undefined;
  registrantByToken(token: string): Registrant | undefined;
  /** Case-insensitive, every registration that typed this handle. */
  registrantsByTelegram(handle: string): Registrant[];
  /** Every registration the bot has linked to this Telegram account. */
  registrantsByTgUserId(tgUserId: number): Registrant[];
  /** The registration that owns this invite link (current or historical). */
  registrantByInviteLink(link: string): Registrant | undefined;
  /** All registrations, oldest first. */
  registrants(): Registrant[];
  txn(clickTransId: string): ClickTxn | undefined;
  txnByPrepareId(prepareId: number): ClickTxn | undefined;
  /** A registrant's Click transactions, oldest first. */
  txnsFor(registrantId: string): ClickTxn[];
}

export interface StoreWriter extends StoreReader {
  /** Insert or replace by `id`. Throws if the token belongs to someone else. */
  putRegistrant(r: Registrant): void;
  /** Insert or replace by `clickTransId`. Throws if the prepare id belongs to another txn. */
  putTxn(t: ClickTxn): void;
  /** A fresh, unique, increasing `merchant_prepare_id`. */
  nextPrepareId(): number;
}

const clone = <T>(value: T): T => structuredClone(value);

function addTo<K>(index: Map<K, Set<string>>, key: K, value: string) {
  let set = index.get(key);
  if (!set) index.set(key, (set = new Set()));
  set.add(value);
}

function removeFrom<K>(index: Map<K, Set<string>>, key: K, value: string) {
  const set = index.get(key);
  if (!set) return;
  set.delete(value);
  if (set.size === 0) index.delete(key);
}

const byCreated = (a: Registrant, b: Registrant) =>
  a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1;

const byPrepare = (a: ClickTxn, b: ClickTxn) => a.prepareId - b.prepareId;

function assertRegistrant(r: Registrant) {
  if (!isRegistrantId(r.id)) throw new Error(`store: bad registrant id ${JSON.stringify(r.id)}`);
  if (!isAccessToken(r.token)) throw new Error(`store: bad token on registrant ${r.id}`);
  if (typeof r.telegram !== 'string' || !r.telegram) throw new Error(`store: registrant ${r.id} has no handle`);
  if (!Array.isArray(r.invites)) throw new Error(`store: registrant ${r.id} has no invites array`);
  if (r.status !== 'paid' && r.status !== 'unpaid') throw new Error(`store: registrant ${r.id} bad status`);
  if (!Number.isFinite(r.amount) || r.amount <= 0) throw new Error(`store: registrant ${r.id} bad amount`);
}

function assertTxn(t: ClickTxn) {
  if (typeof t.clickTransId !== 'string' || !/^\d{1,20}$/.test(t.clickTransId)) {
    throw new Error(`store: bad click_trans_id ${JSON.stringify(t.clickTransId)}`);
  }
  if (!isRegistrantId(t.registrantId)) throw new Error(`store: txn ${t.clickTransId} bad registrant id`);
  if (!Number.isSafeInteger(t.prepareId) || t.prepareId <= 0) {
    throw new Error(`store: txn ${t.clickTransId} bad prepare id`);
  }
}

function isBatch(value: unknown): value is Batch {
  if (!value || typeof value !== 'object') return false;
  const b = value as Batch;
  return (
    typeof b.at === 'string' &&
    (b.regs === undefined || Array.isArray(b.regs)) &&
    (b.txns === undefined || Array.isArray(b.txns))
  );
}

function isThenable(value: unknown): boolean {
  return Boolean(value && typeof (value as { then?: unknown }).then === 'function');
}

export class GrantFestStore implements StoreReader {
  readonly file: string;

  private regs = new Map<string, Registrant>();
  private txns = new Map<string, ClickTxn>();
  private tokenIndex = new Map<string, string>();
  private handleIndex = new Map<string, Set<string>>();
  private tgUserIndex = new Map<number, Set<string>>();
  private inviteIndex = new Map<string, string>();
  private prepareIndex = new Map<number, string>();
  private txnsByRegistrant = new Map<string, Set<string>>();
  private maxPrepareId = 0;

  /** Committed byte length of the file — where a failed append is rolled back to. */
  private bytes = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private loading: Promise<void> | null = null;
  private loaded = false;

  constructor(file: string) {
    this.file = file;
  }

  /** Loads the file once. Safe to call any number of times. */
  ready(): Promise<void> {
    this.loading ??= this.load().catch((err) => {
      this.loading = null;
      throw err;
    });
    return this.loading;
  }

  private async load(): Promise<void> {
    await fsp.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });

    let buf: Buffer;
    try {
      buf = await fsp.readFile(this.file);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      buf = Buffer.alloc(0);
    }

    let end = buf.length;
    if (end > 0 && buf[end - 1] !== 0x0a) {
      // The final line has no newline: either a crash tore it mid-append, or
      // somebody saved the file in an editor that strips the trailing newline.
      // A tail that parses is the second case and is kept; anything else was
      // never acknowledged to anybody and is set aside, not silently lost.
      const cut = buf.lastIndexOf(0x0a) + 1;
      const tail = buf.subarray(cut).toString('utf8');
      let intact = false;
      try {
        intact = isBatch(JSON.parse(tail));
      } catch {
        intact = false;
      }
      if (intact) {
        await fsp.appendFile(this.file, '\n');
        buf = Buffer.concat([buf, Buffer.from('\n')]);
        end = buf.length;
      } else {
        const aside = `${this.file}.torn-${Date.now()}`;
        await fsp.writeFile(aside, buf.subarray(cut), { mode: 0o600 });
        await fsp.truncate(this.file, cut);
        console.error(`[grantfest] store: set aside a torn final line (${end - cut} bytes) as ${aside}`);
        end = cut;
      }
    }
    this.bytes = end;

    const lines = buf.subarray(0, end).toString('utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (!raw.trim()) continue;
      let batch: unknown;
      try {
        batch = JSON.parse(raw);
      } catch {
        console.error(`[grantfest] store: skipping unparseable line ${i + 1} of ${this.file}`);
        continue;
      }
      if (!isBatch(batch)) {
        console.error(`[grantfest] store: skipping malformed line ${i + 1} of ${this.file}`);
        continue;
      }
      this.applyBatch(batch);
    }
    this.loaded = true;
  }

  private applyBatch(batch: Batch) {
    for (const t of batch.txns ?? []) this.applyTxn(t);
    for (const r of batch.regs ?? []) this.applyRegistrant(r);
  }

  private applyRegistrant(r: Registrant) {
    const prev = this.regs.get(r.id);
    if (prev) this.unindexRegistrant(prev);
    this.regs.set(r.id, r);
    this.tokenIndex.set(r.token, r.id);
    addTo(this.handleIndex, handleKey(r.telegram), r.id);
    if (typeof r.tgUserId === 'number') addTo(this.tgUserIndex, r.tgUserId, r.id);
    for (const invite of r.invites) this.inviteIndex.set(invite.link, r.id);
  }

  private unindexRegistrant(r: Registrant) {
    if (this.tokenIndex.get(r.token) === r.id) this.tokenIndex.delete(r.token);
    removeFrom(this.handleIndex, handleKey(r.telegram), r.id);
    if (typeof r.tgUserId === 'number') removeFrom(this.tgUserIndex, r.tgUserId, r.id);
    for (const invite of r.invites) {
      if (this.inviteIndex.get(invite.link) === r.id) this.inviteIndex.delete(invite.link);
    }
  }

  private applyTxn(t: ClickTxn) {
    const prev = this.txns.get(t.clickTransId);
    if (prev) {
      if (this.prepareIndex.get(prev.prepareId) === prev.clickTransId) this.prepareIndex.delete(prev.prepareId);
      removeFrom(this.txnsByRegistrant, prev.registrantId, prev.clickTransId);
    }
    this.txns.set(t.clickTransId, t);
    this.prepareIndex.set(t.prepareId, t.clickTransId);
    addTo(this.txnsByRegistrant, t.registrantId, t.clickTransId);
    if (t.prepareId > this.maxPrepareId) this.maxPrepareId = t.prepareId;
  }

  private assertLoaded() {
    if (!this.loaded) throw new Error('GrantFestStore: read before ready() — use `await getStore()`');
  }

  /* ── Reads ─────────────────────────────────────────────────────────────── */

  registrant(id: string): Registrant | undefined {
    this.assertLoaded();
    const r = this.regs.get(id);
    return r && clone(r);
  }

  registrantByToken(token: string): Registrant | undefined {
    this.assertLoaded();
    const id = this.tokenIndex.get(token);
    return id === undefined ? undefined : this.registrant(id);
  }

  registrantsByTelegram(handle: string): Registrant[] {
    this.assertLoaded();
    return this.many(this.handleIndex.get(handleKey(handle)));
  }

  registrantsByTgUserId(tgUserId: number): Registrant[] {
    this.assertLoaded();
    return this.many(this.tgUserIndex.get(tgUserId));
  }

  registrantByInviteLink(link: string): Registrant | undefined {
    this.assertLoaded();
    const id = this.inviteIndex.get(link);
    return id === undefined ? undefined : this.registrant(id);
  }

  registrants(): Registrant[] {
    this.assertLoaded();
    return [...this.regs.values()].sort(byCreated).map(clone);
  }

  txn(clickTransId: string): ClickTxn | undefined {
    this.assertLoaded();
    const t = this.txns.get(clickTransId);
    return t && clone(t);
  }

  txnByPrepareId(prepareId: number): ClickTxn | undefined {
    this.assertLoaded();
    const id = this.prepareIndex.get(prepareId);
    return id === undefined ? undefined : this.txn(id);
  }

  txnsFor(registrantId: string): ClickTxn[] {
    this.assertLoaded();
    const ids = this.txnsByRegistrant.get(registrantId);
    if (!ids) return [];
    return [...ids].map((id) => this.txns.get(id)!).sort(byPrepare).map(clone);
  }

  private many(ids: Set<string> | undefined): Registrant[] {
    if (!ids) return [];
    return [...ids].map((id) => this.regs.get(id)!).sort(byCreated).map(clone);
  }

  /* ── Writes ────────────────────────────────────────────────────────────── */

  /**
   * Run `fn` against a staging overlay and commit what it staged as one
   * durable line. Serialised: no two writes interleave. Resolves with `fn`'s
   * return value once the batch is on disk and in memory. If `fn` throws,
   * nothing is written and the promise rejects with that error.
   */
  write<T>(fn: (w: StoreWriter) => T): Promise<T> {
    const run = async (): Promise<T> => {
      await this.ready();

      const regs = new Map<string, Registrant>();
      const txns = new Map<string, ClickTxn>();
      let prepare = Math.max(this.maxPrepareId, PREPARE_ID_FLOOR);

      const reg = (id: string) => regs.get(id) ?? this.regs.get(id);
      const txn = (id: string) => txns.get(id) ?? this.txns.get(id);

      /** Committed candidates from an index, re-checked against staged versions, plus staged matches. */
      const mergedRegs = (ids: Iterable<string> | undefined, match: (r: Registrant) => boolean) => {
        const out = new Map<string, Registrant>();
        for (const id of ids ?? []) {
          const r = reg(id);
          if (r && match(r)) out.set(id, r);
        }
        for (const r of regs.values()) if (match(r)) out.set(r.id, r);
        return [...out.values()].sort(byCreated).map(clone);
      };

      const writer: StoreWriter = {
        registrant: (id) => {
          const r = reg(id);
          return r && clone(r);
        },
        registrantByToken: (token) => {
          const committed = this.tokenIndex.get(token);
          return mergedRegs(committed === undefined ? [] : [committed], (r) => r.token === token)[0];
        },
        registrantsByTelegram: (handle) => {
          const key = handleKey(handle);
          return mergedRegs(this.handleIndex.get(key), (r) => handleKey(r.telegram) === key);
        },
        registrantsByTgUserId: (tgUserId) =>
          mergedRegs(this.tgUserIndex.get(tgUserId), (r) => r.tgUserId === tgUserId),
        registrantByInviteLink: (link) => {
          const committed = this.inviteIndex.get(link);
          return mergedRegs(committed === undefined ? [] : [committed], (r) =>
            r.invites.some((i) => i.link === link),
          )[0];
        },
        registrants: () => {
          const all = new Map(this.regs);
          for (const [id, r] of regs) all.set(id, r);
          return [...all.values()].sort(byCreated).map(clone);
        },
        txn: (id) => {
          const t = txn(id);
          return t && clone(t);
        },
        txnByPrepareId: (prepareId) => {
          for (const t of txns.values()) if (t.prepareId === prepareId) return clone(t);
          const id = this.prepareIndex.get(prepareId);
          if (id === undefined) return undefined;
          const t = txn(id);
          return t && t.prepareId === prepareId ? clone(t) : undefined;
        },
        txnsFor: (registrantId) => {
          const out = new Map<string, ClickTxn>();
          for (const id of this.txnsByRegistrant.get(registrantId) ?? []) {
            const t = txn(id);
            if (t && t.registrantId === registrantId) out.set(id, t);
          }
          for (const t of txns.values()) if (t.registrantId === registrantId) out.set(t.clickTransId, t);
          return [...out.values()].sort(byPrepare).map(clone);
        },
        putRegistrant: (r) => {
          assertRegistrant(r);
          const owner = writer.registrantByToken(r.token);
          if (owner && owner.id !== r.id) throw new Error(`store: token collision on registrant ${r.id}`);
          regs.set(r.id, clone(r));
        },
        putTxn: (t) => {
          assertTxn(t);
          const other = writer.txnByPrepareId(t.prepareId);
          if (other && other.clickTransId !== t.clickTransId) {
            throw new Error(`store: prepare id ${t.prepareId} already used`);
          }
          txns.set(t.clickTransId, clone(t));
        },
        nextPrepareId: () => ++prepare,
      };

      const result = fn(writer);
      if (isThenable(result)) {
        throw new Error('GrantFestStore.write: the callback must be synchronous');
      }
      if (regs.size === 0 && txns.size === 0) return result;

      const batch: Batch = { at: new Date().toISOString() };
      if (regs.size) batch.regs = [...regs.values()];
      if (txns.size) batch.txns = [...txns.values()];
      await this.append(`${JSON.stringify(batch)}\n`);
      this.applyBatch(batch);
      return result;
    };

    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Append + fsync. On any failure the file is cut back to its last committed length. */
  private async append(text: string): Promise<void> {
    const fh = await fsp.open(this.file, 'a', 0o600);
    try {
      await fh.appendFile(text, 'utf8');
      await fh.sync();
    } catch (err) {
      await fh.truncate(this.bytes).catch(() => undefined);
      throw err;
    } finally {
      await fh.close().catch(() => undefined);
    }
    this.bytes += Buffer.byteLength(text, 'utf8');
  }
}

/* ── The process-wide instance ─────────────────────────────────────────── */

/**
 * On globalThis, not in module scope: Next bundles route handlers and server
 * components into separate module graphs, and dev-mode HMR re-evaluates
 * modules. Two instances over one file would each hold their own write queue,
 * which is exactly the interleaving the queue exists to prevent.
 */
const REGISTRY = Symbol.for('ucraft.grantfest.store');

type Registry = Map<string, GrantFestStore>;

function registry(): Registry {
  const g = globalThis as typeof globalThis & { [REGISTRY]?: Registry };
  return (g[REGISTRY] ??= new Map());
}

/** The store for an explicit file. Tests use this with a temp path. */
export function openStore(file: string): GrantFestStore {
  const key = path.resolve(file);
  const reg = registry();
  let store = reg.get(key);
  if (!store) reg.set(key, (store = new GrantFestStore(key)));
  return store;
}

export function storeFile(): string {
  return path.join(dataDir(), 'grantfest.jsonl');
}

/** The live store, loaded. `const store = await getStore()` then read synchronously. */
export async function getStore(): Promise<GrantFestStore> {
  const store = openStore(storeFile());
  await store.ready();
  return store;
}

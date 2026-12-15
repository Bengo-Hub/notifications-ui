import type { PaginatedResponse } from '@/lib/api/templates';
import type { WhatsAppConversation, WhatsAppMessage, WhatsAppMessagePage } from '@/lib/api/whatsapp-inbox';

type ConversationPage = PaginatedResponse<WhatsAppConversation>;

// The copy of the WhatsApp inbox kept on this device (IndexedDB), for staff who switched it on
// here. One database per workspace and person. The choice and the list of databases live in
// localStorage, so signing out, or another person signing in, can remove every copy.

const PREFIX = 'vx-wa-inbox';
const REGISTRY_KEY = `${PREFIX}:devices`;
const MESSAGES = 'messages';
const META = 'meta';
const BY_THREAD = 'by_thread';

/** Marks a cursor for messages that only this device still has. */
const DEVICE_CURSOR = 'device:';

interface StoredMessage extends WhatsAppMessage {
    conversation_id: string;
    /** created_at in milliseconds, for the thread index. */
    at: number;
}

export interface DeviceScope {
    tenantId: string;
    userId: string;
}

const dbName = (s: DeviceScope) => `${PREFIX}:${s.tenantId}:${s.userId}`;

function registry(): string[] {
    try {
        const v = JSON.parse(localStorage.getItem(REGISTRY_KEY) ?? '[]');
        return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch {
        return [];
    }
}

const listeners = new Set<() => void>();

function saveRegistry(names: string[]) {
    try {
        if (names.length) localStorage.setItem(REGISTRY_KEY, JSON.stringify(names));
        else localStorage.removeItem(REGISTRY_KEY);
    } catch {
        /* storage blocked: the copy stays off */
    }
    listeners.forEach((l) => l());
}

/** Calls back when the copy is switched on or off, in this tab or another. */
export function onDeviceCopyChange(listener: () => void): () => void {
    const fromOtherTab = (e: StorageEvent) => {
        if (e.key === REGISTRY_KEY || e.key === null) listener();
    };
    listeners.add(listener);
    window.addEventListener('storage', fromOtherTab);
    return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', fromOtherTab);
    };
}

/**
 * Marks a name in the list whose removal has started. Every tab then sees the copy as off, so none
 * writes to it again, and a removal that failed is tried again later.
 */
const LEAVING = '-';

/** Whether this person keeps the inbox on this device. */
export function deviceCopyOn(scope: DeviceScope): boolean {
    return typeof indexedDB !== 'undefined' && registry().includes(dbName(scope));
}

const open = new Map<string, Promise<IDBDatabase>>();

function database(scope: DeviceScope): Promise<IDBDatabase> {
    const name = dbName(scope);
    const existing = open.get(name);
    if (existing) return existing;
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => {
            req.result.createObjectStore(MESSAGES, { keyPath: 'id' }).createIndex(BY_THREAD, ['conversation_id', 'at', 'id']);
            req.result.createObjectStore(META);
        };
        req.onsuccess = () => {
            const db = req.result;
            // Another tab is removing the copy: let go of it, or the removal waits for this tab.
            db.onversionchange = () => {
                db.close();
                open.delete(name);
            };
            db.onclose = () => open.delete(name);
            resolve(db);
        };
        req.onerror = () => reject(req.error);
    });
    open.set(name, opening);
    opening.catch(() => open.delete(name));
    return opening;
}

function finished(tx: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}

function result<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function remove(name: string): Promise<void> {
    saveRegistry([...registry().filter((n) => n !== name && n !== LEAVING + name), LEAVING + name]);
    const held = open.get(name);
    open.delete(name);
    if (held) await held.then((db) => db.close(), () => undefined);
    await new Promise<void>((resolve, reject) => {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
        // Other tabs close on versionchange, so a block clears by itself and onsuccess follows.
    });
    saveRegistry(registry().filter((n) => n !== LEAVING + name));
}

/** Switches the copy on for this person on this device. */
export function turnDeviceCopyOn(scope: DeviceScope) {
    saveRegistry([...new Set([...registry(), dbName(scope)])]);
}

/**
 * Removes the copies on this device: all of them, or all but the one given (another person signed
 * in). A name leaves the list only once its database is gone, so a failed removal is tried again
 * the next time.
 */
export async function removeDeviceCopies(keep?: DeviceScope): Promise<void> {
    if (typeof indexedDB === 'undefined') return;
    const kept = keep ? dbName(keep) : '';
    for (const entry of registry().filter((n) => n !== kept)) {
        await remove(entry.startsWith(LEAVING) ? entry.slice(LEAVING.length) : entry);
    }
}

/** Switches the copy off for this person and removes it. */
export const turnDeviceCopyOff = (scope: DeviceScope) => remove(dbName(scope));

/** Stores messages, replacing older states of the same ones, and the feed cursor when given. */
export async function saveMessages(
    scope: DeviceScope,
    messages: (WhatsAppMessage & { conversation_id: string })[],
    cursor?: string
): Promise<void> {
    if (!deviceCopyOn(scope)) return;
    const db = await database(scope);
    if (!deviceCopyOn(scope)) return; // switched off while the database opened
    const tx = db.transaction([MESSAGES, META], 'readwrite');
    const store = tx.objectStore(MESSAGES);
    for (const m of messages) store.put({ ...m, at: Date.parse(m.created_at) } satisfies StoredMessage);
    if (cursor) tx.objectStore(META).put(cursor, 'cursor');
    await finished(tx);
}

/** Where the feed stopped last time; empty for a new copy. */
export async function syncCursor(scope: DeviceScope): Promise<string> {
    const tx = (await database(scope)).transaction(META, 'readonly');
    return ((await result(tx.objectStore(META).get('cursor'))) as string | undefined) ?? '';
}

/** The first page of the conversation list, for when there is no connection. */
export async function saveConversations(scope: DeviceScope, page: ConversationPage): Promise<void> {
    if (!deviceCopyOn(scope)) return;
    const db = await database(scope);
    if (!deviceCopyOn(scope)) return;
    const tx = db.transaction(META, 'readwrite');
    tx.objectStore(META).put(page, 'conversations');
    await finished(tx);
}

export async function readConversations(scope: DeviceScope): Promise<ConversationPage | undefined> {
    const tx = (await database(scope)).transaction(META, 'readonly');
    return (await result(tx.objectStore(META).get('conversations'))) as ConversationPage | undefined;
}

export const isDeviceCursor = (cursor: string) => cursor.startsWith(DEVICE_CURSOR);

/** The cursor that continues a thread on this device after the server has no older messages. */
export const deviceCursorAfter = (oldest: WhatsAppMessage) => `${DEVICE_CURSOR}${Date.parse(oldest.created_at)}:${oldest.id}`;

/**
 * One page of a thread from this device, shaped like the server's: oldest first, up to limit
 * messages older than the cursor (this module's, or the server's message id), or the newest ones
 * without a cursor.
 */
export async function readThread(scope: DeviceScope, conversationId: string, cursor = '', limit = 40): Promise<WhatsAppMessagePage> {
    const tx = (await database(scope)).transaction(MESSAGES, 'readonly');
    let upper: IDBValidKey = [conversationId, []]; // an array sorts after every number: no upper limit
    if (isDeviceCursor(cursor)) {
        const [at, id] = cursor.slice(DEVICE_CURSOR.length).split(':');
        upper = [conversationId, Number(at), id];
    } else if (cursor) {
        const m = (await result(tx.objectStore(MESSAGES).get(cursor))) as StoredMessage | undefined;
        if (!m) throw new Error('This message is not on this device');
        upper = [conversationId, m.at, m.id];
    }
    const range = IDBKeyRange.bound([conversationId], upper, false, true);
    const rows = await new Promise<StoredMessage[]>((resolve, reject) => {
        const out: StoredMessage[] = [];
        const req = tx.objectStore(MESSAGES).index(BY_THREAD).openCursor(range, 'prev');
        req.onsuccess = () => {
            const c = req.result;
            if (!c || out.length > limit) return resolve(out);
            out.push(c.value as StoredMessage);
            c.continue();
        };
        req.onerror = () => reject(req.error);
    });
    const more = rows.length > limit;
    const page = rows.slice(0, limit).reverse();
    return { data: page, has_more: more, next_before: more ? deviceCursorAfter(page[0]) : undefined };
}

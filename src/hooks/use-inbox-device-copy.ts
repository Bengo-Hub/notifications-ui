'use client';

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { whatsappInboxApi } from '@/lib/api/whatsapp-inbox';
import { deviceCopyOn, onDeviceCopyChange, removeDeviceCopies, saveMessages, syncCursor, turnDeviceCopyOff, type DeviceScope } from '@/lib/inbox-device-store';
import { useAuthStore } from '@/store/auth';
import { useTenantFilterStore } from '@/store/tenant-filter';

/** Pages fetched in one run (100 messages each). A longer history continues on the next run. */
const MAX_PAGES = 50;

/**
 * Whose inbox copy this device may keep: the signed-in person's, for their own workspace. Null
 * while a platform owner is looking at another business, whose messages must not stay here.
 */
export function useDeviceScope(): DeviceScope | null {
    const userId = useAuthStore((s) => s.user?.id);
    const tenantId = useAuthStore((s) => s.user?.tenantId);
    const actingAs = useTenantFilterStore((s) => s.selectedTenant?.id);
    return useMemo(
        () => (userId && tenantId && (!actingAs || actingAs === tenantId) ? { tenantId, userId } : null),
        [userId, tenantId, actingAs]
    );
}

/** The scope when the copy is switched on here, else null. */
export function useDeviceCopy(): DeviceScope | null {
    const scope = useDeviceScope();
    const read = useCallback(() => !!scope && deviceCopyOn(scope), [scope]);
    const on = useSyncExternalStore(onDeviceCopyChange, read, () => false);
    return on ? scope : null;
}

/**
 * Keeps the copy up to date while the inbox is open. The query sits under the inbox key, so every
 * live event and reconnect runs it again; it does not poll.
 */
export function useDeviceSync(queryRoot: readonly unknown[]) {
    const scope = useDeviceCopy();
    const tenantId = useAuthStore((s) => s.user?.tenantId);
    const userId = useAuthStore((s) => s.user?.id);

    // Copies left by another person who used this device go as soon as the inbox opens, also when
    // this person keeps none.
    useEffect(() => {
        if (tenantId && userId) {
            removeDeviceCopies({ tenantId, userId }).catch((err) => console.warn('inbox copy on this device:', err));
        }
    }, [tenantId, userId]);

    return useQuery({
        queryKey: [...queryRoot, 'device-sync', scope?.tenantId, scope?.userId] as const,
        queryFn: async ({ signal }) => {
            let cursor = await syncCursor(scope!);
            // A live event starts a new run, which goes on from the last page this one stored.
            for (let page = 0; page < MAX_PAGES && !signal.aborted; page++) {
                const res = await whatsappInboxApi.sync(cursor).catch(async (err) => {
                    // The server says this person may no longer read the inbox: the copy goes too.
                    if (err?.response?.status === 403) await turnDeviceCopyOff(scope!);
                    throw err;
                });
                cursor = res.next_after ?? cursor;
                await saveMessages(scope!, res.data, cursor);
                if (!res.has_more) break;
            }
            return Date.now();
        },
        enabled: !!scope,
        staleTime: 0,
    });
}

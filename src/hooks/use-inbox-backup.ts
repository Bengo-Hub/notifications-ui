'use client';

import { useQuery } from '@tanstack/react-query';
import { useDeviceScope } from '@/hooks/use-inbox-device-copy';
import { useMe } from '@/hooks/useMe';
import { inboxBackupApi } from '@/lib/api/whatsapp-inbox';

export const inboxBackupKey = ['whatsapp-inbox-backup'] as const;

/**
 * Whether this person may manage the backup: an owner or admin, in their own workspace. A platform
 * owner looking at another business may not, because the Drive has to belong to that business.
 */
export function useCanManageBackup(): boolean {
    const { hasRole } = useMe();
    return !!useDeviceScope() && (hasRole('admin') || hasRole('owner'));
}

export function useInboxBackup() {
    const allowed = useCanManageBackup();
    return useQuery({ queryKey: inboxBackupKey, queryFn: inboxBackupApi.status, enabled: allowed, staleTime: 5 * 60_000 });
}

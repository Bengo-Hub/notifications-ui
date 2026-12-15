'use client';

import { Switch } from '@/components/ui/base';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useDeviceCopy, useDeviceScope, useDeviceSync } from '@/hooks/use-inbox-device-copy';
import { whatsappInboxKeys } from '@/hooks/use-whatsapp-inbox';
import type { PaginatedResponse } from '@/lib/api/templates';
import type { WhatsAppConversation } from '@/lib/api/whatsapp-inbox';
import { saveConversations, turnDeviceCopyOff, turnDeviceCopyOn } from '@/lib/inbox-device-store';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useState } from 'react';

/** "Keep messages on this device": off until someone switches it on here. */
export function DeviceCopySetting() {
    const scope = useDeviceScope();
    const on = !!useDeviceCopy();
    const sync = useDeviceSync(whatsappInboxKeys.all());
    const qc = useQueryClient();
    const { confirm, dialog } = useConfirm();
    const [problem, setProblem] = useState('');

    if (!scope) return null;

    const change = async (next: boolean) => {
        setProblem('');
        const { ok } = await confirm(
            next
                ? {
                      title: 'Keep messages on this device?',
                      description:
                          'Customer messages will be stored in this browser, so you can read them without a connection. Use this only on a device you trust. Signing out removes them.',
                      confirmLabel: 'Keep messages',
                  }
                : {
                      title: 'Remove messages from this device?',
                      description: 'The copy in this browser is deleted. Messages that only this device still has cannot be brought back.',
                      confirmLabel: 'Remove',
                      tone: 'destructive',
                  }
        );
        if (!ok) return;
        if (next) {
            turnDeviceCopyOn(scope);
            // The list on screen was loaded before the copy was on. Later loads store themselves.
            const list = qc
                .getQueriesData<InfiniteData<PaginatedResponse<WhatsAppConversation>>>({ queryKey: [...whatsappInboxKeys.all(), 'pages'] })
                .find(([key]) => !(key[2] as { search?: string }).search)?.[1]?.pages[0];
            if (list) await saveConversations(scope, list).catch((err) => console.warn('inbox copy on this device:', err));
            // Asks the browser not to clear the copy when the disk is nearly full. It may refuse.
            navigator.storage?.persist?.().catch(() => undefined);
            return;
        }
        try {
            await turnDeviceCopyOff(scope);
        } catch {
            setProblem('The copy could not be removed. Sign out to try again.');
        }
    };

    const state = problem || (!on ? 'Off' : sync.isError ? 'Not up to date. It will try again.' : sync.isFetching ? 'Updating' : 'Up to date');

    return (
        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5">
            <div className="min-w-0 text-xs">
                <p className="font-medium">Keep messages on this device</p>
                <p role="status" className={problem ? 'text-destructive' : 'text-muted-foreground'}>
                    {state}
                </p>
            </div>
            <Switch checked={on} onCheckedChange={change} label="Keep messages on this device" />
            {dialog}
        </div>
    );
}

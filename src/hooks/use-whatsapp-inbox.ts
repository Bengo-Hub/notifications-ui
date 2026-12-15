'use client';

import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDeviceCopy } from '@/hooks/use-inbox-device-copy';
import { whatsappInboxApi, type WhatsAppMessagePage } from '@/lib/api/whatsapp-inbox';
import { deviceCursorAfter, isDeviceCursor, readConversations, readThread, saveConversations, saveMessages } from '@/lib/inbox-device-store';

// No polling: the inbox WebSocket (use-whatsapp-inbox-stream.ts) pushes every new message, reply,
// status change and mark read, and refetches everything after a reconnect.

const THREAD_PAGE_SIZE = 40;

export const whatsappInboxKeys = {
    all: () => ['whatsapp-conversations'] as const,
    conversation: (conversationId: string) => [...whatsappInboxKeys.all(), conversationId, 'detail'] as const,
    messages: (conversationId: string) => [...whatsappInboxKeys.all(), conversationId, 'messages'] as const,
};

/** No answer from the server, or a gateway that could not reach it: the copy on this device may stand in. */
function unreachable(err: unknown): boolean {
    const e = err as { isAxiosError?: boolean; response?: { status?: number } };
    if (!e?.isAxiosError) return false;
    return !e.response || [502, 503, 504].includes(e.response.status ?? 0);
}

/** Writing the copy must never break the inbox (a full disk, private browsing). */
const quietly = (p: Promise<unknown>) => p.catch((err) => console.warn('inbox copy on this device:', err));

/** The conversation list in pages of pageSize ("Show more" calls fetchNextPage). */
export function useConversationPages(search: string, pageSize = 30) {
    const device = useDeviceCopy();
    return useInfiniteQuery({
        queryKey: [...whatsappInboxKeys.all(), 'pages', { search, pageSize }] as const,
        queryFn: async ({ pageParam }) => {
            const first = pageParam === 1 && !search;
            try {
                const page = await whatsappInboxApi.listConversations({ page: pageParam, limit: pageSize, search: search || undefined });
                if (device && first) await quietly(saveConversations(device, page));
                return page;
            } catch (err) {
                const kept = device && first && unreachable(err) ? await readConversations(device).catch(() => undefined) : undefined;
                if (kept) return kept;
                throw err;
            }
        },
        // With a copy here the query also runs offline, so it can answer from the copy.
        networkMode: device ? 'always' : 'online',
        initialPageParam: 1,
        getNextPageParam: (last, all) => (all.length * pageSize < last.total ? all.length + 1 : undefined),
        placeholderData: keepPreviousData,
    });
}

/** One conversation for the thread header (window state, name, phone). */
export function useConversation(conversationId?: string) {
    const device = useDeviceCopy();
    return useQuery({
        queryKey: whatsappInboxKeys.conversation(conversationId ?? ''),
        queryFn: async () => {
            try {
                return await whatsappInboxApi.getConversation(conversationId!);
            } catch (err) {
                const kept = device && unreachable(err) ? await readConversations(device).catch(() => undefined) : undefined;
                const found = kept?.data.find((c) => c.id === conversationId);
                if (found) return found;
                throw err;
            }
        },
        networkMode: device ? 'always' : 'online',
        enabled: !!conversationId,
    });
}

/**
 * The thread, newest page first in pages; fetchNextPage loads older messages. Use threadMessages
 * to get one oldest-first list. With a copy on this device, the thread goes on from the copy where
 * the server has no older messages, and reads from it when the server cannot be reached.
 */
export function useThreadMessages(conversationId?: string) {
    const device = useDeviceCopy();
    return useInfiniteQuery({
        queryKey: whatsappInboxKeys.messages(conversationId ?? ''),
        queryFn: async ({ pageParam }) => {
            const id = conversationId!;
            if (isDeviceCursor(pageParam)) {
                // Switched off since the page before: nothing older is left.
                return device ? readThread(device, id, pageParam, THREAD_PAGE_SIZE) : { data: [], has_more: false };
            }
            let page: WhatsAppMessagePage;
            try {
                page = await whatsappInboxApi.listMessagesBefore(id, pageParam, THREAD_PAGE_SIZE);
            } catch (err) {
                if (!device || !unreachable(err)) throw err;
                return readThread(device, id, pageParam, THREAD_PAGE_SIZE).catch(() => {
                    throw err;
                });
            }
            if (!device) return page;
            await quietly(saveMessages(device, page.data.map((m) => ({ ...m, conversation_id: id }))));
            if (page.has_more) return page;
            const oldest = page.data[0];
            const older = oldest ? deviceCursorAfter(oldest) : '';
            const kept = await readThread(device, id, older, oldest ? 1 : THREAD_PAGE_SIZE).catch(() => null);
            if (!kept?.data.length) return page;
            return oldest ? { ...page, has_more: true, next_before: older } : kept;
        },
        networkMode: device ? 'always' : 'online',
        initialPageParam: '',
        getNextPageParam: (last) => (last.has_more ? last.next_before : undefined),
        enabled: !!conversationId,
    });
}

export function useSendReply(conversationId: string) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: string) => whatsappInboxApi.reply(conversationId, body),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: whatsappInboxKeys.all() });
        },
    });
}

export function useMarkRead() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (conversationId: string) => whatsappInboxApi.markRead(conversationId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: whatsappInboxKeys.all() });
        },
    });
}

/** Whether Convert to ticket is offered: the workspace's plan includes ticketing. */
export function useTicketingStatus(enabled = true) {
    return useQuery({
        queryKey: [...whatsappInboxKeys.all(), 'ticketing'] as const,
        queryFn: () => whatsappInboxApi.ticketingStatus(),
        enabled,
        staleTime: 5 * 60_000,
    });
}

/** Turns a customer message (or the conversation's latest one) into a support ticket. */
export function useConvertToTicket(conversationId: string) {
    return useMutation({
        mutationFn: (messageId?: string) => whatsappInboxApi.convertToTicket(conversationId, messageId),
    });
}

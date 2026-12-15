'use client';

import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { whatsappInboxApi } from '@/lib/api/whatsapp-inbox';

// No polling: the inbox WebSocket (use-whatsapp-inbox-stream.ts) pushes every new message, reply,
// status change and mark read, and refetches everything after a reconnect.

const THREAD_PAGE_SIZE = 40;

export const whatsappInboxKeys = {
    all: () => ['whatsapp-conversations'] as const,
    conversation: (conversationId: string) => [...whatsappInboxKeys.all(), conversationId, 'detail'] as const,
    messages: (conversationId: string) => [...whatsappInboxKeys.all(), conversationId, 'messages'] as const,
};

/** The conversation list in pages of pageSize ("Show more" calls fetchNextPage). */
export function useConversationPages(search: string, pageSize = 30) {
    return useInfiniteQuery({
        queryKey: [...whatsappInboxKeys.all(), 'pages', { search, pageSize }] as const,
        queryFn: ({ pageParam }) => whatsappInboxApi.listConversations({ page: pageParam, limit: pageSize, search: search || undefined }),
        initialPageParam: 1,
        getNextPageParam: (last, all) => (all.length * pageSize < last.total ? all.length + 1 : undefined),
        placeholderData: keepPreviousData,
    });
}

/** One conversation for the thread header (window state, name, phone). */
export function useConversation(conversationId?: string) {
    return useQuery({
        queryKey: whatsappInboxKeys.conversation(conversationId ?? ''),
        queryFn: () => whatsappInboxApi.getConversation(conversationId!),
        enabled: !!conversationId,
    });
}

/**
 * The thread, newest page first in pages; fetchNextPage loads older messages. Use threadMessages
 * to get one oldest-first list.
 */
export function useThreadMessages(conversationId?: string) {
    return useInfiniteQuery({
        queryKey: whatsappInboxKeys.messages(conversationId ?? ''),
        queryFn: ({ pageParam }) => whatsappInboxApi.listMessagesBefore(conversationId!, pageParam, THREAD_PAGE_SIZE),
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

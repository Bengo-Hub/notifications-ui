import { apiClient } from './client';
import type { PaginatedResponse } from './templates';

export interface WhatsAppConversation {
    id: string;
    customer_wa_id: string;
    customer_name?: string;
    last_message_at: string;
    last_message_preview?: string;
    unread_count: number;
    window_open: boolean;
    window_expires_at?: string;
}

/**
 * received (inbound), or for replies the delivery state from Meta's status webhooks:
 * sent, delivered, read, failed.
 */
export type WhatsAppMessageStatus = 'received' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | (string & {});

export interface WhatsAppMessage {
    id: string;
    direction: 'inbound' | 'outbound';
    /** Meta's message type: text, image, video, audio, document, sticker, location, contacts... */
    message_type?: string;
    body: string;
    status: WhatsAppMessageStatus;
    created_at: string;
    sent_by_user_id?: string;
}

/** One cursor page of a thread, oldest first; next_before fetches the older page. */
export interface WhatsAppMessagePage {
    data: WhatsAppMessage[];
    has_more: boolean;
    next_before?: string;
}

/** One page of the device feed: the workspace's messages after a cursor, oldest first. */
export interface WhatsAppSyncPage {
    data: (WhatsAppMessage & { conversation_id: string })[];
    next_after?: string;
    has_more: boolean;
}

/** The Google Drive the business connected for its monthly inbox backup. */
export interface InboxBackupStatus {
    /** False while the server has no Google client; nothing can be connected then. */
    available: boolean;
    connected: boolean;
    account?: string;
    connected_at?: string;
    /** Newest month stored, such as "2026-11". */
    last_month?: string;
    last_at?: string;
    problem?: 'reconnect' | 'failed';
}

export const inboxBackupApi = {
    status: () => apiClient.get<InboxBackupStatus>('/api/v1/whatsapp/inbox-backup'),
    connect: () => apiClient.post<{ url: string }>('/api/v1/whatsapp/inbox-backup/google/connect', {}),
    complete: (code: string, state: string) =>
        apiClient.post<InboxBackupStatus>('/api/v1/whatsapp/inbox-backup/google/complete', { code, state }),
    disconnect: () => apiClient.delete<void>('/api/v1/whatsapp/inbox-backup'),
};

/** The support ticket a customer message was turned into (ticketing-api owns it). */
export interface ConvertedTicket {
    ticket_id: string;
    ticket_number: string;
    status: string;
    /** false when the message already had a ticket (converted before, or opened by auto-ticketing). */
    created: boolean;
    /** The ticket in the ticketing console; absent when the tenant slug is unknown. */
    url?: string;
}

export const whatsappInboxApi = {
    /** Whether this workspace's plan includes ticketing, so the inbox offers Convert to ticket. */
    ticketingStatus: () => apiClient.get<{ available: boolean }>('/api/v1/whatsapp/conversations/ticketing'),

    /**
     * Opens (or finds) the support ticket for one customer message, or for the conversation's
     * latest customer message when no message id is given. Safe to repeat: the same message
     * always answers with the same ticket.
     */
    convertToTicket: (conversationId: string, messageId?: string) =>
        apiClient.post<ConvertedTicket>(
            `/api/v1/whatsapp/conversations/${conversationId}/ticket`,
            messageId ? { message_id: messageId } : {}
        ),

    /** search matches the customer's name, phone number or last message. */
    listConversations: (params?: { page?: number; limit?: number; search?: string }) => {
        const q = new URLSearchParams();
        if (params?.page) q.set('page', String(params.page));
        if (params?.limit) q.set('limit', String(params.limit));
        if (params?.search) q.set('search', params.search);
        const qs = q.toString();
        return apiClient.get<PaginatedResponse<WhatsAppConversation>>(
            `/api/v1/whatsapp/conversations${qs ? `?${qs}` : ''}`
        );
    },

    getConversation: (conversationId: string) =>
        apiClient.get<WhatsAppConversation>(`/api/v1/whatsapp/conversations/${conversationId}`),

    /** The newest page when before is empty, else the page older than that message. */
    listMessagesBefore: (conversationId: string, before = '', limit = 40) => {
        const q = new URLSearchParams({ before, limit: String(limit) });
        return apiClient.get<WhatsAppMessagePage>(
            `/api/v1/whatsapp/conversations/${conversationId}/messages?${q.toString()}`
        );
    },

    /** Messages stored since the cursor, for the copy kept on this device. */
    sync: (after = '', limit = 100) => {
        const q = new URLSearchParams({ after, limit: String(limit) });
        return apiClient.get<WhatsAppSyncPage>(`/api/v1/whatsapp/conversations/sync?${q.toString()}`);
    },

    markRead: (conversationId: string) =>
        apiClient.post<{ message: string }>(`/api/v1/whatsapp/conversations/${conversationId}/read`, {}),

    reply: (conversationId: string, body: string) =>
        apiClient.post<WhatsAppMessage>(`/api/v1/whatsapp/conversations/${conversationId}/messages`, { body }),
};

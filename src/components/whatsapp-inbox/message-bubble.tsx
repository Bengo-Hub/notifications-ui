'use client';

import type { WhatsAppMessage } from '@/lib/api/whatsapp-inbox';
import { cn } from '@/lib/utils';
import { messageText } from '@/lib/whatsapp-message-text';
import {
    AlertCircle, Check, CheckCheck, Clock, Contact, FileText, Image as ImageIcon, List, MapPin, Mic,
    ShoppingBag, Smile, Video, type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { clockTime } from './format';

/** Icons for Meta's non-text message types; the body already holds the label ("Photo"). */
const MEDIA_ICONS: Record<string, LucideIcon> = {
    image: ImageIcon,
    video: Video,
    audio: Mic,
    voice: Mic,
    document: FileText,
    sticker: Smile,
    location: MapPin,
    contacts: Contact,
    interactive: List,
    button: List,
    order: ShoppingBag,
};

/**
 * Delivery ticks for a reply, from Meta's status webhooks: one grey tick sent, two grey ticks
 * delivered, two blue ticks read, a red mark failed.
 */
export function StatusTicks({ status }: { status: string }) {
    switch (status) {
        case 'queued':
            return <Clock className="h-3.5 w-3.5" aria-label="Sending" />;
        case 'sent':
            return <Check className="h-3.5 w-3.5" aria-label="Sent" />;
        case 'delivered':
            return <CheckCheck className="h-3.5 w-3.5" aria-label="Delivered" />;
        case 'read':
            return <CheckCheck className="h-3.5 w-3.5 text-sky-500" aria-label="Read" />;
        case 'failed':
            return <AlertCircle className="h-3.5 w-3.5 text-red-500" aria-label="Not delivered" />;
        default:
            return null;
    }
}

export function MessageBubble({ message, footer }: { message: WhatsAppMessage; footer?: ReactNode }) {
    const out = message.direction === 'outbound';
    const type = (message.message_type ?? 'text').toLowerCase();
    const Icon = type !== 'text' ? MEDIA_ICONS[type] : undefined;
    const failed = out && message.status === 'failed';

    return (
        <div className={cn('flex', out ? 'justify-end' : 'justify-start')}>
            <div
                className={cn(
                    'relative max-w-[85%] rounded-lg px-2.5 pb-1.5 pt-1.5 text-sm shadow-sm sm:max-w-[70%]',
                    out
                        ? 'rounded-tr-none bg-emerald-100 text-emerald-950 dark:bg-emerald-900/60 dark:text-emerald-50'
                        : 'rounded-tl-none border border-border bg-card',
                    failed && 'ring-1 ring-red-400'
                )}
            >
                <p className={cn('whitespace-pre-wrap break-words', Icon && 'flex items-start gap-1.5 italic opacity-90')}>
                    {Icon && <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
                    <span>{messageText(message.body, '')}</span>
                </p>
                <div className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-muted-foreground">
                    {out && !message.sent_by_user_id && message.status !== 'queued' && <span>Automatic reply</span>}
                    <span>{clockTime(message.created_at)}</span>
                    {out && <StatusTicks status={message.status} />}
                </div>
                {failed && <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">Not delivered</p>}
                {footer}
            </div>
        </div>
    );
}

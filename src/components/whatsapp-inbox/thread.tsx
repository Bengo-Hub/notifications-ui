'use client';

import { Button } from '@/components/ui/base';
import {
    useConversation,
    useConvertToTicket,
    useMarkRead,
    useThreadMessages,
    useTicketingStatus,
} from '@/hooks/use-whatsapp-inbox';
import type { ConvertedTicket, WhatsAppMessage } from '@/lib/api/whatsapp-inbox';
import { cn } from '@/lib/utils';
import { ArrowLeft, ExternalLink, Loader2, Ticket } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Composer } from './composer';
import { Avatar } from './conversation-list';
import { dayKey, dayLabel, displayName } from './format';
import { MessageBubble } from './message-bubble';

/** Key for a conversation-level conversion (the latest customer message, chosen by the API). */
const LATEST = 'latest';

/** The ticket number, linked to the ticketing console when the API gave a link. */
function TicketLink({ ticket, className }: { ticket: ConvertedTicket; className?: string }) {
    if (!ticket.url) {
        return (
            <span className={cn('inline-flex items-center gap-1 font-semibold', className)}>
                <Ticket className="h-3 w-3" /> {ticket.ticket_number}
            </span>
        );
    }
    return (
        <a href={ticket.url} target="_blank" rel="noopener noreferrer"
            className={cn('inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline', className)}>
            <Ticket className="h-3 w-3" /> {ticket.ticket_number} <ExternalLink className="h-3 w-3" />
        </a>
    );
}

export function Thread({ conversationId, canReply, onBack }: { conversationId: string; canReply: boolean; onBack: () => void }) {
    const { data: conversation, isError: convError } = useConversation(conversationId);
    const thread = useThreadMessages(conversationId);
    const markRead = useMarkRead();

    // Convert to ticket needs the reply permission and a plan that includes ticketing.
    const { data: ticketing } = useTicketingStatus(canReply);
    const canConvert = canReply && ticketing?.available === true;
    const convert = useConvertToTicket(conversationId);
    const [converting, setConverting] = useState<string | null>(null);
    // Tickets opened in this visit, by message id (or LATEST). Converting again answers with the
    // same ticket. The shell keys Thread by conversation, so this starts empty for each one.
    const [tickets, setTickets] = useState<Record<string, ConvertedTicket>>({});

    // Pages arrive newest first; the thread reads oldest first.
    const messages: WhatsAppMessage[] = useMemo(
        () => (thread.data?.pages ?? []).slice().reverse().flatMap((p) => p.data),
        [thread.data]
    );
    const newestId = messages[messages.length - 1]?.id;

    const scrollRef = useRef<HTMLDivElement>(null);
    const keepFromBottom = useRef<number | null>(null);

    // New newest message (or a newly opened thread): go to the bottom.
    useEffect(() => {
        const el = scrollRef.current;
        if (el && keepFromBottom.current === null) el.scrollTop = el.scrollHeight;
    }, [newestId, conversationId]);

    // The ticket links and the closed-window notice load after the messages and take up room: a
    // reader at the bottom stays there, one who scrolled up is left alone.
    const contentRef = useRef<HTMLDivElement>(null);
    const atBottom = useRef(true);
    useEffect(() => {
        const el = scrollRef.current;
        const content = contentRef.current;
        if (!el || !content) return;
        const observer = new ResizeObserver(() => {
            if (atBottom.current && keepFromBottom.current === null) el.scrollTop = el.scrollHeight;
        });
        observer.observe(el);
        observer.observe(content);
        return () => observer.disconnect();
    }, [convError]);
    // A scroll event arrives late, maybe after the content grew, so a gap alone does not mean the
    // reader left the bottom: only moving up does.
    const lastTop = useRef(0);
    const trackBottom = () => {
        const el = scrollRef.current;
        if (!el) return;
        const near = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        atBottom.current = near || (atBottom.current && el.scrollTop >= lastTop.current);
        lastTop.current = el.scrollTop;
    };

    // Older messages were added on top: keep the reader where they were.
    useLayoutEffect(() => {
        const el = scrollRef.current;
        if (el && keepFromBottom.current !== null && !thread.isFetchingNextPage) {
            el.scrollTop = el.scrollHeight - keepFromBottom.current;
            keepFromBottom.current = null;
        }
    }, [messages.length, thread.isFetchingNextPage]);

    const loadOlder = () => {
        const el = scrollRef.current;
        if (el) keepFromBottom.current = el.scrollHeight - el.scrollTop;
        thread.fetchNextPage();
    };

    // Opening the thread, or a customer message arriving while it is open, marks it read.
    const unread = conversation?.unread_count ?? 0;
    useEffect(() => {
        if (unread > 0 && !markRead.isPending) markRead.mutate(conversationId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [conversationId, unread]);

    const handleConvert = (messageId?: string) => {
        const key = messageId ?? LATEST;
        setConverting(key);
        convert.mutate(messageId, {
            onSuccess: (ticket) => {
                setTickets((prev) => ({ ...prev, [key]: ticket }));
                const text = ticket.created ? `Ticket ${ticket.ticket_number} opened` : `This message is already on ticket ${ticket.ticket_number}`;
                toast.success(text, ticket.url
                    ? { action: { label: 'Open', onClick: () => window.open(ticket.url, '_blank', 'noopener,noreferrer') } }
                    : undefined);
            },
            onError: (err: any) => {
                toast.error(err?.response?.data?.message ?? err?.response?.data?.error ?? 'The ticket could not be opened');
            },
            onSettled: () => setConverting(null),
        });
    };
    const hasInbound = messages.some((m) => m.direction === 'inbound');

    if (convError) {
        return (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground">
                <p>This conversation could not be found.</p>
                <Button variant="outline" size="sm" onClick={onBack}>Back to conversations</Button>
            </div>
        );
    }

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex items-center gap-3 border-b border-border bg-card/60 px-3 py-2.5">
                <Button variant="ghost" size="sm" className="h-8 w-8 p-0 md:hidden" onClick={onBack} aria-label="Back to conversations">
                    <ArrowLeft className="h-4 w-4" />
                </Button>
                <Avatar conversation={conversation} size="sm" />
                <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-bold">{conversation ? displayName(conversation) : '...'}</h2>
                    {conversation?.customer_name && <p className="truncate text-xs text-muted-foreground">+{conversation.customer_wa_id}</p>}
                </div>
                {canConvert && (tickets[LATEST] ? (
                    <TicketLink ticket={tickets[LATEST]} className="shrink-0 text-xs text-primary" />
                ) : (
                    <Button variant="outline" size="sm" className="shrink-0 gap-1.5"
                        disabled={!hasInbound || converting !== null}
                        title="Open a support ticket from the customer's latest message"
                        onClick={() => handleConvert()}>
                        {converting === LATEST ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ticket className="h-3.5 w-3.5" />}
                        <span className="hidden sm:inline">Convert to ticket</span>
                    </Button>
                ))}
            </div>

            <div ref={scrollRef} onScroll={trackBottom} className="min-h-0 flex-1 overflow-y-auto bg-accent/10 px-3 py-4 sm:px-6">
              <div ref={contentRef} className="space-y-1.5">
                {thread.isLoading && (
                    <div className="flex justify-center py-12 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>
                )}
                {thread.isError && <p className="py-8 text-center text-sm text-destructive">Messages did not load.</p>}
                {thread.hasNextPage && (
                    <div className="flex justify-center pb-2">
                        <button type="button" onClick={loadOlder} disabled={thread.isFetchingNextPage}
                            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm hover:text-foreground disabled:opacity-50">
                            {thread.isFetchingNextPage ? 'Loading...' : 'Load older messages'}
                        </button>
                    </div>
                )}
                {messages.map((m, i) => {
                    const newDay = i === 0 || dayKey(m.created_at) !== dayKey(messages[i - 1].created_at);
                    return (
                        <Fragment key={m.id}>
                            {newDay && (
                                <div className="flex justify-center py-2">
                                    <span className="rounded-md bg-card px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground shadow-sm">{dayLabel(m.created_at)}</span>
                                </div>
                            )}
                            <MessageBubble
                                message={m}
                                footer={canConvert && m.direction === 'inbound' ? (
                                    <div className="mt-1 border-t border-border/60 pt-1 text-[11px]">
                                        {tickets[m.id] ? (
                                            <TicketLink ticket={tickets[m.id]} className="text-primary" />
                                        ) : (
                                            <button type="button" disabled={converting !== null} onClick={() => handleConvert(m.id)}
                                                className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary disabled:opacity-50">
                                                {converting === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Ticket className="h-3 w-3" />}
                                                Convert to ticket
                                            </button>
                                        )}
                                    </div>
                                ) : undefined}
                            />
                        </Fragment>
                    );
                })}
              </div>
            </div>

            <Composer conversation={conversation} canReply={canReply} />
        </div>
    );
}

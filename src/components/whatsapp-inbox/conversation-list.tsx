'use client';

import { useConversationPages } from '@/hooks/use-whatsapp-inbox';
import type { WhatsAppConversation } from '@/lib/api/whatsapp-inbox';
import { cn } from '@/lib/utils';
import { messageText } from '@/lib/whatsapp-message-text';
import { Loader2, MessageCircle, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { avatarColour, displayName, initials, listTime } from './format';

const PAGE_SIZE = 30;

export function Avatar({ conversation, size = 'md' }: { conversation: WhatsAppConversation | undefined; size?: 'md' | 'sm' }) {
    const key = conversation?.customer_wa_id ?? '';
    return (
        <div
            aria-hidden
            className={cn(
                'flex shrink-0 items-center justify-center rounded-full font-semibold text-white',
                size === 'md' ? 'h-11 w-11 text-sm' : 'h-9 w-9 text-xs',
                conversation ? avatarColour(key) : 'bg-muted'
            )}
        >
            {conversation ? initials(conversation) : ''}
        </div>
    );
}

/** The left pane: search, then conversations with avatar, name, time, preview and unread badge. */
export function ConversationList({ selectedId, onSelect }: { selectedId?: string; onSelect: (id: string) => void }) {
    const [term, setTerm] = useState('');
    const [search, setSearch] = useState('');

    // Search after a short pause in typing, not on every key.
    useEffect(() => {
        const t = setTimeout(() => setSearch(term.trim()), 300);
        return () => clearTimeout(t);
    }, [term]);

    const { data, isLoading, isError, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = useConversationPages(search, PAGE_SIZE);
    // Pages can overlap when a conversation moves to the top between fetches.
    const rows = useMemo(() => {
        const seen = new Set<string>();
        return (data?.pages ?? []).flatMap((p) => p.data).filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
    }, [data]);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="border-b border-border p-3">
                <label className="flex items-center gap-2 rounded-lg bg-accent/40 px-3 py-2 text-sm focus-within:ring-1 focus-within:ring-primary">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <input
                        type="search"
                        value={term}
                        onChange={(e) => setTerm(e.target.value)}
                        placeholder="Search name, number or message"
                        aria-label="Search conversations"
                        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
                    />
                    {term && (
                        <button type="button" onClick={() => setTerm('')} aria-label="Clear search" className="text-muted-foreground hover:text-foreground">
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </label>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
                {isLoading && (
                    <div className="flex justify-center py-10 text-muted-foreground">
                        <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                )}
                {isError && (
                    <div className="m-3 flex items-center justify-between rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
                        <span className="text-destructive">Conversations did not load.</span>
                        <button onClick={() => refetch()} className="font-medium text-primary hover:underline">Retry</button>
                    </div>
                )}
                {!isLoading && !isError && rows.length === 0 && (
                    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground">
                        <MessageCircle className="h-10 w-10 opacity-30" />
                        {search ? <p>No conversation matches &ldquo;{search}&rdquo;.</p> : <p>No conversations yet. They appear here when a customer messages your WhatsApp number.</p>}
                    </div>
                )}
                <ul>
                    {rows.map((c) => {
                        const selected = c.id === selectedId;
                        const unread = c.unread_count > 0;
                        return (
                            <li key={c.id}>
                                <button
                                    type="button"
                                    onClick={() => onSelect(c.id)}
                                    aria-current={selected ? 'true' : undefined}
                                    className={cn(
                                        'flex w-full items-center gap-3 border-b border-border/60 px-3 py-3 text-left transition-colors hover:bg-accent/40',
                                        selected && 'bg-accent/60'
                                    )}
                                >
                                    <Avatar conversation={c} />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-baseline justify-between gap-2">
                                            <span className={cn('truncate text-sm', unread ? 'font-bold' : 'font-medium')}>{displayName(c)}</span>
                                            <span className={cn('shrink-0 text-[11px]', unread ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}>
                                                {listTime(c.last_message_at)}
                                            </span>
                                        </div>
                                        <div className="mt-0.5 flex items-center justify-between gap-2">
                                            <span className={cn('truncate text-xs', unread ? 'text-foreground' : 'text-muted-foreground')}>
                                                {messageText(c.last_message_preview)}
                                            </span>
                                            {unread && (
                                                <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[11px] font-bold text-white">
                                                    {c.unread_count > 99 ? '99+' : c.unread_count}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </button>
                            </li>
                        );
                    })}
                </ul>
                {hasNextPage && (
                    <div className="p-3 text-center">
                        <button
                            type="button"
                            onClick={() => fetchNextPage()}
                            disabled={isFetchingNextPage}
                            className="text-sm font-medium text-primary hover:underline disabled:opacity-50"
                        >
                            {isFetchingNextPage ? 'Loading...' : 'Show more conversations'}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

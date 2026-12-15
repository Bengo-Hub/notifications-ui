'use client';

import { Button } from '@/components/ui/base';
import { useSendReply } from '@/hooks/use-whatsapp-inbox';
import type { WhatsAppConversation } from '@/lib/api/whatsapp-inbox';
import { AlertTriangle, Clock, Loader2, Send } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { windowLeft } from './format';

/** Show the countdown once less than this is left of the window. */
const WARN_MS = 3 * 60 * 60 * 1000;

/**
 * Reply box. WhatsApp allows free-form replies only within 24 hours of the customer's last
 * message (the customer service window); outside it only approved templates may be sent, so the
 * box is closed and points to templates instead. The API enforces the same rule.
 */
export function Composer({ conversation, canReply }: { conversation?: WhatsAppConversation; canReply: boolean }) {
    const conversationId = conversation?.id ?? '';
    const sendReply = useSendReply(conversationId);
    const [draft, setDraft] = useState('');
    const [now, setNow] = useState(() => Date.now());
    const boxRef = useRef<HTMLTextAreaElement>(null);

    // Re-check the window each minute so it closes on screen when it closes for WhatsApp.
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(t);
    }, []);

    const expires = conversation?.window_expires_at ? new Date(conversation.window_expires_at).getTime() : 0;
    const open = !!conversation && expires > now;
    const left = windowLeft(conversation?.window_expires_at, now);
    const disabled = !canReply || !open || sendReply.isPending;

    const send = () => {
        const body = draft.trim();
        if (!body || disabled) return;
        sendReply.mutate(body, {
            onSuccess: () => {
                setDraft('');
                boxRef.current?.focus();
            },
            onError: (err: any) => {
                const data = err?.response?.data;
                if (data?.error === 'window_closed') toast.error('The 24-hour window has closed. Only an approved template can be sent now.');
                else toast.error(data?.message ?? data?.error ?? 'The reply was not sent');
            },
        });
    };

    return (
        <div className="space-y-2 border-t border-border bg-card/60 p-3">
            {conversation && !open && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <p>
                        The 24-hour customer service window is closed. WhatsApp only allows approved template messages until
                        the customer writes again.{' '}
                        <Link href="/broadcasts" className="font-semibold underline underline-offset-2">Send a template</Link>
                    </p>
                </div>
            )}
            {open && left && expires - now < WARN_MS && (
                <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Clock className="h-3 w-3" /> The reply window closes in {left}.
                </p>
            )}
            {!canReply && <p className="text-xs text-muted-foreground">You can read this conversation but not reply.</p>}
            <div className="flex items-end gap-2">
                <textarea
                    ref={boxRef}
                    rows={1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            send();
                        }
                    }}
                    placeholder={open ? 'Type a message' : 'Replies are closed for this conversation'}
                    aria-label="Reply"
                    disabled={disabled}
                    className="max-h-40 min-h-10 flex-1 resize-none rounded-lg border border-border bg-background p-2.5 text-sm outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 field-sizing-content"
                />
                <Button size="sm" className="h-10 w-10 shrink-0 p-0" disabled={disabled || !draft.trim()} onClick={send} aria-label="Send">
                    {sendReply.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </Button>
            </div>
        </div>
    );
}

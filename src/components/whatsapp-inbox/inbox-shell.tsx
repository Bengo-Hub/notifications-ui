'use client';

import { PushPermissionPrompt } from '@/components/push-permission-prompt';
import { useMe } from '@/hooks/useMe';
import { useInboxBackup } from '@/hooks/use-inbox-backup';
import { useWhatsAppInboxStream } from '@/hooks/use-whatsapp-inbox-stream';
import { cn } from '@/lib/utils';
import { MessageCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ConversationList } from './conversation-list';
import { DeviceCopySetting } from './device-copy-setting';
import { Thread } from './thread';

/**
 * WhatsApp Web style inbox: conversations on the left, the open thread on the right. On a phone
 * only one pane shows at a time: the list at /whatsapp/inbox, the thread at /whatsapp/inbox/{id}.
 */
export function InboxShell({ conversationId }: { conversationId?: string }) {
    const { hasPermission } = useMe();
    const router = useRouter();
    const canReply = hasPermission('notifications.whatsapp_inbox.reply');
    useWhatsAppInboxStream(conversationId);
    const { data: backup } = useInboxBackup();

    if (!hasPermission('notifications.whatsapp_inbox.view')) {
        return <div className="p-12 text-center text-muted-foreground">You don&apos;t have access to the WhatsApp inbox.</div>;
    }

    return (
        <div className="flex h-[calc(100dvh-4rem)] w-full flex-col">
            <div className="hidden px-4 pt-3 md:block">
                <PushPermissionPrompt />
            </div>
            <div className="flex min-h-0 flex-1 overflow-hidden border-border md:m-3 md:rounded-xl md:border md:bg-card">
                <aside
                    className={cn(
                        'min-h-0 w-full flex-col border-border md:flex md:w-80 md:border-r lg:w-96',
                        conversationId ? 'hidden' : 'flex'
                    )}
                >
                    <div className="flex items-center gap-2 border-b border-border px-4 py-3">
                        <MessageCircle className="h-5 w-5 text-primary" />
                        <h1 className="text-base font-bold">WhatsApp Inbox</h1>
                    </div>
                    <div className="min-h-0 flex-1">
                        <ConversationList selectedId={conversationId} onSelect={(id) => router.push(`/whatsapp/inbox/${id}`)} />
                    </div>
                    <DeviceCopySetting />
                    {(backup?.available || backup?.connected) && (
                        <Link href="/whatsapp/backup" className="flex items-center justify-between border-t border-border px-4 py-2.5 text-xs hover:bg-accent/40">
                            <span className="font-medium">Google Drive backup</span>
                            <span className={backup.problem ? 'text-destructive' : 'text-muted-foreground'}>
                                {backup.problem ? 'Needs attention' : backup.connected ? 'On' : 'Set up'}
                            </span>
                        </Link>
                    )}
                </aside>
                <section className={cn('min-h-0 min-w-0 flex-1 flex-col md:flex', conversationId ? 'flex' : 'hidden')}>
                    {conversationId ? (
                        <Thread key={conversationId} conversationId={conversationId} canReply={canReply} onBack={() => router.push('/whatsapp/inbox')} />
                    ) : (
                        <div className="flex h-full flex-col items-center justify-center gap-3 bg-accent/10 p-8 text-center text-muted-foreground">
                            <MessageCircle className="h-12 w-12 opacity-25" />
                            <p className="text-sm">Choose a conversation to read and reply.</p>
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}

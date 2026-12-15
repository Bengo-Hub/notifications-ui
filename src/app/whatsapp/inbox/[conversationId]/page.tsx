'use client';

import { InboxShell } from '@/components/whatsapp-inbox/inbox-shell';
import { useParams } from 'next/navigation';

export default function WhatsAppThreadPage() {
    const { conversationId } = useParams<{ conversationId: string }>();
    return <InboxShell conversationId={conversationId} />;
}

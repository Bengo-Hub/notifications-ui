'use client';

import { Button, Card, CardContent, CardHeader } from '@/components/ui/base';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { inboxBackupKey, useCanManageBackup, useInboxBackup } from '@/hooks/use-inbox-backup';
import { useMe } from '@/hooks/useMe';
import { inboxBackupApi } from '@/lib/api/whatsapp-inbox';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

const PROBLEMS: Record<string, string> = {
    expired: 'The Google sign-in has expired. Please connect again.',
    permission_missing: 'Google did not give us permission to store the files. Connect again and tick the Google Drive box.',
    not_available: 'The Google Drive backup is not available yet.',
    access_denied: 'You cancelled the Google sign-in. Nothing was connected.',
};

const problemText = (err: unknown) =>
    PROBLEMS[(err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? ''] ?? 'Google did not answer as expected. Please try again.';

const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-KE', { month: 'long', year: 'numeric' });

/** Connects the business's Google Drive for the monthly inbox backup. Google returns to this page. */
export default function InboxBackupPage() {
    const { isLoading: loadingMe } = useMe();
    const allowed = useCanManageBackup();
    const backup = useInboxBackup();
    const qc = useQueryClient();
    const { confirm, dialog } = useConfirm();
    const [problem, setProblem] = useState('');
    const handled = useRef(false);

    const connect = useMutation({
        mutationFn: inboxBackupApi.connect,
        onMutate: () => setProblem(''),
        onSuccess: ({ url }) => window.location.assign(url),
        onError: (err) => setProblem(problemText(err)),
    });
    const complete = useMutation({
        mutationFn: async (q: URLSearchParams) => {
            const [code, state] = [q.get('code'), q.get('state')];
            // Google sends an error in place of the code; it reads like our API's own errors here.
            if (!code || !state) throw { response: { data: { error: q.get('error') } } };
            return inboxBackupApi.complete(code, state);
        },
        onSuccess: () => qc.invalidateQueries({ queryKey: inboxBackupKey }),
        onError: (err) => setProblem(problemText(err)),
    });
    const disconnect = useMutation({
        mutationFn: inboxBackupApi.disconnect,
        onSuccess: () => qc.invalidateQueries({ queryKey: inboxBackupKey }),
        onError: () => setProblem('The Drive could not be disconnected. Please try again.'),
    });

    // Google's answer arrives in the address. It is used once and taken out of the address at once.
    const finish = complete.mutate;
    useEffect(() => {
        if (!allowed || handled.current) return;
        handled.current = true;
        const q = new URLSearchParams(window.location.search);
        if (!q.has('code') && !q.has('error')) return;
        window.history.replaceState(null, '', window.location.pathname);
        finish(q);
    }, [allowed, finish]);

    if (loadingMe) return <Waiting />;
    if (!allowed) {
        return <div className="p-12 text-center text-muted-foreground">Only an owner or admin of the business can manage this backup.</div>;
    }

    const status = backup.data;
    const busy = connect.isPending || complete.isPending || disconnect.isPending;

    const askDisconnect = async () => {
        const { ok } = await confirm({
            title: 'Disconnect Google Drive?',
            description: 'New months will no longer be backed up. The files already in your Drive stay there.',
            confirmLabel: 'Disconnect',
            tone: 'destructive',
        });
        if (ok) disconnect.mutate();
    };

    return (
        <div className="mx-auto w-full max-w-2xl space-y-4 p-4 md:p-6">
            <Link href="/whatsapp/inbox" className="text-sm text-primary underline-offset-4 hover:underline">
                Back to the inbox
            </Link>
            <Card>
                <CardHeader>
                    <h1 className="text-lg font-bold">WhatsApp inbox backup</h1>
                    <p className="text-sm text-muted-foreground">
                        After each month ends, we store that month&apos;s WhatsApp inbox messages in your Google Drive as a zip file. We can only
                        see the files we put there.
                    </p>
                </CardHeader>
                <CardContent className="space-y-4">
                    {problem && (
                        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                            {problem}
                        </p>
                    )}
                    {backup.isLoading || complete.isPending ? (
                        <Waiting />
                    ) : backup.isError || !status ? (
                        <div className="space-y-3 text-sm">
                            <p className="text-destructive">The backup status did not load.</p>
                            <Button variant="outline" size="sm" onClick={() => backup.refetch()}>
                                Try again
                            </Button>
                        </div>
                    ) : status.connected ? (
                        <>
                            <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
                                <dt className="text-muted-foreground">Google account</dt>
                                <dd className="break-all font-medium">{status.account || 'Connected'}</dd>
                                <dt className="text-muted-foreground">Last month stored</dt>
                                <dd>{status.last_month ? monthLabel(status.last_month) : 'None yet. The first backup runs within a day.'}</dd>
                            </dl>
                            {status.problem && (
                                <p role="alert" className="text-sm text-destructive">
                                    {status.problem === 'reconnect'
                                        ? 'Google no longer accepts this connection. Connect again to continue the backup. No messages were deleted.'
                                        : 'The last backup did not work. We will try again tomorrow. No messages were deleted.'}
                                </p>
                            )}
                            <div className="flex flex-wrap gap-2">
                                {status.problem === 'reconnect' && (
                                    <Button size="sm" disabled={busy} onClick={() => connect.mutate()}>
                                        Connect again
                                    </Button>
                                )}
                                <Button variant="outline" size="sm" disabled={busy} onClick={askDisconnect}>
                                    Disconnect
                                </Button>
                            </div>
                        </>
                    ) : status.available ? (
                        <>
                            <p className="text-sm">
                                Use a Google account that belongs to the business, because the files hold your customers&apos; messages and phone
                                numbers.
                            </p>
                            <Button size="sm" disabled={busy} onClick={() => connect.mutate()}>
                                Connect Google Drive
                            </Button>
                        </>
                    ) : (
                        <p className="text-sm text-muted-foreground">{PROBLEMS.not_available}</p>
                    )}
                </CardContent>
            </Card>
            {dialog}
        </div>
    );
}

function Waiting() {
    return (
        <div className="flex justify-center p-6" role="status" aria-label="Loading">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
    );
}

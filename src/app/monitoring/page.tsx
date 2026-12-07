'use client';

import { Badge, Button, Card, CardContent, CardHeader } from '@/components/ui/base';
import { useMe } from '@/hooks/useMe';
import { useActivityLogs, useDeliveryStats } from '@/hooks/use-analytics';
import { analyticsApi, type ActivityLog } from '@/lib/api/analytics';
import { MaskedValue } from '@bengo-hub/shared-ui-lib/masked-value';
import { isPlatformOwnerOrSuperuser } from '@/lib/auth/permissions';
import { DELIVERY_STATUS, deliveryRate, deliveryStatus, whatsAppFailureReason } from '@/lib/delivery-status';
import { cn } from '@/lib/utils';
import { DataTable, type DataTableColumn } from '@bengo-hub/shared-ui-lib/data-table';
import { Activity, AlertCircle, ArrowUpRight, BarChart3, CheckCircle2, Clock, Filter, Mail, MessageCircle, MessageSquare, Smartphone, Zap } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

const CHANNEL_META: Record<string, { label: string; icon: typeof Mail; text: string; bg: string; bar: string }> = {
    email: { label: 'Email', icon: Mail, text: 'text-blue-500', bg: 'bg-blue-500/5', bar: 'bg-blue-500' },
    sms: { label: 'SMS', icon: MessageSquare, text: 'text-green-500', bg: 'bg-green-500/5', bar: 'bg-green-500' },
    whatsapp: { label: 'WhatsApp', icon: MessageCircle, text: 'text-emerald-500', bg: 'bg-emerald-500/5', bar: 'bg-emerald-500' },
    push: { label: 'Push', icon: Smartphone, text: 'text-orange-500', bg: 'bg-orange-500/5', bar: 'bg-orange-500' },
};

function channelMeta(channel: string) {
    return CHANNEL_META[channel] ?? { label: channel, icon: Smartphone, text: 'text-muted-foreground', bg: 'bg-accent/20', bar: 'bg-muted-foreground' };
}

export default function MonitoringPage() {
    const { user, hasPermission, hasRole } = useMe();
    // Who gets the eye button next to a masked recipient: the same roles the API allows
    // (managers and admins of notifications, platform owners). Viewers see the mask only.
    const canRevealRecipient =
        !!user && (isPlatformOwnerOrSuperuser(user) || hasRole('admin') || hasPermission('notifications.notifications.manage'));
    const router = useRouter();

    // Defense-in-depth: redirect anyone without analytics access (AuthProvider also handles
    // this). A platform owner sees the same page scoped to whatever tenant they're acting as
    // (see the header tenant-switcher); a tenant admin/manager with notifications.analytics.view
    // sees only their own tenant's data — the API itself enforces that scoping, this is just the
    // UI-level gate.
    useEffect(() => {
        if (user && !isPlatformOwnerOrSuperuser(user) && !hasPermission('notifications.analytics.view')) {
            router.replace('/unauthorized');
        }
    }, [user, hasPermission, router]);
    const [range, setRange] = useState<'24h' | '7d'>('24h');
    const [channelFilter, setChannelFilter] = useState<string>('');
    const [statusFilter, setStatusFilter] = useState<string>('');
    const [selectedLog, setSelectedLog] = useState<ActivityLog | null>(null);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(15);

    // Optional date filter (yyyy-mm-dd from the date inputs). When set it replaces the KPI range
    // cutoff for the feed; "to" covers the whole chosen day.
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');

    useEffect(() => {
        setPage(1);
    }, [channelFilter, statusFilter, pageSize, dateFrom, dateTo]);

    // Same cutoff the KPI cards above use (useDeliveryStats' `range`) — without this the feed
    // silently shows older history the cards don't count, making the two panels look
    // inconsistent (0 in the cards next to real rows in the feed).
    const filters = useMemo(() => {
        const hours = range === '7d' ? 7 * 24 : 24;
        const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
        const dated = !!(dateFrom || dateTo);
        return {
            offset: (page - 1) * pageSize,
            channel: channelFilter || undefined,
            status: statusFilter || undefined,
            from: dateFrom ? new Date(`${dateFrom}T00:00:00`).toISOString() : dated ? undefined : since,
            to: dateTo ? new Date(`${dateTo}T23:59:59.999`).toISOString() : undefined,
        };
    }, [page, pageSize, channelFilter, statusFilter, range, dateFrom, dateTo]);
    const today = new Date().toLocaleDateString('en-CA');

    const { data: stats, isLoading: statsLoading, isError: statsError, refetch: refetchStats } = useDeliveryStats(range);
    const { data: logsPage, isLoading: logsLoading, isError: logsError, refetch: refetchLogs } = useActivityLogs(pageSize, filters);

    const logs = logsPage?.logs ?? [];
    const total = logsPage?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const loading = statsLoading || logsLoading;
    const hasError = statsError || logsError;

    const handleRetry = () => {
        refetchStats();
        refetchLogs();
    };

    const kpis = [
        {
            name: 'Messages Sent',
            value: stats?.totalSent?.toLocaleString() ?? '—',
            note: stats?.skipped ? `${stats.skipped.toLocaleString()} not sent (no plan or credits, invalid recipient)` : '',
            icon: Zap,
            color: 'blue',
        },
        { name: 'Delivery Rate', value: deliveryRate(stats) ?? '—', note: deliveryRate(stats) == null ? 'Nothing attempted in this range' : '', icon: CheckCircle2, color: 'green' },
        {
            name: 'Error Rate',
            value: deliveryRate(stats) == null ? '—' : `${stats!.errorRate.toFixed(1)}%`,
            note: stats?.failed ? `${stats.failed.toLocaleString()} failed` : '',
            icon: AlertCircle,
            color: 'orange',
        },
    ];

    const maxSeries = Math.max(1, ...(stats?.timeSeries?.map((d) => Math.max(d.sent, d.delivered)) ?? [1]));

    const columns = useMemo<DataTableColumn<ActivityLog>[]>(() => [
        {
            key: 'templateName',
            header: 'Notification',
            primary: true,
            sortable: true,
            filterable: true,
            accessor: (log) => log.templateName,
            render: (log) => {
                const meta = channelMeta(log.channel);
                const Icon = meta.icon;
                return (
                    <div className="flex items-center gap-3">
                        <div className={cn('h-8 w-8 rounded-lg flex items-center justify-center border border-border/50 shadow-sm shrink-0', meta.text, meta.bg)}>
                            <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                            <span className="text-xs font-bold block truncate">{log.templateName}</span>
                            <span className="block text-muted-foreground" onClick={(e) => e.stopPropagation()}>
                                <MaskedValue
                                    masked={log.recipient}
                                    canReveal={canRevealRecipient && log.channel !== 'push'}
                                    onReveal={() => analyticsApi.revealRecipient(log.id)}
                                    className="inline-flex items-center gap-1"
                                    valueClassName="text-[10px] font-mono truncate"
                                    labels={{ show: 'Show full recipient', hide: 'Hide recipient', failed: 'Could not load the recipient' }}
                                />
                            </span>
                        </div>
                    </div>
                );
            },
        },
        {
            key: 'channel',
            header: 'Channel',
            sortable: true,
            filterable: true,
            filterOptions: Object.entries(CHANNEL_META).map(([value, meta]) => ({ value, label: meta.label })),
            accessor: (log) => log.channel,
            render: (log) => {
                const meta = channelMeta(log.channel);
                return <span className={cn('text-xs font-medium uppercase', meta.text)}>{meta.label}</span>;
            },
        },
        {
            key: 'status',
            header: 'Status',
            sortable: true,
            filterable: true,
            filterOptions: Object.entries(DELIVERY_STATUS).map(([value, meta]) => ({ value, label: meta.label })),
            accessor: (log) => log.status,
            render: (log) => (
                <div className="flex flex-col items-start gap-0.5">
                    <Badge variant={deliveryStatus(log.status).variant} className="text-[10px] py-0 px-1.5 leading-tight uppercase">
                        {deliveryStatus(log.status).label}
                    </Badge>
                    {(log.status === 'failed' || log.status === 'skipped') && (log.errorCode || log.errorDetail) && (
                        <span className="text-[11px] leading-tight text-muted-foreground max-w-[18rem]" title={log.errorDetail}>
                            {whatsAppFailureReason(log.errorCode, log.errorDetail)}
                        </span>
                    )}
                </div>
            ),
        },
        {
            key: 'timestamp',
            header: 'Time',
            sortable: true,
            align: 'right',
            accessor: (log) => log.timestamp,
            render: (log) => <span className="text-[11px] text-muted-foreground">{new Date(log.timestamp).toLocaleString()}</span>,
        },
        {
            key: 'actions',
            header: '',
            render: (log) => (
                <Button variant="ghost" size="sm" aria-label="View delivery details" className="h-8 w-8 p-0" onClick={() => setSelectedLog(log)}>
                    <ArrowUpRight className="h-4 w-4" />
                </Button>
            ),
        },
    ], [canRevealRecipient]);

    return (
        <div className="p-8 space-y-8 max-w-7xl mx-auto">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold tracking-tight">System Monitoring</h1>
                    <p className="text-muted-foreground mt-1">Real-time performance metrics and delivery audit logs.</p>
                </div>
                <div className="flex gap-3">
                    <Button variant="outline" className="gap-2 bg-card" onClick={() => setRange(range === '24h' ? '7d' : '24h')}>
                        {range === '24h' ? '24H' : '7D'}
                    </Button>
                    <Button className="gap-2 shadow-lg shadow-primary/20">
                        <Activity className="h-4 w-4" /> Live View
                    </Button>
                </div>
            </div>

            {hasError && (
                <div className="rounded-2xl border border-destructive/50 bg-destructive/5 p-4 flex items-center justify-between">
                    <p className="text-sm text-destructive">Failed to load monitoring data.</p>
                    <button onClick={handleRetry} className="text-sm font-medium text-primary hover:underline">Retry</button>
                </div>
            )}

            {loading && !stats && logs.length === 0 ? (
                <div className="p-12 text-center text-muted-foreground animate-pulse">Synchronizing real-time data...</div>
            ) : (
                <>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        {kpis.map((kpi) => (
                            <Card key={kpi.name} className="relative overflow-hidden group border-border/50 bg-card/50 backdrop-blur-sm">
                                <CardContent className="p-6">
                                    <div className="flex justify-between items-start">
                                        <div className={cn(
                                            "p-2.5 rounded-xl border border-border/50",
                                            kpi.color === 'blue' ? "bg-blue-500/10 text-blue-500" :
                                                kpi.color === 'green' ? "bg-green-500/10 text-green-500" :
                                                    "bg-orange-500/10 text-orange-500"
                                        )}>
                                            <kpi.icon className="h-5 w-5" />
                                        </div>
                                    </div>
                                    <div className="mt-4">
                                        <p className="text-sm font-medium text-muted-foreground uppercase tracking-wider">{kpi.name}</p>
                                        <p className="text-3xl font-bold mt-1">{kpi.value}</p>
                                        {kpi.note && <p className="text-xs text-muted-foreground mt-1">{kpi.note}</p>}
                                    </div>
                                </CardContent>
                            </Card>
                        ))}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <Card className="lg:col-span-2 shadow-sm border-border/40">
                            <CardHeader className="flex flex-row items-center justify-between border-b border-border/50 py-4">
                                <div className="flex items-center gap-2">
                                    <BarChart3 className="h-4 w-4 text-primary" />
                                    <h3 className="font-bold text-sm uppercase tracking-tight">Delivery Performance</h3>
                                </div>
                                <div className="flex gap-2">
                                    <Badge variant={range === '24h' ? 'default' : 'outline'} className="cursor-pointer" onClick={() => setRange('24h')}>24H</Badge>
                                    <Badge variant={range === '7d' ? 'default' : 'outline'} className="cursor-pointer" onClick={() => setRange('7d')}>7D</Badge>
                                </div>
                            </CardHeader>
                            <CardContent className="p-8 h-75 flex items-end justify-between gap-2">
                                {(stats?.timeSeries?.length ?? 0) === 0 ? (
                                    <p className="text-muted-foreground text-sm w-full text-center">No time series data yet.</p>
                                ) : (
                                    stats?.timeSeries.map((d, i) => (
                                        <div key={i} className="flex-1 flex flex-col items-center gap-2 group">
                                            <div className="w-full flex flex-col justify-end gap-1 h-50">
                                                <div
                                                    className="w-full bg-primary/20 rounded-t-sm group-hover:bg-primary/40 transition-colors"
                                                    style={{ height: `${(d.sent / maxSeries) * 100}%` }}
                                                />
                                                <div
                                                    className="w-full bg-primary rounded-t-sm shadow-lg shadow-primary/10"
                                                    style={{ height: `${(d.delivered / maxSeries) * 100}%` }}
                                                />
                                            </div>
                                            <span className="text-[10px] text-muted-foreground font-bold">{d.date.split('-').slice(1).join('/')}</span>
                                        </div>
                                    ))
                                )}
                            </CardContent>
                        </Card>

                        <Card className="shadow-sm border-border/40">
                            <CardHeader className="border-b border-border/50 py-4">
                                <div className="flex items-center gap-2">
                                    <Smartphone className="h-4 w-4 text-primary" />
                                    <h3 className="font-bold text-sm uppercase tracking-tight">Channel Distribution</h3>
                                </div>
                            </CardHeader>
                            <CardContent className="p-6 space-y-6">
                                {Object.entries(stats?.channelBreakdown || {}).map(([channel, count]) => {
                                    const meta = channelMeta(channel);
                                    const Icon = meta.icon;
                                    return (
                                        <div key={channel} className="space-y-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <div className="flex items-center gap-2 uppercase font-bold tracking-widest text-muted-foreground">
                                                    <Icon className="h-3 w-3" />
                                                    {meta.label}
                                                </div>
                                                <span className="font-bold">{count}</span>
                                            </div>
                                            <div className="h-2 w-full bg-accent/30 rounded-full overflow-hidden">
                                                <div
                                                    className={cn("h-full rounded-full shadow-[0_0_10px_-2px_rgba(0,0,0,0.1)]", meta.bar)}
                                                    style={{ width: `${(count / (stats?.totalSent || 1)) * 100}%` }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                                {(!stats?.channelBreakdown || Object.keys(stats.channelBreakdown).length === 0) && (
                                    <p className="text-muted-foreground text-xs">No channel data yet.</p>
                                )}
                            </CardContent>
                        </Card>
                    </div>

                    <Card className="shadow-sm border-border/40">
                        <CardHeader className="flex flex-row items-center justify-between border-b border-border/50 py-4">
                            <div className="flex items-center gap-2">
                                <Clock className="h-4 w-4 text-primary" />
                                <h3 className="font-bold text-sm uppercase tracking-tight">Live Activity Feed</h3>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <div className="relative">
                                    <Filter className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                                    <select
                                        value={channelFilter}
                                        onChange={(e) => setChannelFilter(e.target.value)}
                                        className="bg-accent/30 border border-border rounded-lg py-1.5 pl-8 pr-8 text-xs focus:ring-1 focus:ring-primary outline-none"
                                    >
                                        <option value="">All channels</option>
                                        {Object.entries(CHANNEL_META).map(([value, meta]) => (
                                            <option key={value} value={value}>{meta.label}</option>
                                        ))}
                                    </select>
                                </div>
                                <select
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value)}
                                    className="bg-accent/30 border border-border rounded-lg py-1.5 px-3 text-xs focus:ring-1 focus:ring-primary outline-none"
                                >
                                    <option value="">All statuses</option>
                                    {Object.entries(DELIVERY_STATUS).map(([value, meta]) => (
                                        <option key={value} value={value}>{meta.label}</option>
                                    ))}
                                </select>
                                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                                    From
                                    <input
                                        type="date"
                                        value={dateFrom}
                                        max={dateTo || today}
                                        onChange={(e) => setDateFrom(e.target.value)}
                                        aria-label="Show activity from this date"
                                        className="bg-accent/30 border border-border rounded-lg py-1 px-2 text-xs text-foreground focus:ring-1 focus:ring-primary outline-none"
                                    />
                                </label>
                                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                                    To
                                    <input
                                        type="date"
                                        value={dateTo}
                                        min={dateFrom || undefined}
                                        max={today}
                                        onChange={(e) => setDateTo(e.target.value)}
                                        aria-label="Show activity up to this date"
                                        className="bg-accent/30 border border-border rounded-lg py-1 px-2 text-xs text-foreground focus:ring-1 focus:ring-primary outline-none"
                                    />
                                </label>
                                {(dateFrom || dateTo) && (
                                    <Button variant="ghost" size="sm" className="text-xs" onClick={() => { setDateFrom(''); setDateTo(''); }}>
                                        Clear dates
                                    </Button>
                                )}
                            </div>
                        </CardHeader>
                        <CardContent className="p-4">
                            <DataTable
                                columns={columns}
                                rows={logs}
                                rowKey={(log) => log.id}
                                loading={logsLoading}
                                loadingRows={8}
                                storageKey="monitoring-activity-feed-col-prefs"
                                onRowClick={(log) => setSelectedLog(log)}
                                pageSize={pageSize}
                                onPageSizeChange={setPageSize}
                                pageSizeOptions={[10, 15, 25, 50]}
                                page={page}
                                totalPages={totalPages}
                                onPageChange={setPage}
                                total={total}
                                emptyState={
                                    <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground py-6">
                                        <Clock className="h-10 w-10 opacity-30" />
                                        <p className="font-medium">No recent activity detected.</p>
                                    </div>
                                }
                            />
                        </CardContent>
                    </Card>

                    {selectedLog && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setSelectedLog(null)}>
                            <Card className="max-w-md w-full mx-4 shadow-xl" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
                                <CardHeader className="flex flex-row items-center justify-between">
                                    <h3 className="font-bold">Delivery details</h3>
                                    <Button variant="ghost" size="sm" onClick={() => setSelectedLog(null)}>Close</Button>
                                </CardHeader>
                                <CardContent className="space-y-2 text-sm">
                                    <p><span className="text-muted-foreground">Template:</span> {selectedLog.templateName}</p>
                                    <p><span className="text-muted-foreground">Channel:</span> {selectedLog.channel}</p>
                                    <p className="flex items-center gap-1">
                                        <span className="text-muted-foreground">Recipient:</span>
                                        <MaskedValue
                                            masked={selectedLog.recipient}
                                            canReveal={canRevealRecipient && selectedLog.channel !== 'push'}
                                            onReveal={() => analyticsApi.revealRecipient(selectedLog.id)}
                                            labels={{ show: 'Show full recipient', hide: 'Hide recipient', failed: 'Could not load the recipient' }}
                                        />
                                    </p>
                                    <p><span className="text-muted-foreground">Status:</span> <Badge variant={deliveryStatus(selectedLog.status).variant} className="text-xs">{deliveryStatus(selectedLog.status).label}</Badge></p>
                                    <p><span className="text-muted-foreground">Time:</span> {new Date(selectedLog.timestamp).toLocaleString()}</p>
                                    {(selectedLog.status === 'failed' || selectedLog.status === 'skipped') && (selectedLog.errorCode || selectedLog.errorDetail) && (
                                        <p>
                                            <span className="text-muted-foreground">{selectedLog.status === 'skipped' ? 'Why it was not sent:' : 'Why it failed:'}</span>{' '}
                                            {whatsAppFailureReason(selectedLog.errorCode, selectedLog.errorDetail)}
                                        </p>
                                    )}
                                    {selectedLog.status === 'skipped' && !selectedLog.errorCode && !selectedLog.errorDetail && (
                                        <p className="text-xs text-muted-foreground">The reason is kept for messages from 7 December 2026 onwards.</p>
                                    )}
                                    <div className="pt-1">
                                        <p className="text-muted-foreground">Message:</p>
                                        {selectedLog.preview ? (
                                            <blockquote className="mt-1 line-clamp-4 whitespace-pre-line break-words rounded-md border-l-4 border-primary/40 bg-muted/50 px-3 py-2 text-[13px] leading-relaxed">
                                                {selectedLog.preview}
                                            </blockquote>
                                        ) : (
                                            <p className="mt-1 text-xs text-muted-foreground">No preview for messages sent before 7 December 2026.</p>
                                        )}
                                        <p className="mt-1 text-[11px] text-muted-foreground">Shortened, with phone numbers, emails, codes and private links hidden.</p>
                                    </div>
                                </CardContent>
                            </Card>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

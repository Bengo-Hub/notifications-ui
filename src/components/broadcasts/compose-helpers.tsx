'use client';

import { Button } from '@/components/ui/base';
import { useBroadcastStarters, useCrmSegments } from '@/hooks/use-broadcasts';
import { broadcastsApi, type AIField, type Starter } from '@/lib/api/broadcasts';
import { settingsApi } from '@/lib/api/settings';
import { cn } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';
import { Check, Loader2, Search, Sparkles, Wand2 } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';
import { apiError, inputCls, TOKENS } from './shared';

type TextEl = HTMLInputElement | HTMLTextAreaElement;

/**
 * Remembers the text field the sender was last in and where the cursor was, so a placeholder chip
 * goes exactly there. bind(key, value, set) wires one field.
 */
export function useTokenInserter() {
    const last = useRef<{ key: string; el: TextEl; set: (v: string) => void } | null>(null);
    const [active, setActive] = useState<string | null>(null);

    const bind = useCallback((key: string, value: string, set: (v: string) => void) => ({
        value,
        onChange: (e: React.ChangeEvent<TextEl>) => set(e.target.value),
        onFocus: (e: React.FocusEvent<TextEl>) => { last.current = { key, el: e.currentTarget, set }; setActive(key); },
        onSelect: (e: React.SyntheticEvent<TextEl>) => { last.current = { key, el: e.currentTarget, set }; },
    }), []);

    const insert = useCallback((token: string) => {
        const target = last.current;
        if (!target) {
            toast.info('Click in the subject or message where the placeholder should go, then pick it.');
            return;
        }
        const { el, set } = target;
        const start = el.selectionStart ?? el.value.length;
        const end = el.selectionEnd ?? start;
        const next = el.value.slice(0, start) + token + el.value.slice(end);
        set(next);
        // Put the cursor after the placeholder once React has written the new value.
        requestAnimationFrame(() => {
            el.focus();
            const pos = start + token.length;
            el.setSelectionRange(pos, pos);
        });
    }, []);

    return { bind, insert, active };
}

/** Clickable placeholder chips; each one goes in at the cursor of the field last used. */
export function PlaceholderChips({ onPick, active, forTenants }: { onPick: (token: string) => void; active: string | null; forTenants: boolean }) {
    const tokens = TOKENS.filter((t) => forTenants || t.token !== '{business_name}');
    return (
        <div className="rounded-lg border border-border bg-accent/10 p-3">
            <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] font-semibold">Placeholders</span>
                {tokens.map((t) => (
                    // onMouseDown keeps the focus (and the cursor) in the field being written.
                    <button key={t.token} type="button" title={t.hint} onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(t.token)}
                        className="rounded-full border border-primary/40 bg-primary/5 px-2.5 py-0.5 font-mono text-[11px] text-primary hover:bg-primary/15">
                        {t.token}
                    </button>
                ))}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
                {active ? 'Click a placeholder to put it where your cursor is.' : 'Click in a subject or message first, then pick a placeholder.'}
            </p>
        </div>
    );
}

/** What the AI writer is told about the message, shared by every AI button. */
export interface AIContext { brief: string; template: string; audience: string; kind: string }

function aiForm(ctx: AIContext, extra: Record<string, string>): Record<string, string> {
    const form: Record<string, string> = { ...extra };
    if (ctx.brief.trim()) form.brief = ctx.brief.trim();
    if (ctx.template) form.template = ctx.template;
    if (ctx.audience) form.audience = ctx.audience;
    if (ctx.kind) form.kind = ctx.kind;
    return form;
}

/** "Optimise with AI" for one field: rewrites what the sender wrote, keeping its placeholders. */
export function OptimiseButton({ field, value, onDone, ctx }: { field: AIField; value: string; onDone: (v: string) => void; ctx: AIContext }) {
    const [busy, setBusy] = useState(false);
    const run = async () => {
        if (!value.trim()) {
            toast.info('Write something first, or use "Generate with AI" above.');
            return;
        }
        setBusy(true);
        try {
            const res = await broadcastsApi.aiWrite(field, aiForm(ctx, { current: value }));
            if (res.text) onDone(res.text);
        } catch (err) {
            toast.error(apiError(err, 'The AI writer could not improve this just now'));
        } finally {
            setBusy(false);
        }
    };
    return (
        <button type="button" onClick={run} disabled={busy}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/10 disabled:opacity-50">
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />} Optimise with AI
        </button>
    );
}

export interface StarterFill { kind: Starter['kind']; subject: string; body: string; sms: string; bannerTitle: string; bannerSummary: string; template: string; brief: string }

/**
 * Start from a template or a brief. "Use template" fills the form with the starter's text;
 * "Generate with AI" writes every chosen channel's fields from the brief and template.
 */
export function StarterPanel({ scope, channels, ctx, setCtx, onFill, onField }: {
    scope: 'platform' | 'tenant';
    channels: string[];
    ctx: AIContext;
    setCtx: (c: AIContext) => void;
    onFill: (f: StarterFill) => void;
    onField: (field: AIField, text: string) => void;
}) {
    const { data: starters = [] } = useBroadcastStarters();
    const [key, setKey] = useState('');
    const [busy, setBusy] = useState(false);
    const shown = starters.filter((s) => s.for_whom === 'any' || (scope === 'platform' ? true : s.for_whom === 'customers'));
    const picked = starters.find((s) => s.key === key);

    const pick = (k: string) => {
        setKey(k);
        const s = starters.find((x) => x.key === k);
        setCtx({ ...ctx, template: s?.name ?? '', brief: ctx.brief || s?.brief || '' });
    };

    const useTemplate = () => {
        if (!picked) return;
        onFill({ kind: picked.kind, subject: picked.email.subject, body: picked.email.body, sms: picked.sms,
            bannerTitle: picked.banner.title, bannerSummary: picked.banner.summary, template: picked.name, brief: ctx.brief || picked.brief });
        toast.success('Template added. Fill in the parts in [square brackets] before sending.');
    };

    const generate = async () => {
        if (!ctx.brief.trim() && !picked) {
            toast.info('Say what the message is about, or pick a template.');
            return;
        }
        const fields: AIField[] = [];
        if (channels.includes('email')) fields.push('email_subject', 'email_body');
        if (channels.includes('sms')) fields.push('sms');
        if (channels.includes('in_app')) fields.push('banner_title', 'banner_summary');
        if (!fields.length) {
            toast.info('Choose email, SMS or a dashboard banner to generate text for.');
            return;
        }
        setBusy(true);
        let done = 0;
        try {
            for (const f of fields) {
                const res = await broadcastsApi.aiWrite(f, aiForm(ctx, {}));
                if (res.text) { onField(f, res.text); done++; }
            }
            if (done) toast.success('Written. Read it through and edit anything that is not right.');
        } catch (err) {
            toast.error(apiError(err, 'The AI writer could not write this just now'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <fieldset className="space-y-3 rounded-lg border border-primary/30 bg-primary/[0.03] p-4">
            <legend className="flex items-center gap-1.5 px-1 text-xs font-semibold"><Wand2 className="h-3.5 w-3.5 text-primary" /> Start from a template or with AI</legend>
            <div className="grid gap-3 sm:grid-cols-3">
                <select value={key} onChange={(e) => pick(e.target.value)} className={inputCls} aria-label="Template">
                    <option value="">Pick a template (optional)</option>
                    {shown.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
                </select>
                <input value={ctx.brief} onChange={(e) => setCtx({ ...ctx, brief: e.target.value })} className={cn(inputCls, 'sm:col-span-2')}
                    placeholder="What is it about? e.g. our new lunch menu, 20% off until Friday" maxLength={400} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" onClick={useTemplate} disabled={!picked} className="gap-1.5 text-xs">Use template</Button>
                <Button type="button" onClick={generate} disabled={busy} className="gap-1.5 text-xs">
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Generate with AI
                </Button>
                <span className="text-[11px] text-muted-foreground">
                    {scope === 'platform' ? 'Free for platform messages.' : 'Uses your free daily AI turns, then AI credits.'} AI never sends anything; you review it first.
                </span>
            </div>
        </fieldset>
    );
}

const CONTACT_TYPES = [
    { value: 'customer', label: 'Customers' },
    { value: 'prospect', label: 'Prospects' },
];
const LEAD_STATUSES = [
    { value: 'new', label: 'New' },
    { value: 'contacted', label: 'Contacted' },
    { value: 'qualified', label: 'Qualified' },
    { value: 'converted', label: 'Converted' },
    { value: 'lost', label: 'Lost' },
];

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button type="button" onClick={onClick}
            className={cn('rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                on ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent')}>
            {children}
        </button>
    );
}

const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export interface CrmFilter { contactTypes: string[]; fromLeads: boolean; leadStatuses: string[]; segmentId: string }

/** Customers, prospects and leads from the sender's MarketFlow CRM. Empty choices mean everyone. */
export function CrmAudiencePicker({ value, onChange }: { value: CrmFilter; onChange: (v: CrmFilter) => void }) {
    const { data: segments = [] } = useCrmSegments();
    return (
        <div className="space-y-3 rounded-lg border border-border p-4">
            <div className="space-y-1.5">
                <p className="text-xs font-semibold">Contact types <span className="font-normal text-muted-foreground">(none picked: all)</span></p>
                <div className="flex flex-wrap gap-2">
                    {CONTACT_TYPES.map((t) => (
                        <Chip key={t.value} on={value.contactTypes.includes(t.value)} onClick={() => onChange({ ...value, contactTypes: toggleIn(value.contactTypes, t.value) })}>{t.label}</Chip>
                    ))}
                    <Chip on={value.fromLeads} onClick={() => onChange({ ...value, fromLeads: !value.fromLeads, leadStatuses: value.fromLeads ? [] : value.leadStatuses })}>Leads only</Chip>
                </div>
            </div>
            {value.fromLeads && (
                <div className="space-y-1.5">
                    <p className="text-xs font-semibold">Lead status <span className="font-normal text-muted-foreground">(none picked: every lead)</span></p>
                    <div className="flex flex-wrap gap-2">
                        {LEAD_STATUSES.map((s) => (
                            <Chip key={s.value} on={value.leadStatuses.includes(s.value)} onClick={() => onChange({ ...value, leadStatuses: toggleIn(value.leadStatuses, s.value) })}>{s.label}</Chip>
                        ))}
                    </div>
                </div>
            )}
            <div className="space-y-1.5">
                <label className="text-xs font-semibold">Segment <span className="font-normal text-muted-foreground">(optional)</span></label>
                <select value={value.segmentId} onChange={(e) => onChange({ ...value, segmentId: e.target.value })} className={inputCls}>
                    <option value="">No segment: everyone matching the choices above</option>
                    {segments.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.member_count})</option>)}
                </select>
            </div>
            <p className="text-[11px] text-muted-foreground">
                People who came in through a lead form count as having agreed to hear from you, unless they opted out. Everyone else needs recorded consent for marketing.
            </p>
        </div>
    );
}

/** Who an occasion greeting reaches: contact types (customers when none is picked) and a segment. */
export function OccasionAudiencePicker({ types, segmentId, onTypes, onSegment }: {
    types: string[]; segmentId: string; onTypes: (v: string[]) => void; onSegment: (v: string) => void;
}) {
    const { data: segments = [] } = useCrmSegments();
    return (
        <div className="space-y-3 rounded-lg border border-border p-4">
            <div className="space-y-1.5">
                <p className="text-xs font-semibold">
                    Goes to <span className="font-normal text-muted-foreground">({segmentId ? 'none picked: the whole segment' : 'none picked: customers'})</span>
                </p>
                <div className="flex flex-wrap gap-2">
                    {CONTACT_TYPES.map((t) => (
                        <Chip key={t.value} on={types.includes(t.value)} onClick={() => onTypes(toggleIn(types, t.value))}>{t.label}</Chip>
                    ))}
                </div>
            </div>
            <label className="block space-y-1.5 text-xs font-semibold">
                <span>Segment <span className="font-normal text-muted-foreground">(optional)</span></span>
                <select value={segmentId} onChange={(e) => onSegment(e.target.value)} className={inputCls}>
                    <option value="">No segment</option>
                    {segments.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.member_count})</option>)}
                </select>
            </label>
            <p className="text-[11px] text-muted-foreground">Only people who agreed to hear from you, and have not opted out, get it.</p>
        </div>
    );
}

/** Pick named tenants for a platform broadcast; an empty pick means every active tenant. */
export function TenantPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
    const [q, setQ] = useState('');
    const { data: tenants = [], isLoading } = useQuery({
        queryKey: ['platform_tenants_filter_list'],
        queryFn: async () => (await settingsApi.listPlatformTenants()).filter((t) => t.slug !== 'codevertex'),
        staleTime: 5 * 60_000,
    });
    const needle = q.trim().toLowerCase();
    const shown = needle ? tenants.filter((t) => t.name.toLowerCase().includes(needle) || t.slug.toLowerCase().includes(needle)) : tenants;
    return (
        <div className="space-y-2 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold">{value.length ? `${value.length} tenant${value.length === 1 ? '' : 's'} picked` : 'Pick the tenants'}</p>
                {value.length > 0 && <button type="button" onClick={() => onChange([])} className="text-[11px] text-primary hover:underline">Clear</button>}
            </div>
            <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input value={q} onChange={(e) => setQ(e.target.value)} className={cn(inputCls, 'pl-8')} placeholder="Search tenants" />
            </div>
            <div className="max-h-52 overflow-y-auto rounded-md border border-border">
                {isLoading && <p className="p-3 text-xs text-muted-foreground">Loading tenants…</p>}
                {!isLoading && shown.length === 0 && <p className="p-3 text-xs text-muted-foreground">No tenant matches.</p>}
                {shown.map((t) => {
                    const on = value.includes(t.id);
                    return (
                        <button key={t.id} type="button" onClick={() => onChange(toggleIn(value, t.id))}
                            className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent', on && 'bg-primary/10')}>
                            <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border')}>
                                {on && <Check className="h-3 w-3" />}
                            </span>
                            <span className="truncate">{t.name}</span>
                            <span className="ml-auto truncate text-[11px] text-muted-foreground">{t.slug}</span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

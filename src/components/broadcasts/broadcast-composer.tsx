'use client';

import { Button } from '@/components/ui/base';
import { useSaveBroadcast, useWhatsAppTemplates } from '@/hooks/use-broadcasts';
import { broadcastsApi, type AIField, type Broadcast, type BroadcastInput, type Channel, type SendScope } from '@/lib/api/broadcasts';
import { cn } from '@/lib/utils';
import { Eye, Loader2, Save, Send } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
    CrmAudiencePicker, OptimiseButton, PlaceholderChips, StarterPanel, TenantPicker, useTokenInserter,
    type AIContext, type CrmFilter, type StarterFill,
} from './compose-helpers';
import { apiError, CHANNEL_LABELS, fromLocalInput, inputCls, KIND_LABELS, toLocalInput } from './shared';

const SEND_CHANNELS: Channel[] = ['email', 'sms', 'whatsapp', 'in_app'];

/** A starter's fill-in gap such as [date]; the server refuses to send with one left (same pattern). */
const GAP_RE = /\[[A-Za-z][^[\]\n]{0,80}\]/g;

interface Props {
    scope: SendScope;
    initial?: Broadcast;
    onDone: (saved?: Broadcast) => void;
}

/**
 * Write or edit a broadcast. Saving keeps it as a draft; "Save and send for approval" moves it
 * to the approval queue. Nothing is sent until someone with the approve permission approves it.
 */
export function BroadcastComposer({ scope, initial, onDone }: Props) {
    const save = useSaveBroadcast();
    const { data: templates = [] } = useWhatsAppTemplates();
    const c = initial?.content ?? {};

    const [title, setTitle] = useState(initial?.title ?? '');
    const [kind, setKind] = useState<BroadcastInput['kind']>(initial?.kind ?? (scope === 'platform' ? 'announcement' : 'marketing'));
    const [channels, setChannels] = useState<Channel[]>(initial?.channels ?? ['email']);
    const [audienceType, setAudienceType] = useState<string>(
        (initial?.audience?.type as string) ?? (scope === 'platform' ? 'platform_tenants' : 'tenant_customers'),
    );
    const [crm, setCrm] = useState<CrmFilter>({
        contactTypes: initial?.audience?.contact_types ?? [],
        fromLeads: Boolean(initial?.audience?.from_leads),
        leadStatuses: initial?.audience?.lead_statuses ?? [],
        segmentId: initial?.audience?.segment_id ?? '',
    });
    const [plans, setPlans] = useState<string>((initial?.audience?.filters?.plan ?? []).join(', '));
    const [tenantIds, setTenantIds] = useState<string[]>(initial?.audience?.filters?.tenant_ids ?? []);
    const [tenantMode, setTenantMode] = useState<'all' | 'pick'>((initial?.audience?.filters?.tenant_ids ?? []).length ? 'pick' : 'all');
    const [aiCtx, setAiCtx] = useState<AIContext>({ brief: '', template: '', audience: '', kind: '' });
    const tokens = useTokenInserter();
    const [subject, setSubject] = useState(c.email?.subject ?? '');
    const [body, setBody] = useState(c.email?.body ?? '');
    const [sms, setSms] = useState(c.sms?.body ?? '');
    // The update template on offer differs by business type (a Forever Business Owner has their own).
    const [pickedTemplate, setWaTemplate] = useState(c.whatsapp?.template ?? '');
    const waTemplate = pickedTemplate || templates.find((t) => t.name.includes('update'))?.name || 'broadcast_update_v1';
    const [waMessage, setWaMessage] = useState(c.whatsapp?.message ?? '');
    const [bannerTitle, setBannerTitle] = useState(c.in_app?.title ?? '');
    const [bannerSummary, setBannerSummary] = useState(c.in_app?.summary ?? '');
    const [bannerDays, setBannerDays] = useState(c.in_app?.days ?? 7);
    const [sendAt, setSendAt] = useState(toLocalInput(initial?.send_at));
    const [attested, setAttested] = useState(Boolean(initial?.metadata?.consent_attested));
    const [preview, setPreview] = useState<Record<string, string> | null>(null);
    const [previewing, setPreviewing] = useState(false);

    const templateParams = useMemo(() => templates.find((t) => t.name === waTemplate)?.params ?? [], [templates, waTemplate]);
    const marketing = kind !== 'service_notice';
    const isCustomers = audienceType === 'tenant_customers';
    const toTenants = audienceType === 'platform_tenants';
    // What the AI writer is told about the readers and the kind of message.
    const ctx: AIContext = {
        ...aiCtx,
        kind: KIND_LABELS[kind],
        audience: toTenants ? 'businesses that use our software'
            : isCustomers ? [crm.contactTypes.join(' and ') || 'customers and prospects', crm.fromLeads ? 'who came in as leads' : ''].filter(Boolean).join(' ')
                : 'our staff',
    };

    const toggle = (ch: Channel) => setChannels((prev) => (prev.includes(ch) ? prev.filter((x) => x !== ch) : [...prev, ch]));

    const fillFromStarter = (f: StarterFill) => {
        setKind(f.kind);
        if (!title.trim()) setTitle(f.template);
        setSubject(f.subject);
        setBody(f.body);
        setSms(f.sms);
        if (f.bannerTitle) setBannerTitle(f.bannerTitle);
        if (f.bannerSummary) setBannerSummary(f.bannerSummary);
    };
    const setters: Record<AIField, (v: string) => void> = {
        email_subject: setSubject, email_body: setBody, sms: setSms, banner_title: setBannerTitle, banner_summary: setBannerSummary,
    };

    const input = (): BroadcastInput => {
        const content: BroadcastInput['content'] = {};
        if (channels.includes('email')) content.email = { subject, body };
        if (channels.includes('sms')) content.sms = { body: sms };
        if (channels.includes('whatsapp')) content.whatsapp = { template: waTemplate, params: templateParams, message: waMessage };
        if (channels.includes('in_app')) content.in_app = { title: bannerTitle, summary: bannerSummary, days: bannerDays };
        const audience: BroadcastInput['audience'] = channels.length === 1 && channels[0] === 'in_app' ? {} : { type: audienceType };
        if (isCustomers && audience.type) {
            if (crm.segmentId) audience.segment_id = crm.segmentId;
            if (crm.contactTypes.length) audience.contact_types = crm.contactTypes;
            if (crm.fromLeads) audience.from_leads = true;
            if (crm.fromLeads && crm.leadStatuses.length) audience.lead_statuses = crm.leadStatuses;
        }
        const planList = plans.split(',').map((p) => p.trim()).filter(Boolean);
        if (toTenants && audience.type) {
            const filters: NonNullable<BroadcastInput['audience']['filters']> = {};
            if (planList.length) filters.plan = planList;
            if (tenantMode === 'pick' && tenantIds.length) filters.tenant_ids = tenantIds;
            if (Object.keys(filters).length) audience.filters = filters;
        }
        return { title, kind, channels, content, audience, send_at: fromLocalInput(sendAt), consent_attested: attested };
    };

    const gaps = (): string[] => {
        const texts: string[] = [];
        if (channels.includes('email')) texts.push(subject, body);
        if (channels.includes('sms')) texts.push(sms);
        if (channels.includes('whatsapp')) texts.push(waMessage);
        if (channels.includes('in_app')) texts.push(bannerTitle, bannerSummary);
        return [...new Set(texts.flatMap((t) => t.match(GAP_RE) ?? []))];
    };

    const runPreview = async () => {
        setPreviewing(true);
        try {
            const texts: Record<string, string> = {};
            if (channels.includes('email')) { texts['email.subject'] = subject; texts['email.body'] = body; }
            if (channels.includes('sms')) texts['sms.body'] = sms;
            if (channels.includes('whatsapp') && waMessage) texts['whatsapp.message'] = waMessage;
            const res = await broadcastsApi.preview(texts);
            setPreview(res.rendered);
        } catch (err) {
            toast.error(apiError(err, 'Could not preview the message'));
        } finally {
            setPreviewing(false);
        }
    };

    const submit = async (forApproval: boolean) => {
        if (forApproval) {
            const left = gaps();
            if (left.length) {
                toast.error(`Fill in or remove ${left.join(', ')} first. You can save it as a draft meanwhile.`);
                return;
            }
            if (toTenants && tenantMode === 'pick' && !tenantIds.length) {
                toast.error('Pick at least one tenant, or choose all active tenants.');
                return;
            }
        }
        try {
            const saved = await save.mutateAsync({ id: initial?.id, body: input() });
            if (forApproval) {
                if (saved.status === 'draft' || saved.status === 'rejected') {
                    await broadcastsApi.act(saved.id, 'submit');
                }
                toast.success('Saved and sent for approval');
            } else {
                toast.success('Draft saved');
            }
            onDone(saved);
        } catch (err) {
            toast.error(apiError(err, 'Could not save the message'));
        }
    };

    return (
        <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-xs font-semibold">Name</label>
                    <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="New product launch, October" maxLength={160} />
                </div>
                <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Type</label>
                    <select value={kind} onChange={(e) => setKind(e.target.value as BroadcastInput['kind'])} className={inputCls}>
                        {Object.entries(KIND_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                    </select>
                </div>
            </div>
            <p className="text-[11px] text-muted-foreground -mt-3">
                {marketing
                    ? 'Greetings, offers and announcements are marketing: only people who agreed to hear from you get them, and every message carries an opt-out.'
                    : 'Service notices (planned maintenance, changes to how you work) reach everyone who has not blocked you completely.'}
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Who gets it</label>
                    {scope === 'platform' ? (
                        <select value={audienceType} onChange={(e) => setAudienceType(e.target.value)} className={inputCls}>
                            <option value="platform_tenants">Tenants (businesses on the platform)</option>
                            <option value="tenant_customers">Our contacts, prospects and leads</option>
                        </select>
                    ) : (
                        <select value={audienceType} onChange={(e) => setAudienceType(e.target.value)} className={inputCls}>
                            <option value="tenant_customers">My customers, prospects and leads</option>
                            <option value="tenant_users">My staff</option>
                        </select>
                    )}
                </div>
                {toTenants && (
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold">Which tenants</label>
                        <select value={tenantMode} onChange={(e) => setTenantMode(e.target.value as 'all' | 'pick')} className={inputCls}>
                            <option value="all">All active tenants</option>
                            <option value="pick">Only the tenants I pick</option>
                        </select>
                    </div>
                )}
            </div>
            {toTenants && tenantMode === 'pick' && <TenantPicker value={tenantIds} onChange={setTenantIds} />}
            {toTenants && (
                <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Plans <span className="font-normal text-muted-foreground">(optional, comma separated)</span></label>
                    <input value={plans} onChange={(e) => setPlans(e.target.value)} className={inputCls} placeholder="Every plan" />
                    <p className="text-[11px] text-muted-foreground">Each tenant gets one copy per channel: owners and admins with verified contacts first, then the business contact, then the main branch.</p>
                </div>
            )}
            {isCustomers && <CrmAudiencePicker value={crm} onChange={setCrm} />}

            <div className="space-y-1.5">
                <label className="text-xs font-semibold">Channels</label>
                <div className="flex flex-wrap gap-2">
                    {SEND_CHANNELS.map((ch) => (
                        <button type="button" key={ch} onClick={() => toggle(ch)}
                            className={cn('rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                                channels.includes(ch) ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent')}>
                            {CHANNEL_LABELS[ch]}
                        </button>
                    ))}
                </div>
            </div>

            <StarterPanel scope={scope} channels={channels} ctx={ctx} setCtx={setAiCtx} onFill={fillFromStarter}
                onField={(f, text) => setters[f](text)} />

            <PlaceholderChips onPick={tokens.insert} active={tokens.active} forTenants={toTenants} />

            {channels.includes('email') && (
                <fieldset className="space-y-3 rounded-lg border border-border p-4">
                    <legend className="px-1 text-xs font-semibold">Email</legend>
                    <div className="flex items-center gap-2">
                        <input {...tokens.bind('subject', subject, setSubject)} className={inputCls} placeholder="Subject" />
                        <OptimiseButton field="email_subject" value={subject} onDone={setSubject} ctx={ctx} />
                    </div>
                    <textarea rows={8} {...tokens.bind('body', body, setBody)} className={inputCls}
                        placeholder={'Dear {first_name},\n\nWrite your message. Leave a blank line between paragraphs.'} />
                    <div className="flex justify-end -mt-2"><OptimiseButton field="email_body" value={body} onDone={setBody} ctx={ctx} /></div>
                    {marketing && <p className="text-[11px] text-muted-foreground">An unsubscribe link and one-click unsubscribe headers are added for you.</p>}
                </fieldset>
            )}

            {channels.includes('sms') && (
                <fieldset className="space-y-2 rounded-lg border border-border p-4">
                    <legend className="px-1 text-xs font-semibold">SMS</legend>
                    <textarea rows={3} {...tokens.bind('sms', sms, setSms)} className={inputCls} placeholder="Dear {first_name}, ..." />
                    <div className="flex items-start justify-between gap-2">
                        <p className="text-[11px] text-muted-foreground">
                            {sms.length} characters{marketing ? ', plus "Reply STOP to opt out"' : ''}. Every 160 characters (70 with emoji) is one SMS credit per person.
                        </p>
                        <OptimiseButton field="sms" value={sms} onDone={setSms} ctx={ctx} />
                    </div>
                </fieldset>
            )}

            {channels.includes('whatsapp') && (
                <fieldset className="space-y-2 rounded-lg border border-border p-4">
                    <legend className="px-1 text-xs font-semibold">WhatsApp</legend>
                    <select value={waTemplate} onChange={(e) => setWaTemplate(e.target.value)} className={inputCls}>
                        {templates.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
                    </select>
                    <p className="text-[11px] text-muted-foreground">
                        WhatsApp only sends wording Meta has approved. This template fills in: {templateParams.join(', ') || 'nothing'}.
                        {marketing && ' It has a "Stop promotions" button.'}
                    </p>
                    {templateParams.includes('message') && (
                        <textarea rows={3} {...tokens.bind('whatsapp', waMessage, setWaMessage)} className={inputCls}
                            placeholder="Your message (no links; links go on buttons)" />
                    )}
                </fieldset>
            )}

            {channels.includes('in_app') && (
                <fieldset className="space-y-2 rounded-lg border border-border p-4">
                    <legend className="px-1 text-xs font-semibold">Dashboard banner</legend>
                    <div className="flex items-center gap-2">
                        <input {...tokens.bind('banner_title', bannerTitle, setBannerTitle)} className={inputCls} placeholder="Banner title" maxLength={120} />
                        <OptimiseButton field="banner_title" value={bannerTitle} onDone={setBannerTitle} ctx={ctx} />
                    </div>
                    <textarea rows={2} {...tokens.bind('banner_summary', bannerSummary, setBannerSummary)} className={inputCls} placeholder="One or two sentences" />
                    <div className="flex justify-end -mt-1"><OptimiseButton field="banner_summary" value={bannerSummary} onDone={setBannerSummary} ctx={ctx} /></div>
                    <label className="flex items-center gap-2 text-xs">
                        Show for
                        <input type="number" min={1} max={90} value={bannerDays} onChange={(e) => setBannerDays(Number(e.target.value) || 7)} className={cn(inputCls, 'w-20')} />
                        days
                    </label>
                </fieldset>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Send at <span className="font-normal text-muted-foreground">(empty: as soon as approved)</span></label>
                    <input type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} className={inputCls} />
                    {marketing && <p className="text-[11px] text-muted-foreground">Marketing messages go out between 08:00 and 20:00 only, paced to stay within each provider&apos;s limits.</p>}
                </div>
                {isCustomers && marketing && (
                    <label className="flex items-start gap-2 text-xs pt-6">
                        <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} className="mt-0.5" />
                        <span>Contacts added before consent was recorded also agreed to hear from us. Without this, only people with recorded consent or who came in through a lead form get it.</span>
                    </label>
                )}
            </div>

            {preview && (
                <div className="space-y-2 rounded-lg border border-border p-4 text-sm">
                    <p className="text-xs font-semibold text-muted-foreground">Preview for a sample recipient</p>
                    {Object.entries(preview).filter(([k]) => k !== 'sms.body').map(([k, v]) => (
                        <div key={k}>
                            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{k.replace('.', ' ')}</p>
                            <p className="whitespace-pre-wrap">{v}</p>
                        </div>
                    ))}
                </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => onDone()}>Cancel</Button>
                <Button type="button" variant="outline" onClick={runPreview} disabled={previewing} className="gap-2">
                    {previewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />} Preview
                </Button>
                <Button type="button" variant="outline" onClick={() => submit(false)} disabled={save.isPending} className="gap-2">
                    <Save className="h-4 w-4" /> Save draft
                </Button>
                <Button type="button" onClick={() => submit(true)} disabled={save.isPending} className="gap-2">
                    {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Save and send for approval
                </Button>
            </div>
        </div>
    );
}

'use client';

import { useTenantOutlets } from '@/components/outlet-filter';
import { WhatsAppBusinessProfileSection } from '@/components/settings/whatsapp-business-profile';
import { Badge, Button, Card, CardContent, Switch } from '@/components/ui/base';
import {
    settingsKeys,
    useSyncTenantWhatsAppTemplates,
    useTenantProviders,
    useTenantWhatsAppTemplates,
    useTestTenantProvider,
    useWebhookConfig,
    type TemplateSyncProgress,
} from '@/hooks/use-settings';
import { useWhatsAppEmbeddedSignup } from '@/hooks/use-whatsapp-embedded-signup';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { needsWhatsAppVerification, whatsappApi, whatsappErrorMessage, type WhatsAppRegistrationState } from '@/lib/api/whatsapp';
import { settingsApi } from '@/lib/api/settings';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth';
import { useOutletFilterStore } from '@/store/outlet-filter';
import { useTenantFilterStore } from '@/store/tenant-filter';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { AlertCircle, Check, CheckCircle2, ChevronDown, Copy, ExternalLink, Globe, Loader2, Lock, Mail, MessageCircle, MessageSquare, PlugZap, RefreshCw, Save, UploadCloud, Webhook, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

const EMAIL_PROVIDERS = ['smtp', 'brevo'];
const SMS_PROVIDERS = ['africastalking'];
// meta_cloud (official Meta WhatsApp Cloud API) is the only supported WhatsApp provider.
const WHATSAPP_PROVIDERS = ['meta_cloud'];
// Push (FCM) is platform-level only — configured at /platform/providers, not per-tenant
const PUSH_PROVIDERS: string[] = [];

function getProvidersForChannel(channelId: string): string[] {
    switch (channelId) {
        case 'email': return EMAIL_PROVIDERS;
        case 'sms': return SMS_PROVIDERS;
        case 'whatsapp': return WHATSAPP_PROVIDERS;
        case 'push': return PUSH_PROVIDERS;
        default: return [];
    }
}

// Values the form shows before the tenant types anything. No SMTP host: a sample host looked like a
// saved one, so a tenant on the platform's account seemed to send through smtp.gmail.com.
const FIELD_DEFAULTS: Record<string, string> = {
    port: '587',
    start_tls: 'true',
};

function ProviderSettingsForm({ fields, settings, savedSettings, isLoading, isSaving, onFieldChange, onSave }: {
    fields: { key: string; label: string; type: string; placeholder: string }[];
    settings: Record<string, string>;
    savedSettings?: Record<string, string>;
    isLoading: boolean;
    isSaving: boolean;
    onFieldChange: (key: string, value: string) => void;
    onSave: () => void;
}) {
    if (fields.length === 0) return (
        <div className="bg-muted/30 p-2.5 rounded-lg border border-border text-xs text-muted-foreground flex items-center gap-2">
            <Lock className="h-3 w-3 shrink-0" />
            No configurable settings for this provider.
        </div>
    );

    return (
        <div className="space-y-4">
            {isLoading ? (
                <div className="flex items-center gap-2 text-muted-foreground text-sm">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading settings...
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {fields.map((field) => field.type === 'banner' ? (
                        <div key={field.key} className="md:col-span-2 rounded-lg bg-primary/10 border border-primary/30 p-3 text-xs text-foreground leading-relaxed">
                            <span className="font-bold text-primary">ℹ️ {field.label || 'Guide'}:</span> {field.placeholder}
                        </div>
                    ) : (
                        <div key={field.key} className="space-y-1.5">
                            <label className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                                {field.type === 'password' ? <Lock className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                                {field.label}
                            </label>
                            {field.type === 'switch' ? (
                                <div className="flex items-center h-10 pt-1">
                                    <Switch
                                        checked={(settings[field.key] ?? FIELD_DEFAULTS[field.key] ?? 'true') !== 'false'}
                                        onCheckedChange={(val) => onFieldChange(field.key, val ? 'true' : 'false')}
                                    />
                                </div>
                            ) : (
                                <input
                                    type={field.type}
                                    value={settings[field.key] ?? FIELD_DEFAULTS[field.key] ?? ''}
                                    placeholder={savedSettings?.[field.key] && savedSettings[field.key] !== '' ? 'Leave blank to keep current value' : field.placeholder}
                                    onChange={(e) => onFieldChange(field.key, e.target.value)}
                                    className="w-full bg-accent/20 p-2.5 rounded-lg border border-border text-sm font-mono focus:ring-1 focus:ring-primary outline-none transition-all"
                                />
                            )}
                        </div>
                    ))}
                </div>
            )}
            <div className="pt-2 flex justify-end">
                <Button
                    size="sm"
                    className="gap-2 shadow-lg shadow-primary/10"
                    disabled={isSaving}
                    onClick={onSave}
                >
                    {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    {isSaving ? 'Saving...' : 'Save Settings'}
                </Button>
            </div>
        </div>
    );
}

type InheritedProviderSettings = { from: 'business' | 'platform'; effective: Record<string, string>; keys: string[] };

// The values a business or outlet without its own account sends with: the business's account, or the
// platform's (Platform > Providers), read only. Secrets never reach the page; anyone but a platform
// owner gets only the sender values, so the account rows they cannot see are left out rather than
// shown empty.
function InheritedSettingsPanel({ fields, inherited, outletName, onCustomize }: {
    fields: { key: string; label: string; type: string; placeholder: string }[];
    inherited: InheritedProviderSettings;
    outletName?: string;
    onCustomize: () => void;
}) {
    const isPlatformOwner = useAuthStore((s) => s.user?.isPlatformOwner === true);
    const fromBusiness = inherited.from === 'business';
    const shown = fields.filter((f) => f.type !== 'banner' && f.type !== 'password' && f.type !== 'switch'
        && (isPlatformOwner || inherited.effective[f.key] !== undefined));
    return (
        <div className="space-y-4">
            <div className="rounded-lg bg-primary/10 border border-primary/30 p-3 text-xs text-foreground leading-relaxed flex flex-wrap items-center gap-x-2 gap-y-1">
                <Lock className="h-3 w-3 text-primary shrink-0" />
                <span className="font-bold text-primary">
                    {fromBusiness ? 'Inherited from the business.' : <>Inherited from Platform &gt; Providers.</>}
                </span>
                <span>
                    {outletName ?? 'This organization'} has no account of its own here, so messages go out through the {fromBusiness ? 'business' : 'platform'}&apos;s.
                </span>
                {isPlatformOwner && !fromBusiness && (
                    <Link href="/platform/providers" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                        Open Platform &gt; Providers <ExternalLink className="h-3 w-3" />
                    </Link>
                )}
            </div>
            {shown.length > 0 && (
                <dl className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {shown.map((field) => {
                        const value = inherited.effective[field.key];
                        const isInherited = inherited.keys.includes(field.key);
                        return (
                            <div key={field.key} className="space-y-1.5 min-w-0">
                                <dt className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                                    <Globe className="h-3 w-3" />
                                    {field.label}
                                    {value !== undefined && !isInherited && <Badge variant="outline" className="text-[10px] ml-1">{outletName ? 'This outlet' : 'This organization'}</Badge>}
                                </dt>
                                <dd className={cn('w-full bg-muted/30 p-2.5 rounded-lg border border-border text-sm font-mono break-all', value === undefined && 'text-muted-foreground italic font-sans')}>
                                    {value ?? 'Not set'}
                                </dd>
                            </div>
                        );
                    })}
                </dl>
            )}
            <div className="pt-2 flex justify-end">
                <Button size="sm" variant="outline" className="gap-2" onClick={onCustomize}>
                    {outletName ? 'Give this outlet its own account' : 'Use custom settings for this tenant'}
                </Button>
            </div>
        </div>
    );
}

function TestConnectionSection({ channelId, providerName }: { channelId: string; providerName: string }) {
    const [to, setTo] = useState('');
    const testMutation = useTestTenantProvider();
    const outletName = useOutletFilterStore((s) => s.selectedOutlet?.name);
    const requiresTo = channelId === 'email';

    const handleTest = () => {
        testMutation.mutate({ provider_type: channelId, provider_name: providerName, to: to.trim() || undefined });
    };

    const result = testMutation.data;

    return (
        <div className="pt-4 mt-2 border-t border-border/50 space-y-3">
            <div className="flex items-center gap-2">
                <PlugZap className="h-3.5 w-3.5 text-primary" />
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Test Connection</h4>
            </div>
            <div className="flex gap-2">
                <input
                    type="text"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    placeholder={requiresTo ? 'Email address to send a test message to' : 'Optional — phone number/recipient for a real test send'}
                    className="flex-1 bg-accent/20 p-2.5 rounded-lg border border-border text-sm focus:ring-1 focus:ring-primary outline-none"
                />
                <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 gap-1.5"
                    disabled={testMutation.isPending || (requiresTo && !to.trim())}
                    onClick={handleTest}
                >
                    {testMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
                    Test
                </Button>
            </div>
            {!requiresTo && (
                <p className="text-[11px] text-muted-foreground">
                    Leave the recipient blank to just verify the credentials (account balance / number status) without sending a real message, where supported.
                    {channelId === 'sms' && ' A real test SMS uses one SMS credit.'}
                </p>
            )}
            {outletName && (
                <p className="text-[11px] text-muted-foreground">
                    The test goes out as messages for <strong>{outletName}</strong> do.
                </p>
            )}
            {result && (
                <div className={cn(
                    "flex items-start gap-2 p-3 rounded-lg border text-xs",
                    result.success ? "bg-green-500/5 border-green-500/20 text-green-700 dark:text-green-400" : "bg-destructive/5 border-destructive/20 text-destructive"
                )}>
                    {result.success ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" /> : <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />}
                    <div className="space-y-1">
                        <p className="font-semibold">{result.success ? (result.message ?? 'Connection verified') : (result.error ?? 'Test failed')}</p>
                        {result.info && (
                            <div className="font-mono text-[11px] opacity-80 space-y-0.5">
                                {Object.entries(result.info).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => (
                                    <div key={k}>{k}: {String(v)}</div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}
            {testMutation.isError && !result && (
                <div className="flex items-start gap-2 p-3 rounded-lg border bg-destructive/5 border-destructive/20 text-destructive text-xs">
                    <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{(testMutation.error as any)?.response?.data?.error ?? 'Test connection failed'}</span>
                </div>
            )}
        </div>
    );
}

function WebhookConfigCard({ kind }: { kind: 'whatsapp' | 'sms' }) {
    const { data, isLoading } = useWebhookConfig();

    const copy = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            toast.success('Copied to clipboard');
        } catch {
            toast.error('Failed to copy');
        }
    };

    if (isLoading || !data) return null;

    const rows = kind === 'whatsapp'
        ? [
            { label: 'Callback URL', value: data.whatsapp_callback_url },
            { label: 'Verify Token', value: data.whatsapp_verify_token },
        ]
        : [
            { label: 'Delivery Report Callback URL', value: data.africastalking_dlr_callback_url },
        ];

    return (
        <div className="mb-4 p-4 rounded-lg bg-accent/10 border border-border space-y-3">
            <div className="flex items-center gap-2">
                <Webhook className="h-3.5 w-3.5 text-primary" />
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                    Webhook Configuration — paste into {kind === 'whatsapp' ? "Meta's WhatsApp Manager" : "Africa's Talking dashboard"}
                </h4>
            </div>
            {rows.map((row) => (
                <div key={row.label} className="space-y-1">
                    <label className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">{row.label}</label>
                    <div className="flex items-center gap-2">
                        <div className="flex-1 bg-card p-2 rounded-lg border border-border text-xs font-mono truncate">{row.value}</div>
                        <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={() => copy(row.value)}>
                            <Copy className="h-3 w-3" />
                        </Button>
                    </div>
                </div>
            ))}
        </div>
    );
}

/**
 * A saved phone number ID counts as connected only with something to send it with: its WhatsApp account,
 * a token, or the portfolio link marker. A number ID on its own (typed into the old manual field) cannot
 * send, sync templates or edit the profile, so it is shown as not linked yet.
 */
function whatsAppNumberState(s?: Record<string, string>): { linked?: string; unlinked?: string } {
    const id = s?.phone_number_id?.trim();
    if (!id) return {};
    if (s?.waba_id?.trim() || s?.access_token?.trim() || s?.token_source === 'platform') return { linked: id };
    return { unlinked: id };
}

/**
 * Platform owners only: verifies a number again with a code Meta sends by SMS or voice, then the API
 * registers it with its saved PIN, so nobody has to open WhatsApp Manager for it.
 */
function WhatsAppVerifyStep({ phoneNumberId, onVerified }: { phoneNumberId: string; onVerified: (state: WhatsAppRegistrationState) => void }) {
    const [method, setMethod] = useState<'SMS' | 'VOICE'>('SMS');
    const [code, setCode] = useState('');
    const [sent, setSent] = useState(false);
    const [sending, setSending] = useState(false);
    const [verifying, setVerifying] = useState(false);

    const send = async () => {
        setSending(true);
        try {
            const res = await whatsappApi.requestVerificationCode(method);
            toast.success(res.message || 'Verification code sent');
            setSent(true);
        } catch (error: any) {
            toast.error(whatsappErrorMessage(error, 'Could not send the code'), { duration: 12000 });
        } finally {
            setSending(false);
        }
    };

    const verify = async () => {
        setVerifying(true);
        try {
            const res = await whatsappApi.verifyCode(code.trim());
            toast.success(res.registered ? 'WhatsApp number verified and connected' : res.message || 'Number verified');
            setCode('');
            onVerified({ ...res, known: true, phone_number_id: res.phone_number_id || phoneNumberId });
        } catch (error: any) {
            toast.error(whatsappErrorMessage(error, 'Could not verify the code'), { duration: 12000 });
        } finally {
            setVerifying(false);
        }
    };

    const codeOk = /^\d{6}$/.test(code.replace(/\s/g, ''));

    return (
        <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/5 space-y-2">
            <h5 className="text-xs font-bold">Verify this number</h5>
            <p className="text-[11px] text-muted-foreground">
                Meta needs Phone Number ID <span className="font-mono">{phoneNumberId}</span> verified again before it can
                be registered. Send a code to the number, then enter it here.
            </p>
            <div className="flex items-center gap-3 flex-wrap text-xs">
                {(['SMS', 'VOICE'] as const).map((m) => (
                    <label key={m} className="flex items-center gap-1.5">
                        <input type="radio" name="wa-code-method" checked={method === m} onChange={() => setMethod(m)} />
                        {m === 'SMS' ? 'SMS' : 'Voice call'}
                    </label>
                ))}
                <Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={sending} onClick={send}>
                    {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageSquare className="h-3.5 w-3.5" />}
                    {sent ? 'Send a new code' : 'Send code'}
                </Button>
            </div>
            {sent && (
                <div className="flex items-center gap-2 flex-wrap">
                    <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={7}
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        placeholder="6-digit code"
                        aria-label="Verification code"
                        className="w-32 bg-accent/20 p-2 rounded-lg border border-border text-sm font-mono tracking-widest focus:ring-1 focus:ring-primary outline-none"
                    />
                    <Button type="button" size="sm" className="gap-1.5" disabled={!codeOk || verifying} onClick={verify}>
                        {verifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        Verify
                    </Button>
                </div>
            )}
        </div>
    );
}

function WhatsAppConnectButton({ onConnected, onDisconnected, connectedPhoneId, unlinkedPhoneId }: { onConnected?: () => void; onDisconnected?: () => void; connectedPhoneId?: string; unlinkedPhoneId?: string }) {
    const { configured, missing, launchSignup, status, isCompleting, completeError, completeSuccess, paymentMethodMissing } = useWhatsAppEmbeddedSignup();
    const { confirm, dialog } = useConfirm();
    const isPlatformOwner = useAuthStore((s) => s.user?.isPlatformOwner === true);
    const [disconnecting, setDisconnecting] = useState(false);
    const [releaseOnMeta, setReleaseOnMeta] = useState(false);
    const [lastRegistration, setRegistration] = useState<WhatsAppRegistrationState | null>(null);
    const [registrationOutlet, setRegistrationOutlet] = useState('');
    const [reregistering, setReregistering] = useState(false);

    // A number linked here can still be missing on Meta (deregistered): ask Meta, so the panel says so
    // and offers Re-register number instead of showing it as connected. An answer for another number
    // or outlet (before a switch) is ignored.
    const outlet = useOutletFilterStore((s) => s.selectedOutlet);
    const outletId = outlet?.id ?? '';
    const { outlets } = useTenantOutlets();
    useEffect(() => {
        let live = true;
        whatsappApi.registration().then((r) => { if (live) { setRegistration(r); setRegistrationOutlet(outletId); } }).catch(() => {});
        return () => { live = false; };
    }, [connectedPhoneId, outletId]);
    const loadedRegistration = registrationOutlet === outletId ? lastRegistration : null;
    const registration = loadedRegistration?.phone_number_id === connectedPhoneId ? loadedRegistration : null;
    const usesShared = !connectedPhoneId && loadedRegistration?.shared_number === true;
    const notRegistered = !!connectedPhoneId && registration?.known === true && !registration.registered;
    // Meta wants the number verified with a code again (133006 on Re-register, or its live state).
    const [verifyAsked, setVerifyAsked] = useState('');
    const showVerify = !!connectedPhoneId && isPlatformOwner && (registration?.needs_verification === true || verifyAsked === connectedPhoneId);

    // Removes the saved connection so messages stop going out from it. The number stays registered on
    // Meta unless releasing it is ticked, so it can be connected or linked again at once.
    const disconnect = async () => {
        const { ok } = await confirm({
            title: outlet ? `Disconnect the WhatsApp number of ${outlet.name}?` : 'Disconnect this WhatsApp number?',
            description: releaseOnMeta
                ? 'Messages stop going out from this number straight away. We also release the number from Cloud API on Meta (never one another business still uses) and remove it here.'
                : 'Messages stop going out from this number straight away and it is removed here. The number stays registered on Meta, so it can be linked again at once.',
            confirmLabel: 'Disconnect',
            tone: 'destructive',
        });
        if (!ok) return;
        setDisconnecting(true);
        try {
            const res = await whatsappApi.disconnect(releaseOnMeta);
            toast.success('WhatsApp number disconnected', {
                description: res.notes?.filter((n) => !n.startsWith('to delete')).join('. ') || undefined,
            });
            setReleaseOnMeta(false);
            onDisconnected?.();
        } catch (error: any) {
            toast.error(whatsappErrorMessage(error, 'Could not disconnect the WhatsApp number'));
        } finally {
            setDisconnecting(false);
        }
    };

    // Registers the linked number on Cloud API again with its saved PIN, without disconnecting it.
    const reregister = async () => {
        setReregistering(true);
        try {
            const res = await whatsappApi.reregister();
            toast.success(res.message || 'WhatsApp number registered');
            setRegistration(await whatsappApi.registration().catch(() => null));
        } catch (error: any) {
            if (needsWhatsAppVerification(error)) {
                setVerifyAsked(connectedPhoneId ?? '');
                toast.warning('Meta needs this number verified again: send a code by SMS or voice below.', { duration: 12000 });
            } else {
                toast.error(whatsappErrorMessage(error, 'Could not register the WhatsApp number'), { duration: 12000 });
            }
        } finally {
            setReregistering(false);
        }
    };

    useEffect(() => {
        if (completeSuccess) {
            toast.success('WhatsApp number connected');
            if (paymentMethodMissing) {
                toast.warning('Almost there: our team is adding the payment setup for your WhatsApp account. Order and reminder messages start once it is in place.', { duration: 12000 });
            }
            // The form below holds its values in local state, so reload it to show the new number.
            onConnected?.();
        }
        if (completeError) toast.error((completeError as any)?.response?.data?.error ?? 'Failed to complete WhatsApp connection');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [completeSuccess, completeError]);

    const busy = status === 'loading-sdk' || status === 'awaiting-popup' || isCompleting;

    return (
        <div className="mb-4 p-4 rounded-lg bg-emerald-500/5 border border-emerald-500/20 space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                    <h4 className="text-sm font-bold flex items-center gap-1.5">
                        <MessageCircle className="h-4 w-4 text-emerald-600" />
                        {notRegistered ? 'Number not registered on Meta' : connectedPhoneId ? 'WhatsApp number connected' : unlinkedPhoneId ? 'Number saved but not linked yet' : 'Connect via WhatsApp'}
                    </h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        {notRegistered ? (
                            <span className="text-amber-600">
                                Phone Number ID <span className="font-mono">{connectedPhoneId}</span> is linked here, but Meta
                                reports it as not registered on Cloud API ({registration?.status || 'unknown'}), so nothing can be
                                sent from it. {isPlatformOwner ? 'Use Re-register number.' : 'Ask Codevertex support to register it again.'}
                            </span>
                        ) : connectedPhoneId ? (
                            <>
                                {outlet ? <>Messages for <strong>{outlet.name}</strong> go out from its own number</> : <>Your messages go out from your own number</>}
                                {' '}(Phone Number ID <span className="font-mono">{connectedPhoneId}</span>).
                            </>
                        ) : unlinkedPhoneId ? (
                            <span className="text-amber-600">
                                Phone Number ID <span className="font-mono">{unlinkedPhoneId}</span> was saved without its WhatsApp
                                account, so nothing can be sent from it yet. Codevertex has to link it from our portfolio (phone
                                number ID and WhatsApp account ID), or you can connect it with the button.
                                {usesShared && ' Until then your messages go out from the WhatsApp number Codevertex runs for your business type.'}
                            </span>
                        ) : usesShared ? (
                            <>
                                Connected through the WhatsApp number Codevertex runs for your business type, so there is
                                nothing to set up. Every message carries your name
                                {loadedRegistration?.signs_as && <>, <strong>{loadedRegistration.signs_as}</strong></>}, replies come
                                to your own inbox, and each message uses your own WhatsApp credits. Prefer your own number?
                                Connect it here and it takes over at once: your messages go out from it, and customers who
                                still write to the old number are sent to yours.
                            </>
                        ) : outlet && loadedRegistration?.outlet_sends_as_itself ? (
                            <span className="text-amber-600">
                                <strong>{outlet.name}</strong> sends only as itself and has no number yet, so none of its
                                WhatsApp messages go out. Connect a number for it here.
                            </span>
                        ) : outlet && loadedRegistration?.business_phone_number_id ? (
                            <>
                                <strong>{outlet.name}</strong> has no number of its own, so its messages go out from the
                                business&apos;s number (Phone Number ID <span className="font-mono">{loadedRegistration.business_phone_number_id}</span>).
                                Connect one here to give it its own.
                            </>
                        ) : (
                            <>
                                Register your own WhatsApp number in a few clicks. When Meta asks for a business
                                portfolio, choose your own business, or create one with your real business name
                                (never Codevertex). Then verify that business with Meta to get the full sending
                                limits and your name shown in chats.
                            </>
                        )}
                    </p>
                    {outlets.length > 1 && (
                        <p className="text-[11px] text-muted-foreground mt-1">
                            {outlet ? (
                                <>What you change here is for <strong>{outlet.name}</strong> only. Other outlets keep their own numbers.</>
                            ) : (
                                <>This is the number of the whole business, used by every outlet without one of its own. To give an outlet its own number, pick that outlet at the top first.</>
                            )}
                        </p>
                    )}
                </div>
                <Button
                    type="button"
                    size="sm"
                    className="gap-1.5 shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white"
                    disabled={!configured || busy}
                    onClick={launchSignup}
                >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                    {status === 'completing' || isCompleting
                        ? 'Finishing setup…'
                        : connectedPhoneId ? 'Connect a different number' : usesShared ? 'Connect my own number' : 'Connect WhatsApp Number'}
                </Button>
                {connectedPhoneId && isPlatformOwner && (
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-1.5 shrink-0"
                        disabled={busy || reregistering}
                        onClick={reregister}
                    >
                        {reregistering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                        Re-register number
                    </Button>
                )}
                {connectedPhoneId && (
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="gap-1.5 shrink-0 text-destructive"
                        disabled={busy || disconnecting}
                        onClick={disconnect}
                    >
                        {disconnecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                        Disconnect
                    </Button>
                )}
                {dialog}
            </div>
            {connectedPhoneId && (
                <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <input
                        type="checkbox"
                        checked={releaseOnMeta}
                        onChange={(e) => setReleaseOnMeta(e.target.checked)}
                        className="h-3.5 w-3.5 accent-destructive"
                    />
                    On Disconnect, also release the number from Cloud API (it then needs registering again before it can send)
                </label>
            )}
            {showVerify && (
                <WhatsAppVerifyStep
                    phoneNumberId={connectedPhoneId ?? ''}
                    onVerified={(state) => {
                        setVerifyAsked('');
                        setRegistration(state);
                    }}
                />
            )}
            {!configured && (
                <p className="text-[11px] text-muted-foreground">
                    Not yet available — waiting on Meta to approve CodeVertex for Embedded Signup (business
                    verification + app review). In the meantime Codevertex can link a number from our portfolio for you.
                    {process.env.NODE_ENV !== 'production' && missing.length > 0 && (
                        <> Missing: <code className="font-mono">{missing.join(', ')}</code>.</>
                    )}
                </p>
            )}
        </div>
    );
}

/** The platform tenant's slug (auth-api), the tenant the platform's own WhatsApp number belongs to. */
const PLATFORM_TENANT_SLUG = 'codevertex';

/**
 * Platform owners only: links a number that Codevertex set up in a WhatsApp account inside its own verified
 * portfolio (Meta's Embedded Signup never offers that portfolio). The tenant is the one picked in the tenant
 * switcher, or the platform itself with All Tenants; the API refuses anyone who is not a platform owner.
 */
function WhatsAppManagedLinkSection({ onLinked }: { onLinked?: () => void }) {
    const isPlatformOwner = useAuthStore((s) => s.user?.isPlatformOwner === true);
    const selectedTenant = useTenantFilterStore((s) => s.selectedTenant);
    const outlet = useOutletFilterStore((s) => s.selectedOutlet);
    const { outlets } = useTenantOutlets();
    const [phoneNumberId, setPhoneNumberId] = useState('');
    const [wabaId, setWabaId] = useState('');
    const [linking, setLinking] = useState(false);

    if (!isPlatformOwner) return null;

    // With All Tenants selected (or the codevertex tenant picked) the number links to the platform itself.
    const toPlatform = !selectedTenant || selectedTenant.slug === PLATFORM_TENANT_SLUG;
    const canLink = phoneNumberId.trim() !== '' && wabaId.trim() !== '' && !linking;

    const link = async () => {
        setLinking(true);
        try {
            const res = await whatsappApi.managedLink({ phone_number_id: phoneNumberId.trim(), waba_id: wabaId.trim() });
            toast.success(res.message || 'WhatsApp number linked', {
                description: [res.verified_name, res.display_phone_number].filter(Boolean).join(', ') || undefined,
            });
            if (res.payment_method_missing) {
                toast.warning('This WhatsApp account has no payment method yet. Attach the card in WhatsApp Manager before template messages can go out.', { duration: 12000 });
            }
            setPhoneNumberId('');
            setWabaId('');
            onLinked?.();
        } catch (error: any) {
            if (needsWhatsAppVerification(error)) {
                // The link is saved; the panel above now offers Verify this number.
                toast.warning('Linked. Meta needs this number verified again: use Verify this number above to send a code.', { duration: 12000 });
                setPhoneNumberId('');
                setWabaId('');
                onLinked?.();
            } else {
                toast.error(whatsappErrorMessage(error, 'Could not link the WhatsApp number'), { duration: 12000 });
            }
        } finally {
            setLinking(false);
        }
    };

    return (
        <div className="mb-4 p-4 rounded-lg bg-primary/5 border border-primary/20 space-y-3">
            <div>
                <h4 className="text-sm font-bold flex items-center gap-1.5">
                    <Lock className="h-4 w-4 text-primary" />
                    Link a number from our portfolio
                </h4>
                <p className="text-xs text-muted-foreground mt-0.5">
                    For a number Codevertex runs for this business. The number must be in a WhatsApp account inside the
                    Codevertex verified portfolio, with our system user assigned to that account and the card attached.
                    Messages then go out from that number with the platform&apos;s access.
                </p>
                <p className="text-[11px] text-muted-foreground mt-1">
                    {outlet
                        ? <>Links to the outlet <strong>{outlet.name}</strong>{selectedTenant && <> of {selectedTenant.name}</>} only.</>
                        : toPlatform
                        ? <>Links to the platform (<strong>Codevertex</strong>), for the platform&apos;s own number. To link a business&apos;s number, pick it in the tenant switcher first.</>
                        : <>Links to <strong>{selectedTenant?.name}</strong>{outlets.length > 1 && ' as a whole. For one outlet, pick it at the top first'}.</>}
                </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                    type="text"
                    inputMode="numeric"
                    value={phoneNumberId}
                    onChange={(e) => setPhoneNumberId(e.target.value)}
                    placeholder="Phone Number ID"
                    aria-label="Phone Number ID"
                    className="bg-accent/20 p-2.5 rounded-lg border border-border text-sm font-mono focus:ring-1 focus:ring-primary outline-none"
                />
                <input
                    type="text"
                    inputMode="numeric"
                    value={wabaId}
                    onChange={(e) => setWabaId(e.target.value)}
                    placeholder="WhatsApp account ID"
                    aria-label="WhatsApp account ID"
                    className="bg-accent/20 p-2.5 rounded-lg border border-border text-sm font-mono focus:ring-1 focus:ring-primary outline-none"
                />
            </div>
            <Button type="button" size="sm" className="gap-1.5" disabled={!canLink} onClick={link}>
                {linking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
                {linking ? 'Linking…' : 'Link'}
            </Button>
        </div>
    );
}

const TEMPLATE_STATUS_VARIANT: Record<string, 'success' | 'warning' | 'error' | 'outline' | 'secondary'> = {
    APPROVED: 'success',
    PENDING: 'warning',
    IN_APPEAL: 'warning',
    REJECTED: 'error',
    PAUSED: 'error',
    DISABLED: 'error',
    MISSING: 'outline',
};

const TEMPLATE_STATUS_LABEL: Record<string, string> = {
    APPROVED: 'Approved',
    PENDING: 'Pending review',
    IN_APPEAL: 'In appeal',
    REJECTED: 'Rejected',
    PAUSED: 'Paused',
    DISABLED: 'Disabled',
    MISSING: 'Not submitted',
};

// The WhatsApp message templates this tenant uses, on its own WhatsApp Business Account. Meta
// approves templates per account, so a newly connected number has none of ours until they are
// submitted (done automatically on connect, and again here on demand).
function WhatsAppTemplatesCard() {
    const { data, isLoading, isError, error, refetch, isFetching } = useTenantWhatsAppTemplates(true);
    const [progress, setProgress] = useState<TemplateSyncProgress | null>(null);
    const sync = useSyncTenantWhatsAppTemplates(setProgress);

    const runSync = () => {
        setProgress(null);
        sync.mutate(undefined, {
            onSuccess: (p) => {
                if (p.failed > 0) {
                    toast.warning(`${p.created} submitted, ${p.failed} refused by Meta. See the reasons below.`);
                } else if (p.created > 0) {
                    toast.success(`${p.created} template${p.created === 1 ? '' : 's'} submitted to Meta`);
                } else {
                    toast.success('All templates are already on your account');
                }
            },
            onError: (e: any) => toast.error(e?.response?.data?.error ?? 'Template sync failed'),
        });
    };

    const templates = data?.templates ?? [];
    const missing = data?.summary?.MISSING ?? 0;
    const approved = data?.summary?.APPROVED ?? 0;

    return (
        <div className="mb-4 p-4 rounded-lg bg-accent/10 border border-border space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                    <h4 className="text-sm font-bold flex items-center gap-1.5">
                        <MessageSquare className="h-4 w-4 text-primary" />
                        Message templates
                    </h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        WhatsApp only delivers our notifications from your number once Meta approves each template on
                        your account. Meta usually approves within minutes to a few hours.
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => refetch()} disabled={isFetching || sync.isPending}>
                        <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} />
                        Refresh
                    </Button>
                    <Button type="button" size="sm" className="gap-1.5" onClick={runSync} disabled={sync.isPending || isLoading || isError}>
                        {sync.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />}
                        {sync.isPending ? 'Syncing…' : 'Sync templates'}
                    </Button>
                </div>
            </div>

            {sync.isPending && (
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {progress
                        ? `Submitted ${progress.created} so far${progress.remaining > 0 ? `, ${progress.remaining} still to go` : ''}…`
                        : 'Submitting templates to Meta…'}
                </p>
            )}

            {isLoading && (
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin" /> Checking your templates with Meta…
                </p>
            )}

            {isError && (
                <div className="flex items-start gap-2 p-3 rounded-lg border bg-destructive/5 border-destructive/20 text-destructive text-xs">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{(error as any)?.response?.data?.error ?? 'Could not load your templates from Meta'}</span>
                </div>
            )}

            {data && (
                <>
                    <p className="text-xs text-muted-foreground">
                        {approved} of {templates.length} approved
                        {missing > 0 && <>, {missing} not submitted yet</>}
                        {(data.services?.length ?? 0) > 0 && <> · for {data.services.join(', ')}</>}
                    </p>
                    <div className="max-h-72 overflow-y-auto rounded-lg border border-border divide-y divide-border bg-card">
                        {templates.map((t) => (
                            <div key={t.name} className="flex items-start justify-between gap-3 px-3 py-2">
                                <div className="min-w-0">
                                    <p className="text-xs font-mono truncate">{t.name}</p>
                                    {t.reason && <p className="text-[11px] text-destructive mt-0.5">Meta: {t.reason}</p>}
                                </div>
                                <Badge variant={TEMPLATE_STATUS_VARIANT[t.status] ?? 'secondary'} className="shrink-0">
                                    {TEMPLATE_STATUS_LABEL[t.status] ?? t.status}
                                </Badge>
                            </div>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}

export default function ProvidersPage() {
    const { data: providers = [], isLoading: loading, isError, refetch } = useTenantProviders();
    const queryClient = useQueryClient();
    const [changingChannel, setChangingChannel] = useState<string | null>(null);
    const [saving, setSaving] = useState<string | null>(null);
    const [providerSettings, setProviderSettings] = useState<Record<string, Record<string, string>>>({});
    const [savedProviderSettings, setSavedProviderSettings] = useState<Record<string, Record<string, string>>>({});
    // Per provider, the business's or platform's settings in force when this business or outlet has no
    // account of its own, and whether the user chose to enter its own instead (the editable form).
    const [inheritedSettings, setInheritedSettings] = useState<Record<string, InheritedProviderSettings | undefined>>({});
    const [customSettings, setCustomSettings] = useState<Record<string, boolean>>({});
    const [loadingSettings, setLoadingSettings] = useState<string | null>(null);
    const [savingSettings, setSavingSettings] = useState<string | null>(null);
    const selectedTenantId = useTenantFilterStore((s) => s.selectedTenant?.id ?? '');
    const selectedOutletId = useOutletFilterStore((s) => s.selectedOutlet?.id ?? '');
    const selectedOutletName = useOutletFilterStore((s) => s.selectedOutlet?.name);
    const { outlets } = useTenantOutlets();
    const { confirm, dialog } = useConfirm();
    // What the loaded settings belong to: a tenant or outlet switch loads them again.
    const scopeKey = `${selectedTenantId}|${selectedOutletId}`;
    const tenantRef = useRef(scopeKey);

    // Push (FCM) is platform-level — managed at /platform/providers by superadmin
    const channels = [
        { id: 'email', name: 'Email', icon: Mail, description: 'SMTP or Brevo', color: 'blue' },
        { id: 'sms', name: 'SMS', icon: MessageSquare, description: 'Africa\'s Talking', color: 'green' },
        {
            id: 'whatsapp', name: 'WhatsApp', icon: MessageCircle,
            description: 'Your own WhatsApp Business phone number (Meta Cloud API). Each outlet can have its own.',
            color: 'green',
        },
    ];

    const handleSelectProvider = async (channelId: string, providerName: string) => {
        try {
            setSaving(channelId);
            await settingsApi.updateProvider({
                provider_type: channelId,
                provider_name: providerName,
            });
            toast.success(`${channelId} provider changed to ${providerName}`);
            await queryClient.invalidateQueries({ queryKey: ['settings', 'current', 'providers'] });
            setChangingChannel(null);
            // Load settings for the newly selected provider
            loadProviderSettings(channelId, providerName);
        } catch (error: any) {
            const msg = error?.response?.data?.error || error?.message || 'Failed to change provider';
            toast.error(msg);
        } finally {
            setSaving(null);
        }
    };

    const PROVIDER_FIELDS: Record<string, { key: string; label: string; type: string; placeholder: string }[]> = {
        smtp: [
            { key: '_smtp_guide', label: 'SMTP Guide', type: 'banner', placeholder: 'Port 465 → SSL/TLS (implicit encryption). Port 587 → STARTTLS (upgrade to TLS). Port 25 → Unencrypted (not recommended). Most providers (Gmail, Zoho, Outlook) use port 465 (SSL) or 587 (STARTTLS).' },
            { key: 'host', label: 'SMTP Host', type: 'text', placeholder: 'smtp.gmail.com' },
            { key: 'port', label: 'Port', type: 'text', placeholder: '587' },
            { key: 'username', label: 'Username', type: 'text', placeholder: 'user@example.com' },
            { key: 'password', label: 'Password', type: 'password', placeholder: 'Leave empty to keep current value' },
            { key: 'from', label: 'From Address', type: 'text', placeholder: 'Your Company <no-reply@yourcompany.com>' },
            { key: 'reply_to', label: 'Reply-To Address (optional)', type: 'text', placeholder: 'info@yourcompany.com' },
            { key: 'start_tls', label: 'Start TLS', type: 'switch', placeholder: 'Enable for port 587. Disable for port 465 (SSL).' },
        ],
        brevo: [
            { key: 'api_key', label: 'API Key', type: 'password', placeholder: 'Leave empty to keep current value' },
            { key: 'sender_email', label: 'Sender Email', type: 'text', placeholder: 'no-reply@yourcompany.com' },
            { key: 'sender_name', label: 'Sender Name', type: 'text', placeholder: 'Your Company' },
            { key: 'reply_to', label: 'Reply-To Address (optional)', type: 'text', placeholder: 'info@yourcompany.com' },
        ],
        africastalking: [
            { key: 'username', label: 'Username', type: 'text', placeholder: 'sandbox' },
            { key: 'api_key', label: 'API Key', type: 'password', placeholder: 'Leave empty to keep current value' },
            { key: 'from', label: 'Sender ID', type: 'text', placeholder: 'YOURAPP' },
        ],
        // Only for a business that wants push from its own Firebase project; otherwise leave empty
        // and the platform's shared project is used. All five values must be from one project.
        fcm: [
            { key: '_fcm_guide', label: 'Own Firebase project (optional)', type: 'banner', placeholder: 'Leave empty to use the platform push setup. To send from your own Firebase project, enter its service account and web app values; they are used only when all are filled.' },
            { key: 'service_account', label: 'Service Account JSON', type: 'password', placeholder: 'Paste the service account JSON (leave empty to keep current)' },
            { key: 'web_api_key', label: 'Web API Key', type: 'text', placeholder: 'Firebase console > Project settings > Your apps (web)' },
            { key: 'web_messaging_sender_id', label: 'Messaging Sender ID', type: 'text', placeholder: 'e.g. 123456789012' },
            { key: 'web_app_id', label: 'Web App ID', type: 'text', placeholder: 'e.g. 1:123456789012:web:abc123' },
            { key: 'web_vapid_key', label: 'Web Push Certificate (VAPID public key)', type: 'text', placeholder: 'Cloud Messaging > Web configuration > Key pair' },
        ],
        // No manual fields for WhatsApp: a phone number ID typed on its own left a number that could not
        // send. It is connected with Embedded Signup, or linked by a platform owner from our portfolio.
    };

    const loadProviderSettings = async (providerType: string, providerName: string, force = false) => {
        const settingsKey = `${providerType}:${providerName}`;
        if (providerSettings[settingsKey] && !force) return;
        const forTenant = tenantRef.current;
        try {
            setLoadingSettings(settingsKey);
            const res = await settingsApi.getProviderSettings(providerType, providerName);
            // An answer for the tenant selected before a switch is dropped, never shown for the new one.
            if (tenantRef.current !== forTenant) return;
            const loaded = res.settings ?? {};
            setProviderSettings(prev => ({ ...prev, [settingsKey]: loaded }));
            setSavedProviderSettings(prev => ({ ...prev, [settingsKey]: { ...loaded } }));
            const inherited = res.inherited_from
                ? { from: res.inherited_from, effective: res.effective ?? {}, keys: res.inherited_keys ?? [] }
                : undefined;
            setInheritedSettings(prev => ({ ...prev, [settingsKey]: inherited }));
        } catch {
            setProviderSettings(prev => ({ ...prev, [settingsKey]: {} }));
            setInheritedSettings(prev => ({ ...prev, [settingsKey]: undefined }));
        } finally {
            setLoadingSettings(null);
        }
    };

    const handleSaveSettings = async (providerType: string, providerName: string) => {
        const settingsKey = `${providerType}:${providerName}`;
        const settings = { ...(providerSettings[settingsKey] ?? {}) };
        // A tenant entering its own SMTP host saves the port and TLS values the form showed, which
        // were only display defaults until now. Empty values are never saved, so the platform's
        // settings are never blanked by this form.
        if (providerName === 'smtp' && settings.host?.trim()) {
            for (const key of ['port', 'start_tls']) {
                if (!settings[key]) settings[key] = FIELD_DEFAULTS[key];
            }
        }
        try {
            setSavingSettings(settingsKey);
            await settingsApi.saveProviderSettings({ provider_type: providerType, provider_name: providerName, settings });
            toast.success('Provider settings saved');
            // Reload: once the tenant has its own account the inherited view gives way to its values.
            setCustomSettings(prev => ({ ...prev, [settingsKey]: false }));
            loadProviderSettings(providerType, providerName, true);
        } catch (error: any) {
            const msg = error?.response?.data?.error || 'Failed to save settings';
            toast.error(msg);
        } finally {
            setSavingSettings(null);
        }
    };

    // Drops what this business or outlet saved itself, so the account above it is used again.
    const handleResetSettings = async (providerType: string, providerName: string) => {
        const settingsKey = `${providerType}:${providerName}`;
        const above = selectedOutletId ? "the business's account (or the platform's when the business has none)" : "the platform's account";
        const { ok } = await confirm({
            title: `Remove the saved ${providerType === 'sms' ? 'SMS' : 'email'} settings of ${selectedOutletName ?? 'this business'}?`,
            description: `The saved values, password or API key included, are deleted and cannot be brought back. Messages then go out through ${above}.`,
            confirmLabel: 'Remove',
            tone: 'destructive',
        });
        if (!ok) return;
        try {
            setSavingSettings(settingsKey);
            await settingsApi.resetProviderSettings(providerType, providerName);
            toast.success('Settings removed');
            setCustomSettings(prev => ({ ...prev, [settingsKey]: false }));
            // An outlet's own choice of provider goes with its settings.
            void queryClient.invalidateQueries({ queryKey: settingsKeys.tenantProviders() });
            loadProviderSettings(providerType, providerName, true);
        } catch (error: any) {
            toast.error(error?.response?.data?.error || 'Could not remove the settings');
        } finally {
            setSavingSettings(null);
        }
    };

    const updateSettingField = (providerType: string, providerName: string, key: string, value: string) => {
        const settingsKey = `${providerType}:${providerName}`;
        setProviderSettings(prev => ({
            ...prev,
            [settingsKey]: { ...(prev[settingsKey] ?? {}), [key]: value },
        }));
    };

    // Switching tenant drops the settings loaded for the previous one and loads the new tenant's own.
    // They used to stay cached, so with Hadia picked the panel showed the platform's phone number.
    useEffect(() => {
        if (tenantRef.current === scopeKey) return;
        tenantRef.current = scopeKey;
        setProviderSettings({});
        setSavedProviderSettings({});
        setInheritedSettings({});
        setCustomSettings({});
        providers.forEach((p: any) => {
            const type = p.channel ?? p.provider_type;
            const name = p.provider_name;
            if (type && name) loadProviderSettings(type, name, true);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scopeKey]);

    // Load settings when a provider is active
    useEffect(() => {
        providers.forEach((p: any) => {
            const type = p.channel ?? p.provider_type;
            const name = p.provider_name;
            if (type && name) loadProviderSettings(type, name);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [providers]);

    if (loading && providers.length === 0) return <div className="p-12 text-center text-muted-foreground transition-all animate-pulse">Initializing providers...</div>;

    return (
        <div className="space-y-6">
            {dialog}
            {isError && (
                <div className="rounded-2xl border border-destructive/50 bg-destructive/5 p-4 flex items-center justify-between gap-3 flex-wrap">
                    <p className="text-sm text-destructive">Failed to load provider settings.</p>
                    <button onClick={() => refetch()} className="text-sm font-medium text-primary hover:underline">Retry</button>
                </div>
            )}
            <div className="grid grid-cols-1 gap-6">
                {channels.map((channel) => {
                    const config = providers.find((p: { channel?: string; provider_type?: string }) => (p.channel ?? p.provider_type) === channel.id);
                    const Icon = channel.icon;
                    const isChanging = changingChannel === channel.id;
                    const availableProviders = getProvidersForChannel(channel.id);

                    return (
                        <Card key={channel.id} className="overflow-hidden group hover:border-primary/30 transition-all shadow-sm">
                            <CardContent className="p-0">
                                <div className="flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-border">
                                    <div className="p-6 md:w-80 bg-accent/5">
                                        <div className="flex items-center gap-3 mb-4">
                                            <div className={cn(
                                                "h-10 w-10 rounded-xl flex items-center justify-center border border-border shadow-sm",
                                                channel.color === 'blue' ? "bg-blue-500/10 text-blue-500" :
                                                    channel.color === 'green' ? "bg-green-500/10 text-green-500" :
                                                        "bg-orange-500/10 text-orange-500"
                                            )}>
                                                <Icon className="h-5 w-5" />
                                            </div>
                                            <div>
                                                <h3 className="font-bold">{channel.name}</h3>
                                                <Badge variant={config ? "default" : "outline"} className={cn("text-[10px] uppercase tracking-wider", !config && "text-muted-foreground opacity-50")}>
                                                    {config?.shared ? 'Connected' : config ? 'Configured' : 'Not Configured'}
                                                </Badge>
                                            </div>
                                        </div>
                                        <p className="text-sm text-muted-foreground leading-relaxed">{channel.description}</p>
                                        {channel.id !== 'whatsapp' && outlets.length > 1 && (
                                            <p className="text-[11px] text-muted-foreground mt-2">
                                                {selectedOutletName
                                                    ? <>What you save here is for <strong>{selectedOutletName}</strong> only. Without its own account it uses the business&apos;s, then the platform&apos;s.</>
                                                    : <>For the whole business. To give an outlet its own account, pick that outlet at the top first.</>}
                                            </p>
                                        )}
                                    </div>

                                    <div className="p-6 flex-1 bg-card">
                                        {config ? (
                                            <div className="space-y-6">
                                                <div className="flex items-center justify-between gap-3 flex-wrap">
                                                    <div className="flex items-center gap-2 min-w-0">
                                                        <div className="h-2 w-2 rounded-full bg-green-500 animate-pulse shrink-0" />
                                                        <span className="text-sm font-semibold uppercase tracking-tight truncate">Active: {config.provider_name}</span>
                                                    </div>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="text-primary hover:bg-primary/10 gap-1 shrink-0"
                                                        onClick={() => setChangingChannel(isChanging ? null : channel.id)}
                                                    >
                                                        Change Provider
                                                        <ChevronDown className={cn("h-3 w-3 transition-transform", isChanging && "rotate-180")} />
                                                    </Button>
                                                </div>

                                                {isChanging && (
                                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2 p-3 bg-accent/10 rounded-lg border border-border">
                                                        {availableProviders.map((prov) => (
                                                            <button
                                                                key={prov}
                                                                disabled={saving === channel.id}
                                                                onClick={() => handleSelectProvider(channel.id, prov)}
                                                                className={cn(
                                                                    "flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-all capitalize",
                                                                    config.provider_name === prov
                                                                        ? "bg-primary/10 border-primary text-primary"
                                                                        : "bg-card border-border text-foreground hover:border-primary/50 hover:bg-primary/5"
                                                                )}
                                                            >
                                                                {prov}
                                                                {config.provider_name === prov && <Check className="h-4 w-4" />}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}

                                                {!isChanging && <>
                                                    {config.provider_name === 'meta_cloud' && (
                                                        <WhatsAppConnectButton
                                                            onConnected={() => {
                                                                loadProviderSettings('whatsapp', 'meta_cloud', true);
                                                                // The template sync starts on connect; show its first results.
                                                                queryClient.invalidateQueries({ queryKey: settingsKeys.tenantWhatsAppTemplates() });
                                                            }}
                                                            onDisconnected={() => {
                                                                loadProviderSettings('whatsapp', 'meta_cloud', true);
                                                                queryClient.invalidateQueries({ queryKey: settingsKeys.tenantWhatsAppTemplates() });
                                                            }}
                                                            connectedPhoneId={whatsAppNumberState(savedProviderSettings['whatsapp:meta_cloud']).linked}
                                                            unlinkedPhoneId={whatsAppNumberState(savedProviderSettings['whatsapp:meta_cloud']).unlinked}
                                                        />
                                                    )}
                                                    {config.provider_name === 'meta_cloud' && (
                                                        <WhatsAppManagedLinkSection
                                                            onLinked={() => {
                                                                loadProviderSettings('whatsapp', 'meta_cloud', true);
                                                                queryClient.invalidateQueries({ queryKey: settingsKeys.tenantWhatsAppTemplates() });
                                                            }}
                                                        />
                                                    )}
                                                    {config.provider_name === 'meta_cloud' && (
                                                        <WhatsAppBusinessProfileSection
                                                            phoneNumberId={whatsAppNumberState(savedProviderSettings['whatsapp:meta_cloud']).linked}
                                                        />
                                                    )}
                                                    {config.provider_name === 'meta_cloud' && whatsAppNumberState(savedProviderSettings['whatsapp:meta_cloud']).linked && (
                                                        <WhatsAppTemplatesCard />
                                                    )}
                                                    {config.provider_name === 'meta_cloud' && <WebhookConfigCard kind="whatsapp" />}
                                                    {config.provider_name === 'africastalking' && <WebhookConfigCard kind="sms" />}
                                                    {config.provider_name !== 'meta_cloud' && inheritedSettings[`${channel.id}:${config.provider_name}`] && !customSettings[`${channel.id}:${config.provider_name}`] && (
                                                        <InheritedSettingsPanel
                                                            fields={PROVIDER_FIELDS[config.provider_name] ?? []}
                                                            inherited={inheritedSettings[`${channel.id}:${config.provider_name}`]!}
                                                            outletName={selectedOutletName}
                                                            onCustomize={() => setCustomSettings(prev => ({ ...prev, [`${channel.id}:${config.provider_name}`]: true }))}
                                                        />
                                                    )}
                                                    {config.provider_name !== 'meta_cloud' && inheritedSettings[`${channel.id}:${config.provider_name}`] && customSettings[`${channel.id}:${config.provider_name}`] && (
                                                        <div className="flex items-center justify-between gap-3 flex-wrap rounded-lg bg-muted/30 border border-border p-3 text-xs text-muted-foreground">
                                                            <span>
                                                                Custom settings for {selectedOutletName ?? 'this tenant'}. Until you save them, messages keep going out through the {inheritedSettings[`${channel.id}:${config.provider_name}`]!.from}&apos;s account.
                                                            </span>
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                className="text-primary hover:bg-primary/10 shrink-0"
                                                                onClick={() => {
                                                                    const key = `${channel.id}:${config.provider_name}`;
                                                                    setCustomSettings(prev => ({ ...prev, [key]: false }));
                                                                    setProviderSettings(prev => ({ ...prev, [key]: { ...(savedProviderSettings[key] ?? {}) } }));
                                                                }}
                                                            >
                                                                Keep the inherited settings
                                                            </Button>
                                                        </div>
                                                    )}
                                                    {config.provider_name !== 'meta_cloud' && (!inheritedSettings[`${channel.id}:${config.provider_name}`] || customSettings[`${channel.id}:${config.provider_name}`]) && <ProviderSettingsForm
                                                        fields={PROVIDER_FIELDS[config.provider_name] ?? []}
                                                        settings={providerSettings[`${channel.id}:${config.provider_name}`] ?? {}}
                                                        savedSettings={savedProviderSettings[`${channel.id}:${config.provider_name}`]}
                                                        isLoading={loadingSettings === `${channel.id}:${config.provider_name}`}
                                                        isSaving={savingSettings === `${channel.id}:${config.provider_name}`}
                                                        onFieldChange={(key, value) => updateSettingField(channel.id, config.provider_name, key, value)}
                                                        onSave={() => handleSaveSettings(channel.id, config.provider_name)}
                                                    />}
                                                    {config.provider_name !== 'meta_cloud' && Object.values(savedProviderSettings[`${channel.id}:${config.provider_name}`] ?? {}).some(Boolean) && (
                                                        <div className="flex justify-end">
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                className="text-destructive hover:bg-destructive/10"
                                                                disabled={savingSettings === `${channel.id}:${config.provider_name}`}
                                                                onClick={() => handleResetSettings(channel.id, config.provider_name)}
                                                            >
                                                                {selectedOutletName ? "Remove this outlet's settings" : 'Remove these settings'}
                                                            </Button>
                                                        </div>
                                                    )}
                                                    <TestConnectionSection key={scopeKey} channelId={channel.id} providerName={config.provider_name} />
                                                </>}
                                            </div>
                                        ) : (
                                            <div className="h-full flex flex-col items-center justify-center p-8 space-y-4 text-center">
                                                <div className="h-12 w-12 rounded-full bg-accent/50 flex items-center justify-center text-muted-foreground">
                                                    <Icon className="h-6 w-6 opacity-30" />
                                                </div>
                                                <div className="max-w-xs">
                                                    <h4 className="font-bold">Setup {channel.name}</h4>
                                                    <p className="text-xs text-muted-foreground mt-1">Connect a provider to enable {channel.name.toLowerCase()} notifications.</p>
                                                </div>
                                                <Button
                                                    size="sm"
                                                    className="px-8 shadow-lg shadow-primary/20"
                                                    onClick={() => setChangingChannel(isChanging ? null : channel.id)}
                                                >
                                                    Configure Now
                                                </Button>
                                                {isChanging && (
                                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2 w-full">
                                                        {availableProviders.map((prov) => (
                                                            <button
                                                                key={prov}
                                                                disabled={saving === channel.id}
                                                                onClick={() => handleSelectProvider(channel.id, prov)}
                                                                className="px-3 py-2.5 rounded-lg border border-border bg-card text-sm font-medium capitalize hover:border-primary/50 hover:bg-primary/5 transition-all"
                                                            >
                                                                {prov}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    );
                })}
            </div>

            <Card className="bg-primary/5 border-primary/20">
                <CardContent className="p-6">
                    <div className="flex items-start gap-4">
                        <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                            <AlertCircle className="h-4 w-4 text-primary" />
                        </div>
                        <div className="space-y-1">
                            <h4 className="text-sm font-bold uppercase tracking-tight">Platform Fallback</h4>
                            <p className="text-xs text-muted-foreground leading-relaxed">
                                Email and SMS: an outlet without its own account uses the business&apos;s, and a business without one uses the platform&apos;s. On WhatsApp, an outlet that sends under its own name uses its own number only.
                            </p>
                        </div>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}

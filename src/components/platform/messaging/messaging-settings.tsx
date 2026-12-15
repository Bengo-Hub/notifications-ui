'use client';

import { useState } from 'react';
import { Loader2, MessagesSquare, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Card, CardContent, CardHeader } from '@/components/ui/base';
import { useMessagingSettings, useSaveMessagingSettings } from '@/hooks/use-credits-admin';
import { apiErrorMessage, type AdminMessagingSettings } from '@/lib/api/credits-admin';
import { fmtDate, fmtKes } from './format';

/** Why a cap value cannot be saved, or an empty string when it can. Mirrors subscriptions-api. */
export function capError(raw: string, max: number): string {
    if (raw.trim() === '') return 'Enter an amount, or 0 for no cap.';
    const n = Number(raw);
    if (!Number.isFinite(n)) return 'Enter a number.';
    if (n < 0) return 'The cap cannot be negative.';
    if (n > max) return `The cap cannot be above ${fmtKes(max)}.`;
    if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return 'Use at most two decimal places.';
    return '';
}

function CapForm({ settings }: { settings: AdminMessagingSettings }) {
    const save = useSaveMessagingSettings();
    const [draft, setDraft] = useState<string | null>(null);
    const value = draft ?? String(settings.overage_cap_kes);
    const error = capError(value, settings.max_overage_cap_kes);
    const dirty = draft !== null && Number(draft) !== settings.overage_cap_kes;

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (error || !dirty) return;
        try {
            await save.mutateAsync({ overage_cap_kes: Number(value) });
            setDraft(null);
            toast.success('Overage cap saved');
        } catch (err) {
            toast.error(apiErrorMessage(err, 'Could not save the overage cap.'));
        }
    };

    return (
        <form onSubmit={submit} className="space-y-3">
            <div>
                <label htmlFor="overage-cap" className="text-xs font-bold font-mono">messaging.overage_cap_kes</label>
                <p className="mt-0.5 text-xs text-muted-foreground">
                    The most unpaid overage a tenant can run up before SMS and WhatsApp sends pause. Each message past a
                    tenant&apos;s plan and bundles adds KES 1 to it, and paying the invoice or buying a bundle lets sending
                    continue.
                </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                <div className="flex-1 max-w-xs space-y-1">
                    <div className="flex items-center rounded-lg border border-border bg-accent/20 focus-within:ring-1 focus-within:ring-primary">
                        <span className="pl-3 text-xs text-muted-foreground">KES</span>
                        <input
                            id="overage-cap"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            max={settings.max_overage_cap_kes}
                            step="0.01"
                            value={value}
                            onChange={(e) => setDraft(e.target.value)}
                            aria-invalid={!!error}
                            className="w-full bg-transparent p-2 text-sm font-mono outline-none"
                        />
                    </div>
                    {error ? (
                        <p className="text-xs text-destructive">{error}</p>
                    ) : (
                        <p className="text-xs text-muted-foreground">
                            0 means no cap. Default {fmtKes(settings.default_overage_cap_kes)}, highest {fmtKes(settings.max_overage_cap_kes)}.
                        </p>
                    )}
                </div>
                <Button type="submit" size="sm" variant="outline" className="shrink-0 gap-1.5" disabled={!dirty || !!error || save.isPending}>
                    {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save
                </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
                {settings.updated_at ? `Last changed ${fmtDate(settings.updated_at)}.` : 'Using the default, never changed.'} A change reaches
                every server within a minute.
            </p>
        </form>
    );
}

/** Why a low-balance line cannot be saved, or ''. Mirrors subscriptions-api ValidateAlertLine. */
export function alertLineError(unitsRaw: string, ratioRaw: string): string {
    const units = Number(unitsRaw);
    if (unitsRaw.trim() === '' || !Number.isInteger(units) || units < 0 || units > 1_000_000) {
        return 'Credits must be a whole number from 0 to 1,000,000.';
    }
    const pct = Number(ratioRaw);
    if (ratioRaw.trim() === '' || !Number.isFinite(pct) || pct < 1 || pct > 90) {
        return 'The share of the allowance must be from 1% to 90%.';
    }
    return '';
}

function LowBalanceForm({ settings }: { settings: AdminMessagingSettings }) {
    const save = useSaveMessagingSettings();
    const line = settings.low_balance ?? { low_balance_ratio: 0.2, low_balance_units: 50 };
    const [units, setUnits] = useState<string | null>(null);
    const [pct, setPct] = useState<string | null>(null);
    const unitsValue = units ?? String(line.low_balance_units);
    const pctValue = pct ?? String(Math.round(line.low_balance_ratio * 100));
    const error = alertLineError(unitsValue, pctValue);
    const dirty =
        (units !== null && Number(units) !== line.low_balance_units) ||
        (pct !== null && Number(pct) !== Math.round(line.low_balance_ratio * 100));

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (error || !dirty) return;
        try {
            await save.mutateAsync({ low_balance_units: Number(unitsValue), low_balance_ratio: Number(pctValue) / 100 });
            setUnits(null);
            setPct(null);
            toast.success('Low balance alert default saved');
        } catch (err) {
            toast.error(apiErrorMessage(err, 'Could not save the low balance alert default.'));
        }
    };

    return (
        <form onSubmit={submit} className="space-y-3 border-t border-border/50 pt-4">
            <div>
                <p className="text-xs font-bold font-mono">billing.low_balance_units / billing.low_balance_ratio</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                    When tenants get the running-low email and WhatsApp. Bought credits alert at the credit count; plan allowances
                    alert at the share left. Every tenant inherits these until it sets its own number on its billing page.
                </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="space-y-1">
                    <span className="text-xs text-muted-foreground">Credits left</span>
                    <input
                        type="number"
                        min={0}
                        step={1}
                        value={unitsValue}
                        onChange={(e) => setUnits(e.target.value)}
                        className="block w-32 rounded-lg border border-border bg-accent/20 p-2 text-sm font-mono outline-none focus:ring-1 focus:ring-primary"
                    />
                </label>
                <label className="space-y-1">
                    <span className="text-xs text-muted-foreground">Allowance left (%)</span>
                    <input
                        type="number"
                        min={1}
                        max={90}
                        step={1}
                        value={pctValue}
                        onChange={(e) => setPct(e.target.value)}
                        className="block w-32 rounded-lg border border-border bg-accent/20 p-2 text-sm font-mono outline-none focus:ring-1 focus:ring-primary"
                    />
                </label>
                <Button type="submit" size="sm" variant="outline" className="shrink-0 gap-1.5" disabled={!dirty || !!error || save.isPending}>
                    {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save
                </Button>
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
        </form>
    );
}

const CHANNEL_NAME: Record<string, string> = { sms: 'SMS', whatsapp: 'WhatsApp', ai_credits: 'AI credits' };

/**
 * The platform switch of each credit channel (credits.channel_enabled.<channel>). A channel that is
 * off cannot be bought or used by any business, and its billing cards show "Not available yet". SMS
 * is off until an SMS provider is fully configured (owner, 2026-12-04).
 */
function ChannelsForm({ settings }: { settings: AdminMessagingSettings }) {
    const save = useSaveMessagingSettings();
    const channels = settings.channels ?? [];
    if (channels.length === 0) return null;

    const toggle = async (channel: string, enabled: boolean) => {
        try {
            await save.mutateAsync({ channels: { [channel]: enabled } });
            toast.success(`${CHANNEL_NAME[channel] ?? channel} is now ${enabled ? 'on' : 'off'}`);
        } catch (err) {
            toast.error(apiErrorMessage(err, 'Could not change the channel.'));
        }
    };

    return (
        <div className="space-y-3 border-t border-border/50 pt-4">
            <div>
                <p className="text-xs font-bold font-mono">credits.channel_enabled.*</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                    Switch a channel on only once its provider is fully configured. While a channel is off, no business can buy or
                    use its credits. A business&apos;s own setting overrides this one. A change reaches every server within a minute.
                </p>
            </div>
            <ul className="space-y-2">
                {channels.map((c) => (
                    <li key={c.channel} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                        <div>
                            <p className="text-sm font-medium">{CHANNEL_NAME[c.channel] ?? c.channel}</p>
                            <p className="text-xs text-muted-foreground">
                                {c.enabled ? 'On' : 'Off'}, default {c.default ? 'on' : 'off'}
                            </p>
                        </div>
                        <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => toggle(c.channel, !c.enabled)}>
                            {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : c.enabled ? 'Switch off' : 'Switch on'}
                        </Button>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** credits.whatsapp_auto_convert: on by default (owner, 2026-12-15). Hidden until the API reports it. */
function AutoConvertForm({ settings }: { settings: AdminMessagingSettings }) {
    const save = useSaveMessagingSettings();
    const on = settings.whatsapp_auto_convert;
    if (on === undefined) return null;

    const toggle = async () => {
        try {
            await save.mutateAsync({ whatsapp_auto_convert: !on });
            toast.success(`WhatsApp credit auto-convert is now ${on ? 'off' : 'on'}`);
        } catch (err) {
            toast.error(apiErrorMessage(err, 'Could not change auto-convert.'));
        }
    };

    return (
        <div className="flex items-start justify-between gap-3 border-t border-border/50 pt-4">
            <div>
                <p className="text-xs font-bold font-mono">credits.whatsapp_auto_convert</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                    When a business runs out of one kind of WhatsApp credit, the message uses credits from its fullest other kind
                    at the same KES value, and its billing activity shows the move. Off, the message is not sent. A change reaches
                    every server within a minute.
                </p>
            </div>
            <Button size="sm" variant="outline" className="shrink-0" disabled={save.isPending} onClick={toggle}>
                {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : on ? 'Switch off' : 'Switch on'}
            </Button>
        </div>
    );
}

export function MessagingSettingsCard() {
    const { data, isLoading, isError, refetch } = useMessagingSettings();
    return (
        <Card>
            <CardHeader className="border-b border-border/50 py-4">
                <div className="flex items-center gap-2">
                    <MessagesSquare className="h-4 w-4 text-primary" />
                    <h3 className="font-bold text-sm uppercase tracking-tight">Messaging</h3>
                </div>
            </CardHeader>
            <CardContent className="p-6 space-y-4">
                <p className="text-xs text-muted-foreground">
                    SMS and WhatsApp prices, bundles and plans are set in subscriptions. The overage cap and the default low balance
                    alert are the messaging rules the platform owner can change here.
                </p>
                {isLoading && (
                    <div className="space-y-2 animate-pulse">
                        <div className="h-3 w-48 rounded bg-accent" />
                        <div className="h-9 w-64 rounded bg-accent" />
                    </div>
                )}
                {isError && (
                    <div className="rounded-xl border border-destructive/50 bg-destructive/5 p-4 flex items-center justify-between gap-3 flex-wrap">
                        <p className="text-sm text-destructive">Could not load the messaging settings.</p>
                        <button onClick={() => refetch()} className="text-sm font-medium text-primary hover:underline">Retry</button>
                    </div>
                )}
                {data && <CapForm key={data.updated_at ?? 'default'} settings={data} />}
                {data && <LowBalanceForm key={`lb-${data.updated_at ?? 'default'}`} settings={data} />}
                {data && <ChannelsForm settings={data} />}
                {data && <AutoConvertForm settings={data} />}
            </CardContent>
        </Card>
    );
}

'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button, Card, CardContent } from '@/components/ui/base';
import { useAlertSettings, useSetAlertSettings } from '@/hooks/use-credits';

/**
 * When the running-low email and WhatsApp go (owner, 3 December 2026). The platform sets a
 * default every business inherits; a business can set its own number of credits, or go back to
 * the default. subscriptions-api checks the value and applies it on the next message sent.
 */
export function LowBalanceAlertCard() {
    const { data, isLoading } = useAlertSettings();
    const save = useSetAlertSettings();
    const [draft, setDraft] = useState<string | null>(null);
    const [error, setError] = useState('');

    if (isLoading || !data) return null;
    const value = draft ?? String(data.effective.low_balance_units);
    const n = Number(value);
    const invalid = value.trim() === '' || !Number.isInteger(n) || n < 0 || n > 1_000_000;

    const submit = async (inherit: boolean) => {
        setError('');
        try {
            await save.mutateAsync(inherit ? { inherit: true } : { low_balance_units: n });
            setDraft(null);
        } catch (err: unknown) {
            const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
            setError(message || 'We could not save this. Try again.');
        }
    };

    return (
        <Card>
            <CardContent className="p-6 space-y-3">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 className="text-lg font-bold">Low balance alerts</h2>
                        <p className="text-sm text-muted-foreground mt-1 max-w-3xl">
                            We email and WhatsApp your admins when any kind of credits drops to this number, and again when it
                            runs out, so you can buy more before messages stop.
                        </p>
                    </div>
                    <span className="text-xs whitespace-nowrap rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                        {data.units_custom ? 'Your own setting' : 'Platform default'}
                    </span>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <label className="space-y-1">
                        <span className="text-sm font-medium">Alert when credits left are at or below</span>
                        <input
                            type="number"
                            min={0}
                            step={1}
                            value={value}
                            onChange={(e) => setDraft(e.target.value)}
                            aria-invalid={invalid}
                            className="block w-40 rounded-md border border-border bg-accent/20 px-3 py-2 font-mono outline-none focus:ring-1 focus:ring-primary"
                        />
                    </label>
                    <Button onClick={() => submit(false)} disabled={invalid || draft === null || save.isPending}>
                        {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
                    </Button>
                    {data.units_custom && (
                        <Button variant="outline" onClick={() => submit(true)} disabled={save.isPending}>
                            Use the platform default ({data.platform.low_balance_units.toLocaleString()})
                        </Button>
                    )}
                </div>
                <p className="text-xs text-muted-foreground">
                    0 means only when credits run out. The platform default is {data.platform.low_balance_units.toLocaleString()} credits.
                </p>
                {error && <p className="text-sm text-destructive">{error}</p>}
            </CardContent>
        </Card>
    );
}

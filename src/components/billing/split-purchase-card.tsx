'use client';

import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button, Card, CardContent } from '@/components/ui/base';
import {
    creditsApi,
    MIX_MAX_LINE_UNITS,
    MIX_MIN_LINE_UNITS,
    type CreditSnapshot,
    type PurchaseIntent,
    type WhatsAppCategoryGuide,
    type WhatsAppCreditService,
} from '@/lib/api/credits';
import { lineCost, suggestSplit } from '@/lib/credits-split';

const BUDGETS = [500, 1000, 2000, 5000];

function kes(n: number) {
    return `KES ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

interface Props {
    snaps: CreditSnapshot[];
    guide: WhatsAppCategoryGuide[] | undefined;
    nameOf: (snap: CreditSnapshot) => string;
    onIntent: (intent: PurchaseIntent, amount: number) => void;
}

/**
 * Buy credits for every kind of message in one payment (owner, 3 December 2026). WhatsApp charges
 * each kind from its own credits, so one bundle on one kind can leave another, such as sign-in
 * codes, at zero. The card fills every kind up to its starting amount, then splits the rest of the
 * budget by what the tenant sent in the last 90 days (credits-split.ts), and the tenant can change
 * any line before paying. subscriptions-api prices the lines again.
 */
export function SplitPurchaseCard({ snaps: allSnaps, guide, nameOf, onIntent }: Props) {
    // Free kinds (customer-started replies inside the 24-hour window) cannot be bought.
    const snaps = useMemo(() => allSnaps.filter((s) => s.unit_price_kes > 0), [allSnaps]);
    const [budget, setBudget] = useState(1000);
    const [edits, setEdits] = useState<Partial<Record<WhatsAppCreditService, string>>>({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const sentOf = (service: string) =>
        (guide?.find((g) => g.service === service)?.your_messages ?? []).reduce((s, m) => s + m.sent, 0);

    const suggested = useMemo(
        () =>
            suggestSplit(
                budget,
                snaps.map((s) => ({
                    service: s.service as WhatsAppCreditService,
                    unitPrice: s.unit_price_kes,
                    sent: sentOf(s.service),
                    held: s.bundle_balance,
                    startingUnits: s.starting_units,
                })),
            ),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [budget, snaps, guide],
    );

    const rows = snaps.map((snap) => {
        const service = snap.service as WhatsAppCreditService;
        const proposed = suggested.find((l) => l.service === service)?.units ?? 0;
        const raw = edits[service];
        const units = raw === undefined ? proposed : Math.floor(Number(raw) || 0);
        return { snap, service, units, raw: raw ?? String(proposed), cost: lineCost(units, snap.unit_price_kes), sent: sentOf(service) };
    });
    const lines = rows.filter((r) => r.units > 0);
    const total = Math.round(lines.reduce((s, r) => s + r.cost, 0) * 100) / 100;
    const invalid = rows.find((r) => r.units !== 0 && (r.units < MIX_MIN_LINE_UNITS || r.units > MIX_MAX_LINE_UNITS));

    const pickBudget = (b: number) => {
        setBudget(b);
        setEdits({});
    };

    const pay = async () => {
        setError('');
        if (invalid) return;
        setBusy(true);
        try {
            const intent = await creditsApi.purchaseMix({
                lines: lines.map((r) => ({ service: r.service, units: r.units })),
                return_url: `${window.location.origin}/billing/whatsapp?status=success`,
            });
            onIntent(intent, total);
        } catch (err: unknown) {
            const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
            setError(message || 'We could not start the payment. Try again.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card>
            <CardContent className="p-6 space-y-4">
                <div>
                    <h2 className="text-lg font-bold">Buy credits for every kind at once</h2>
                    <p className="text-sm text-muted-foreground mt-1 max-w-3xl">
                        We split your budget by what you sent in the last 90 days and keep a few credits on every kind, so
                        sign-in codes and replies never stop while other credits sit unused. Change any line before you pay.
                    </p>
                </div>

                <div className="flex flex-wrap gap-2">
                    {BUDGETS.map((b) => (
                        <Button key={b} size="sm" variant={b === budget ? 'primary' : 'outline'} onClick={() => pickBudget(b)}>
                            {kes(b)}
                        </Button>
                    ))}
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                        <thead>
                            <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                                <th className="py-2 pr-4">Kind of message</th>
                                <th className="py-2 pr-4 text-right">Sent (90 days)</th>
                                <th className="py-2 pr-4 text-right">Credits left</th>
                                <th className="py-2 pr-4 text-right">Credits to buy</th>
                                <th className="py-2 text-right">Cost</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((r) => (
                                <tr key={r.service} className="border-b border-border/60">
                                    <td className="py-2 pr-4">
                                        {nameOf(r.snap)}
                                        <span className="block text-xs text-muted-foreground">{kes(r.snap.unit_price_kes)} each</span>
                                    </td>
                                    <td className="py-2 pr-4 text-right text-muted-foreground">{r.sent.toLocaleString()}</td>
                                    <td className="py-2 pr-4 text-right text-muted-foreground">{r.snap.bundle_balance.toLocaleString()}</td>
                                    <td className="py-2 pr-4 text-right">
                                        <input
                                            type="number"
                                            min={0}
                                            max={MIX_MAX_LINE_UNITS}
                                            step={1}
                                            aria-label={`Credits to buy: ${nameOf(r.snap)}`}
                                            value={r.raw}
                                            onChange={(e) => setEdits((prev) => ({ ...prev, [r.service]: e.target.value }))}
                                            className="w-24 rounded-md border border-border bg-accent/20 px-2 py-1 text-right font-mono outline-none focus:ring-1 focus:ring-primary"
                                        />
                                    </td>
                                    <td className="py-2 text-right font-medium">{kes(r.cost)}</td>
                                </tr>
                            ))}
                        </tbody>
                        <tfoot>
                            <tr>
                                <td colSpan={4} className="pt-3 text-right font-semibold">Total (before any VAT)</td>
                                <td className="pt-3 text-right font-bold">{kes(total)}</td>
                            </tr>
                        </tfoot>
                    </table>
                </div>

                {invalid && (
                    <p className="text-sm text-destructive">
                        Each kind takes 0, or between {MIX_MIN_LINE_UNITS} and {MIX_MAX_LINE_UNITS.toLocaleString()} credits.
                    </p>
                )}
                {error && <p className="text-sm text-destructive">{error}</p>}

                <Button onClick={pay} disabled={busy || !!invalid || lines.length === 0}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : `Pay ${kes(total)}`}
                </Button>
            </CardContent>
        </Card>
    );
}

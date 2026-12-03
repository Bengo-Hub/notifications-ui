import { MIX_MIN_LINE_UNITS, type MixLine, type WhatsAppCreditService } from '@/lib/api/credits';

/** What the split needs to know about one WhatsApp kind. */
export interface SplitCategory {
    service: WhatsAppCreditService;
    /** KES per credit (subscriptions-api unit price). */
    unitPrice: number;
    /** Messages of this kind the tenant sent in the guide's window (90 days). */
    sent: number;
}

export interface SplitLine extends MixLine {
    costKes: number;
}

/** Cost of a line in KES, rounded to the cent like subscriptions-api. */
export function lineCost(units: number, unitPrice: number): number {
    return Math.round(units * unitPrice * 100) / 100;
}

/**
 * Proposes how a budget is spread across the WhatsApp kinds (owner, 3 December 2026): each kind
 * the tenant uses gets credits in proportion to what it sent, and every kind also gets a small
 * cushion (the smallest line) so a kind used rarely, such as sign-in codes, is never at zero.
 * When the budget cannot cover every cushion, the most used kinds get theirs first. Pennies left
 * by rounding go to the most used kind. The tenant can change every line before paying; the server
 * prices the lines again and never trusts these numbers.
 */
export function suggestSplit(budgetKes: number, categories: SplitCategory[]): SplitLine[] {
    const cats = categories.filter((c) => c.unitPrice > 0);
    if (!(budgetKes > 0) || cats.length === 0) return [];
    const byUse = [...cats].sort((a, b) => b.sent - a.sent || a.unitPrice - b.unitPrice);
    const units = new Map<WhatsAppCreditService, number>();
    let left = budgetKes;

    for (const c of byUse) {
        const cushion = lineCost(MIX_MIN_LINE_UNITS, c.unitPrice);
        if (cushion <= left) {
            units.set(c.service, MIX_MIN_LINE_UNITS);
            left -= cushion;
        }
    }

    const funded = byUse.filter((c) => units.has(c.service));
    const used = funded.filter((c) => c.sent > 0);
    const weighted = used.length > 0 ? used : funded.slice(0, 1);
    const weightTotal = weighted.reduce((s, c) => s + Math.max(c.sent, 1), 0);
    const share = left;
    for (const c of weighted) {
        const kes = (share * Math.max(c.sent, 1)) / weightTotal;
        const extra = Math.floor(kes / c.unitPrice);
        if (extra > 0) {
            units.set(c.service, (units.get(c.service) ?? 0) + extra);
            left -= lineCost(extra, c.unitPrice);
        }
    }
    const top = weighted[0];
    if (top) {
        const extra = Math.floor((left + 1e-9) / top.unitPrice);
        if (extra > 0) units.set(top.service, (units.get(top.service) ?? 0) + extra);
    }

    return cats
        .filter((c) => (units.get(c.service) ?? 0) > 0)
        .map((c) => {
            const u = units.get(c.service)!;
            return { service: c.service, units: u, costKes: lineCost(u, c.unitPrice) };
        });
}

import { MIX_MIN_LINE_UNITS, type MixLine, type WhatsAppCreditService } from '@/lib/api/credits';

/** What the split needs to know about one WhatsApp kind. */
export interface SplitCategory {
    service: WhatsAppCreditService;
    /** KES per credit (subscriptions-api unit price). */
    unitPrice: number;
    /** Messages of this kind the tenant sent in the guide's window (90 days). */
    sent: number;
    /** Credits of this kind the tenant holds now. */
    held: number;
    /** What the kind should start from (starting_units); without it the smallest line is bought. */
    startingUnits?: number;
}

export interface SplitLine extends MixLine {
    costKes: number;
}

/** Cost of a line in KES, rounded to the cent like subscriptions-api. */
export function lineCost(units: number, unitPrice: number): number {
    return Math.round(units * unitPrice * 100) / 100;
}

/**
 * Proposes how a budget is spread across the WhatsApp kinds (owner, 3 and 28 December 2026). Every
 * kind is first filled up to its starting amount, the same one subscriptions-api spreads a single
 * bundle by, so a kind used rarely, such as sign-in codes, is never at zero; the most used kinds
 * go first when the budget is small. The rest is shared in proportion to what the tenant sent, or
 * equally when it sent nothing yet, and what rounding leaves goes to the most used kind. A line
 * smaller than the server accepts is never proposed. The tenant can change every line before
 * paying; the server prices the lines again and never trusts these numbers.
 */
export function suggestSplit(budgetKes: number, categories: SplitCategory[]): SplitLine[] {
    const cats = categories.filter((c) => c.unitPrice > 0);
    if (!(budgetKes > 0) || cats.length === 0) return [];
    const byUse = [...cats].sort((a, b) => b.sent - a.sent || a.unitPrice - b.unitPrice);
    const units = new Map<WhatsAppCreditService, number>();
    let left = budgetKes;

    /** Adds up to this many credits of a kind, as far as the budget goes. */
    const add = (c: SplitCategory, wanted: number) => {
        const extra = Math.min(Math.floor(wanted + 1e-9), Math.floor((left + 1e-9) / c.unitPrice));
        const total = (units.get(c.service) ?? 0) + extra;
        if (extra <= 0 || total < MIX_MIN_LINE_UNITS) return;
        units.set(c.service, total);
        left -= lineCost(extra, c.unitPrice);
    };

    for (const c of byUse) {
        const missing = c.startingUnits ? c.startingUnits - c.held : MIX_MIN_LINE_UNITS;
        if (missing > 0) add(c, Math.max(missing, MIX_MIN_LINE_UNITS));
    }

    const sentTotal = byUse.reduce((s, c) => s + c.sent, 0);
    const rest = left;
    for (const c of byUse) {
        const share = sentTotal > 0 ? c.sent / sentTotal : 1 / byUse.length;
        add(c, (rest * share) / c.unitPrice);
    }
    for (const c of byUse) add(c, left / c.unitPrice);

    return cats
        .filter((c) => units.has(c.service))
        .map((c) => {
            const u = units.get(c.service)!;
            return { service: c.service, units: u, costKes: lineCost(u, c.unitPrice) };
        });
}

import type { WhatsAppConversation } from '@/lib/api/whatsapp-inbox';

/** The customer's name, else their number with a plus. */
export function displayName(c?: Pick<WhatsAppConversation, 'customer_name' | 'customer_wa_id'>): string {
    if (!c) return '';
    return c.customer_name?.trim() || `+${c.customer_wa_id}`;
}

/** Up to two initials from the name; a number shows its last two digits. */
export function initials(c: Pick<WhatsAppConversation, 'customer_name' | 'customer_wa_id'>): string {
    const name = c.customer_name?.trim();
    if (!name) return c.customer_wa_id.slice(-2);
    const words = name.split(/\s+/).filter(Boolean);
    const first = Array.from(words[0] ?? '')[0] ?? '';
    const last = words.length > 1 ? Array.from(words[words.length - 1])[0] ?? '' : '';
    return (first + last).toUpperCase();
}

const AVATAR_COLOURS = [
    'bg-emerald-600', 'bg-sky-600', 'bg-violet-600', 'bg-amber-600',
    'bg-rose-600', 'bg-teal-600', 'bg-indigo-600', 'bg-orange-600',
];

/** A stable colour per customer, so the same person always looks the same. */
export function avatarColour(key: string): string {
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    return AVATAR_COLOURS[Math.abs(h) % AVATAR_COLOURS.length];
}

function startOfDay(d: Date): number {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function daysAgo(d: Date, now = new Date()): number {
    return Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
}

/** List time: the clock today, Yesterday, the weekday this week, else the date. */
export function listTime(iso: string): string {
    const d = new Date(iso);
    const ago = daysAgo(d);
    if (ago <= 0) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (ago === 1) return 'Yesterday';
    if (ago < 7) return d.toLocaleDateString([], { weekday: 'long' });
    return d.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Day separator label in the thread. */
export function dayLabel(iso: string): string {
    const d = new Date(iso);
    const ago = daysAgo(d);
    if (ago <= 0) return 'Today';
    if (ago === 1) return 'Yesterday';
    if (ago < 7) return d.toLocaleDateString([], { weekday: 'long' });
    return d.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
}

export function dayKey(iso: string): string {
    const d = new Date(iso);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function clockTime(iso: string): string {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Time left in the 24-hour window as "5h 12m", or null when closed or unknown. */
export function windowLeft(expiresAt?: string, now = Date.now()): string | null {
    if (!expiresAt) return null;
    const ms = new Date(expiresAt).getTime() - now;
    if (ms <= 0) return null;
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

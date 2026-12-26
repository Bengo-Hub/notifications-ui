'use client';

import { useAuthStore } from '@/store/auth';
import { useOutletFilterStore } from '@/store/outlet-filter';
import { useTenantFilterStore } from '@/store/tenant-filter';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Store } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { cn } from '@/lib/utils';

const AUTH_API_URL =
    process.env.NEXT_PUBLIC_AUTH_API_URL || process.env.NEXT_PUBLIC_SSO_URL || 'https://sso.codevertexafrica.com';

interface Outlet {
    id: string;
    name: string;
    status?: string;
}

/** The tenant's outlets that are not archived, read from auth-api, which owns them. */
async function fetchOutlets(accessToken: string, slug: string): Promise<Outlet[]> {
    const res = await fetch(`${AUTH_API_URL}/api/v1/tenants/${slug}/outlets`, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list: Outlet[] = Array.isArray(data) ? data : (data.outlets ?? data.data ?? []);
    return list.filter((o) => o.status !== 'archived');
}

/** The outlets the signed-in person is limited to. Only shapes the picker: the API enforces it. */
function outletLimitOf(accessToken: string): string[] {
    try {
        const claims = JSON.parse(atob(accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        return Array.isArray(claims.outlet_ids) ? claims.outlet_ids : [];
    } catch {
        return [];
    }
}

/** The outlets of the business being looked at. */
export function useTenantOutlets() {
    const user = useAuthStore((s) => s.user) as any;
    const accessToken = useAuthStore((s) => s.session?.accessToken) ?? '';
    const pickedTenant = useTenantFilterStore((s) => s.selectedTenant);
    const slug: string = (user?.isPlatformOwner && pickedTenant?.slug) || user?.tenantSlug || '';
    const { data: outlets = [], isSuccess } = useQuery({
        queryKey: ['outlet_list', slug],
        queryFn: () => fetchOutlets(accessToken, slug),
        enabled: !!accessToken && !!slug,
        staleTime: 5 * 60_000,
    });
    return { outlets, isSuccess };
}

/** Outlet picker in the top nav, shown when the business has more than one outlet. */
export function OutletFilter({ className }: { className?: string }) {
    const accessToken = useAuthStore((s) => s.session?.accessToken) ?? '';
    const { selectedOutlet, selectOutlet } = useOutletFilterStore();
    const queryClient = useQueryClient();

    const limit = useMemo(() => outletLimitOf(accessToken), [accessToken]);
    const { outlets, isSuccess } = useTenantOutlets();

    // Another tenant's outlet must not stay picked, and someone limited to outlets always has one
    // of theirs picked, since the API answers with one outlet only.
    useEffect(() => {
        if (!isSuccess) return;
        const allowed = outlets.filter((o) => limit.length === 0 || limit.includes(o.id));
        if (selectedOutlet && allowed.some((o) => o.id === selectedOutlet.id)) return;
        const next = limit.length > 0 && allowed[0] ? { id: allowed[0].id, name: allowed[0].name } : null;
        if (next || selectedOutlet) selectOutlet(next);
    }, [isSuccess, outlets, limit, selectedOutlet, selectOutlet]);

    // Query keys do not carry the outlet (it travels in a header), so a switch reloads everything.
    const applied = useRef(selectedOutlet?.id ?? null);
    useEffect(() => {
        const id = selectedOutlet?.id ?? null;
        if (applied.current === id) return;
        applied.current = id;
        void queryClient.resetQueries();
    }, [selectedOutlet, queryClient]);

    const choices = outlets.filter((o) => limit.length === 0 || limit.includes(o.id));
    if (outlets.length < 2 || choices.length === 0) return null;

    return (
        <label className={cn('flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm', className)}>
            <Store className="h-4 w-4 text-muted-foreground shrink-0" />
            <span className="sr-only">Outlet</span>
            <select
                value={selectedOutlet?.id ?? ''}
                onChange={(e) => {
                    const o = choices.find((c) => c.id === e.target.value);
                    selectOutlet(o ? { id: o.id, name: o.name } : null);
                }}
                className="bg-card font-medium text-foreground focus:outline-none max-w-40 truncate"
            >
                {limit.length === 0 && <option value="">All outlets</option>}
                {choices.map((o) => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                ))}
            </select>
        </label>
    );
}

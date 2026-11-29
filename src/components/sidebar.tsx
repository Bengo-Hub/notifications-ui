'use client';

import { useMe } from '@/hooks/useMe';
import {
    Activity,
    CreditCard,
    LayoutDashboard,
    Mail,
    MessageCircle,
    Send,
    Server,
    Settings,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import { AppSidebar, type AppSidebarGroup, type AppSidebarItem } from '@bengo-hub/shared-ui-lib/navigation';
import { useAuthStore } from '@/store/auth';
import { useTenantFilterStore } from '@/store/tenant-filter';
import { isPlatformOwnerOrSuperuser } from '@/lib/auth/permissions';
import { useBranding } from '@/providers/branding-provider';

interface SidebarProps {
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
}

/**
 * Billing, Settings and Platform land on a sub-page but stay active across their whole section,
 * so each item names the path prefix that marks it active.
 */
const ACTIVE_PREFIX: Record<string, string> = {
    billing: '/billing',
    settings: '/settings',
    platform: '/platform',
};

export function Sidebar({ open = false, onOpenChange }: SidebarProps) {
    const pathname = usePathname();
    const { user, hasPermission } = useMe();
    const isPlatformOwner = isPlatformOwnerOrSuperuser(user ?? null);
    const logout = useAuthStore((s) => s.logout);
    const selectedTenant = useTenantFilterStore((s) => s.selectedTenant);
    const actingLabel = selectedTenant?.name ?? user?.tenantSlug ?? 'Codevertex';
    const { logoUrl } = useBranding();
    const { resolvedTheme, setTheme } = useTheme();

    const groups: AppSidebarGroup[] = [
        {
            key: 'overview',
            label: 'Overview',
            collapsible: false,
            items: [{ key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, href: '/dashboard', exact: true }],
        },
        {
            key: 'messaging',
            label: 'Messaging',
            items: [
                { key: 'templates', label: 'Templates', icon: Mail, href: '/templates', hidden: !isPlatformOwner },
                // Bulk messages, yearly greetings and dashboard banners for the acting tenant.
                {
                    key: 'broadcasts',
                    label: 'Broadcasts',
                    icon: Send,
                    href: '/broadcasts',
                    hidden: !(isPlatformOwner || hasPermission('notifications.broadcasts.manage')),
                },
                {
                    key: 'whatsapp',
                    label: 'WhatsApp Inbox',
                    icon: MessageCircle,
                    href: '/whatsapp/inbox',
                    hidden: !hasPermission('notifications.whatsapp_inbox.view'),
                },
            ],
        },
        {
            key: 'insights',
            label: 'Insights',
            items: [
                // Tenant-scoped: a platform owner sees cross-tenant data (via the header tenant
                // switcher); a tenant admin/manager with notifications.analytics.view sees only their
                // own tenant's delivery stats and logs, enforced by the API, not just this UI gate.
                {
                    key: 'monitoring',
                    label: 'Monitoring',
                    icon: Activity,
                    href: '/monitoring',
                    hidden: !(isPlatformOwner || hasPermission('notifications.analytics.view')),
                },
            ],
        },
        {
            key: 'account',
            label: 'Account',
            items: [
                { key: 'billing', label: 'Billing', icon: CreditCard, href: '/billing/credits' },
                { key: 'settings', label: 'Settings', icon: Settings, href: '/settings/providers' },
            ],
        },
        {
            key: 'platform',
            label: 'Platform admin',
            hidden: !isPlatformOwner,
            items: [{ key: 'platform', label: 'Platform', icon: Server, href: '/platform/providers' }],
        },
    ];

    const isActive = (item: AppSidebarItem, path: string | null | undefined) => {
        if (!path) return false;
        if (item.exact) return path === item.href;
        const prefix = (item.key && ACTIVE_PREFIX[item.key]) || item.href;
        return path.startsWith(prefix);
    };

    const userName = user?.fullName || user?.email?.split('@')[0] || null;

    return (
        <AppSidebar
            id="app-sidebar"
            brand={{
                name: actingLabel,
                logoUrl,
                href: '/dashboard',
                badge: isPlatformOwner ? 'Platform' : user?.roles?.[0],
            }}
            groups={groups}
            pathname={pathname}
            isActive={isActive}
            LinkComponent={Link}
            user={
                user
                    ? {
                        name: userName,
                        email: user.email,
                        subtitle: selectedTenant ? `Acting on behalf of ${selectedTenant.name}` : null,
                    }
                    : null
            }
            onSignOut={() => void logout()}
            theme={{
                isDark: resolvedTheme === 'dark',
                onToggle: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'),
            }}
            mobileOpen={open}
            onMobileOpenChange={onOpenChange}
        />
    );
}

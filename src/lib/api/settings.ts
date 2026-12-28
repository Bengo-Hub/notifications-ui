import { apiClient } from './client';

export interface ProviderSetting {
    id: number | string;
    tenant_id?: string;
    channel?: 'email' | 'sms' | 'push';
    provider?: string;
    provider_type: string;
    provider_name: string;
    key?: string;
    value?: string;
    description?: string;
    is_encrypted?: boolean;
    is_platform?: boolean;
    is_active: boolean;
    status: 'active' | 'inactive' | 'error';
    /** The business sends from a number Codevertex runs for its business type. */
    shared?: boolean;
}

/**
 * The settings a business, or the picked outlet, saved itself for one provider. Without an account
 * of its own inherited_from says whose is used: "business" (an outlet of a business that has one) or
 * "platform" (Platform > Providers). effective then holds the non-secret values in force (the
 * account's host and username only for a platform owner) and inherited_keys names the inherited ones.
 */
export interface ProviderSettingsResponse {
    provider_type: string;
    provider_name: string;
    settings: Record<string, string>;
    inherited_from?: 'business' | 'platform';
    effective?: Record<string, string>;
    inherited_keys?: string[];
}

export interface TenantListItem {
    id: string;
    name: string;
    slug: string;
}

/** Platform admin: list all platform-configured providers (no tenant filter). */
export const settingsApi = {
    listPlatformTenants: () =>
        apiClient.get<TenantListItem[]>('/api/v1/platform/tenants'),

    listPlatformProviders: () =>
        apiClient.get<{ providers: ProviderSetting[] }>('/api/v1/platform/providers'),

    configurePlatformProvider: (body: { provider_type: string; provider_name: string; settings: Record<string, string> }) =>
        apiClient.post<{ message: string }>('/api/v1/platform/providers', body),

    updatePlatformProvider: (id: string, body: { settings?: Record<string, string>; is_active?: boolean }) =>
        apiClient.patch<{ message: string }>(`/api/v1/platform/providers/${id}`, body),

    testPlatformProvider: (id: string, body: { to: string }) =>
        apiClient.post<{ success: boolean; message?: string; error?: string }>(`/api/v1/platform/providers/${id}/test`, body),

    deactivatePlatformProvider: (id: string) =>
        apiClient.delete(`/api/v1/platform/providers/${id}`),

    getPlatformProviderSettings: (providerType: string, providerName: string) =>
        apiClient.get<{ provider_type: string; provider_name: string; settings: Record<string, string> }>(
            `/api/v1/platform/providers/settings?provider_type=${providerType}&provider_name=${providerName}`
        ),

    listProviders: () =>
        apiClient.get<{ providers: unknown[] }>('/api/v1/providers/available'),

    getSelectedProviders: () =>
        apiClient.get<{ selected: { provider_type: string; provider_name: string; shared?: string }[] }>('/api/v1/providers/selected'),

    updateProvider: (setting: Partial<ProviderSetting>) =>
        apiClient.post('/api/v1/providers/select', setting),

    getProviderSettings: (providerType: string, providerName: string) =>
        apiClient.get<ProviderSettingsResponse>(
            `/api/v1/providers/settings?provider_type=${providerType}&provider_name=${providerName}`
        ),

    saveProviderSettings: (body: { provider_type: string; provider_name: string; settings: Record<string, string> }) =>
        apiClient.post<{ message: string }>('/api/v1/providers/settings', body),

    // Removes the email or SMS settings this business (or the picked outlet) saved itself, so it uses
    // the account above it again.
    resetProviderSettings: (providerType: string, providerName: string) =>
        apiClient.delete<{ message: string; removed: boolean }>(
            `/api/v1/providers/settings?provider_type=${providerType}&provider_name=${providerName}`
        ),

    testProvider: (body: { provider_type: string; provider_name: string; to?: string }) =>
        apiClient.post<TestProviderResult>('/api/v1/providers/test', body),

    getWebhookConfig: () =>
        apiClient.get<WebhookConfig>('/api/v1/settings/webhooks'),

    getSecuritySettings: () =>
        apiClient.get<{ webhook_secret: string }>('/api/v1/settings/security'),

    getEncryptionKey: () =>
        apiClient.get<EncryptionKeyStatus>('/api/v1/platform/encryption-key'),

    updateEncryptionKey: (body: { generate?: boolean; key?: string }) =>
        apiClient.put<EncryptionKeyStatus>('/api/v1/platform/encryption-key', body),

    // Shared signing key of the mail server's delivery webhook (bounce feedback).
    getMailDeliveryKey: () =>
        apiClient.get<MailDeliveryKeyStatus>('/api/v1/platform/mail-delivery-key'),

    rotateMailDeliveryKey: () =>
        apiClient.put<MailDeliveryKeyStatus>('/api/v1/platform/mail-delivery-key', { generate: true }),

    // Notification-type toggles (feed the worker's dispatch gate). Scope "platform" (platform
    // owners only) edits the defaults every tenant inherits instead of this tenant's overrides.
    listNotificationPreferences: (scope: PreferenceScope = 'tenant') =>
        apiClient.get<{ data: NotificationPreference[]; total: number; scope?: PreferenceScope }>(
            `/api/v1/notification-preferences${scopeQuery(scope)}`),

    updateNotificationPreference: (body: { key: string; enabled?: boolean; channels?: string[] }, scope: PreferenceScope = 'tenant') =>
        apiClient.put<{ key: string; enabled: boolean | null; channels: string[] | null }>(
            `/api/v1/notification-preferences${scopeQuery(scope)}`, body),

    // key contains a literal "/" (e.g. "finance/payment_success"): pass it raw, unencoded, so it
    // matches the backend's chi wildcard route rather than being escaped into a single segment.
    resetNotificationPreference: (key: string, scope: PreferenceScope = 'tenant') =>
        apiClient.delete<{ key: string; label: string; status: string }>(
            `/api/v1/notification-preferences/${key}${scopeQuery(scope)}`),
};

export type PreferenceScope = 'tenant' | 'platform';

function scopeQuery(scope: PreferenceScope): string {
    return scope === 'platform' ? '?scope=platform' : '';
}

export interface NotificationPreference {
    key: string;
    label: string;
    group: string;
    /** locked = security-critical, always on; essential = default on; optional = default off */
    class: 'locked' | 'essential' | 'optional';
    default: boolean;
    enabled: boolean;
    overridden: boolean;
    /** Every channel this type HAS a template for (the maximum possible). */
    channels: ('email' | 'sms' | 'whatsapp' | 'push')[];
    /** The tenant's chosen SUBSET of `channels` actually in use — defaults to all of `channels`
     *  until customized via the channel-selection modal. */
    enabledChannels: ('email' | 'sms' | 'whatsapp' | 'push')[];
    channelsOverridden: boolean;
}

export interface TestProviderResult {
    success: boolean;
    provider_type: string;
    provider_name: string;
    message?: string;
    error?: string;
    info?: Record<string, unknown> | null;
}

export interface WebhookConfig {
    whatsapp_callback_url: string;
    whatsapp_verify_token: string;
    africastalking_dlr_callback_url: string;
}

export interface EncryptionKeyStatus {
    configured: boolean;
    source: 'db' | 'env' | '';
    key_fingerprint: string;
    updated_at: string | null;
}

export interface MailDeliveryKeyStatus extends EncryptionKeyStatus {
    /** Last time the mail server called the webhook; null until the first bounce event. */
    last_event_at?: string | null;
    webhook_url: string;
}

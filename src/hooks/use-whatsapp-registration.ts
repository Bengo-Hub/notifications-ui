'use client';

import { useQuery } from '@tanstack/react-query';
import { whatsappApi } from '@/lib/api/whatsapp';

/** The acting business's WhatsApp number as Meta sees it, or that it sends from the shared one. */
export function useWhatsAppRegistration() {
    return useQuery({
        queryKey: ['whatsapp', 'registration'],
        queryFn: () => whatsappApi.registration(),
        staleTime: 5 * 60 * 1000,
    });
}

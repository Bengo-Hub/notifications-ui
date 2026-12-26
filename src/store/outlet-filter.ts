import { create } from 'zustand';

export interface OutletOption {
    id: string;
    name: string;
}

// The outlet being looked at. It travels as X-Outlet-ID on notifications-api requests, which then
// show that outlet's messages, broadcasts and WhatsApp number only. null is the whole business.
interface OutletFilterState {
    selectedOutlet: OutletOption | null;
    selectOutlet: (outlet: OutletOption | null) => void;
}

export const useOutletFilterStore = create<OutletFilterState>((set) => ({
    selectedOutlet: null,
    selectOutlet: (selectedOutlet) => set({ selectedOutlet }),
}));

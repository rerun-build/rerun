import { create } from 'zustand'

type MobileAppState = {
    open: boolean
    openMobileApp: () => void
    setOpen: (open: boolean) => void
}

export const useMobileAppStore = create<MobileAppState>(set => ({
    open: false,
    openMobileApp: () => set({ open: true }),
    setOpen: open => set({ open }),
}))

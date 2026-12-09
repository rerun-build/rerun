import { create } from 'zustand'

type AcademyState = {
    open: boolean
    openAcademy: () => void
    setOpen: (open: boolean) => void
}

export const useAcademyStore = create<AcademyState>(set => ({
    open: false,
    openAcademy: () => set({ open: true }),
    setOpen: open => set({ open }),
}))

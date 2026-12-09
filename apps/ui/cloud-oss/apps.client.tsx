'use client'

import { create } from 'zustand'

import type { AppSlug } from './apps'

// Never rendered: the list of paid apps is always empty in this build.
export function AppsMenuSection(_props: { apps: AppSlug[]; onOpen: (slug: AppSlug) => void }) {
    return null
}

export function PaidAppDialogs(_props: { apps: AppSlug[] }) {
    return null
}

export function AppAccountPicker(_props: { slug: AppSlug; title: string; agentId: string; onAuthorized: () => void }) {
    return null
}

type PaidAppsState = {
    revision: number
    openApp: (slug: AppSlug, reconnectId?: string) => void
}

export const usePaidAppsStore = create<PaidAppsState>(() => ({
    revision: 0,
    openApp: () => {},
}))

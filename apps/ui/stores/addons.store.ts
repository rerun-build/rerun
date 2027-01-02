import { create } from 'zustand'

import { saveAddonAction } from '@/app/api/_actions/addons.actions'
import { saveWorkspaceInboundMailAction } from '@/app/api/_actions/coworker-email.actions'
import { byAddonOrder, type AddonPlace, type AddonSlug, type AddonView } from '@/components/addons/addon'
import type { Refusal } from '@/hooks/useErrorText'
import { addonChanges, type AddonChanges } from '@/lib/addons/saves'
import { readBootPart } from '@/lib/boot/read-boot-part'
import { usePaidAppsStore } from '@/stores/paid-apps.store'

// The add-ons whose channels are asked of the provider, beside the rest.
const CHANNEL_PARTS = { slack: 'slackChannels', teams: 'teamsChannels' } as const satisfies Partial<Record<AddonSlug, string>>
type ChannelAddon = keyof typeof CHANNEL_PARTS

export const hasChannels = (slug: AddonSlug | null | undefined): slug is ChannelAddon => !!slug && slug in CHANNEL_PARTS

// The add-ons of the workspace, read once and shared by Settings › Add-ons and the coworkers' own
// panels: a switch moved in one shows moved in the other.
type AddonsState = {
    workspaceId: number | null
    addons: AddonView[] | null
    refusal: Refusal | null
    load: (workspaceId: number) => Promise<void>
    // What the hub holds, without waking the machine: enough for the logos of the workspace menu.
    glance: (workspaceId: number) => Promise<void>
    loadChannels: (slug: ChannelAddon) => Promise<void>
    // Shown at once, saved behind. Answers with the refusal when the hub turned it down, the add-on
    // then being back as it was.
    change: (next: AddonView) => Promise<Refusal | null>
}

// One save after the other, so the hub ends on the last click.
let queue: Promise<unknown> = Promise.resolve()
let waiting = 0
// An answer read before the last change, or for a load since replaced, is stale.
let version = 0
// The loads still asking.
let reading = 0
// What is shown may differ from what the hub holds: read again once the last save has answered.
let outdated = false

async function save({ saves, receivesMail }: AddonChanges): Promise<Refusal | null> {
    if (receivesMail !== undefined) {
        const saved = await saveWorkspaceInboundMailAction(receivesMail)
        if (!saved.ok) return saved
    }
    for (const change of saves) {
        const saved = await saveAddonAction(change)
        if (!saved.ok) return saved
    }
    return null
}

// Without a code: the screen then offers to try again.
const unreachable = (): Refusal => ({})

export const useAddonsStore = create<AddonsState>((set, get) => {
    const replace = (view: AddonView) => set(state => ({ addons: state.addons?.map(addon => (addon.slug === view.slug ? view : addon)) ?? null }))

    const placesOf = (addons: AddonView[] | null, slug: AddonSlug) => addons?.find(addon => addon.slug === slug)?.places
    const withPlaces = (addon: AddonView, places: AddonPlace[] | undefined) => (places ? { ...addon, places } : addon)

    // What only the machine knows, and the channels only Slack and Teams do, stay as last read.
    const show = (read: AddonView[]) => {
        const known = get().addons ?? []
        const kept = (view: AddonView) => (view.machine === 'loading' ? (known.find(addon => addon.slug === view.slug) ?? view) : view)
        set({ addons: read.map(kept).map(addon => (hasChannels(addon.slug) ? withPlaces(addon, placesOf(known, addon.slug)) : addon)), refusal: null })
    }

    return {
        workspaceId: null,
        addons: null,
        refusal: null,

        load: async workspaceId => {
            if (get().workspaceId !== workspaceId) set({ workspaceId, addons: null, refusal: null })
            const asked = ++version
            const current = () => asked === version && waiting === 0
            if (waiting > 0) outdated = true
            reading += 1
            try {
                const machine = readBootPart('machineAddons').catch(() => null)
                const read = await readBootPart('addons').catch(() => null)
                if (!current()) return
                if (!read?.ok) return set({ refusal: read ?? unreachable() })
                show(read.value)

                const late = await machine
                if (!current()) return
                const views = late?.ok ? late.value : null
                const settled = (get().addons ?? []).flatMap((addon): AddonView[] => {
                    if (addon.slug !== 'meetings' && addon.slug !== 'x') return [addon]
                    if (!views) return [addon.machine === 'loading' ? { ...addon, machine: 'off' } : addon]
                    return []
                })
                set({ addons: [...settled, ...(views ?? [])].sort(byAddonOrder) })
            } finally {
                reading -= 1
            }
        },

        glance: async workspaceId => {
            if (reading > 0) return
            if (get().workspaceId !== workspaceId) set({ workspaceId, addons: null, refusal: null })
            const asked = version
            const read = await readBootPart('addons').catch(() => null)
            if (read?.ok && asked === version && waiting === 0 && get().workspaceId === workspaceId) show(read.value)
        },

        loadChannels: async slug => {
            const { workspaceId } = get()
            const read = await readBootPart(CHANNEL_PARTS[slug]).catch(() => null)
            if (get().workspaceId !== workspaceId) return
            set(state => ({ addons: state.addons?.map(addon => (addon.slug === slug ? withPlaces(addon, read?.ok ? read.value : (addon.places ?? [])) : addon)) ?? null }))
        },

        change: async next => {
            const before = get().addons?.find(addon => addon.slug === next.slug)
            if (!before) return null
            const changes = addonChanges(before, next)
            if (reading > 0) outdated = true
            version += 1
            waiting += 1
            replace(next)
            const saved = queue.then(() => save(changes)).catch(unreachable)
            queue = saved
            const refusal = await saved
            waiting -= 1
            const { workspaceId } = get()
            if (refusal && waiting === 0) replace(before)
            const members = changes.saves.some(change => change.kind === 'member')
            if (members) usePaidAppsStore.getState().bumpRevision()
            if (refusal || members || changes.saves.some(change => change.kind === 'mail' || change.kind === 'mailLevels')) outdated = true
            if (waiting === 0 && outdated && workspaceId !== null) {
                outdated = false
                void get().load(workspaceId)
            }
            return refusal
        },
    }
})

'use client'

import { ORGANIZATION_API_BASE, ORGANIZATION_MCP_PATH, sleep } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { BrandStyle } from '@/components/brand/BrandStyle'
import { FirstVisit } from '@/ee/components/organization/FirstVisit'
import { NewWorkspaceView } from '@/ee/components/organization/NewWorkspaceView'
import { OrganizationShell } from '@/ee/components/organization/OrganizationShell'
import { PreviewPathContext } from '@/ee/components/organization/PreviewFrame'
import { useFrameTheme } from '@/lib/frame-theme'
import type { ConsoleSection, ConsoleWorkspace } from '@/ee/components/organization/types'
import { WorkspaceDetailView } from '@/ee/components/organization/WorkspaceDetailView'
import { WorkspaceUsage } from '@/ee/components/organization/WorkspaceUsage'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { tellSite, useSiteMessage } from '@/lib/demo/site-frame'

import { APP_URL, BRAND, CLIENT_ROLES, demoPreviewPath, MEMBERS, ORGANIZATION, REGIONS, SERVER_NAME, TEMPLATES, VIEWER, WORKSPACES, machineOf, usageOf } from './fixtures'

/**
 * The three steps of rerun.build's white label page, each the console's own page fed with the make-believe
 * agency of the console's demo (its fixtures): `?step=brand` the console's first visit, the brand set, the agent's
 * prompt offered and the client's sign-in already under the brand; `?step=new` a client's workspace typed in, created and invited; `?step=install` that client's
 * workspace receiving the agency's templates, its coworkers on its board. The site frames them as pictures and
 * drives them by message: `{ type: 'site-steps', play }`, `play` true to play in a loop while it is seen,
 * false to stop, `'still'` (Reduce motion) to show it without moving. It answers
 * `{ type: 'site-steps-at', phase: 'form' | 'sent' }` so the site's camera follows.
 */

type Step = 'brand' | 'new' | 'install'
type Play = boolean | 'still'

const CLIENT = { name: 'Dental clinic', email: 'lea@yourclient.com' }
const PICKS = ['front-desk', 'reviews']
const KEY_MS = 70
const INSTALL_MS = 1300
const HOLD_MS = 4200
const CAMERA_MS = 900
const HREFS = CONSOLE_SECTIONS as Partial<Record<ConsoleSection, string>>
const PICKABLE = TEMPLATES.map(({ id, name, description, coworkers }) => ({ id, name, description, coworkers }))

// The client of step 2 as step 3 finds it: created, its admin in, nothing on its board yet.
const DENTAL = WORKSPACES[0]
const FRESH: ConsoleWorkspace = { ...DENTAL, status: 'active', memberCount: 1, coworkers: [], coworkerCount: 0, creditMicros: 1_000_000_000, spentPerDayMicros: 0, lastActivityAt: null }
const STAFFED: ConsoleWorkspace = { ...FRESH, coworkers: DENTAL.coworkers.map(coworker => ({ ...coworker, status: 'idle' })), coworkerCount: DENTAL.coworkers.length }

export const DEMO_STEPS = ['brand', 'new', 'install'] as const
const stepOf = (value: string | null): Step => (value === 'new' || value === 'install' ? value : 'brand')
const noop = () => {}
const ok = async () => ({ ok: true as const })

// The console's active tab scrolled into view, a field's autofocus at mount, the install dialog taking the focus: each
// would scroll the site around its frame, its row of cards included. Inside the site's frame, nothing scrolls by
// itself (the page is laid out at 1 280 px, its tabs all show). Set as the module loads, before React mounts.
if (typeof window !== 'undefined' && window.parent !== window) {
    const focus = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (options?: FocusOptions) {
        focus.call(this, { ...options, preventScroll: true })
    }
    Element.prototype.scrollIntoView = () => {}
}

// A controlled field takes a value the way typing gives it: through the input's own setter, then its event.
function typeInto(field: HTMLInputElement, value: string) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
}

// Found by what does not change with the visitor's language: an id, or the view's own label.
const fieldOf = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)
const buttonOf = (label: string) => [...document.querySelectorAll('button')].find(button => button.textContent?.trim() === label)
// The site's camera follows the form, then what it gave once it is sent.
const tell = (phase: 'form' | 'sent') => tellSite({ type: 'site-steps-at', phase })

// One round of a step while the site shows it: `scene` acts and says whether it went to its end, then the round is
// held and the parent keys a fresh one.
function useRound(play: Play, scene: (still: boolean, stopped: () => boolean) => Promise<boolean>, onDone: () => void) {
    useEffect(() => {
        if (play === false) return
        let stopped = false
        const run = async () => {
            tell('form')
            await sleep(400)
            const ended = await scene(play === 'still', () => stopped)
            if (!ended || stopped || play === 'still') return
            await sleep(HOLD_MS)
            // The camera is back on the form before the fresh round replaces what it showed.
            tell('form')
            await sleep(CAMERA_MS)
            if (!stopped) onDone()
        }
        void run()
        return () => {
            stopped = true
        }
        // A round runs once per play; the next one is a new mount.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [play])
}

// Step 1 has nothing to type: the camera goes from the checklist to the client's sign-in under the brand, and back.
// Not keyed by round, so the brand's preview is not loaded again.
function useLookAround(play: Play) {
    useEffect(() => {
        if (play !== true) return
        let stopped = false
        const run = async () => {
            while (!stopped) {
                tell('form')
                await sleep(HOLD_MS)
                if (stopped) return
                tell('sent')
                await sleep(HOLD_MS)
            }
        }
        void run()
        return () => {
            stopped = true
        }
    }, [play])
}

function BrandSet({ play }: { play: Play }) {
    useLookAround(play)
    return (
        <OrganizationShell organization={ORGANIZATION} active="workspaces" hrefs={HREFS} viewer={VIEWER} reserveMicros={0} alerts={0}>
            <FirstVisit
                brand={BRAND}
                setup={{ brand: true, domain: false, emailDomain: false, team: false }}
                agent={{ brandName: BRAND.name, mcpUrl: `${APP_URL}${ORGANIZATION_MCP_PATH}`, restUrl: `${APP_URL}${ORGANIZATION_API_BASE}`, serverName: SERVER_NAME, onCreateKey: async () => ({ ok: true as const, key: 'rko_demo' }) }}
            />
        </OrganizationShell>
    )
}

// Step 2: the client typed letter by letter, « Create and invite » pressed, the invitation shown.
function NewClient({ invitation, play, onDone }: { invitation: string; play: Play; onDone: () => void }) {
    useRound(
        play,
        async (still, stopped) => {
            const name = fieldOf('new-workspace-name')
            const email = fieldOf('new-workspace-email')
            if (!name || !email) return false
            if (still) {
                typeInto(name, CLIENT.name)
                typeInto(email, CLIENT.email)
                return true
            }
            for (const [field, value] of [[name, CLIENT.name], [email, CLIENT.email]] as const) {
                for (let end = 1; end <= value.length && !stopped(); end++) {
                    typeInto(field, value.slice(0, end))
                    await sleep(KEY_MS)
                }
                await sleep(350)
            }
            if (stopped()) return false
            await sleep(500)
            document.querySelector<HTMLButtonElement>('button[type="submit"][form="new-workspace"]')?.click()
            tell('sent')
            return true
        },
        onDone,
    )
    return (
        <div className="h-dvh overflow-hidden">
            <NewWorkspaceView
                brand={BRAND}
                email={invitation}
                reserveMicros={0}
                limitReached={null}
                trialing
                block={null}
                templates={PICKABLE}
                regions={REGIONS}
                autoFocus={false}
                onCreate={async () => ({ ok: true as const, workspaceId: WORKSPACES.length + 1 })}
            />
        </div>
    )
}

// Step 3: the client's page, « Install template », two templates ticked and installed, its coworkers on its board,
// with the console's own toasts.
function InstallInClient({ play, onDone }: { play: Play; onDone: () => void }) {
    const t = useTranslations('organization')
    const [client, setClient] = useState(FRESH)

    const install = (templateIds: string[]) => {
        const count = TEMPLATES.filter(template => templateIds.includes(template.id)).reduce((sum, template) => sum + template.coworkers.length, 0)
        const installing = toast.loading(t('templates.install.started', { name: CLIENT.name }))
        window.setTimeout(() => {
            toast.dismiss(installing)
            setClient(STAFFED)
            toast.success(t('templates.install.done', { count, name: CLIENT.name }))
        }, INSTALL_MS)
    }

    useRound(
        play,
        async (still, stopped) => {
            buttonOf(t('detail.installTemplate'))?.click()
            await sleep(still ? 300 : 900)
            for (const id of PICKS) {
                if (stopped()) return false
                document.querySelector<HTMLLabelElement>(`label[for="template-${id}"]`)?.click()
                await sleep(still ? 0 : 550)
            }
            if (still || stopped()) return true
            await sleep(500)
            buttonOf(t('templates.install.submit', { count: PICKS.length }))?.click()
            tell('sent')
            return true
        },
        () => {
            toast.dismiss()
            onDone()
        },
    )

    return (
        <OrganizationShell organization={ORGANIZATION} active="workspaces" hrefs={HREFS} viewer={VIEWER} reserveMicros={0} alerts={0} current={{ workspace: client, workspaces: [client, ...WORKSPACES.slice(1)] }}>
            <WorkspaceDetailView
                workspace={client}
                members={MEMBERS.slice(0, 1)}
                invitations={[]}
                roles={CLIENT_ROLES}
                reserveMicros={0}
                machine={machineOf(client)}
                usage={<WorkspaceUsage {...usageOf(client)} />}
                pending={null}
                block={null}
                onOpenWorkspace={noop}
                onInvite={ok}
                onRoleChange={noop}
                onRemove={noop}
                onRevoke={noop}
                onResend={noop}
                onCopyLink={noop}
                onAllocate={ok}
                onTakeBack={ok}
                onRestart={noop}
                onArchive={noop}
                onRestore={noop}
                onDelete={noop}
                templates={PICKABLE}
                onInstallTemplates={install}
            />
        </OrganizationShell>
    )
}

export function DemoSteps({ invitation }: { invitation: string }) {
    const params = useSearchParams()
    const step = stepOf(params.get('step'))
    const [play, setPlay] = useState<Play>(params.get('play') === '1' ? true : params.get('play') === 'still' ? 'still' : false)
    const [round, setRound] = useState(0)
    const next = () => setRound(current => current + 1)

    useFrameTheme('light')
    useSiteMessage<{ type: 'site-steps'; play?: Play }>('site-steps', message => {
        if (message.play !== undefined) setPlay(message.play)
    })
    // The site's frame may load before this page listens: it waits for this word before it says play.
    useEffect(() => tellSite({ type: 'site-steps-ready' }), [])

    return (
        <PreviewPathContext.Provider value={demoPreviewPath}>
            <BrandStyle brand={BRAND} />
            <style>{'html,body{overflow:hidden}'}</style>
            {step === 'new' && <NewClient key={round} invitation={invitation} play={play} onDone={next} />}
            {step === 'install' && <InstallInClient key={round} play={play} onDone={next} />}
            {step === 'brand' && <BrandSet play={play} />}
        </PreviewPathContext.Provider>
    )
}

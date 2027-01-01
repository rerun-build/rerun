'use client'

import { DEFAULT_AI_DATA } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import type { ClientDraft } from '@/ee/components/organization/newclient/draft'
import { NewClientWizard } from '@/ee/components/organization/newclient/NewClientWizard'
import { useNewClientDraft } from '@/ee/components/organization/newclient/useNewClientDraft'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'

import { AI_MODELS, REGIONS } from './fixtures'

const noop = () => {}

type DemoNewClientProps = { reserve: number; onCreate: (draft: ClientDraft) => void }

// The console's own page of a new client, on the plan already running: its last step creates it at once.
export function DemoNewClient({ reserve, onCreate }: DemoNewClientProps) {
    const t = useTranslations('organization.newClient')
    const { draft, change } = useNewClientDraft({ waiting: null, regions: REGIONS, aiData: DEFAULT_AI_DATA, profiles: AI_MODELS.profiles, picksProfile: true })
    return (
        <NewClientWizard
            draft={draft}
            onChange={change}
            startsPlan={false}
            regions={REGIONS}
            back={{ label: t('backToWorkspaces'), href: CONSOLE_SECTIONS.workspaces! }}
            block={null}
            busy={false}
            profiles={AI_MODELS.profiles}
            keys={AI_MODELS.keys}
            openRouterModels={[]}
            reserve={reserve}
            creditsLocked={false}
            profileBlock={null}
            onNewProfile={noop}
            onEditProfile={noop}
            onSubmit={() => onCreate(draft)}
        />
    )
}

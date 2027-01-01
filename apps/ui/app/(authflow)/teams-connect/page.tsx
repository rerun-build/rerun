import { TeamsIcon } from '@rerun/ui/experts'
import { GlassStatus } from '@rerun/ui/primitives'
import type { ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'
import { readTeamsInvite } from '@/app/api/_services/teams-apps.service'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { TEAMS_SIGN_IN_FAILURES, TEAMS_SIGN_IN_PATH, type TeamsSignInFailure } from '@/lib/apps/teams/setup'
import { ProviderIcon } from '@/lib/engine/provider-icons'

function ConnectCard({ mark, title, message, children }: { mark: ReactNode; title: string; message: string; children?: ReactNode }) {
    return (
        <Card className="flex flex-col items-center gap-4 p-8 text-center">
            {mark}
            <div className="flex flex-col gap-1.5">
                <h1 className="text-xl font-semibold tracking-tight text-balance">{title}</h1>
                <p className="text-sm text-pretty text-muted-foreground">{message}</p>
            </div>
            {children}
        </Card>
    )
}

const failureOf = (result: string | undefined): TeamsSignInFailure => TEAMS_SIGN_IN_FAILURES.find(code => code === result) ?? 'expired'

type Query = { invite?: string | string[]; result?: string | string[] }
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

/** Where a Teams admin lands from the link they were sent, before and after Microsoft: it says which workspace asks, and what for. */
export default async function TeamsConnectPage({ searchParams }: { searchParams: Promise<Query> }) {
    const { invite: inviteParam, result: resultParam } = await searchParams
    const t = await getTranslations('auth.teamsConnect')
    const teams = <TeamsIcon className="size-10" />
    if (one(resultParam) === 'connected') return <ConnectCard mark={<GlassStatus size="xl" />} title={t('connected.title')} message={t('connected.message')} />

    const invite = one(inviteParam) ?? null
    const asked = invite ? await readTeamsInvite(invite) : null
    if (!asked) {
        const failure = failureOf(one(resultParam))
        return <ConnectCard mark={teams} title={t(`${failure}.title`)} message={t(`${failure}.message`)} />
    }
    return (
        <ConnectCard mark={teams} title={t('ask.title', { workspace: asked.workspaceName })} message={t('ask.message', { brand: asked.brandName })}>
            <form method="post" action={TEAMS_SIGN_IN_PATH} className="w-full">
                <input type="hidden" name="invite" value={invite ?? ''} />
                <Button type="submit" className="w-full">
                    <ProviderIcon provider="microsoft" />
                    {t('ask.continue')}
                </Button>
            </form>
        </ConnectCard>
    )
}

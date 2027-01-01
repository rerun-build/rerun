'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { CONSOLE_GETTING_STARTED } from '@/ee/lib/organizations/console-routes'
import { currentStepOf, promptHelps, setupStepsOf, stepsOver, type OrganizationSetup, type SetupStepId } from '@/ee/lib/organizations/setup'

import { useConsole, useWriteBlock } from '../ConsoleProvider'
import type { OrganizationIdentity } from '../types'
import { AiSetupCard, useAiSetup } from './AiSetup'
import { GettingStartedView } from './GettingStartedView'
import { WelcomeVideo } from './WelcomeVideo'

// `welcome`: straight from the sign-up. `invited`: how many teammates it invited.
type GettingStartedScreenProps = { organization: OrganizationIdentity; welcome: boolean; invited: number }

export function GettingStartedScreen(props: GettingStartedScreenProps) {
    const { setup } = useConsole()
    return setup && <Steps {...props} setup={setup} />
}

function Steps({ organization, setup, welcome, invited }: GettingStartedScreenProps & { setup: OrganizationSetup }) {
    const t = useTranslations('organization.gettingStarted')
    const { planNotStarted = false, billingNotice, reload } = useConsole()
    const [videoOpen, setVideoOpen] = useState(welcome)
    const steps = setupStepsOf(setup)
    const done = stepsOver(steps)
    const offer = useAiSetup('card', done)
    const block = useWriteBlock('owner')
    const arrived = useRef(false)

    // A step is done on another page: what the console held when it opened may be behind.
    useEffect(() => {
        if (arrived.current) return
        arrived.current = true
        track('white_label_getting_started_viewed', { source: welcome ? 'signup' : 'console', steps_done: done })
        if (welcome) window.history.replaceState(null, '', CONSOLE_GETTING_STARTED)
        else void reload()
    }, [welcome, done, reload])

    const closeVideo = () => {
        setVideoOpen(false)
        if (invited > 0) toast.success(t('invited', { count: invited }))
    }
    const open = (step: SetupStepId) => track('white_label_getting_started_step_clicked', { step, steps_done: done, is_current: step === currentStepOf(steps) })

    return (
        <>
            <GettingStartedView organization={organization} setup={setup} startsTrial={planNotStarted} trialEndsAt={billingNotice?.status === 'trialing' ? billingNotice.date : null} onOpen={open}>
                {promptHelps(steps) && <AiSetupCard {...offer} block={block} />}
            </GettingStartedView>
            {welcome && <WelcomeVideo name={organization.name} open={videoOpen} onClose={closeVideo} />}
        </>
    )
}

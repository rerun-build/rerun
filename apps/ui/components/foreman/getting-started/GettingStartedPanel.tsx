'use client'

import { Badge, GlassStatus } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Gauge } from '@/components/ui/gauge'
import { Icon } from '@/components/ui/icon'
import { IconBadge } from '@/components/ui/icon-badge'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { ArrowRightIcon, EyeOffIcon, TrophyIcon } from '@/lib/icons'
import { DAYS_PER_STEP, doneCount, isRewardedStep, nextStep, stepsOf, type GettingStartedProgress, type GettingStartedRewards, type GettingStartedStep, type GettingStartedStepId, type StepReward } from '@/lib/onboarding/getting-started'
import { firstWorkTool } from '@/lib/onboarding/work-tools'
import { phoneCopyArm } from '@/lib/phone/prompt-copy'
import { useSession } from '@/supabase/session/SessionProvider'
import { cn } from '@/lib/utils'

export type OnGettingStartedStep = (step: GettingStartedStep) => void
export type OnSkipGettingStartedStep = (step: GettingStartedStepId) => Promise<void>

const SPRING = { type: 'spring', stiffness: 520, damping: 26 } as const
const PROGRESS_GRADIENT = ['var(--brand)', 'color-mix(in oklab, var(--brand), white 20%)'] as const

export function GettingStartedProgressMark({ progress, className }: { progress: GettingStartedProgress; className?: string }) {
    const done = doneCount(progress)
    const total = stepsOf(progress).length
    if (done === total) return <GlassStatus size="md" className={className} />
    return <Gauge ratio={done / total} gradient={PROGRESS_GRADIENT} className={cn('size-5 text-brand', className)} />
}

export function GettingStartedHeader({ progress, onHide, className }: { progress: GettingStartedProgress; onHide?: () => void; className?: string }) {
    const t = useTranslations('foreman.gettingStarted')
    return (
        <div className={cn('flex items-center gap-2', className)}>
            <span className="text-base font-medium">{t('title')}</span>
            <span className="flex items-center gap-1.5">
                <GettingStartedProgressMark progress={progress} />
                <span className="text-xs text-muted-foreground tabular-nums">
                    {doneCount(progress)}/{stepsOf(progress).length}
                </span>
            </span>
            {onHide && (
                <TooltipLabeled label={t('hide')}>
                    <Button variant="ghost" size="icon-sm" onClick={onHide} aria-label={t('hide')} className="-my-1 ms-auto text-muted-foreground">
                        <EyeOffIcon />
                    </Button>
                </TooltipLabeled>
            )}
        </div>
    )
}

// The day a step wins, next to it: to win while it is not done, won once it is.
function DayBadge({ reward, done }: { reward: StepReward | undefined; done: boolean }) {
    const t = useTranslations('foreman.gettingStarted.day')
    if (reward === 'granted')
        return (
            <Badge size="xs" tone="neutral" glow={false}>
                {t('granted', { days: DAYS_PER_STEP })}
            </Badge>
        )
    if (reward !== 'available' || done) return null
    return (
        <Badge size="xs" glow={false}>
            {t('available', { days: DAYS_PER_STEP })}
        </Badge>
    )
}

function StepRow({ step, done, highlighted, reward, onStep, onSkip }: { step: GettingStartedStep; done: boolean; highlighted: boolean; reward?: StepReward; onStep: OnGettingStartedStep; onSkip?: OnSkipGettingStartedStep }) {
    const t = useTranslations('foreman.gettingStarted.steps')
    const tSkip = useTranslations('foreman.gettingStarted')
    const [skipping, setSkipping] = useState(false)
    const skippable = !done && step.skippable && onSkip
    const skip = () => {
        if (!onSkip) return
        setSkipping(true)
        void onSkip(step.id)
            .catch(err => console.error('[getting started] skip failed', err))
            .finally(() => setSkipping(false))
    }
    const { user, workspaceAnswers } = useSession()
    // The phone line says what the prompt that asks for the number says, in the same arm of its test.
    const description = step.id === 'phone' && user && phoneCopyArm(user.id) === 'unblock' ? t('phone.descriptionUnblock') : t(`${step.id}.description`)
    // The work tool is the first one they ticked at sign-up, by name, when they ticked one.
    const firstTool = step.id === 'work_tool' ? firstWorkTool(workspaceAnswers) : null
    const title = firstTool ? t('work_tool.titleNamed', { tool: firstTool }) : t(`${step.id}.title`)
    // Grok and Gemini show until the machine is known not to run them.
    const { grokOffered, antigravityOffered, loading } = useWorkspaceConnections()
    const providers = step.providers?.filter(provider => (provider !== 'grok' || grokOffered || loading) && (provider !== 'antigravity' || antigravityOffered || loading))
    return (
        <li className={cn(skippable && ['flex items-start gap-1 rounded-lg transition-colors hover:bg-accent', highlighted && 'bg-muted/60'])}>
            <button
                type="button"
                disabled={done}
                onClick={() => onStep(step)}
                className={cn(
                    'group flex w-full min-w-0 items-start gap-3 rounded-lg px-2.5 py-2 text-start transition-colors',
                    done ? 'cursor-default' : !skippable && 'hover:bg-accent',
                    highlighted && !skippable && 'bg-muted/60'
                )}
            >
                <span className="pt-px">{done ? <GlassStatus size="md" /> : <IconBadge tone="neutral" glow={false} />}</span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className={cn('text-sm transition-colors duration-300', skippable ? 'break-words' : 'truncate', done ? 'text-muted-foreground line-through decoration-muted-foreground/60' : 'font-medium text-foreground')}>{title}</span>
                        <DayBadge reward={reward} done={done} />
                    </span>
                    {!done && <span className="text-xs text-muted-foreground">{description}</span>}
                    {!done && providers && (
                        <span className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                            {providers.map(provider => (
                                <ProviderIcon key={provider} provider={provider} className="size-3.5" />
                            ))}
                        </span>
                    )}
                </span>
                {!done && <ArrowRightIcon className={cn('mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-opacity', highlighted ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')} />}
            </button>
            {skippable && (
                <Button variant="ghost" size="xs" disabled={skipping} onClick={skip} aria-label={tSkip('skipLabel', { step: t(`${step.id}.title`) })} className="mt-1.5 shrink-0 text-muted-foreground">
                    {tSkip('skip')}
                </Button>
            )}
        </li>
    )
}

export function GettingStartedList({ progress, rewards, onStep, onSkip, className }: { progress: GettingStartedProgress; rewards: GettingStartedRewards; onStep: OnGettingStartedStep; onSkip?: OnSkipGettingStartedStep; className?: string }) {
    const next = nextStep(progress)
    return (
        <ul className={cn('flex flex-col gap-0.5', className)}>
            {stepsOf(progress).map(step => (
                <StepRow key={step.id} step={step} done={!!progress[step.id]} highlighted={next?.id === step.id} reward={isRewardedStep(step.id) ? rewards[step.id] : undefined} onStep={onStep} onSkip={onSkip} />
            ))}
        </ul>
    )
}

function Celebration({ title, description, className }: { title: string; description: string; className?: string }) {
    const reducedMotion = usePrefersReducedMotion()
    return (
        <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 6 }}
            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            transition={reducedMotion ? { duration: 0 } : SPRING}
            className={cn('flex items-center gap-3 rounded-lg border border-border px-3 py-2.5', className)}
        >
            <motion.span initial={reducedMotion ? false : { rotate: -18, scale: 0.6 }} animate={{ rotate: 0, scale: 1 }} transition={reducedMotion ? { duration: 0 } : { ...SPRING, delay: 0.12 }} className="flex">
                <Icon icon={TrophyIcon} size="sm" tone="brand" />
            </motion.span>
            <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">{title}</span>
                <span className="text-xs text-muted-foreground">{description}</span>
            </span>
        </motion.div>
    )
}

// The whole list done: a plain "all set", the days having been told line by line.
export function GettingStartedDone({ progress, className }: { progress: GettingStartedProgress; className?: string }) {
    const t = useTranslations('foreman.gettingStarted.done')
    const finished = doneCount(progress) === stepsOf(progress).length
    return <AnimatePresence initial={false}>{finished && <Celebration key="done" title={t('title')} description={t('description')} className={className} />}</AnimatePresence>
}

type GettingStartedPanelProps = { progress: GettingStartedProgress; rewards: GettingStartedRewards; onStep: OnGettingStartedStep; onSkip?: OnSkipGettingStartedStep; onHide?: () => void; className?: string }

export function GettingStartedPanel({ progress, rewards, onStep, onSkip, onHide, className }: GettingStartedPanelProps) {
    return (
        <div className={cn('flex flex-col gap-3', className)}>
            <GettingStartedHeader progress={progress} onHide={onHide} />
            <GettingStartedList progress={progress} rewards={rewards} onStep={onStep} onSkip={onSkip} />
            <GettingStartedDone progress={progress} />
        </div>
    )
}

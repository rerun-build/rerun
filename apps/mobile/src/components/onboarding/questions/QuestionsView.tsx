import { useTranslations } from 'use-intl'

import type { Connector } from '@/components/connectors/connectors-model'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { PillButton } from '@/components/ui/PillButton'

import { AppsAnswers, NameAnswer, NotificationsAnswer, SectorAnswers, TeamAnswers } from './QuestionAnswers'
import { QuestionFrame } from './QuestionFrame'
import type { QuestionsController } from './useQuestions'

// Each question in the frame: its title, its answers, the button at the foot.
export function QuestionsView({ questions, catalog }: { questions: QuestionsController; catalog: Connector[] | null }) {
    const t = useTranslations('mobileOnboarding.questions')
    const { step, steps, index, saving, saveFailed } = questions
    const failed = saveFailed ? (
        <AppText variant="footnote" tone="destructive" accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>
            {t('saveFailed')}
        </AppText>
    ) : null
    const frame = { index, count: steps.length, onBack: index > 0 ? questions.back : undefined }

    if (step === 'name')
        return (
            <QuestionFrame {...frame} title={t('name.title')} foot={<PillButton label={t('continue')} disabled={!questions.firstName.trim()} onPress={questions.next} />}>
                <NameAnswer value={questions.firstName} onChange={questions.setFirstName} onSubmit={questions.next} />
            </QuestionFrame>
        )

    if (step === 'sector')
        return (
            <QuestionFrame
                {...frame}
                title={t('sector.title')}
                description={t('sector.description')}
                foot={
                    <>
                        {failed}
                        <PillButton label={t('continue')} loading={saving} disabled={!questions.sectorAnswered} onPress={questions.next} />
                    </>
                }
            >
                <SectorAnswers answer={questions.sector} more={questions.more} onMore={questions.showMore} onChange={questions.setSector} />
            </QuestionFrame>
        )

    if (step === 'notifications')
        return (
            <QuestionFrame
                {...frame}
                title={t('notifications.title')}
                description={t('notifications.description')}
                foot={
                    <>
                        {failed}
                        <PillButton label={t('notifications.allow')} loading={saving} onPress={questions.next} />
                        <Button label={t('later')} variant="ghost" onPress={questions.later} />
                    </>
                }
            >
                <NotificationsAnswer />
            </QuestionFrame>
        )

    if (step === 'team')
        return (
            <QuestionFrame {...frame} title={t('team.title')} description={t('team.description')} foot={questions.invites.length ? <PillButton label={t('continue')} onPress={questions.next} /> : <Button label={t('team.skip')} variant="ghost" onPress={questions.next} />}>
                <TeamAnswers typed={questions.typedEmail} invites={questions.invites} inviting={questions.inviting} refusal={questions.refusal} onType={questions.setTypedEmail} onInvite={() => void questions.invite()} />
            </QuestionFrame>
        )

    return (
        <QuestionFrame
            {...frame}
            title={t('apps.title')}
            description={t('apps.description')}
            foot={
                <>
                    {failed}
                    {questions.apps.length ? <PillButton label={t('apps.cta', { count: questions.apps.length })} loading={saving} onPress={questions.next} /> : <PillButton label={t('later')} variant="secondary" onPress={questions.next} />}
                </>
            }
        >
            <AppsAnswers sector={questions.sector.sector} catalog={catalog} picked={questions.apps} onToggle={questions.toggleApp} />
        </QuestionFrame>
    )
}

'use client'

import { shareSkillToBrainAction } from '@/app/api/_actions/brain.actions'
import { SkillAudienceField, type AudienceDirectory } from '@/components/brain/SkillAudiencePicker'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { useErrorText } from '@/hooks/useErrorText'
import type { SkillAudience } from '@/lib/brain/skill-audience'
import { Share2Icon } from '@/lib/icons'
import type { BrainSkill } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

export type SkillToShare = { coworker: { id: string; name: string }; slug: string; name: string }

// Moves a coworker's own skill to the Brain and asks who uses it. It starts with the coworker alone,
// which can never be unticked: the whole workspace is one tick away.
export function ShareSkillToBrainDialog({
    sharing,
    directory,
    audienceAvailable,
    onClose,
    onShared,
}: {
    sharing: SkillToShare | null
    directory: AudienceDirectory
    audienceAvailable: boolean
    onClose: () => void
    onShared: (skill: BrainSkill) => void
}) {
    return (
        <Dialog open={sharing !== null} onOpenChange={open => !open && onClose()}>
            <DialogContent className="flex flex-col overflow-visible sm:max-w-lg">
                {sharing && <ShareBody key={`${sharing.coworker.id}:${sharing.slug}`} sharing={sharing} directory={directory} audienceAvailable={audienceAvailable} onClose={onClose} onShared={onShared} />}
            </DialogContent>
        </Dialog>
    )
}

function ShareBody({ sharing, directory, audienceAvailable, onClose, onShared }: { sharing: SkillToShare; directory: AudienceDirectory; audienceAvailable: boolean; onClose: () => void; onShared: (skill: BrainSkill) => void }) {
    const t = useTranslations('brain.skills.shareDialog')
    const tSkills = useTranslations('brain.skills')
    const errorText = useErrorText()
    const [audience, setAudience] = useState<SkillAudience>(audienceAvailable ? { boxes: [], coworkers: [sharing.coworker.id] } : null)
    const [pending, setPending] = useState(false)

    const share = async () => {
        setPending(true)
        const result = await shareSkillToBrainAction(sharing.coworker.id, sharing.slug, audience)
        setPending(false)
        if (!result.ok) {
            toast.error(errorText(result))
            return
        }
        toast.success(tSkills('sharedToast', { name: result.skill.name }))
        onShared(result.skill)
        onClose()
    }

    return (
        <>
            <DialogHeaderBar icon={Share2Icon} title={t('title', { name: sharing.name })} description={t('description')} />
            <Field label={t('usedBy')} helperText={audienceAvailable ? t('help', { coworker: sharing.coworker.name }) : t('outdated')}>
                <SkillAudienceField audience={audience} onChange={setAudience} directory={directory} locked={sharing.coworker.id} disabled={!audienceAvailable} />
            </Field>
            <DialogFooter>
                <Button variant="ghost" onClick={onClose} disabled={pending}>
                    {t('cancel')}
                </Button>
                <Button loading={pending} onClick={() => void share()}>
                    {t('confirm')}
                </Button>
            </DialogFooter>
        </>
    )
}

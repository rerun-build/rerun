'use client'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Segmented } from '@/components/ui/segmented'
import { MarkdownTextarea } from '@/components/ui/markdown-textarea'
import { Wand2 } from '@/lib/icons'
import { DEFAULT_CHIEF_OF_STAFF_INSTALL_PROMPT, DEFAULT_INSTALL_PROMPT } from '@/lib/templates/install-template'
import { useTranslations } from 'next-intl'

export type AgentSetupDraft = { required: boolean | null; prompt: string }

// The Chief of Staff of an organization's template answers the same question, under its own words and
// from its own default: it welcomes a client to a workspace rather than setting itself up.
type SetupSubject = 'coworker' | 'chiefOfStaff'

const DEFAULT_PROMPT: Record<SetupSubject, string> = { coworker: DEFAULT_INSTALL_PROMPT, chiefOfStaff: DEFAULT_CHIEF_OF_STAFF_INSTALL_PROMPT }

// The same two fields are answered in two places: on the agent itself, and again in the capture
// review right before the archive is built. One component so the wording, and what "yes" implies,
// cannot drift between them.
export function AgentSetupFields({ value, onChange, disabled, subject = 'coworker' }: { value: AgentSetupDraft; onChange: (next: AgentSetupDraft) => void; disabled?: boolean; subject?: SetupSubject }) {
    const t = useTranslations('agent.agentSetupFields')
    const defaultPrompt = DEFAULT_PROMPT[subject]
    const words = subject === 'chiefOfStaff' ? { label: t('chiefOfStaff.label'), helper: t('chiefOfStaff.helper'), instructionsHelper: t('chiefOfStaff.instructionsHelper') } : { label: t('needsSetup.label'), helper: t('needsSetup.helper'), instructionsHelper: t('instructions.helper') }
    const choices = [
        { value: 'yes', label: t('yes') },
        { value: 'no', label: t('no') },
    ]
    const prompt = value.prompt.trim()
    const isDefault = prompt === defaultPrompt.trim()
    const useDefaultTemplate = () => onChange({ ...value, prompt: defaultPrompt })

    const resetButton = (
        <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={prompt ? undefined : useDefaultTemplate} className="self-start">
            <Wand2 className="me-1.5 size-3.5" />
            {prompt ? t('resetToDefault') : t('useDefault')}
        </Button>
    )

    return (
        <div className="flex flex-col gap-3">
            <Field label={words.label} helperText={words.helper}>
                <Segmented
                    options={choices}
                    value={value.required === null ? '' : value.required ? 'yes' : 'no'}
                    // Saying yes in front of an empty field means starting from the default rather
                    // than from a blank page. An answer already written is never overwritten.
                    onChange={next => {
                        const required = next === 'yes'
                        onChange({ required, prompt: required && !prompt ? defaultPrompt : value.prompt })
                    }}
                    className={disabled ? 'pointer-events-none opacity-60' : undefined}
                />
            </Field>

            {value.required === true && (
                <Field label={t('instructions.label')} helperText={words.instructionsHelper}>
                    <div className="flex flex-col gap-1.5">
                        <MarkdownTextarea
                            dialogTitle={t('instructions.dialogTitle')}
                            disabled={disabled}
                            value={value.prompt}
                            onChange={prompt => onChange({ ...value, prompt })}
                            placeholder={defaultPrompt}
                            className="min-h-40 font-mono text-xs"
                        />
                        {!isDefault &&
                            (prompt ? (
                                <ConfirmDialog
                                    title={t('resetConfirm.title')}
                                    description={t('resetConfirm.description')}
                                    confirmLabel={t('resetConfirm.confirm')}
                                    confirmVariant="default"
                                    onConfirm={useDefaultTemplate}
                                >
                                    {resetButton}
                                </ConfirmDialog>
                            ) : (
                                resetButton
                            ))}
                    </div>
                </Field>
            )}
        </div>
    )
}

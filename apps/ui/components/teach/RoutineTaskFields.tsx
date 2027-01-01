'use client'

import { changingFields, type TaughtTask, type TaughtValues } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useId } from 'react'

import { ChangingFields } from '@/components/teach/ChangingFields'
import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

// The task a routine runs, with the values it gives it every time.
export function RoutineTaskFields({ tasks, slug, values, onChange, disabled }: { tasks: TaughtTask[]; slug: string; values: TaughtValues; onChange: (next: { slug: string; values: TaughtValues }) => void; disabled?: boolean }) {
    const t = useTranslations('desktop.teach')
    const taskId = useId()
    const version = tasks.find(task => task.slug === slug)?.saved
    return (
        <>
            <Field label={t('task')} htmlFor={taskId}>
                <Select value={slug} onValueChange={next => onChange({ slug: next, values: {} })} disabled={disabled}>
                    <SelectTrigger id={taskId} size="sm" className="w-full text-sm">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {tasks.map(task => (
                            <SelectItem key={task.slug} value={task.slug}>
                                {task.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Field>
            {version && version.changing.length > 0 && (
                <div className="flex flex-col gap-3 border-s border-border ps-3">
                    <ChangingFields fields={changingFields(version)} values={values} onValues={next => onChange({ slug, values: next })} disabled={disabled} />
                </div>
            )}
        </>
    )
}

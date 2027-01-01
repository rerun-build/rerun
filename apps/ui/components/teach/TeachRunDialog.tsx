'use client'

import { changingFields, type TaughtValues, type TaughtVersion } from '@rerun/contracts'
import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { ChangingFields } from '@/components/teach/ChangingFields'
import { valuesFor } from '@/components/teach/taught-step'
import { Button } from '@/components/ui/button'
import { GraduationCapIcon } from '@/lib/icons'

// What this run changes, as it was shown until the person types something else.
export function TeachRunDialog({ name, version, running = false, onRun }: { name: string; version: TaughtVersion; running?: boolean; onRun: (values: TaughtValues) => void }) {
    const t = useTranslations('desktop.teach')
    const [values, setValues] = useState<TaughtValues>(() => valuesFor(version))
    return (
        <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={event => {
                event.preventDefault()
                onRun(values)
            }}
        >
            <DialogHeaderBar icon={GraduationCapIcon} title={name} />
            <ScrollFade className="min-h-0 flex-1" contentClassName="flex flex-col gap-4 p-4">
                <ChangingFields fields={changingFields(version)} values={values} onValues={setValues} disabled={running} />
            </ScrollFade>
            <div className="flex shrink-0 justify-end border-t border-border p-4">
                <Button type="submit" loading={running}>
                    {t('run')}
                </Button>
            </div>
        </form>
    )
}

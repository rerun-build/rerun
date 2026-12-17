'use client'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Form, FormControl, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { PencilIcon, UserCogIcon } from '@/lib/icons'
import { ROLE_NAME_MAX } from '@rerun/contracts'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslations } from 'next-intl'
import { useEffect, useMemo } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'

type FormValues = { name: string }

// Names a new role, or renames one.
export function RoleNameDialog({ mode, initialName, open, onOpenChange, onSubmit }: { mode: 'create' | 'rename'; initialName: string; open: boolean; onOpenChange: (open: boolean) => void; onSubmit: (name: string) => void }) {
    const t = useTranslations('dialogs.roles.nameDialog')
    const tCommon = useTranslations('common')
    const schema = useMemo(() => z.object({ name: z.string().trim().min(1, t('required')).max(ROLE_NAME_MAX, t('tooLong', { max: ROLE_NAME_MAX })) }), [t])
    const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { name: initialName } })
    const name = useWatch({ control: form.control, name: 'name' }) ?? ''

    useEffect(() => {
        if (open) form.reset({ name: initialName })
    }, [open, initialName, form])

    const submit = form.handleSubmit(values => {
        onSubmit(values.name.trim())
        onOpenChange(false)
    })

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <Form {...form}>
                    <form onSubmit={submit} className="flex flex-col gap-4">
                        <DialogHeaderBar icon={mode === 'create' ? UserCogIcon : PencilIcon} title={t(mode === 'create' ? 'createTitle' : 'renameTitle')} />
                        <FormField
                            control={form.control}
                            name="name"
                            render={({ field }) => (
                                <FormItem>
                                    <FormControl>
                                        <Input label={t('label')} required autoFocus placeholder={t('placeholder')} {...field} />
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                                {tCommon('cancel')}
                            </Button>
                            <Button type="submit" disabled={!name.trim()}>
                                {t(mode === 'create' ? 'create' : 'save')}
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    )
}

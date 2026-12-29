'use client'

import { Button } from '@/components/ui/button'
import { Form, FormControl, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { zodResolver } from '@hookform/resolvers/zod'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

const newPasswordSchemaFor = (t: ReturnType<typeof useTranslations<'auth.password'>>) =>
    z.object({ password: z.string().min(PASSWORD_MIN_LENGTH, t('errors.tooShort', { min: PASSWORD_MIN_LENGTH })).max(PASSWORD_MAX_LENGTH, t('errors.tooLong', { max: PASSWORD_MAX_LENGTH })) })

// A password chosen once the address is proven: from Security, or after the code of a reset.
export function NewPasswordForm({ submitLabel, onSave }: { submitLabel: string; onSave: (password: string) => Promise<void> }) {
    const t = useTranslations('auth.password')
    const schema = useMemo(() => newPasswordSchemaFor(t), [t])
    const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { password: '' } })

    const submit = form.handleSubmit(async ({ password }) => {
        try {
            await onSave(password)
        } catch (error) {
            form.setError('password', { message: error instanceof Error && error.message ? error.message : t('errors.passwordRequired') })
        }
    })

    return (
        <Form {...form}>
            <form onSubmit={submit} className="space-y-4">
                <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                        <FormItem>
                            <FormControl>
                                <Input type="password" label={t('newPassword')} autoComplete="new-password" autoFocus {...field} />
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />
                <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
                    {submitLabel}
                </Button>
            </form>
        </Form>
    )
}

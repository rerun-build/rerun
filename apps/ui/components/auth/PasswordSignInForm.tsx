'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { exampleEmailDomain } from '@rerun/contracts'
import { Button } from '@/components/ui/button'
import { Form, FormControl, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { normalizeEmail } from '@/lib/email'
import { createClient } from '@/supabase/client'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslations } from 'next-intl'
import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

const passwordSignInSchemaFor = (t: ReturnType<typeof useTranslations<'auth.password'>>) =>
    z.object({
        email: z.string().trim().email(t('errors.invalidEmail')),
        password: z.string().min(1, t('errors.passwordRequired')),
    })

export type PasswordSignInError = 'wrong' | 'tooManyAttempts'

async function signInWithSupabase(email: string, password: string): Promise<PasswordSignInError | null> {
    const { error } = await createClient().auth.signInWithPassword({ email, password })
    if (!error) return null
    return error.status === 429 ? 'tooManyAttempts' : 'wrong'
}

// Rerun's own address reaches it only through /auth?method=password, for the accounts an admin gave a
// password in /admin/users. An organization that allows passwords offers it to its clients beside the code.
export function PasswordSignInForm({
    onSignedIn,
    onForgotPassword,
    signIn = signInWithSupabase,
}: {
    onSignedIn: () => void
    onForgotPassword?: (email: string) => void
    signIn?: (email: string, password: string) => Promise<PasswordSignInError | null>
}) {
    const t = useTranslations('auth.password')
    const exampleDomain = exampleEmailDomain(useBrand())
    const passwordSignInSchema = useMemo(() => passwordSignInSchemaFor(t), [t])
    const form = useForm<z.infer<typeof passwordSignInSchema>>({
        resolver: zodResolver(passwordSignInSchema),
        defaultValues: { email: '', password: '' },
    })

    const submit = form.handleSubmit(async ({ email, password }) => {
        const failure = await signIn(normalizeEmail(email), password)
        if (failure) {
            form.setError('password', { message: failure === 'tooManyAttempts' ? t('errors.tooManyAttempts') : t('errors.wrongCredentials') })
            return
        }
        onSignedIn()
    })

    return (
        <Form {...form}>
            <form onSubmit={submit} className="space-y-4">
                <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                        <FormItem>
                            <FormControl>
                                <Input type="email" label={t('email')} placeholder={`you@${exampleDomain}`} autoComplete="email" {...field} />
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />
                <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                        <FormItem>
                            <FormControl>
                                <Input type="password" label={t('password')} autoComplete="current-password" {...field} />
                            </FormControl>
                            <FormMessage />
                            {onForgotPassword && (
                                <button type="button" className="self-start justify-self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => onForgotPassword(normalizeEmail(form.getValues('email')))}>
                                    {t('forgot')}
                                </button>
                            )}
                        </FormItem>
                    )}
                />
                <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
                    {t('submit')}
                </Button>
            </form>
        </Form>
    )
}

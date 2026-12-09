'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'

type AdminCommandsSettingProps = {
    enabled: boolean
    onEnabledChange: (enabled: boolean) => void
    passwordSaved: boolean
    // False when sudo refused the password, which then was not kept.
    onSavePassword: (password: string) => Promise<boolean>
    onForgetPassword: () => void
}

// Switched on only on the computer itself, in "This computer", the way Screen control is: only the owner
// lends their administrator rights. Who may then approve a sudo command is whoever answers its card,
// or nobody on "full access". The password stays in the keychain of this computer and is handed to
// sudo there, never sent to the hub nor shown in a chat. Switching it off forgets the password.
export function AdminCommandsSetting(props: AdminCommandsSettingProps) {
    const t = useTranslations('computers.thisComputer.admin')
    return (
        <div className="space-y-2">
            <Field orientation="row" label={t('label')} helperText={t('hint')} htmlFor="computer-admin">
                <Switch id="computer-admin" checked={props.enabled} onCheckedChange={props.onEnabledChange} />
            </Field>
            {props.enabled && <KeychainPassword {...props} />}
        </div>
    )
}

function KeychainPassword({ passwordSaved, onSavePassword, onForgetPassword }: AdminCommandsSettingProps) {
    const t = useTranslations('computers.thisComputer.admin')
    const [password, setPassword] = useState('')
    const [editing, setEditing] = useState(false)
    const [checking, setChecking] = useState(false)
    const [wrong, setWrong] = useState(false)

    const save = async () => {
        setChecking(true)
        const kept = await onSavePassword(password).finally(() => setChecking(false))
        setWrong(!kept)
        if (!kept) return
        setPassword('')
        setEditing(false)
    }

    const cancel = () => {
        setPassword('')
        setWrong(false)
        setEditing(false)
    }

    if (passwordSaved && !editing) {
        return (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                    <GlassStatus />
                    {t('saved')}
                </span>
                <div className="flex gap-1.5">
                    <Button size="xs" variant="outline" onClick={() => setEditing(true)}>
                        {t('change')}
                    </Button>
                    <Button size="xs" variant="ghost" onClick={onForgetPassword}>
                        {t('forget')}
                    </Button>
                </div>
            </div>
        )
    }

    return (
        <form
            className="space-y-1.5"
            onSubmit={event => {
                event.preventDefault()
                void save()
            }}
        >
            <Input
                id="computer-admin-password"
                type="password"
                autoComplete="current-password"
                aria-label={t('password')}
                placeholder={t('password')}
                value={password}
                onChange={event => {
                    setPassword(event.target.value)
                    setWrong(false)
                }}
                aria-invalid={wrong || undefined}
            />
            {wrong && <p className="text-xs text-destructive">{t('wrong')}</p>}
            <div className="flex justify-end gap-1.5 pt-0.5">
                {passwordSaved && (
                    <Button type="button" size="sm" variant="ghost" onClick={cancel}>
                        {t('cancel')}
                    </Button>
                )}
                <Button type="submit" size="sm" disabled={!password || checking}>
                    {t('save')}
                </Button>
            </div>
        </form>
    )
}

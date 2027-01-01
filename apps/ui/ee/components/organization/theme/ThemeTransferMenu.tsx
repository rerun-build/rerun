'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { ClipboardPasteIcon, DownloadIcon, EllipsisIcon, RotateCwIcon, UploadIcon } from '@/lib/icons'

import { useMenuGuard } from '../frame/useMenuGuard'
import { downloadTheme, readShadcnTheme, readThemeJson } from './theme-transfer'
import type { ThemeDraftState } from './useThemeDraft'

export function ThemeTransferMenu({ state, name }: { state: ThemeDraftState; name: string }) {
    const t = useTranslations('organization.theme')
    const { trigger, onSelect, onCloseAutoFocus } = useMenuGuard(state.held)
    const [file, setFile] = useState<HTMLInputElement | null>(null)
    const [pasting, setPasting] = useState(false)
    const [pasted, setPasted] = useState('')
    const [pasteInvalid, setPasteInvalid] = useState(false)
    const [resetting, setResetting] = useState(false)

    const importFile = async (input: HTMLInputElement) => {
        const picked = input.files?.[0]
        input.value = ''
        if (!picked) return
        const theme = readThemeJson(await picked.text())
        if (!theme) return toast.error(t('transfer.importInvalid'))
        track('brand_theme_transfer', { action: 'import' })
        state.replace(theme)
    }
    const applyPaste = () => {
        const sides = readShadcnTheme(pasted)
        if (!sides) return setPasteInvalid(true)
        track('brand_theme_transfer', { action: 'import' })
        state.replace({ ...state.draft, ...sides })
        setPasting(false)
        setPasted('')
    }

    return (
        <>
            <input ref={setFile} type="file" accept="application/json,.json" hidden onChange={event => void importFile(event.currentTarget)} />
            <Popover open={pasting} onOpenChange={setPasting}>
                <DropdownMenu>
                    <PopoverAnchor asChild>
                        <DropdownMenuTrigger asChild>
                            <Button ref={trigger} type="button" variant="outline" size="icon" aria-label={t('transfer.menu')}>
                                <EllipsisIcon />
                            </Button>
                        </DropdownMenuTrigger>
                    </PopoverAnchor>
                    <DropdownMenuContent align="end" onCloseAutoFocus={onCloseAutoFocus}>
                        <DropdownMenuItem onSelect={onSelect(() => file?.click())}>
                            <UploadIcon />
                            {t('transfer.importJson')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={onSelect(() => setPasting(true))}>
                            <ClipboardPasteIcon />
                            {t('transfer.pasteShadcn')}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            onSelect={() => {
                                track('brand_theme_transfer', { action: 'export' })
                                downloadTheme(state.draft, name)
                            }}
                        >
                            <DownloadIcon />
                            {t('transfer.export')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={onSelect(() => setResetting(true))}>
                            <RotateCwIcon />
                            {t('resetAll')}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                <PopoverContent align="end" className="w-96 max-w-[calc(100vw-2rem)] space-y-3">
                    <div className="space-y-1">
                        <p className="text-sm font-medium">{t('transfer.pasteTitle')}</p>
                        <p className="text-xs text-muted-foreground">{t('transfer.pasteDescription')}</p>
                    </div>
                    <Textarea
                        aria-label={t('transfer.pasteTitle')}
                        aria-invalid={pasteInvalid || undefined}
                        value={pasted}
                        rows={8}
                        spellCheck={false}
                        placeholder={':root {\n  --background: oklch(1 0 0);\n}\n.dark {\n  --background: oklch(0.145 0 0);\n}'}
                        onChange={event => {
                            setPasted(event.target.value)
                            setPasteInvalid(false)
                        }}
                        className="font-mono text-xs"
                    />
                    {pasteInvalid && <p className="text-xs text-destructive">{t('transfer.pasteInvalid')}</p>}
                    <div className="flex justify-end">
                        <Button type="button" size="sm" disabled={!pasted.trim()} onClick={applyPaste}>
                            {t('transfer.pasteApply')}
                        </Button>
                    </div>
                </PopoverContent>
            </Popover>
            <ConfirmDialog
                open={resetting}
                onOpenChange={setResetting}
                title={t('resetAllConfirm.title')}
                description={t('resetAllConfirm.description')}
                confirmLabel={t('resetAllConfirm.confirm')}
                onConfirm={() => {
                    state.replace({ light: {}, dark: {}, fonts: {}, css: '' })
                    setResetting(false)
                }}
            />
        </>
    )
}

'use client'

import { useTranslations } from 'next-intl'
import { useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ClipboardPasteIcon, DownloadIcon, EllipsisIcon, RotateCwIcon, UploadIcon } from '@/lib/icons'

import { downloadTheme, readShadcnTheme, readThemeJson } from './theme-transfer'
import type { ThemeDraftState } from './useThemeDraft'

// `blockReason`: why the theme cannot be written now; only the export stays open.
export function ThemeTransferMenu({ state, name, blockReason }: { state: ThemeDraftState; name: string; blockReason: string | null }) {
    const t = useTranslations('organization.theme')
    const file = useRef<HTMLInputElement>(null)
    const [pasting, setPasting] = useState(false)
    const [pasted, setPasted] = useState('')
    const [pasteInvalid, setPasteInvalid] = useState(false)
    const [resetting, setResetting] = useState(false)

    const importFile = async (input: HTMLInputElement) => {
        const picked = input.files?.[0]
        input.value = ''
        if (!picked) return
        const theme = readThemeJson(await picked.text())
        if (theme) state.replace(theme)
        else toast.error(t('transfer.importInvalid'))
    }
    const writing = (item: ReactNode) => (
        <TooltipDisabledReason reason={blockReason ?? undefined} side="left" className="flex">
            {item}
        </TooltipDisabledReason>
    )
    const applyPaste = () => {
        const sides = readShadcnTheme(pasted)
        if (!sides) return setPasteInvalid(true)
        state.replace({ ...state.draft, ...sides })
        setPasting(false)
        setPasted('')
    }

    return (
        <>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={event => void importFile(event.currentTarget)} />
            <Popover open={pasting} onOpenChange={setPasting}>
                <DropdownMenu>
                    <PopoverAnchor asChild>
                        <DropdownMenuTrigger asChild>
                            <Button type="button" variant="outline" size="icon" aria-label={t('transfer.menu')}>
                                <EllipsisIcon />
                            </Button>
                        </DropdownMenuTrigger>
                    </PopoverAnchor>
                    <DropdownMenuContent align="end">
                        {writing(
                            <DropdownMenuItem disabled={!!blockReason} onSelect={() => file.current?.click()} className="flex-1">
                                <UploadIcon />
                                {t('transfer.importJson')}
                            </DropdownMenuItem>,
                        )}
                        {writing(
                            <DropdownMenuItem disabled={!!blockReason} onSelect={() => setPasting(true)} className="flex-1">
                                <ClipboardPasteIcon />
                                {t('transfer.pasteShadcn')}
                            </DropdownMenuItem>,
                        )}
                        <DropdownMenuItem onSelect={() => downloadTheme(state.draft, name)}>
                            <DownloadIcon />
                            {t('transfer.export')}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        {writing(
                            <DropdownMenuItem disabled={!!blockReason} onSelect={() => setResetting(true)} className="flex-1">
                                <RotateCwIcon />
                                {t('resetAll')}
                            </DropdownMenuItem>,
                        )}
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

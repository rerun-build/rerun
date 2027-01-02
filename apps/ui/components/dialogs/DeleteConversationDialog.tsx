'use client'

import { useTranslations } from 'next-intl'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'

type DeleteConversationDialogProps = { open: boolean; onCancel: () => void; onConfirm: () => void }

export function DeleteConversationDialog({ open, onCancel, onConfirm }: DeleteConversationDialogProps) {
    const t = useTranslations('agent.agentChatsList')
    return <ConfirmDialog open={open} onOpenChange={next => !next && onCancel()} title={t('deleteConfirm.title')} description={t('deleteConfirm.description')} confirmLabel={t('deleteConfirm.confirm')} onConfirm={onConfirm} />
}

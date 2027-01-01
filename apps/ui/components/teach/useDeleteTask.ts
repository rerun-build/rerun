'use client'

import { useState } from 'react'
import { toast } from 'sonner'

import { deleteTaughtTaskAction } from '@/app/api/_actions/taught-tasks.actions'
import { useErrorText } from '@/hooks/useErrorText'
import { useTaughtTasksStore } from '@/stores/taught-tasks.store'

export function useDeleteTask(agentId: string) {
    const errorText = useErrorText()
    const changed = useTaughtTasksStore(s => s.changed)
    const [deleting, setDeleting] = useState(false)
    const remove = async (slug: string): Promise<boolean> => {
        setDeleting(true)
        const result = await deleteTaughtTaskAction(agentId, slug)
        setDeleting(false)
        if (!result.ok) {
            toast.error(errorText(result))
            return false
        }
        changed(agentId)
        return true
    }
    return { deleting, remove }
}

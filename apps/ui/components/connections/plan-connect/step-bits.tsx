'use client'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { AlertCircleIcon } from '@/lib/icons'

export function StepError({ error }: { error: string | null }) {
    if (!error) return null
    return (
        <Alert variant="danger">
            <AlertCircleIcon />
            <AlertDescription>{error}</AlertDescription>
        </Alert>
    )
}

'use client'

import { useFormStatus } from 'react-dom'
import { Button } from '@/components/ui/button'

export function ActionLinkButton({ label }: { label: string }) {
    const { pending } = useFormStatus()
    return (
        <Button type="submit" size="lg" className="w-full" loading={pending}>
            {label}
        </Button>
    )
}

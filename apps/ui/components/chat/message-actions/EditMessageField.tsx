'use client'

import { isComposerSendKey, useEnterKey } from '@/lib/chat/enter-key'

type EditMessageFieldProps = {
    value: string
    label: string
    rows?: number
    className: string
    onChange: (text: string) => void
    onSave: () => void
    onCancel: () => void
}

// The field a message is rewritten in, sent or still waiting: it opens with the caret at the end. Enter
// saves (or ⌘↵, when Enter is set to start a new line), Escape gives up.
export function EditMessageField({ value, label, rows, className, onChange, onSave, onCancel }: EditMessageFieldProps) {
    const enterKey = useEnterKey()
    return (
        <textarea
            autoFocus
            rows={rows}
            value={value}
            aria-label={label}
            onChange={event => onChange(event.target.value)}
            onFocus={event => event.currentTarget.setSelectionRange(event.currentTarget.value.length, event.currentTarget.value.length)}
            onKeyDown={event => {
                if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    onCancel()
                }
                if (isComposerSendKey(event, enterKey)) {
                    event.preventDefault()
                    onSave()
                }
            }}
            className={className}
        />
    )
}

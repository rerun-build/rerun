'use client'

import type { ChangingField, TaughtValues } from '@rerun/contracts'
import { useId } from 'react'

import { Input } from '@/components/ui/input'

// One field per value that is different each time, under the name it has on the site.
export function ChangingFields({ fields, values, onValues, disabled }: { fields: ChangingField[]; values: TaughtValues; onValues: (values: TaughtValues) => void; disabled?: boolean }) {
    const ids = useId()
    return fields.map(({ id, field, value }) => <Input key={id} id={`${ids}-${id}`} label={field} hideRequired value={values[field] ?? value} onChange={event => onValues({ ...values, [field]: event.target.value })} disabled={disabled} />)
}

'use client'

import type { OrganizationModelKey } from '@rerun/contracts'
import { useState } from 'react'

import { ModelsView } from '../models/ModelsView'
import { AI_MODELS } from './fixtures'

const ok = async () => ({ ok: true as const })
const noop = () => {}

// A key added in a level shows in its menu; nothing else is kept.
export function DemoModels() {
    const [keys, setKeys] = useState<OrganizationModelKey[]>([])
    return (
        <ModelsView
            page={{ ...AI_MODELS, keys }}
            openRouterModels={[]}
            block={null}
            onSaveProfile={ok}
            onMakeDefault={noop}
            onDeleteProfile={noop}
            onAddKey={async ({ name, key: secret }) => {
                const key: OrganizationModelKey = { id: `demo-${keys.length}`, name, hint: secret.slice(-4), error: null, profileIds: [] }
                setKeys([...keys, key])
                return { ok: true, key }
            }}
            onChangeKey={ok}
            onDeleteKey={gone => setKeys(keys.filter(key => key.id !== gone.id))}
            onSaveCap={ok}
            onFollow={noop}
        />
    )
}

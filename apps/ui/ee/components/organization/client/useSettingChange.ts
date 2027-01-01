import { track } from '@rerun/analytics/client'
import { useRef } from 'react'
import { toast } from 'sonner'

import type { ActionRead } from '@/hooks/useActionRead'
import { useErrorText } from '@/hooks/useErrorText'

import { attempt } from '../attempt'
import type { ConsoleResult } from '../types'
import { markConsoleChanged } from '../useConsoleData'

type ClientSetting = 'access' | 'ai' | 'ai_data' | 'replays'

// `custom`: the client leaves what it shares with others for a choice of its own.
type Change<Data, Result> = { next: (current: Data) => Data; save: () => Promise<Result>; custom: boolean }

// A setting of the client shows as changed right away, and goes back to what it was when it is refused. With another
// change made meanwhile, what it was is no longer right: the hub says it once they are all through.
export function useSettingChange<Data>(setting: ClientSetting, read: ActionRead<Data>) {
    const errorText = useErrorText()
    const running = useRef(0)
    const started = useRef(0)
    const stale = useRef(false)
    return async <Result extends ConsoleResult>({ next, save, custom }: Change<Data, Result>) => {
        const before = read.data
        const alone = running.current === 0
        const turn = ++started.current
        running.current++
        read.update(next)
        const result = await attempt(save)
        running.current--
        if (result.ok) {
            markConsoleChanged()
            track('client_settings_changed', { setting, custom })
        } else {
            if (alone && turn === started.current && before !== undefined) read.update(() => before)
            stale.current = true
            toast.error(errorText(result))
        }
        if (stale.current && running.current === 0) {
            stale.current = false
            read.retry()
        }
        return result
    }
}

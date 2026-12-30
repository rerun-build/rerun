import { welcomeAwake, type WelcomeStage } from '@rerun/contracts'
import { useEffect, useState } from 'react'

export type WelcomeBackProps = {
    firstName: string | null
    coworkers: { id: string }[]
    stage: WelcomeStage
}

const WAKE_STEP_MS = 420

// How many coworkers are awake: they follow the progress, one at a time, never several at once.
export function useAwakeCount(stage: WelcomeStage, total: number): number {
    const target = welcomeAwake(stage, total)
    const [awake, setAwake] = useState(target)
    useEffect(() => {
        if (awake === target) return
        const timer = setTimeout(() => setAwake(count => (target > count ? count + 1 : target)), WAKE_STEP_MS)
        return () => clearTimeout(timer)
    }, [awake, target])
    return awake
}

import { MicrosoftError } from './client'

// What the coworker reads when a Teams call fails for a reason its tool did not explain.
export function teamsToolFailure(err: unknown, toolName: string): string {
    console.error(`[apps:teams] ${toolName} failed`, err instanceof MicrosoftError ? `${err.status} ${err.code}` : err)
    return 'Microsoft Teams is unavailable right now. Nothing was sent. Try again in a few minutes.'
}

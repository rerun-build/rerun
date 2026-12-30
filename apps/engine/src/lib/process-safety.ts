import { logger } from './logger.js'

// Logged instead of ending the process, on purpose: the other runs of the machine go on. Called once
// the engine listens, never earlier: a start that fails has to end, for systemd to retry or roll back.
export function surviveUncaughtErrors(): void {
    process.on('uncaughtException', (err, origin) => logger.error({ err, origin }, 'uncaught exception: engine kept alive'))
    process.on('unhandledRejection', reason => logger.error({ err: reason }, 'unhandled promise rejection: engine kept alive'))
}

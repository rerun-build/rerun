import { setBestEffortReporter } from '@rerun/contracts'
import { pino } from 'pino'
import { env } from '../config/env.js'
import { serializeLoggedError } from './log-error.js'

export const logger = pino({ level: env().RERUN_LOG_LEVEL, serializers: { err: serializeLoggedError } })

export type Logger = typeof logger

// Set where the logger is born, so every `bestEffort` of the engine writes its failure in this log
// whatever module is loaded first.
setBestEffortReporter((err, label, context) => logger.warn({ ...context, err }, label))

import { setBestEffortReporter } from '@rerun/contracts'
import { pino } from 'pino'
import { env } from '../config/env.js'

export const logger = pino({ level: env().RERUN_LOG_LEVEL })

export type Logger = typeof logger

// Set where the logger is born, so every `bestEffort` of the engine writes its failure in this log
// whatever module is loaded first.
setBestEffortReporter((err, label, context) => logger.warn({ ...context, err }, label))

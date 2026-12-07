import { AppError } from '@/lib/i18n/action-error'

// Its own module so a test that mocks workspace-engine.service still throws and catches this very class.
export class NoEngineError extends AppError {
    constructor() {
        super('noMachineYet')
        this.name = 'NoEngineError'
    }
}

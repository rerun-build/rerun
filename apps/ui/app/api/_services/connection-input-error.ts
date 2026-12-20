import { AppError, type ErrorCode, type ErrorParams } from '@/lib/i18n/action-error'

// A credential the user handed in that cannot be stored: the message is for them, as is.
export class ConnectionInputError extends AppError {
    constructor(code: ErrorCode, params?: ErrorParams) {
        super(code, params)
        this.name = 'ConnectionInputError'
    }
}

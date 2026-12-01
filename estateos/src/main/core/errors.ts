/** Errors with stable codes; the message is user-facing (English; renderer may translate by code). */
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message)
  }
}

export const E = {
  auth: (m = 'Please sign in again.') => new AppError('AUTH', m),
  forbidden: (m = 'You do not have permission for this action.') => new AppError('FORBIDDEN', m),
  notFound: (what = 'Record') => new AppError('NOT_FOUND', `${what} was not found or has been deleted.`),
  validation: (m: string, details?: unknown) => new AppError('VALIDATION', m, details),
  conflict: (m = 'This record was changed by someone else. Reload to see the latest version.') => new AppError('CONFLICT', m),
  locked: (m: string) => new AppError('LOCKED', m),
  rule: (m: string) => new AppError('RULE', m),
  license: (m: string) => new AppError('LICENSE', m)
}

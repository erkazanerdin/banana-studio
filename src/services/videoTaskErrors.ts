export class RecoverableVideoTaskError extends Error {
  readonly recoverable = true;

  constructor(message: string) {
    super(message);
    this.name = 'RecoverableVideoTaskError';
  }
}

export const isRecoverableVideoTaskError = (error: unknown): boolean => {
  return error instanceof RecoverableVideoTaskError
    || (typeof error === 'object' && error !== null && (error as any).recoverable === true);
};

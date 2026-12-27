/** An error that is safe to show to whoever made the request. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number | undefined;
  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export const notFound = () =>
  new ApiError(404, 'not_found', 'There is no recording here. It may have been deleted or expired.');

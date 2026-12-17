export interface GraphQLFailure {
  message: string;
  code?: string;
  /** Pipe reports semantic errors (rate limit, lyrics offer) via `type`. */
  type?: string;
  path?: Array<string | number>;
}

export class DeezerError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DeezerError";
  }
}

export class DeezerAuthError extends DeezerError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DeezerAuthError";
  }
}

export class DeezerTransportError extends DeezerError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DeezerTransportError";
  }
}

export class DeezerTimeoutError extends DeezerTransportError {
  constructor(message: string) {
    super(message);
    this.name = "DeezerTimeoutError";
  }
}

export class DeezerHttpError extends DeezerError {
  readonly status: number;
  readonly retryAfter: string | null;

  constructor(
    status: number,
    message: string,
    options: { retryAfter?: string | null; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "DeezerHttpError";
    this.status = status;
    this.retryAfter = options.retryAfter ?? null;
  }
}

export class DeezerGraphQLError extends DeezerError {
  readonly failures: readonly GraphQLFailure[];

  constructor(failures: readonly GraphQLFailure[]) {
    const summary = failures.map((failure) => failure.message).join("; ");
    super(`Deezer Pipe API error: ${summary || "unknown error"}`);
    this.name = "DeezerGraphQLError";
    this.failures = failures;
  }
}

import {
  DeezerAuthError,
  DeezerGraphQLError,
  DeezerHttpError,
  DeezerTimeoutError,
  DeezerTransportError,
  type GraphQLFailure,
} from "./deezer/errors";
import { GwApiError } from "./gw/errors";
import { ApiError } from "./http";

function looksNotFound(failure: GraphQLFailure): boolean {
  if (failure.code !== undefined && /NOT_FOUND/i.test(failure.code)) {
    return true;
  }
  return /not found|does not exist|no such|could not be found/i.test(failure.message);
}

export function mapError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  if (error instanceof DeezerAuthError) {
    return new ApiError(503, "upstream_auth_failed", {
      detail: "The proxy could not authenticate with Deezer. Check the server's DEEZER_ARL secret.",
    });
  }

  if (error instanceof DeezerTimeoutError) {
    return new ApiError(504, "upstream_timeout", {
      detail: "Deezer's API did not respond in time.",
    });
  }

  if (error instanceof DeezerTransportError) {
    return new ApiError(502, "upstream_unreachable", {
      detail: "The proxy could not reach Deezer's API.",
    });
  }

  if (error instanceof DeezerHttpError) {
    if (error.status === 429) {
      return new ApiError(429, "upstream_rate_limited", {
        detail: "Deezer rate-limited the request. Try again later.",
        ...(error.retryAfter === null ? {} : { headers: { "Retry-After": error.retryAfter } }),
      });
    }
    if (error.status === 401 || error.status === 403) {
      return new ApiError(502, "upstream_rejected", {
        detail: "Deezer rejected the proxy's credentials.",
      });
    }
    return new ApiError(502, "upstream_error", {
      detail: "Deezer's API returned an unexpected response.",
    });
  }

  if (error instanceof DeezerGraphQLError) {
    if (error.failures.some(looksNotFound)) {
      return new ApiError(404, "not_found", {
        detail: "The requested Deezer resource was not found.",
      });
    }
    return new ApiError(502, "upstream_error", {
      detail: "Deezer's GraphQL API returned an error.",
    });
  }

  if (error instanceof GwApiError) {
    if (/REQUEST_ERROR/i.test(error.message)) {
      return new ApiError(400, "invalid_request", {
        detail: "Deezer's gw-light API rejected the request parameters.",
      });
    }
    if (
      /not found|does not exist|no such|could not be found|no [a-z ]*?data|unable to retrieve|is not allowed to access|[a-z]+::getdata/i.test(
        error.message,
      )
    ) {
      return new ApiError(404, "not_found", {
        detail: "The requested Deezer resource was not found.",
      });
    }
    return new ApiError(502, "upstream_error", {
      detail: "Deezer's gw-light API returned an error.",
    });
  }

  return new ApiError(500, "internal_error", {
    detail: "An unexpected error occurred.",
  });
}

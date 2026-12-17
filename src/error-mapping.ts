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

/**
 * Pipe reports throttling in several shapes: an HTTP 429, a GraphQL error
 * typed as a rate limit, or a plain message. All of them mean "slow down",
 * so they map to 429 rather than a generic 502.
 */
function looksRateLimited(failure: GraphQLFailure): boolean {
  const marker = `${failure.type ?? ""} ${failure.code ?? ""}`;
  if (/RATE.?LIMIT|TOO_MANY_REQUEST|THROTTL/i.test(marker)) {
    return true;
  }
  return /rate.?limit|too many requests|throttl/i.test(failure.message);
}

/** Deezer's offer check for the lyrics body (Premium-only content). */
function looksLyricsUnavailable(failure: GraphQLFailure): boolean {
  if (/LyricsContentNotAvailable/i.test(`${failure.type ?? ""} ${failure.code ?? ""}`)) {
    return true;
  }
  return /lyrics content is not available/i.test(failure.message);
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
      // Say which upstream refused the request: the ARL -> JWT exchange and
      // the Pipe GraphQL API are throttled independently, and only the
      // latter is reachable through the account's catalog.
      const upstream = /auth\.deezer\.com/i.test(error.message)
        ? "Deezer's authentication endpoint"
        : "Deezer's Pipe API";
      return new ApiError(429, "upstream_rate_limited", {
        detail: `${upstream} rate-limited the request. This is a per-IP limit on Deezer's edge (Cloudflare Workers share egress IPs), so retrying shortly usually succeeds.`,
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
    if (error.failures.some(looksLyricsUnavailable)) {
      return new ApiError(403, "lyrics_not_available", {
        detail: "Lyrics content is not available with your offer.",
      });
    }
    if (error.failures.some(looksRateLimited)) {
      return new ApiError(429, "upstream_rate_limited", {
        detail: "Deezer's Pipe API rate-limited the request. Try again later.",
      });
    }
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
    if (/lyrics content is not available/i.test(error.message)) {
      return new ApiError(403, "lyrics_not_available", {
        detail: "Lyrics content is not available with your offer.",
      });
    }
    if (/no lyrics id|lyrics (?:were )?not found|no lyrics for/i.test(error.message)) {
      return new ApiError(404, "lyrics_not_found", {
        detail: "No lyrics are available for this track.",
      });
    }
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

import { DeezerError } from "../deezer/errors";

export class GwApiError extends DeezerError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "GwApiError";
  }
}

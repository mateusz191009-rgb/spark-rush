/** Thin HTTP client for the Stake Engine RGS wallet API.
 *
 *  Endpoints (official):
 *    POST /wallet/authenticate
 *    POST /wallet/balance
 *    POST /wallet/play
 *    POST /wallet/end-round
 *    POST /bet/event
 *
 *  The game is loaded with query params: sessionID, rgs_url, lang, device.
 *  rgs_url must never be hardcoded. */

import type {
  AuthenticateRequest, BalanceRequest, BetEventRequest, EndRoundRequest,
  PlayRequest,
} from "./RequestTypes";
import type {
  AuthenticateResponse, BalanceResponse, EndRoundResponse, PlayResponse,
} from "./ResponseTypes";

export const MICRO = 1_000_000; // 6dp fixed-point: 1000000 == 1.00

export function toMicro(amount: number): number {
  return Math.round(amount * MICRO);
}

export function fromMicro(micro: number): number {
  return micro / MICRO;
}

export interface SessionParams {
  sessionID: string;
  rgsUrl: string;
  lang: string;
  device: "desktop" | "mobile";
}

export function readSessionParams(): SessionParams | null {
  const params = new URLSearchParams(window.location.search);
  const sessionID = params.get("sessionID");
  const rgsUrl = params.get("rgs_url");
  if (!sessionID || !rgsUrl) return null;
  return {
    sessionID,
    rgsUrl,
    lang: params.get("lang") ?? "en",
    device: params.get("device") === "mobile" ? "mobile" : "desktop",
  };
}

export class RgsError extends Error {
  constructor(public code: string, message?: string) {
    super(message ?? code);
  }
}

export class RgsClient {
  constructor(private session: SessionParams) {}

  authenticate(): Promise<AuthenticateResponse> {
    return this.post<AuthenticateResponse>("/wallet/authenticate", {
      sessionID: this.session.sessionID,
      language: this.session.lang,
    } satisfies AuthenticateRequest);
  }

  balance(): Promise<BalanceResponse> {
    return this.post<BalanceResponse>("/wallet/balance", {
      sessionID: this.session.sessionID,
    } satisfies BalanceRequest);
  }

  play(amountMicro: number, currency: string, mode = "base"): Promise<PlayResponse> {
    return this.post<PlayResponse>("/wallet/play", {
      sessionID: this.session.sessionID,
      amount: amountMicro,
      currency,
      mode,
    } satisfies PlayRequest);
  }

  endRound(): Promise<EndRoundResponse> {
    return this.post<EndRoundResponse>("/wallet/end-round", {
      sessionID: this.session.sessionID,
    } satisfies EndRoundRequest);
  }

  betEvent(lastEventIndex: number): Promise<unknown> {
    return this.post("/bet/event", {
      sessionID: this.session.sessionID,
      event: lastEventIndex,
    } satisfies BetEventRequest);
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const base = this.session.rgsUrl.replace(/\/$/, "");
    const url = base.startsWith("http") ? `${base}${path}` : `https://${base}${path}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || (data && typeof data === "object" && "error" in data)) {
      throw new RgsError(
        (data as { error?: string }).error ?? `HTTP_${response.status}`,
        (data as { message?: string }).message,
      );
    }
    return data as T;
  }
}

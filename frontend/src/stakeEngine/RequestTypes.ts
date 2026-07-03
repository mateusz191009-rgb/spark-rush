/** RGS request payloads (per stakeengine.github.io/math-sdk/rgs_docs/RGS/).
 *  All monetary values are integers with SIX decimal places of precision:
 *  1000000 == 1.00 in the session currency. */

export interface AuthenticateRequest {
  sessionID: string;
  language?: string;
}

export interface BalanceRequest {
  sessionID: string;
}

export interface PlayRequest {
  sessionID: string;
  /** micro-units (6dp): 1000000 = 1.00 */
  amount: number;
  currency: string;
  /** game mode from index.json, e.g. "base" */
  mode: string;
}

export interface EndRoundRequest {
  sessionID: string;
}

/** POST /bet/event — persists replay progress so interrupted sessions can
 *  resume mid-round. */
export interface BetEventRequest {
  sessionID: string;
  /** index of the last fully presented book event */
  event: number;
}

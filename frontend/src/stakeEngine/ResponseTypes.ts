/** RGS response payloads. Field sets follow the official RGS docs; anything
 *  the docs leave open is typed loosely — always verify against the live
 *  Stake Engine RGS before certification. */

import type { BookEvent } from "../types";

export interface BalanceInfo {
  /** micro-units (6dp) */
  amount: number;
  currency: string;
}

export interface BetLevels {
  minBet: number;
  maxBet: number;
  stepBet: number;
  betLevels?: number[];
}

export interface RoundInfo {
  /** total round payout in micro-units */
  payout?: number;
  payoutMultiplier?: number;
  /** book events for the selected simulation — the frontend replays these */
  state?: BookEvent[];
  events?: BookEvent[];
  mode?: string;
  active?: boolean;
}

export interface AuthenticateResponse {
  balance: BalanceInfo;
  config?: BetLevels & Record<string, unknown>;
  /** unfinished round to resume, if any */
  round?: RoundInfo | null;
  [key: string]: unknown;
}

export interface BalanceResponse {
  balance: BalanceInfo;
}

export interface PlayResponse {
  balance: BalanceInfo;
  round: RoundInfo;
  [key: string]: unknown;
}

export interface EndRoundResponse {
  balance: BalanceInfo;
}

/** Error identifiers documented for the RGS. */
export type RgsErrorCode = "ERR_IS" | "ERR_IPB" | "ERR_GEN" | string;

export interface RgsError {
  error: RgsErrorCode;
  message?: string;
}

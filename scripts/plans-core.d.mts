export declare const DAY_MS: number;

export interface PlanRow {
  tier: string;
  status: string;
  stripe_subscription_id: string | null;
  trial_end: string | null;
}

export type PlanKind = 'none' | 'complimentary' | 'trial' | 'trial_ended' | 'bought' | 'ended';

export interface PlanDescription {
  kind: PlanKind;
  tier: string | null;
  daysLeft: number | null;
}

export declare function describePlan(row: PlanRow | null, nowMs: number): PlanDescription;
export declare function parseDays(value: unknown): number;
export declare function changeFor(
  action: string,
  row: PlanRow | null,
  nowMs: number,
  days?: unknown
): { write: Record<string, string | boolean | null>; remove?: undefined } | { remove: true; write?: undefined };
export declare function labelFor(description: PlanDescription): string;

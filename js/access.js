import { weekKey } from "./weekly.js";

export const TRIAL_DAYS = 7;
export const FREE_SESSIONS_PER_WEEK = 3;
export const BILLING_STORAGE_KEY = "day-trading-practice.billing.v1";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function defaultBillingState(now = new Date()) {
  return {
    trialStartedAt: now.toISOString(),
    // Paid access is never granted by the browser alone. A future server can set this
    // after verifying a PayPal subscription.
    subscription: null,
    sessionStarts: [],
    initialLoadWeek: null,
  };
}

export function loadBillingState(storage = globalThis.localStorage, now = new Date()) {
  try {
    const raw = storage?.getItem(BILLING_STORAGE_KEY);
    if (!raw) {
      const fresh = defaultBillingState(now);
      saveBillingState(fresh, storage);
      return fresh;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.trialStartedAt) {
      const fresh = defaultBillingState(now);
      saveBillingState(fresh, storage);
      return fresh;
    }
    return {
      trialStartedAt: parsed.trialStartedAt,
      subscription: parsed.subscription || null,
      sessionStarts: Array.isArray(parsed.sessionStarts) ? parsed.sessionStarts : [],
      initialLoadWeek: parsed.initialLoadWeek || null,
    };
  } catch {
    return defaultBillingState(now);
  }
}

export function saveBillingState(state, storage = globalThis.localStorage) {
  storage?.setItem(BILLING_STORAGE_KEY, JSON.stringify(state));
  return state;
}

export function trialEndsAt(state) {
  return new Date(new Date(state.trialStartedAt).getTime() + TRIAL_DAYS * MS_PER_DAY);
}

export function trialDaysRemaining(state, now = new Date()) {
  const remainingMs = trialEndsAt(state).getTime() - now.getTime();
  if (remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / MS_PER_DAY);
}

export function isTrialActive(state, now = new Date()) {
  return trialDaysRemaining(state, now) > 0;
}

export function hasVerifiedSubscription(state) {
  // Ignore any client-written flag that is not an explicit verified record.
  return Boolean(state?.subscription?.verifiedByServer && state.subscription.planId);
}

export function accessLevel(state, now = new Date()) {
  if (hasVerifiedSubscription(state)) return "paid";
  if (isTrialActive(state, now)) return "trial";
  return "free";
}

export function hasFullAccess(state, now = new Date()) {
  const level = accessLevel(state, now);
  return level === "trial" || level === "paid";
}

export function sessionsUsedThisWeek(state, now = new Date()) {
  const key = weekKey(now);
  return (state.sessionStarts || []).filter((stamp) => weekKey(stamp) === key).length;
}

export function sessionsRemainingThisWeek(state, now = new Date()) {
  if (hasFullAccess(state, now)) return Infinity;
  return Math.max(0, FREE_SESSIONS_PER_WEEK - sessionsUsedThisWeek(state, now));
}

export function canStartSampleSession(state, now = new Date()) {
  return hasFullAccess(state, now) || sessionsRemainingThisWeek(state, now) > 0;
}

export function canImportCsv(state, now = new Date()) {
  return hasFullAccess(state, now);
}

export function canViewFullJournal(state, now = new Date()) {
  return hasFullAccess(state, now);
}

export function canViewPastWeeklySummaries(state, now = new Date()) {
  return hasFullAccess(state, now);
}

export function canViewDetailedStats(state, now = new Date()) {
  return hasFullAccess(state, now);
}

export function recordSessionStart(state, now = new Date(), storage = globalThis.localStorage) {
  const next = {
    ...state,
    sessionStarts: [...(state.sessionStarts || []), now.toISOString()],
  };
  return saveBillingState(next, storage);
}

export function recordInitialLoad(state, now = new Date(), storage = globalThis.localStorage) {
  const key = weekKey(now);
  if (state.initialLoadWeek === key) return state;
  const next = recordSessionStart({ ...state, initialLoadWeek: key }, now, storage);
  return next;
}

export function visibleJournalSessions(sessions, state, now = new Date()) {
  if (canViewFullJournal(state, now)) return sessions;
  const key = weekKey(now);
  return sessions.filter((session) => weekKey(session.savedAt || now) === key);
}

export function accessStatusText(state, now = new Date()) {
  const level = accessLevel(state, now);
  if (level === "paid") {
    return `Paid plan · ${state.subscription.planId}`;
  }
  if (level === "trial") {
    const days = trialDaysRemaining(state, now);
    return `Free trial · ${days} day${days === 1 ? "" : "s"} remaining`;
  }
  const left = sessionsRemainingThisWeek(state, now);
  return `Free plan · ${left} of ${FREE_SESSIONS_PER_WEEK} practice sessions left this week`;
}

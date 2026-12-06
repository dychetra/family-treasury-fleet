// =====================================================================
// missed.js — which calls to me count as "missed" (shown on Home).
// A call is missed when nobody answered it: it timed out ("missed"), or
// the caller gave up while it was still ringing ("ended" with no answer
// time). Declined and busy calls are not missed: I chose, or I was on
// another call and the caller was told. Only the last few days, and only
// those after the moment I last tapped "Clear" on this phone.
// =====================================================================
export const MISSED_DAYS = 3;
const unanswered = (c) => c.status === 'missed' || (c.status === 'ended' && !c.acceptedAt);

export const missedAfter = (calls, seenAt, now, days = MISSED_DAYS) => (calls || [])
  .filter((c) => c && unanswered(c) && (c.createdAt || 0) > (seenAt || 0) && now - (c.createdAt || 0) < days * 86400000)
  .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

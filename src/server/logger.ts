import "server-only";
// Allowlisted diagnostics only. Never pass provider payloads, URLs or customer details here.
export function logOperational(
  event: string,
  details: {
    orderNumber?: string | null;
    attemptId?: string;
    code?: string;
    jobId?: string;
    durationMs?: number;
  }
) {
  console.info(JSON.stringify({ event, ...details, time: new Date().toISOString() }));
}

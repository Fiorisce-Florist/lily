import Link from "next/link";
import { operationalIssues } from "@/server/jobs/issues";
import { retryOperationalIssue } from "@/app/actions/maintenance";
export async function OperationalIssues() {
  const { attempts, jobs } = await operationalIssues();
  return (
    <section className="space-y-3 rounded-xl border p-5">
      <h2 className="font-semibold">Payment reconciliation and notification issues</h2>
      {!attempts.length && !jobs.length && <p>No unresolved issues.</p>}
      {attempts.map((a) => (
        <div key={a.id} className="flex flex-wrap justify-between gap-3">
          <Link href={`/admin/orders/${a.order.id}`}>
            {a.order.orderNumber} — {a.status}
          </Link>
          <form action={retryOperationalIssue.bind(null, "attempt", a.id)}>
            <button className="underline">Schedule status check</button>
          </form>
        </div>
      ))}
      {jobs.map((j) => (
        <div key={j.id} className="flex flex-wrap justify-between gap-3">
          <p>
            {j.kind}: {j.lastError}
          </p>
          {j.canRetry ? (
            <form action={retryOperationalIssue.bind(null, "job", j.id)}>
              <button className="underline">Retry notification</button>
            </form>
          ) : (
            <p>
              Automatic retry window elapsed; inspect provider delivery before any manual resend.
            </p>
          )}
        </div>
      ))}
    </section>
  );
}

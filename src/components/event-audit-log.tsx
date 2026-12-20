"use client";

import { DeadLetterQueue } from "@/components/dead-letter-queue";
import { useCallback, useEffect, useState } from "react";

type AuditRecord = {
  id: string;
  event_id: string;
  outbox_id: string;
  action: "queued" | "claimed" | "retry_scheduled" | "delivered" | "dead_lettered" | "replay_requested";
  outbox_status: "pending" | "processing" | "delivered" | "dead_letter";
  attempt_count: number;
  error_code: string | null;
  replay_count: number;
  actor_user_id: string | null;
  occurred_at: string;
};

type AuditResponse = {
  records: AuditRecord[];
  pagination: {
    limit: number;
    offset: number;
    hasMore: boolean;
    nextOffset: number | null;
  };
};

const filters = [
  { label: "All events", value: "" },
  { label: "Queued", value: "queued" },
  { label: "Claimed", value: "claimed" },
  { label: "Retry scheduled", value: "retry_scheduled" },
  { label: "Delivered", value: "delivered" },
  { label: "Dead-lettered", value: "dead_lettered" },
  { label: "Replay requested", value: "replay_requested" },
];

function formatAction(action: AuditRecord["action"]) {
  return action.replaceAll("_", " ");
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function EventAuditLog() {
  const [records, setRecords] = useState<AuditRecord[]>([]);
  const [filter, setFilter] = useState("");
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (offset: number, append: boolean) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({ limit: "25", offset: String(offset) });
      if (filter) params.set("action", filter);
      const response = await fetch(`/api/events/audit?${params.toString()}`, {
        method: "GET",
        cache: "no-store",
      });
      const body = await response.json() as AuditResponse | { error?: string };

      if (!response.ok || !("records" in body)) {
        throw new Error("We couldn't load the event audit log. Please try again.");
      }

      setRecords((current) => append ? [...current, ...body.records] : body.records);
      setNextOffset(body.pagination.nextOffset);
    } catch {
      setError("We couldn't load the event audit log. Please try again.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [filter]);

  useEffect(() => {
    void load(0, false);
  }, [load]);

  return (
    <section className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-brand">Operations</p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-950">Event delivery history</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            A read-only record of queued events, delivery attempts, retries and outcomes for this workspace.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
          <span>Show</span>
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-brand"
          >
            {filters.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-panel">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Delivery audit</h3>
            <p className="mt-1 text-xs text-slate-400">Most recent activity first</p>
          </div>
          <button
            type="button"
            onClick={() => void load(0, false)}
            disabled={loading}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
          >
            Refresh
          </button>
        </div>

        {error ? (
          <div role="alert" className="m-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
        ) : null}

        {loading ? (
          <p className="px-5 py-12 text-center text-sm text-slate-400">Loading event history…</p>
        ) : records.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 text-slate-400">⌁</div>
            <p className="mt-3 text-sm font-semibold text-slate-700">No delivery events yet</p>
            <p className="mt-1 text-xs text-slate-400">Event lifecycle records will appear here when integrations begin sending events.</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Activity</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Attempts</th>
                    <th className="px-5 py-3">Error code</th>
                    <th className="px-5 py-3">Recorded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {records.map((record) => (
                    <tr key={record.id} className="text-xs text-slate-600">
                      <td className="px-5 py-4">
                        <p className="font-semibold capitalize text-slate-800">{formatAction(record.action)}</p>
                        <p className="mt-1 font-mono text-[10px] text-slate-400">{record.event_id.slice(0, 8)}…</p>
                      </td>
                      <td className="px-5 py-4"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold capitalize text-slate-600">{record.outbox_status.replaceAll("_", " ")}</span></td>
                      <td className="px-5 py-4 tabular-nums">{record.attempt_count}</td>
                      <td className="px-5 py-4 font-mono text-[10px]">{record.error_code ?? "—"}</td>
                      <td className="px-5 py-4 whitespace-nowrap">{formatDate(record.occurred_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {nextOffset !== null ? (
              <div className="border-t border-slate-100 px-5 py-4 text-center">
                <button
                  type="button"
                  onClick={() => void load(nextOffset, true)}
                  disabled={loadingMore}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  {loadingMore ? "Loading…" : "Load more"}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
      <p className="text-[11px] leading-5 text-slate-400">This log is read-only. Event payloads, customer message contents and provider credentials are intentionally excluded.</p>
      <DeadLetterQueue onReplayed={() => void load(0, false)} />
    </section>
  );
}

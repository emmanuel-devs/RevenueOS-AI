"use client";

import { useCallback, useEffect, useState } from "react";

type DeadLetterRecord = {
  outbox_id: string;
  event_id: string;
  attempt_count: number;
  last_error_code: string | null;
  replay_count: number;
  created_at: string;
  updated_at: string;
  event: {
    id: string;
    event_type: string;
    source_system: string;
    occurred_at: string;
  } | null;
};

type DeadLetterResponse = { records: DeadLetterRecord[] };

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function DeadLetterQueue({ onReplayed }: { onReplayed: () => void }) {
  const [records, setRecords] = useState<DeadLetterRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [replaying, setReplaying] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/events/dead-letters", {
        method: "GET",
        cache: "no-store",
      });
      const body = await response.json() as DeadLetterResponse | { error?: string };
      if (!response.ok || !("records" in body)) {
        throw new Error("Unable to load dead-letter events.");
      }
      setRecords(body.records);
    } catch {
      setError("We couldn't load dead-letter events. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const replay = async (outboxId: string) => {
    const confirmed = window.confirm(
      "Requeue this event for another delivery attempt? The replay will be recorded in the immutable audit log.",
    );
    if (!confirmed) return;

    setReplaying(outboxId);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/events/dead-letters", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ outboxId }),
      });
      const body = await response.json() as { accepted?: boolean; error?: string };
      if (!response.ok || body.accepted !== true) {
        throw new Error(body.error ?? "Replay was not accepted.");
      }
      setNotice("Event requeued. It will be picked up by the next trusted dispatcher run.");
      await load();
      onReplayed();
    } catch {
      setError("We couldn't replay this event. It may no longer be dead-lettered; refresh and try again.");
    } finally {
      setReplaying(null);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-panel">
      <div className="border-b border-slate-100 px-5 py-4">
        <h3 className="text-sm font-bold text-slate-900">Dead-letter queue</h3>
        <p className="mt-1 text-xs text-slate-400">Events that exhausted automatic delivery attempts. Replay is restricted to workspace owners and admins.</p>
      </div>
      {notice ? <p role="status" className="mx-5 mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{notice}</p> : null}
      {error ? <p role="alert" className="mx-5 mt-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p> : null}
      {loading ? (
        <p className="px-5 py-10 text-center text-sm text-slate-400">Loading dead-letter queue…</p>
      ) : records.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-slate-400">No dead-letter events in this workspace.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left">
            <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
              <tr>
                <th className="px-5 py-3">Event</th>
                <th className="px-5 py-3">Attempts</th>
                <th className="px-5 py-3">Last error</th>
                <th className="px-5 py-3">Replays</th>
                <th className="px-5 py-3">Updated</th>
                <th className="px-5 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((record) => (
                <tr key={record.outbox_id} className="text-xs text-slate-600">
                  <td className="px-5 py-4">
                    <p className="font-semibold text-slate-800">{record.event?.event_type ?? "Unknown event"}</p>
                    <p className="mt-1 font-mono text-[10px] text-slate-400">{record.event_id.slice(0, 8)}…</p>
                    <p className="mt-1 text-[10px] text-slate-400">{record.event?.source_system ?? "Unknown source"}</p>
                  </td>
                  <td className="px-5 py-4 tabular-nums">{record.attempt_count}</td>
                  <td className="px-5 py-4 font-mono text-[10px]">{record.last_error_code ?? "—"}</td>
                  <td className="px-5 py-4 tabular-nums">{record.replay_count}</td>
                  <td className="px-5 py-4 whitespace-nowrap">{formatDate(record.updated_at)}</td>
                  <td className="px-5 py-4">
                    <button
                      type="button"
                      onClick={() => void replay(record.outbox_id)}
                      disabled={replaying !== null}
                      className="rounded-lg bg-brand px-3 py-2 text-[11px] font-semibold text-white transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {replaying === record.outbox_id ? "Requeuing…" : "Replay"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="border-t border-slate-100 px-5 py-3">
        <button type="button" onClick={() => void load()} disabled={loading || replaying !== null} className="text-xs font-semibold text-slate-500 hover:text-slate-800 disabled:opacity-50">Refresh queue</button>
      </div>
      <p className="px-5 pb-4 text-[11px] leading-5 text-slate-400">Replay requeues the original event and resets its delivery-attempt counter. It does not bypass idempotency or guarantee delivery. The next trusted dispatcher run must claim it.</p>
    </section>
  );
}

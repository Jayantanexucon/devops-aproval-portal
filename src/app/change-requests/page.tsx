"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";

type ChangeRequest = {
  _id: string;
  projectName: string;
  sourceBranch: string;
  targetBranch: string;
  stage: string;
  status: "DRAFT" | "QUEUED" | "PENDING" | "APPROVED" | "REJECTED" | "MERGED" | "FAILED";
  description: string;
  createdAt: string;
  jenkinsBuildNumber?: number;
};

type DraftFields = { sourceBranch: string; description: string };

export default function ChangeRequestsPage() {
  const { data: session, status } = useSession();
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [history, setHistory] = useState<ChangeRequest[]>([]);
  const [fields, setFields] = useState<Record<string, DraftFields>>({});
  const [loading, setLoading] = useState(true);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadRequests(showLoading = false) {
    if (showLoading) setLoading(true);
    try {
      const response = await fetch("/api/change-requests");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load change requests");

      const activeRequests = Array.isArray(data) ? data : data.active || [];
      setRequests(activeRequests);
      setHistory(Array.isArray(data) ? [] : data.history || []);
      setFields((previous) => {
        const next = { ...previous };
        for (const request of activeRequests as ChangeRequest[]) {
          next[request._id] = next[request._id] || {
            sourceBranch: request.sourceBranch || "",
            description: request.description || "",
          };
        }
        return next;
      });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load change requests");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (status !== "authenticated") return;

    async function loadAuthenticatedRequests() {
      await loadRequests(true);
    }

    void loadAuthenticatedRequests();
    const refreshTimer = window.setInterval(() => void loadRequests(), 4000);
    return () => window.clearInterval(refreshTimer);
  }, [status]);

  async function submitRequest(requestId: string) {
    const draft = fields[requestId];
    if (!draft) return;

    setSubmittingId(requestId);
    setError(null);
    try {
      const response = await fetch(`/api/change-requests/${requestId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to submit change request");
      await loadRequests();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to submit change request");
    } finally {
      setSubmittingId(null);
    }
  }

  if (status === "loading") {
    return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">Loading...</main>;
  }

  if (!session) {
    return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">Please sign in.</main>;
  }

  return (
    <main className="min-h-screen bg-[linear-gradient(135deg,_#07111f_0%,_#0f172a_40%,_#111827_100%)] px-4 py-6 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-[28px] border border-slate-800/80 bg-slate-900/70 px-5 py-5 shadow-[0_20px_50px_rgba(2,6,23,0.32)] backdrop-blur">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-cyan-300">Nexucon</p>
            <h1 className="mt-1 text-2xl font-semibold text-white">Change requests</h1>
            <p className="mt-2 text-sm text-slate-400">Describe the release before the approval chain begins.</p>
          </div>
          <nav className="flex gap-2 text-sm">
            <Link href="/" className="rounded-full border border-slate-700 bg-slate-800/80 px-4 py-2 text-slate-300 hover:border-slate-500">Home</Link>
            <Link href="/approvals" className="rounded-full border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-cyan-200 hover:border-cyan-300">Approvals</Link>
          </nav>
        </header>

        {error && <div className="mb-4 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}

        {loading ? (
          <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-8 text-center text-slate-400">Checking for branch changes...</div>
        ) : requests.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-700 bg-slate-950/60 p-8 text-center text-slate-400">
            No new branch changes are waiting for a change request.
          </div>
        ) : (
          <div className="space-y-4">
            {requests.map((request) => {
              const draft = fields[request._id] || { sourceBranch: request.sourceBranch, description: request.description };
              const isSubmitted = ["QUEUED", "PENDING"].includes(request.status);
              return (
                <article key={request._id} className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5 shadow-[0_20px_50px_rgba(2,6,23,0.2)]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-cyan-300">{request.projectName}</p>
                      <h2 className="mt-2 text-xl font-semibold text-white">{request.stage.replaceAll("_", " ")}</h2>
                      <p className="mt-1 text-sm text-slate-400">This change will move toward {request.targetBranch}.</p>
                    </div>
                    <span className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] ${isSubmitted ? "border-amber-500/30 bg-amber-500/10 text-amber-300" : "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"}`}>
                      {request.status}
                    </span>
                  </div>

                  <div className="mt-5 grid gap-4 sm:grid-cols-[0.7fr_1.3fr]">
                    <label className="block text-sm text-slate-300">
                      <span className="mb-2 block">Source branch</span>
                      <input
                        disabled={isSubmitted}
                        value={draft.sourceBranch}
                        onChange={(event) => setFields((previous) => ({ ...previous, [request._id]: { ...draft, sourceBranch: event.target.value } }))}
                        className="w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400 disabled:opacity-60"
                      />
                    </label>
                    <label className="block text-sm text-slate-300">
                      <span className="mb-2 block">What changed and why?</span>
                      <textarea
                        disabled={isSubmitted}
                        rows={4}
                        value={draft.description}
                        onChange={(event) => setFields((previous) => ({ ...previous, [request._id]: { ...draft, description: event.target.value } }))}
                        placeholder="Summarize the change, risk, testing, and rollout notes."
                        className="w-full resize-y rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400 disabled:opacity-60"
                      />
                    </label>
                  </div>

                  <button
                    disabled={isSubmitted || submittingId === request._id}
                    onClick={() => submitRequest(request._id)}
                    className="mt-5 w-full rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {request.status === "PENDING" ? "Approval is waiting for the assigned reviewer" : isSubmitted ? "Starting Jenkins approval" : submittingId === request._id ? "Starting approval build..." : "Post change request and start approval"}
                  </button>
                </article>
              );
            })}
          </div>
        )}

        {history.length > 0 && (
          <section className="mt-8">
            <div className="mb-4">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-cyan-300">Release record</p>
              <h2 className="mt-1 text-xl font-semibold text-white">Your change-request history</h2>
            </div>
            <div className="space-y-3">
              {history.map((request) => (
                <article key={request._id} className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-white">{request.projectName}</p>
                      <p className="mt-1 text-sm text-slate-400">
                        {request.sourceBranch} → {request.targetBranch} · {request.stage.replaceAll("_", " ")}
                        {request.jenkinsBuildNumber ? ` · Build #${request.jenkinsBuildNumber}` : ""}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-300">{request.description || "No description provided."}</p>
                    </div>
                    <span className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-slate-300">
                      {request.status}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
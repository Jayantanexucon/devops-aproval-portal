"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import AppHeader from "@/components/AppHeader";
import StagePipeline from "@/components/StagePipeline";

type ReviewEntry = {
  _id: string;
  stage: string;
  action: string;
  actedBy: string;
  comments: string;
  actedAt: string;
};

type ApprovalRow = {
  _id: string;
  projectName: string;
  stage: string;
  requiredRole: string;
  sourceBranch: string;
  targetBranch: string;
  jenkinsJobName: string;
  jenkinsBuildNumber?: number;
  status: string;
  createdAt: string;
  description: string;
  functionalStep?: number;
  functionalTotal?: number;
  portalOnly?: boolean;
  reviewHistory: ReviewEntry[];
};

type HistoryRow = {
  _id: string;
  projectName: string;
  stage: string;
  action: string;
  actedAt: string;
  comments: string;
  sourceBranch: string;
  targetBranch: string;
  jenkinsBuildNumber?: number;
};

const PAGE_SHELL =
  "min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.10),_transparent_32%),radial-gradient(circle_at_top_right,_rgba(99,102,241,0.10),_transparent_30%),linear-gradient(180deg,_#f8fafc_0%,_#f1f5f9_100%)] px-4 py-6 text-slate-900 sm:px-6 lg:px-8 dark:bg-[radial-gradient(circle_at_top_left,_rgba(34,211,238,0.08),_transparent_30%),radial-gradient(circle_at_top_right,_rgba(99,102,241,0.08),_transparent_28%),linear-gradient(180deg,_#060b14_0%,_#0b1220_100%)] dark:text-slate-100";

export default function ApprovalsPage() {
  const { data: session, status } = useSession();
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [comments, setComments] = useState<Record<string, string>>({});

  async function fetchApprovalsData() {
    const [pendingRes, historyRes] = await Promise.all([
      fetch("/api/approval-requests"),
      fetch("/api/approval-requests/history"),
    ]);
    const pendingData = await pendingRes.json();
    const historyData = await historyRes.json();

    if (Array.isArray(pendingData)) setApprovals(pendingData);
    if (Array.isArray(historyData)) setHistory(historyData);
  }

  async function load(showSpinner = false) {
    if (showSpinner) setLoading(true);
    else setRefreshing(true);

    try {
      await fetchApprovalsData();
    } catch {
      setError("Unable to sync approvals.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (status !== "authenticated") return;

    async function syncInitial() {
      try {
        await fetchApprovalsData();
      } catch {
        setError("Unable to sync approvals.");
      } finally {
        setLoading(false);
      }
    }

    void syncInitial();
  }, [status]);

  async function decide(approval: ApprovalRow, action: "APPROVE" | "REJECT") {
    setActingId(approval._id);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch(`/api/approval-requests/${approval._id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, comments: comments[approval._id] || "" }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Unable to record your decision.");
        return;
      }

      setComments((previous) => {
        const next = { ...previous };
        delete next[approval._id];
        return next;
      });
      setSuccess(
        action === "APPROVE"
          ? `Approved ${approval.projectName} (${approval.sourceBranch} → ${approval.targetBranch}).`
          : `Rejected ${approval.projectName} (${approval.sourceBranch} → ${approval.targetBranch}).`
      );
      await load(false);
    } finally {
      setActingId(null);
    }
  }

  if (status === "loading") {
    return (
      <main className={PAGE_SHELL}>
        <div className="mx-auto max-w-6xl">
          <AppHeader />
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-500 shadow-xs dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
            Loading your approvals…
          </div>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className={PAGE_SHELL}>
        <div className="mx-auto max-w-6xl">
          <AppHeader />
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
            <h1 className="text-xl font-semibold text-slate-950 dark:text-white">
              Sign in required
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Sign in from the overview page to review and approve releases.
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white dark:bg-white dark:text-slate-950"
            >
              Go to sign in
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className={PAGE_SHELL}>
      <div className="mx-auto max-w-6xl">
        <AppHeader />

        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-sky-700 dark:text-cyan-400">
              Review Queue
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
              Approval Inbox
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Review change summaries, prior gate feedback, and authorize Jenkins promotions.
            </p>
          </div>

          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void load(false)}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500"
          >
            {refreshing ? "Refreshing…" : "Refresh queue"}
          </button>
        </div>

        <section className="mb-6 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/70">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Awaiting Your Decision
            </p>
            <p className="mt-1 text-2xl font-semibold text-sky-700 dark:text-cyan-300">
              {loading ? "—" : approvals.length}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/70">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Recently Resolved by You
            </p>
            <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
              {loading ? "—" : history.length}
            </p>
          </div>
        </section>

        {error && (
          <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
            {error}
          </div>
        )}
        {success && (
          <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
            {success}
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-500 shadow-xs dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
            Syncing pending approvals…
          </div>
        ) : approvals.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-12 text-center dark:border-slate-800 dark:bg-slate-900/40">
            <p className="text-base font-semibold text-slate-900 dark:text-slate-200">
              You’re all caught up
            </p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              No releases are currently waiting for your approval.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {approvals.map((approval) => {
              const isFunctional = approval.stage === "FUNCTIONAL_APPROVAL";
              const isActing = actingId === approval._id;

              return (
                <article
                  key={approval._id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800/90 dark:bg-slate-900/75 dark:shadow-[0_18px_45px_rgba(2,6,23,0.35)]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
                          {approval.projectName}
                        </h2>
                        <span className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-mono text-xs text-sky-800 dark:border-slate-700 dark:bg-slate-950 dark:text-cyan-300">
                          {approval.sourceBranch} → {approval.targetBranch}
                        </span>
                        {approval.jenkinsBuildNumber ? (
                          <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                            Build #{approval.jenkinsBuildNumber}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Requested {new Date(approval.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isFunctional && approval.functionalStep && approval.functionalTotal ? (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
                          Functional Step {approval.functionalStep} of {approval.functionalTotal}
                        </span>
                      ) : null}
                      <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-sky-800 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-300">
                        {approval.requiredRole.replaceAll("_", " ")}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4">
                    <StagePipeline
                      currentStage={approval.stage}
                      functionalStep={approval.functionalStep}
                      functionalTotal={approval.functionalTotal}
                    />
                  </div>

                  <div className="mt-5 grid gap-4 lg:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 dark:border-slate-800 dark:bg-slate-950/75">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Change Description
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-800 dark:text-slate-200">
                        {approval.description || "No change description was provided."}
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 dark:border-slate-800 dark:bg-slate-950/75">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Prior Gate History ({approval.reviewHistory?.length || 0})
                      </p>
                      {approval.reviewHistory?.length ? (
                        <div className="mt-2.5 max-h-48 space-y-2.5 overflow-y-auto pr-1">
                          {approval.reviewHistory.map((review) => (
                            <div
                              key={review._id}
                              className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/70"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span
                                  className={`font-semibold uppercase tracking-wider ${
                                    review.action === "APPROVED"
                                      ? "text-emerald-700 dark:text-emerald-300"
                                      : "text-rose-700 dark:text-rose-300"
                                  }`}
                                >
                                  {review.stage.replaceAll("_", " ")} · {review.action}
                                </span>
                                <span className="font-mono text-slate-500">
                                  {review.actedBy}
                                </span>
                              </div>
                              <p className="mt-1.5 whitespace-pre-wrap text-xs leading-5 text-slate-700 dark:text-slate-300">
                                {review.comments || "No feedback notes added."}
                              </p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2 text-sm text-slate-500">
                          First gate in this release chain.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Your Review Notes
                      <textarea
                        rows={2}
                        value={comments[approval._id] || ""}
                        onChange={(event) =>
                          setComments((previous) => ({
                            ...previous,
                            [approval._id]: event.target.value,
                          }))
                        }
                        placeholder="Add verification notes, test results, or rejection reason…"
                        className="mt-2 w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-normal text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-cyan-400"
                      />
                    </label>

                    <div className="mt-3 flex flex-col gap-3 sm:flex-row">
                      <button
                        type="button"
                        disabled={isActing}
                        onClick={() => void decide(approval, "APPROVE")}
                        className="flex-1 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:brightness-110 disabled:opacity-50 dark:from-emerald-500 dark:to-cyan-500 dark:text-slate-950"
                      >
                        {isActing
                          ? "Processing…"
                          : isFunctional
                            ? "Approve & Advance Step"
                            : "Approve & Trigger Merge"}
                      </button>
                      <button
                        type="button"
                        disabled={isActing}
                        onClick={() => void decide(approval, "REJECT")}
                        className="rounded-xl border border-rose-200 bg-rose-50 px-6 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {history.length > 0 && (
          <section className="mt-10">
            <div className="mb-4">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
                Audit Log
              </p>
              <h2 className="mt-1 text-lg font-semibold text-slate-950 dark:text-white">
                Recently Resolved by You
              </h2>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800/90 dark:bg-slate-900/70">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-4 py-3">Project &amp; Branch</th>
                    <th className="px-4 py-3">Gate</th>
                    <th className="px-4 py-3">Comments</th>
                    <th className="px-4 py-3">Outcome</th>
                    <th className="px-4 py-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                  {history.map((entry) => (
                    <tr
                      key={entry._id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-900/60"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {entry.projectName}
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                          {entry.sourceBranch} → {entry.targetBranch}
                          {entry.jenkinsBuildNumber ? ` · #${entry.jenkinsBuildNumber}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                        {entry.stage.replaceAll("_", " ")}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {entry.comments || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider ${
                            entry.action === "APPROVED"
                              ? "border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                              : "border border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
                          }`}
                        >
                          {entry.action}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                        {new Date(entry.actedAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

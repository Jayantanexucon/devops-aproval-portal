"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import AppHeader from "@/components/AppHeader";
import StagePipeline from "@/components/StagePipeline";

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
  functionalStep?: number;
  functionalTotal?: number;
};

type DraftFields = { sourceBranch: string; description: string };

const STATUS_STYLE: Record<ChangeRequest["status"], string> = {
  DRAFT:
    "border-sky-200 bg-sky-50 text-sky-800 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-300",
  QUEUED:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
  PENDING:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200",
  APPROVED:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
  MERGED:
    "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300",
  REJECTED:
    "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300",
  FAILED:
    "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300",
};

const PAGE_SHELL =
  "min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.10),_transparent_32%),radial-gradient(circle_at_top_right,_rgba(99,102,241,0.10),_transparent_30%),linear-gradient(180deg,_#f8fafc_0%,_#f1f5f9_100%)] px-4 py-6 text-slate-900 sm:px-6 lg:px-8 dark:bg-[radial-gradient(circle_at_top_left,_rgba(34,211,238,0.08),_transparent_30%),radial-gradient(circle_at_top_right,_rgba(99,102,241,0.08),_transparent_28%),linear-gradient(180deg,_#060b14_0%,_#0b1220_100%)] dark:text-slate-100";

export default function ChangeRequestsPage() {
  const { data: session, status } = useSession();
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [history, setHistory] = useState<ChangeRequest[]>([]);
  const [fields, setFields] = useState<Record<string, DraftFields>>({});
  const [loading, setLoading] = useState(true);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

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
      setError(
        loadError instanceof Error ? loadError.message : "Unable to load change requests"
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (status !== "authenticated") return;

    async function syncRequests() {
      await loadRequests(false);
    }

    void syncRequests();
    const refreshTimer = window.setInterval(() => void syncRequests(), 4000);
    return () => window.clearInterval(refreshTimer);
  }, [status]);

  async function submitRequest(request: ChangeRequest) {
    const draft = fields[request._id];
    if (!draft) return;

    if (!draft.description.trim() || !draft.sourceBranch.trim()) {
      setError(
        "Please enter both a source branch and a change description before starting approval."
      );
      return;
    }

    setSubmittingId(request._id);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`/api/change-requests/${request._id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to submit change request");
      setSuccess(
        `Submitted change request for ${request.projectName} (${draft.sourceBranch}). Jenkins approval build queued.`
      );
      await loadRequests();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Unable to submit change request"
      );
    } finally {
      setSubmittingId(null);
    }
  }

  async function dismissDraft(request: ChangeRequest) {
    setError(null);
    setSuccess(null);
    const response = await fetch(`/api/change-requests/${request._id}`, {
      method: "DELETE",
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "Unable to dismiss draft");
      return;
    }
    setSuccess(`Dismissed draft for ${request.projectName} (${request.sourceBranch}).`);
    await loadRequests();
  }

  if (status === "loading") {
    return (
      <main className={PAGE_SHELL}>
        <div className="mx-auto max-w-6xl">
          <AppHeader />
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-500 shadow-xs dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
            Loading change requests…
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
              Sign in from the overview page to submit and track change requests.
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

  const draftCount = requests.filter((request) => request.status === "DRAFT").length;
  const inProgressCount = requests.filter((request) =>
    ["QUEUED", "PENDING"].includes(request.status)
  ).length;

  return (
    <main className={PAGE_SHELL}>
      <div className="mx-auto max-w-6xl">
        <AppHeader />

        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-sky-700 dark:text-cyan-400">
              Developer Release Intake
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
              Change Requests
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Document pushed branch changes before initiating the Jenkins approval chain.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500 dark:bg-emerald-400" />
              Live sync (4s)
            </span>
            <button
              type="button"
              onClick={() => void loadRequests(false)}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-slate-500"
            >
              Refresh
            </button>
          </div>
        </div>

        <section className="mb-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/70">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Drafts Ready to Submit
            </p>
            <p className="mt-1 text-2xl font-semibold text-sky-700 dark:text-cyan-300">
              {loading ? "—" : draftCount}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/70">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              In Approval Pipeline
            </p>
            <p className="mt-1 text-2xl font-semibold text-amber-700 dark:text-amber-300">
              {loading ? "—" : inProgressCount}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/70">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Completed Records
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
            Checking for branch changes…
          </div>
        ) : requests.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-12 text-center dark:border-slate-800 dark:bg-slate-900/40">
            <p className="text-base font-semibold text-slate-900 dark:text-slate-200">
              No active branch drafts
            </p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Push a feature branch to GitHub to automatically create a draft change request from Jenkins.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {requests.map((request) => {
              const draft = fields[request._id] || {
                sourceBranch: request.sourceBranch,
                description: request.description,
              };
              const isSubmitted = ["QUEUED", "PENDING"].includes(request.status);
              const canSubmit =
                !isSubmitted &&
                submittingId !== request._id &&
                draft.sourceBranch.trim().length > 0 &&
                draft.description.trim().length > 0;

              return (
                <article
                  key={request._id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 dark:border-slate-800/90 dark:bg-slate-900/75 dark:shadow-[0_18px_45px_rgba(2,6,23,0.35)]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
                          {request.projectName}
                        </h2>
                        <span className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-mono text-xs text-sky-800 dark:border-slate-700 dark:bg-slate-950 dark:text-cyan-300">
                          {request.sourceBranch} → {request.targetBranch}
                        </span>
                        {request.jenkinsBuildNumber ? (
                          <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                            Build #{request.jenkinsBuildNumber}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Detected {new Date(request.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <span
                      className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wider ${
                        STATUS_STYLE[request.status]
                      }`}
                    >
                      {request.status}
                    </span>
                  </div>

                  <div className="mt-4">
                    <StagePipeline
                      currentStage={request.stage}
                      functionalStep={request.functionalStep}
                      functionalTotal={request.functionalTotal}
                    />
                  </div>

                  <div className="mt-5 grid gap-4 sm:grid-cols-[0.75fr_1.25fr]">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Source Branch
                      <input
                        disabled={isSubmitted}
                        value={draft.sourceBranch}
                        onChange={(event) =>
                          setFields((previous) => ({
                            ...previous,
                            [request._id]: {
                              ...draft,
                              sourceBranch: event.target.value,
                            },
                          }))
                        }
                        className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm font-normal text-slate-900 outline-none focus:border-sky-500 disabled:bg-slate-100 disabled:opacity-70 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400 dark:disabled:bg-slate-950/60"
                      />
                    </label>

                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Release Summary (Visible to all approvers)
                      <textarea
                        disabled={isSubmitted}
                        rows={4}
                        value={draft.description}
                        onChange={(event) =>
                          setFields((previous) => ({
                            ...previous,
                            [request._id]: {
                              ...draft,
                              description: event.target.value,
                            },
                          }))
                        }
                        placeholder="Summarize what changed, business reason, risk level, testing performed, and rollout notes…"
                        className="mt-2 w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-normal text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500 disabled:bg-slate-100 disabled:opacity-70 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-cyan-400 dark:disabled:bg-slate-950/60"
                      />
                    </label>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {request.status === "PENDING"
                        ? "This release is waiting for the assigned reviewer in the Approvals Inbox."
                        : isSubmitted
                          ? "Jenkins build triggered — waiting for pipeline webhook update."
                          : "Submitting triggers Jenkins with APPROVAL_REQUEST_ID and notifies the first gate approver."}
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {request.status === "DRAFT" && (
                        <button
                          type="button"
                          onClick={() => void dismissDraft(request)}
                          className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Dismiss Draft
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!canSubmit}
                        onClick={() => void submitRequest(request)}
                        className="rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 dark:from-cyan-500 dark:to-indigo-600"
                      >
                        {request.status === "PENDING"
                          ? "Waiting for Reviewer"
                          : isSubmitted
                            ? "Starting Jenkins Approval…"
                            : submittingId === request._id
                              ? "Submitting…"
                              : "Submit & Start Approval Chain"}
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
                Release Record
              </p>
              <h2 className="mt-1 text-lg font-semibold text-slate-950 dark:text-white">
                Your Change-Request History
              </h2>
            </div>

            <div className="space-y-3">
              {history.map((request) => (
                <article
                  key={request._id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/60"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-slate-950 dark:text-white">
                          {request.projectName}
                        </p>
                        <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
                          {request.sourceBranch} → {request.targetBranch}
                        </span>
                        <span className="text-xs text-slate-500">
                          · {request.stage.replaceAll("_", " ")}
                          {request.jenkinsBuildNumber
                            ? ` · Build #${request.jenkinsBuildNumber}`
                            : ""}
                        </span>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">
                        {request.description || "No description provided."}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-wider ${
                        STATUS_STYLE[request.status]
                      }`}
                    >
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

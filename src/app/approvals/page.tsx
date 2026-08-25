"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";

type ApprovalRow = {
    _id: string;
    projectName: string;
    stage: string;
    requiredRole: string;
    sourceBranch: string;
    targetBranch: string;
    jenkinsJobName: string;
    jenkinsBuildNumber: number;
    status: string;
    createdAt: string;
    description: string;
    reviewHistory: ReviewEntry[];
};

type ReviewEntry = {
    _id: string;
    stage: string;
    action: string;
    actedBy: string;
    comments: string;
    actedAt: string;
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
    jenkinsBuildNumber: number;
};



export default function ApprovalsPage() {
    const { data: session, status } = useSession();
    const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [actingId, setActingId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [history, setHistory] = useState<HistoryRow[]>([]);
    const [comments, setComments] = useState<Record<string, string>>({});

    async function load() {
        setLoading(true);
        try {
            const [pendingRes, historyRes] = await Promise.all([
                fetch("/api/approval-requests"),
                fetch("/api/approval-requests/history"),
            ]);
            const pendingData = await pendingRes.json();
            const historyData = await historyRes.json();

            if (Array.isArray(pendingData)) setApprovals(pendingData);
            if (Array.isArray(historyData)) setHistory(historyData);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        if (status !== "authenticated") return;

        async function loadAuthenticatedApprovals() {
            await load();
        }

        void loadAuthenticatedApprovals();
    }, [status]);

    async function decide(id: string, action: "APPROVE" | "REJECT") {
        setActingId(id);
        setError(null);
        try {
            const res = await fetch(`/api/approval-requests/${id}/decision`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action, comments: comments[id] || "" }),
            });
            const data = await res.json();

            if (!res.ok) {
                setError(data.error || "Something went wrong");
                return;
            }

            await load(); // refresh both lists instead of manually filtering
        } finally {
            setActingId(null);
        }
    }

    if (status === "loading") {
        return (
            <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">
                <div className="rounded-3xl border border-slate-800 bg-slate-900/70 px-8 py-6 text-center shadow-2xl">
                    <p className="text-sm uppercase tracking-[0.24em] text-cyan-300">Nexucon</p>
                    <p className="mt-2 text-lg font-semibold">Loading your approvals…</p>
                </div>
            </main>
        );
    }

    if (!session) {
        return (
            <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">
                Please sign in.
            </main>
        );
    }

    return (
        <main className="min-h-screen bg-[linear-gradient(135deg,_#07111f_0%,_#0f172a_40%,_#111827_100%)] px-4 py-6 text-slate-100 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-5xl">
                <header className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-[28px] border border-slate-800/80 bg-slate-900/70 px-5 py-5 shadow-[0_20px_50px_rgba(2,6,23,0.32)] backdrop-blur">
                    <div>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-cyan-300">Nexucon</p>
                        <h1 className="mt-1 text-2xl font-semibold text-white">Your pending approvals</h1>
                    </div>
                    <Link
                        href="/"
                        className="rounded-full border border-slate-700 bg-slate-800/80 px-4 py-2 text-sm text-slate-300 transition hover:border-slate-500"
                    >
                        ← Home
                    </Link>
                </header>

                {error && (
                    <div className="mb-4 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                        {error}
                    </div>
                )}

                {loading ? (
                    <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-8 text-center text-slate-400">
                        Syncing…
                    </div>
                ) : approvals.length === 0 ? (
                    <div className="rounded-3xl border border-dashed border-slate-700 bg-slate-950/60 p-8 text-center text-slate-400">
                        Nothing waiting on you right now.
                    </div>
                ) : (
                    <div className="space-y-4">
                        {approvals.map((a) => (
                            <article
                                key={a._id}
                                className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5"
                            >
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <h3 className="text-lg font-semibold text-white">{a.projectName}</h3>
                                        <p className="mt-1 text-sm text-slate-400">
                                            {a.sourceBranch} → {a.targetBranch} · Build #{a.jenkinsBuildNumber}
                                        </p>
                                    </div>
                                    <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-cyan-300">
                                        {a.requiredRole.replace("_", " ")}
                                    </span>
                                </div>

                                <div className="mt-4 flex gap-3">
                                    <div className="mb-4 w-full rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
                                        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Change description</p>
                                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-300">
                                            {a.description || "No description was provided."}
                                        </p>
                                        <div className="mt-4 border-t border-slate-800 pt-4">
                                            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Review history</p>
                                            {a.reviewHistory?.length ? (
                                                <div className="mt-3 space-y-3">
                                                    {a.reviewHistory.map((review) => (
                                                        <div key={review._id} className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                                                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                                <span className="font-semibold uppercase tracking-[0.16em] text-cyan-300">
                                                                    {review.stage.replaceAll("_", " ")} · {review.action}
                                                                </span>
                                                                <span className="text-slate-500">
                                                                    {review.actedBy} · {new Date(review.actedAt).toLocaleString()}
                                                                </span>
                                                            </div>
                                                            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-300">
                                                                {review.comments || "No feedback was added."}
                                                            </p>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p className="mt-2 text-sm text-slate-500">No previous reviews yet.</p>
                                            )}
                                        </div>
                                        <textarea
                                            rows={3}
                                            value={comments[a._id] || ""}
                                            onChange={(event) => setComments((previous) => ({ ...previous, [a._id]: event.target.value }))}
                                            placeholder="Add your review notes or release feedback"
                                            className="mt-3 w-full resize-y rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                                        />
                                    </div>
                                </div>
                                <div className="flex gap-3">
                                    <button
                                        disabled={actingId === a._id}
                                        onClick={() => decide(a._id, "APPROVE")}
                                        className="flex-1 rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:-translate-y-0.5 disabled:opacity-50"
                                    >
                                        {actingId === a._id ? "Working…" : "Approve"}
                                    </button>
                                    <button
                                        disabled={actingId === a._id}
                                        onClick={() => decide(a._id, "REJECT")}
                                        className="flex-1 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-300 transition hover:-translate-y-0.5 disabled:opacity-50"
                                    >
                                        Reject
                                    </button>
                                </div>
                            </article>
                        ))}
                    </div>
                )}
            </div>
            {history.length > 0 && (
                <div className="mt-8">
                    <h2 className="mb-4 text-lg font-semibold text-slate-300">Recently resolved</h2>
                    <div className="space-y-3">
                        {history.map((h) => (
                            <article
                                key={h._id}
                                className="rounded-2xl border border-slate-800 bg-slate-950/50 p-4"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <h3 className="text-sm font-semibold text-slate-200">{h.projectName}</h3>
                                        <p className="mt-1 text-xs text-slate-500">
                                            {h.sourceBranch} → {h.targetBranch} · Build #{h.jenkinsBuildNumber} ·{" "}
                                            {new Date(h.actedAt).toLocaleString()}
                                        </p>
                                                        {h.comments && (
                                                            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-400">{h.comments}</p>
                                                        )}
                                    </div>
                                    <span
                                        className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] ${h.action === "APPROVED"
                                                ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                                : "border border-red-500/30 bg-red-500/10 text-red-300"
                                            }`}
                                    >
                                        {h.action}
                                    </span>
                                </div>
                            </article>
                        ))}
                    </div>
                </div>
            )}
        </main>
    );
}
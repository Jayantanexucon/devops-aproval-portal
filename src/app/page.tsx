"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession, signIn, signOut } from "next-auth/react";
import AppHeader from "@/components/AppHeader";

type DashboardStats = {
  totalProjects: number;
  pendingApprovals: number;
  activeChangeRequests: number;
  resolvedByUser: number;
};

const WORKFLOW_PREVIEW = [
  {
    step: "01",
    title: "Branch Change Intake",
    detail: "Jenkins detects pushed branches and creates a draft request without auto-merging.",
  },
  {
    step: "02",
    title: "Technical Promotion Gates",
    detail: "Team Lead, Manager, and Release Manager authorize Feature → Dev → Preprod → UAT.",
  },
  {
    step: "03",
    title: "Sequential Functional QA & Prod",
    detail: "Ordered functional testers sign off after UAT before Deployment Manager ships to main.",
  },
];

function AuthErrorNotice() {
  const searchParams = useSearchParams();
  const error = searchParams.get("error");
  if (!error) return null;

  const message =
    error === "AccessDenied"
      ? "Access denied. Your account email has not been added by an administrator yet. Ask an admin to invite your email first (and make sure it is verified on your GitHub account)."
      : error === "OAuthSignin" || error === "OAuthCallback"
        ? "Sign-in could not be completed. Check that your OAuth credentials and callback URLs are configured, then try again."
        : `Sign-in failed (${error}). Please try again or contact an administrator.`;

  return (
    <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
      {message}
    </div>
  );
}

export default function Home() {
  const { data: session, status } = useSession();
  const isSignedIn = !!session;
  const isAdmin = Boolean(session?.user?.isAdmin);
  const canCreateProject = Boolean(session?.user?.canCreateProject || isAdmin);

  const [stats, setStats] = useState<DashboardStats | null>(null);

  useEffect(() => {
    if (status !== "authenticated") return;

    async function loadStats() {
      try {
        const res = await fetch("/api/dashboard");
        if (!res.ok) return;
        const data = (await res.json()) as DashboardStats;
        setStats(data);
      } catch {
        // Ignore transient dashboard metric errors
      }
    }

    void loadStats();
  }, [status]);

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.12),_transparent_34%),radial-gradient(circle_at_bottom_right,_rgba(99,102,241,0.12),_transparent_36%),linear-gradient(180deg,_#f8fafc_0%,_#f1f5f9_100%)] px-4 py-6 text-slate-900 sm:px-6 lg:px-8 dark:bg-[radial-gradient(circle_at_top_left,_rgba(34,211,238,0.12),_transparent_30%),radial-gradient(circle_at_bottom_right,_rgba(99,102,241,0.14),_transparent_32%),linear-gradient(180deg,_#060b14_0%,_#0b1220_100%)] dark:text-slate-100">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-7xl flex-col">
        <AppHeader />

        <Suspense fallback={null}>
          <AuthErrorNotice />
        </Suspense>

        <section className="grid flex-1 items-start gap-6 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-3xl border border-slate-200/90 bg-white/95 p-7 shadow-[0_20px_50px_rgba(15,23,42,0.06)] backdrop-blur-xl sm:p-10 dark:border-slate-800/90 dark:bg-slate-900/75 dark:shadow-[0_24px_60px_rgba(2,6,23,0.45)]">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-sky-700 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-300">
              <span className="h-1.5 w-1.5 rounded-full bg-sky-600 dark:bg-cyan-400" />
              Jenkins Release Governance
            </div>
            <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-slate-950 sm:text-5xl dark:text-white">
              Controlled release approvals from feature branch to production.
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-7 text-slate-600 sm:text-lg dark:text-slate-400">
              Coordinate developers, technical leads, and sequential functional QA approvers in one auditable portal synchronized with Jenkins multibranch pipelines.
            </p>

            {isSignedIn ? (
              <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/75">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Pending Approvals
                  </p>
                  <p className="mt-1 text-2xl font-semibold text-sky-700 dark:text-cyan-300">
                    {stats ? stats.pendingApprovals : "—"}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/75">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Your Active Requests
                  </p>
                  <p className="mt-1 text-2xl font-semibold text-amber-700 dark:text-amber-300">
                    {stats ? stats.activeChangeRequests : "—"}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/75">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Tracked Projects
                  </p>
                  <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-white">
                    {stats ? stats.totalProjects : "—"}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/75">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Reviewed by You
                  </p>
                  <p className="mt-1 text-2xl font-semibold text-emerald-700 dark:text-emerald-300">
                    {stats ? stats.resolvedByUser : "—"}
                  </p>
                </div>
              </div>
            ) : null}

            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              {WORKFLOW_PREVIEW.map((item) => (
                <div
                  key={item.step}
                  className="rounded-2xl border border-slate-200 bg-slate-50/90 p-4 dark:border-slate-800/90 dark:bg-slate-950/60"
                >
                  <p className="font-mono text-xs font-semibold text-sky-700 dark:text-cyan-400">
                    STEP {item.step}
                  </p>
                  <h2 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                    {item.title}
                  </h2>
                  <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-slate-400">
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200/90 bg-white/95 p-7 shadow-[0_20px_50px_rgba(15,23,42,0.08)] sm:p-9 dark:border-slate-800/90 dark:bg-slate-900/85 dark:shadow-[0_24px_60px_rgba(2,6,23,0.5)]">
            {isSignedIn ? (
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.26em] text-sky-700 dark:text-cyan-400">
                  Signed In Workspace
                </p>
                <h2 className="mt-2 truncate font-mono text-lg font-semibold text-slate-950 dark:text-white">
                  {session.user?.email}
                </h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  {isAdmin && (
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 dark:border-indigo-400/40 dark:bg-indigo-500/20 dark:text-indigo-200">
                      Admin
                    </span>
                  )}
                  {canCreateProject && (
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-200">
                      Pipeline Creator Enabled
                    </span>
                  )}
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-400">
                  Jump directly to your approval queue, submit a pushed branch change request, or configure release gates.
                </p>

                <div className="mt-7 space-y-3">
                  <Link
                    href="/approvals"
                    className="flex items-center justify-between rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3.5 text-sm font-semibold text-sky-900 transition hover:-translate-y-0.5 hover:bg-sky-100/80 dark:border-cyan-500/40 dark:bg-cyan-500/10 dark:text-cyan-200 dark:hover:bg-cyan-500/15"
                  >
                    <span>Approval Inbox</span>
                    <span className="font-mono text-xs text-sky-700 dark:text-cyan-300">
                      {stats ? `${stats.pendingApprovals} pending` : "→"}
                    </span>
                  </Link>
                  <Link
                    href="/change-requests"
                    className="flex items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm font-semibold text-amber-900 transition hover:-translate-y-0.5 hover:bg-amber-100/80 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200 dark:hover:bg-amber-500/15"
                  >
                    <span>Change Requests</span>
                    <span className="font-mono text-xs text-amber-700 dark:text-amber-300">
                      {stats ? `${stats.activeChangeRequests} active` : "→"}
                    </span>
                  </Link>
                  {canCreateProject && (
                    <Link
                      href="/pipelines"
                      className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm font-semibold text-emerald-900 transition hover:-translate-y-0.5 hover:bg-emerald-100/80 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200 dark:hover:bg-emerald-500/15"
                    >
                      <span>GitHub Repos &amp; Pipelines</span>
                      <span className="font-mono text-xs text-emerald-700 dark:text-emerald-300">
                        Inspect →
                      </span>
                    </Link>
                  )}
                  {isAdmin && (
                    <Link
                      href="/admin"
                      className="flex items-center justify-between rounded-2xl bg-indigo-600 px-4 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-indigo-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
                    >
                      <span>Admin Operations Console</span>
                      <span className="font-mono text-xs">Manage →</span>
                    </Link>
                  )}
                  <button
                    onClick={() => signOut()}
                    className="flex w-full items-center justify-center rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-transparent dark:text-slate-300 dark:hover:border-slate-500 dark:hover:bg-slate-800/70"
                  >
                    Sign out
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.26em] text-sky-700 dark:text-cyan-400">
                  Invite-Only Authentication
                </p>
                <h2 className="mt-2 text-2xl font-semibold text-slate-950 dark:text-white">
                  Sign in to Nexucon Hub
                </h2>
                <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-400">
                  Functional approvers sign in with Microsoft (Outlook). Developers and architects can sign in with GitHub using a verified email invited by an administrator.
                </p>

                <div className="mt-7 space-y-3">
                  <button
                    onClick={() => signIn("azure-ad")}
                    className="flex w-full items-center justify-center rounded-2xl bg-slate-900 px-4 py-3.5 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100"
                  >
                    Continue with Microsoft (Outlook)
                  </button>
                  <button
                    onClick={() => signIn("github")}
                    className="flex w-full items-center justify-center rounded-2xl border border-slate-300 bg-white px-4 py-3.5 text-sm font-semibold text-slate-900 transition hover:-translate-y-0.5 hover:border-slate-400 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:hover:border-slate-500 dark:hover:bg-slate-800"
                  >
                    Continue with GitHub
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

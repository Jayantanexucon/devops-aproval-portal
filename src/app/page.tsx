"use client";

import Link from "next/link";
import { useSession, signIn, signOut } from "next-auth/react";

const highlights = [
  { label: "Active projects", value: "18" },
  { label: "Pending approvals", value: "24" },
  { label: "Deployments this week", value: "9" },
];

export default function Home() {
  const { data: session, status } = useSession();
  const isSignedIn = !!session;

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(56,189,248,0.18),_transparent_32%),radial-gradient(circle_at_bottom_right,_rgba(129,140,248,0.18),_transparent_28%),linear-gradient(135deg,_#f8fbff_0%,_#eef4ff_45%,_#fdfefe_100%)] px-4 py-6 text-slate-900 sm:px-6 lg:px-8">
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col">
        <header className="mb-8 flex items-center justify-between rounded-full border border-slate-200/70 bg-white/75 px-4 py-3 shadow-[0_18px_45px_rgba(15,23,42,0.07)] backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-cyan-500 to-indigo-600 text-lg font-semibold text-white shadow-lg shadow-cyan-500/20">
              N
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-slate-500">
                Nexucon
              </p>
              <p className="text-sm font-semibold text-slate-800">
                DevOps Approval Portal
              </p>
            </div>
          </div>

          {status === "authenticated" ? (
            <button
              onClick={() => signOut()}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm"
            >
              Sign out
            </button>
          ) : (
            <button
              onClick={() => signIn("azure-ad")}
              className="rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-slate-800"
            >
              Sign in
            </button>
          )}
        </header>

        <section className="grid flex-1 gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="rounded-[32px] border border-slate-200/70 bg-white/80 p-8 shadow-[0_30px_80px_rgba(15,23,42,0.08)] backdrop-blur-xl sm:p-10">
            <div className="mb-5 inline-flex items-center rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-sm font-medium text-cyan-700">
              Secure release workflow
            </div>
            <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
              Streamline approvals for every release with clarity and control.
            </h1>
            <p className="mt-4 max-w-2xl text-lg leading-8 text-slate-600">
              Nexucon brings your delivery team, engineering leaders, and release managers into one elegant experience for reviewing, approving, and tracking changes.
            </p>

            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {highlights.map((item) => (
                <div key={item.label} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-2xl font-semibold text-slate-900">{item.value}</p>
                  <p className="mt-1 text-sm text-slate-500">{item.label}</p>
                </div>
              ))}
            </div>

            <div className="mt-8 flex flex-wrap gap-3">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                • Role-based approvals
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                • Jenkins integration
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                • Audit-ready history
              </div>
            </div>
          </div>

          <div className="rounded-[32px] border border-slate-200/70 bg-slate-950 p-8 text-white shadow-[0_30px_80px_rgba(2,6,23,0.26)] sm:p-10">
            {isSignedIn ? (
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.28em] text-cyan-300">
                  Welcome back
                </p>
                <h2 className="mt-3 text-2xl font-semibold">{session.user?.email}</h2>
                <p className="mt-3 text-sm leading-7 text-slate-300">
                  You are inside the Nexucon release workspace. Move to the admin console to manage projects, teams, and approval paths.
                </p>

                <div className="mt-8 space-y-3">
                  <Link
                    href="/admin"
                    className="flex items-center justify-center rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:-translate-y-0.5"
                  >
                    Open admin workspace
                  </Link>
                  <Link
                    href="/approvals"
                    className="flex items-center justify-center rounded-2xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-sm font-semibold text-cyan-200 transition hover:-translate-y-0.5"
                  >
                    View my approvals
                  </Link>
                  <Link
                    href="/change-requests"
                    className="flex items-center justify-center rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-200 transition hover:-translate-y-0.5"
                  >
                    Post a change request
                  </Link>
                  <button
                    onClick={() => signOut()}
                    className="flex w-full items-center justify-center rounded-2xl border border-slate-700 px-4 py-3 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-900"
                  >
                    Sign out
                  </button>

                </div>
              </div>
            ) : (
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.28em] text-cyan-300">
                  Sign in securely
                </p>
                <h2 className="mt-3 text-2xl font-semibold">Access the Nexucon release hub</h2>
                <p className="mt-3 text-sm leading-7 text-slate-300">
                  Use your company identity to enter the approval portal and collaborate with the right stakeholders.
                </p>

                <button
                  onClick={() => signIn("azure-ad")}
                  className="mt-8 flex w-full items-center justify-center rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-slate-900 transition hover:-translate-y-0.5"
                >
                  Continue with Microsoft
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
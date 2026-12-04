"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signIn, signOut, useSession } from "next-auth/react";
import ThemeToggle from "@/components/ThemeToggle";

export default function AppHeader() {
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const isAdmin = Boolean(session?.user?.isAdmin);
  const canCreateProject = Boolean(session?.user?.canCreateProject || isAdmin);

  const navItems = [
    { href: "/", label: "Overview", show: true },
    { href: "/change-requests", label: "Change Requests", show: !!session },
    { href: "/approvals", label: "Approvals", show: !!session },
    { href: "/pipelines", label: "Pipelines", show: canCreateProject },
    { href: "/admin", label: "Admin Console", show: isAdmin },
  ].filter((item) => item.show);

  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white/90 px-4 py-3 shadow-[0_8px_30px_rgba(15,23,42,0.06)] backdrop-blur-xl sm:px-6 dark:border-slate-800/90 dark:bg-slate-900/80 dark:shadow-[0_16px_40px_rgba(2,6,23,0.45)]">
      <div className="flex items-center gap-6">
        <Link href="/" className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-600 to-indigo-600 text-base font-bold text-white shadow-md shadow-sky-600/20 dark:from-cyan-400 dark:to-indigo-600 dark:text-slate-950 dark:shadow-cyan-500/20">
            N
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-sky-700 dark:text-cyan-400">
              Nexucon
            </p>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              DevOps Approval Portal
            </p>
          </div>
        </Link>

        {navItems.length > 1 && (
          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    active
                      ? "bg-slate-900 text-white shadow-xs dark:bg-slate-800 dark:text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <ThemeToggle />

        {status === "authenticated" && session?.user ? (
          <>
            <div className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs sm:flex dark:border-slate-800 dark:bg-slate-950/80">
              <span className="h-2 w-2 rounded-full bg-emerald-500 dark:bg-emerald-400" />
              <span className="font-mono text-slate-700 dark:text-slate-300">
                {session.user.email}
              </span>
              {isAdmin ? (
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                  Admin
                </span>
              ) : canCreateProject ? (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                  Pipeline Creator
                </span>
              ) : null}
            </div>
            <button
              onClick={() => signOut({ callbackUrl: "/" })}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-slate-500 dark:hover:bg-slate-800"
            >
              Sign out
            </button>
          </>
        ) : status === "unauthenticated" ? (
          <div className="flex items-center gap-2">
            <button
              onClick={() => signIn("github")}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:border-slate-500 dark:hover:bg-slate-800"
            >
              GitHub
            </button>
            <button
              onClick={() => signIn("azure-ad")}
              className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100"
            >
              Microsoft
            </button>
          </div>
        ) : null}
      </div>

      {navItems.length > 1 && (
        <nav className="flex w-full items-center gap-1 overflow-x-auto border-t border-slate-200 pt-2 md:hidden dark:border-slate-800/80">
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-slate-900 text-white dark:bg-slate-800 dark:text-white"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";

type UserRow = { _id: string; name: string; email: string };
type TeamMember = { userEmail: string; role: string };
type FunctionalApprover = { userEmail: string; order: number };
type SessionUser = { isAdmin?: boolean; email?: string | null };
type ProjectRow = {
  _id: string;
  name: string;
  repositoryUrl: string;
  jenkinsJobName: string;
  team: TeamMember[];
  functionalApprovers?: FunctionalApprover[];
};

const ROLES = ["TEAM_LEAD", "MANAGER", "RELEASE_MANAGER", "DEPLOYMENT_MANAGER"];

export default function AdminPage() {
  const { data: session, status } = useSession();
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);

  const [name, setName] = useState("");
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [jenkinsJobName, setJenkinsJobName] = useState("");
  const [loading, setLoading] = useState(true);


  const [inviteEmail, setInviteEmail] = useState("");
  const [functionalSelections, setFunctionalSelections] = useState<Record<string, string>>({});
  const [functionalDrafts, setFunctionalDrafts] = useState<Record<string, string>>({});
  const [functionalError, setFunctionalError] = useState<string | null>(null);

  async function inviteUser() {
    if (!inviteEmail) return;
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail }),
    });
    const created = await res.json();
    setUsers((prev) => [...prev, created]);
    setInviteEmail("");
  }

  useEffect(() => {
    async function loadData() {
      try {
        const [projectsRes, usersRes] = await Promise.all([
          fetch("/api/projects"),
          fetch("/api/users"),
        ]);

        const projectsData = await projectsRes.json();
        const usersData = await usersRes.json();

        if (Array.isArray(projectsData)) setProjects(projectsData);
        if (Array.isArray(usersData)) setUsers(usersData);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, []);

  if (status === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">
        <div className="rounded-3xl border border-slate-800 bg-slate-900/70 px-8 py-6 text-center shadow-2xl">
          <p className="text-sm uppercase tracking-[0.24em] text-cyan-300">Nexucon</p>
          <p className="mt-2 text-lg font-semibold">Preparing your workspace…</p>
        </div>
      </main>
    );
  }

  if (!session) return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">Please sign in.</main>;
  if (!((session.user as SessionUser)?.isAdmin)) return <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">Admins only.</main>;

  async function createProject() {
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, repositoryUrl, jenkinsJobName, team: [] }),
    });
    const created = await res.json();
    setProjects((prev) => [created, ...prev]);
    setName("");
    setRepositoryUrl("");
    setJenkinsJobName("");
  }

  async function assignRole(projectId: string, userEmail: string, role: string) {
    const project = projects.find((p) => p._id === projectId);
    if (!project) return;

    const newTeam = [
      ...project.team.filter((t) => t.role !== role),
      { userEmail, role },
    ];

    const res = await fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ team: newTeam }),
    });
    const updated = await res.json();

    setProjects((prev) => prev.map((p) => (p._id === projectId ? updated : p)));
  }

  async function saveFunctionalApprovers(projectId: string, value: string) {
    const functionalApprovers = value
      .split(/[\n,]+/)
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
      .filter((email, index, emails) => emails.indexOf(email) === index)
      .map((userEmail, index) => ({ userEmail, order: index + 1 }));

    setFunctionalError(null);
    const res = await fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ functionalApprovers }),
    });
    const updated = await res.json();
    if (!res.ok) {
      setFunctionalError(updated.error || "Unable to save functional approvers");
      return false;
    }
    setProjects((prev) => prev.map((p) => (p._id === projectId ? updated : p)));
    setFunctionalDrafts((previous) => ({
      ...previous,
      [projectId]: functionalApprovers.map((approver) => approver.userEmail).join("\n"),
    }));
    return true;
  }

  async function addFunctionalApprover(project: ProjectRow) {
    const email = functionalSelections[project._id];
    const draft = functionalDrafts[project._id] ?? (project.functionalApprovers || [])
      .sort((first, second) => first.order - second.order)
      .map((approver) => approver.userEmail)
      .join("\n");

    const current = draft
      .split(/[\n,]+/)
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);
    if (email && !current.includes(email)) current.push(email);
    if (current.length === 0) return;

    const saved = await saveFunctionalApprovers(project._id, current.join("\n"));
    if (saved) setFunctionalSelections((previous) => ({ ...previous, [project._id]: "" }));
  }

  return (
    <main className="min-h-screen bg-[linear-gradient(135deg,_#07111f_0%,_#0f172a_40%,_#111827_100%)] px-4 py-6 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-[28px] border border-slate-800/80 bg-slate-900/70 px-5 py-5 shadow-[0_20px_50px_rgba(2,6,23,0.32)] backdrop-blur">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-cyan-300">Nexucon admin</p>
            <h1 className="mt-1 text-2xl font-semibold text-white">Release operations center</h1>
          </div>
          <div className="rounded-full border border-slate-700 bg-slate-800/80 px-3 py-2 text-sm text-slate-300">
            {session.user?.email}
          </div>
        </header>

        {functionalError && (
          <div className="mb-4 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {functionalError}
          </div>
        )}

        <section className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="rounded-[28px] border border-slate-800/80 bg-slate-900/70 p-6 shadow-[0_20px_50px_rgba(2,6,23,0.24)] backdrop-blur">
            <div className="mb-5">
              <p className="text-sm font-semibold uppercase tracking-[0.24em] text-cyan-300">Create project</p>
              <h2 className="mt-2 text-xl font-semibold text-white">Launch a new delivery stream</h2>
            </div>

            <div className="space-y-4">
              <label className="block text-sm text-slate-300">
                <span className="mb-2 block">Project name</span>
                <input
                  className="w-full rounded-2xl border border-slate-700 bg-slate-950/80 px-4 py-3 text-sm outline-none transition focus:border-cyan-400"
                  placeholder="e.g. payment-service"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>

              <label className="block text-sm text-slate-300">
                <span className="mb-2 block">Repository URL</span>
                <input
                  className="w-full rounded-2xl border border-slate-700 bg-slate-950/80 px-4 py-3 text-sm outline-none transition focus:border-cyan-400"
                  placeholder="https://github.com/company/repo"
                  value={repositoryUrl}
                  onChange={(e) => setRepositoryUrl(e.target.value)}
                />
              </label>

              <label className="block text-sm text-slate-300">
                <span className="mb-2 block">Jenkins job name</span>
                <input
                  className="w-full rounded-2xl border border-slate-700 bg-slate-950/80 px-4 py-3 text-sm outline-none transition focus:border-cyan-400"
                  placeholder="deploy-service-prod"
                  value={jenkinsJobName}
                  onChange={(e) => setJenkinsJobName(e.target.value)}
                />
              </label>

              <button
                onClick={createProject}
                className="w-full rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:-translate-y-0.5"
              >
                Create project
              </button>

              <div className="mb-6 rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="mb-3 text-sm font-semibold uppercase tracking-[0.24em] text-cyan-300">
                  Invite teammate
                </p>
                <div className="flex gap-2">
                  <input
                    className="flex-1 rounded-2xl border border-slate-700 bg-slate-950/80 px-4 py-3 text-sm outline-none transition focus:border-cyan-400"
                    placeholder="name@nexucon.com"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                  />
                  <button
                    onClick={inviteUser}
                    className="rounded-2xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-sm font-semibold text-cyan-200 transition hover:-translate-y-0.5"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-[28px] border border-slate-800/80 bg-slate-900/70 p-6 shadow-[0_20px_50px_rgba(2,6,23,0.24)] backdrop-blur">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.24em] text-cyan-300">Projects</p>
                <h2 className="mt-2 text-xl font-semibold text-white">Delivery portfolio</h2>
              </div>
              <div className="rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1 text-sm text-slate-300">
                {loading ? "Syncing…" : `${projects.length} active`}
              </div>
            </div>

            {projects.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-slate-700 bg-slate-950/60 p-8 text-center text-slate-400">
                No projects yet. Create the first one to start orchestrating approvals.
              </div>
            ) : (
              <div className="space-y-4">
                {projects.map((p) => (
                  <article key={p._id} className="rounded-3xl border border-slate-800 bg-slate-950/70 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-semibold text-white">{p.name}</h3>
                        <p className="mt-1 text-sm text-slate-400">Jenkins: {p.jenkinsJobName || "Not set"}</p>
                      </div>
                      <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-cyan-300">
                        Active
                      </span>
                    </div>

                    <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Current team</p>
                      {p.team.length === 0 ? (
                        <p className="mt-2 text-sm text-slate-400">No assigned approvers yet.</p>
                      ) : (
                        <div className="mt-3 space-y-2">
                          {p.team.map((t) => (
                            <div key={t.role} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2 text-sm text-slate-300">
                              <span className="font-medium text-slate-200">{t.role}</span>
                              <span>{t.userEmail}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mt-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">Assign approvers</p>
                      <div className="mt-3 space-y-3">
                        {ROLES.map((role) => (
                          <label key={role} className="block text-sm text-slate-300">
                            <span className="mb-2 block text-slate-400">{role}</span>
                            <select
                              className="w-full rounded-2xl border border-slate-700 bg-slate-950/80 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-400"
                              defaultValue=""
                              onChange={(e) => e.target.value && assignRole(p._id, e.target.value, role)}
                            >
                              <option value="" disabled>
                                Select user
                              </option>
                              {users.map((u) => (
                                <option key={u._id} value={u.email}>
                                  {u.email}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="mt-5 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-300">Functional approval order after UAT</p>
                      <p className="mt-2 text-sm text-slate-400">Invite a person first, then select them below. They will be notified one at a time in the order shown.</p>
                      <div className="mt-3 flex gap-2">
                        <select
                          value={functionalSelections[p._id] || ""}
                          onChange={(event) => setFunctionalSelections((previous) => ({ ...previous, [p._id]: event.target.value }))}
                          className="min-w-0 flex-1 rounded-2xl border border-slate-700 bg-slate-950/80 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-amber-400"
                        >
                          <option value="">Select functional user</option>
                          {users.map((user) => (
                            <option key={user._id} value={user.email}>{user.email}</option>
                          ))}
                        </select>
                        <button
                          onClick={() => void addFunctionalApprover(p)}
                          className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-200 transition hover:-translate-y-0.5"
                        >
                          Add and save
                        </button>
                      </div>
                      <textarea
                        value={functionalDrafts[p._id] ?? (p.functionalApprovers || []).sort((a, b) => a.order - b.order).map((approver) => approver.userEmail).join("\n")}
                        onChange={(event) => setFunctionalDrafts((previous) => ({ ...previous, [p._id]: event.target.value }))}
                        rows={4}
                        id={`functional-${p._id}`}
                        className="mt-3 w-full resize-y rounded-2xl border border-slate-700 bg-slate-950/80 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-amber-400"
                        placeholder="product.owner@company.com\nqa.lead@company.com"
                      />
                      <button
                        onClick={() => {
                          const input = document.getElementById(`functional-${p._id}`) as HTMLTextAreaElement | null;
                          if (input) void saveFunctionalApprovers(p._id, input.value);
                        }}
                        className="mt-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-200 transition hover:-translate-y-0.5"
                      >
                        Save functional order
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
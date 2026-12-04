"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import AppHeader from "@/components/AppHeader";

type UserRow = {
  _id: string;
  name: string;
  email: string;
  isAdmin?: boolean;
  canCreateProject?: boolean;
};

type TeamMember = { userEmail: string; role: string };
type FunctionalApprover = { userEmail: string; order: number };

type ProjectRow = {
  _id: string;
  name: string;
  repositoryUrl: string;
  jenkinsJobName: string;
  team: TeamMember[];
  functionalApprovers?: FunctionalApprover[];
};

const TECHNICAL_GATES = [
  {
    role: "TEAM_LEAD",
    label: "Team Lead",
    stage: "FEATURE_TO_DEV",
    flow: "feature/* → develop",
    summary: "Reviews initial feature branch changes before merging to develop.",
  },
  {
    role: "MANAGER",
    label: "Engineering Manager",
    stage: "DEV_TO_PREPROD",
    flow: "develop → preprod",
    summary: "Approves promotion from integration branch to pre-production.",
  },
  {
    role: "RELEASE_MANAGER",
    label: "Release Manager",
    stage: "PREPROD_TO_UAT",
    flow: "preprod → uat",
    summary: "Authorizes release candidate entry into UAT testing.",
  },
  {
    role: "DEPLOYMENT_MANAGER",
    label: "Deployment Manager",
    stage: "UAT_TO_PROD",
    flow: "uat → main",
    summary: "Final technical sign-off for production deployment after functional QA.",
  },
] as const;

const PAGE_SHELL =
  "min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.10),_transparent_32%),radial-gradient(circle_at_top_right,_rgba(99,102,241,0.10),_transparent_30%),linear-gradient(180deg,_#f8fafc_0%,_#f1f5f9_100%)] px-4 py-6 text-slate-900 sm:px-6 lg:px-8 dark:bg-[radial-gradient(circle_at_top_left,_rgba(34,211,238,0.09),_transparent_30%),radial-gradient(circle_at_top_right,_rgba(99,102,241,0.09),_transparent_28%),linear-gradient(180deg,_#060b14_0%,_#0b1220_100%)] dark:text-slate-100";

function getInitials(email: string) {
  const local = email.split("@")[0] || email;
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

function formatOrdinal(position: number) {
  const mod100 = position % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${position}th`;
  switch (position % 10) {
    case 1:
      return `${position}st`;
    case 2:
      return `${position}nd`;
    case 3:
      return `${position}rd`;
    default:
      return `${position}th`;
  }
}

export default function AdminPage() {
  const { data: session, status } = useSession();

  const [activeTab, setActiveTab] = useState<"projects" | "users">("projects");
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [projectSearch, setProjectSearch] = useState("");
  const [showCreateProject, setShowCreateProject] = useState(false);

  const [name, setName] = useState("");
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [jenkinsJobName, setJenkinsJobName] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteCanCreateProject, setInviteCanCreateProject] = useState(false);
  const [invitingUser, setInvitingUser] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [userFilter, setUserFilter] = useState<"all" | "admins" | "creators">("all");
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);

  const [savingRoleKey, setSavingRoleKey] = useState<string | null>(null);
  const [savingFunctionalProjectId, setSavingFunctionalProjectId] = useState<string | null>(null);
  const [functionalSelection, setFunctionalSelection] = useState("");
  const [scanningJob, setScanningJob] = useState(false);
  const [syncingAllWebhooks, setSyncingAllWebhooks] = useState(false);

  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  function notifySuccess(message: string) {
    setBannerError(null);
    setBannerSuccess(message);
    window.setTimeout(() => {
      setBannerSuccess((current) => (current === message ? null : current));
    }, 3000);
  }

  useEffect(() => {
    if (status !== "authenticated" || !session?.user?.isAdmin) return;

    async function loadData() {
      try {
        const [projectsRes, usersRes] = await Promise.all([
          fetch("/api/projects"),
          fetch("/api/users"),
        ]);
        const projectsData = await projectsRes.json();
        const usersData = await usersRes.json();

        if (Array.isArray(projectsData)) {
          setProjects(projectsData);
          if (projectsData.length > 0) {
            setSelectedProjectId((current) => current || projectsData[0]._id);
          }
        }
        if (Array.isArray(usersData)) {
          setUsers(usersData);
        }
      } catch {
        setBannerError("Failed to load admin workspace data.");
      } finally {
        setLoading(false);
      }
    }

    void loadData();
  }, [status, session?.user?.isAdmin]);

  const filteredProjects = useMemo(() => {
    const query = projectSearch.trim().toLowerCase();
    if (!query) return projects;
    return projects.filter(
      (project) =>
        project.name.toLowerCase().includes(query) ||
        project.jenkinsJobName.toLowerCase().includes(query) ||
        project.repositoryUrl.toLowerCase().includes(query)
    );
  }, [projects, projectSearch]);

  const selectedProject = useMemo(() => {
    return (
      projects.find((project) => project._id === selectedProjectId) ??
      filteredProjects[0] ??
      projects[0] ??
      null
    );
  }, [projects, filteredProjects, selectedProjectId]);

  const orderedFunctionalApprovers = useMemo(() => {
    if (!selectedProject?.functionalApprovers) return [];
    return [...selectedProject.functionalApprovers].sort(
      (first, second) => first.order - second.order
    );
  }, [selectedProject]);

  const filteredUsers = useMemo(() => {
    const query = userSearch.trim().toLowerCase();
    return users.filter((user) => {
      if (userFilter === "admins" && !user.isAdmin) return false;
      if (userFilter === "creators" && !user.isAdmin && !user.canCreateProject) {
        return false;
      }
      if (!query) return true;
      return (
        user.email.toLowerCase().includes(query) ||
        (user.name || "").toLowerCase().includes(query)
      );
    });
  }, [users, userSearch, userFilter]);

  const userAssignments = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const project of projects) {
      for (const member of project.team || []) {
        if (!member.userEmail || !member.role) continue;
        const key = member.userEmail.toLowerCase();
        const list = map.get(key) || [];
        const gate = TECHNICAL_GATES.find((item) => item.role === member.role);
        list.push(`${project.name}: ${gate?.label || member.role}`);
        map.set(key, list);
      }
      const sortedFunc = [...(project.functionalApprovers || [])].sort(
        (a, b) => a.order - b.order
      );
      sortedFunc.forEach((approver, index) => {
        const key = approver.userEmail.toLowerCase();
        const list = map.get(key) || [];
        list.push(`${project.name}: Functional #${index + 1}`);
        map.set(key, list);
      });
    }
    return map;
  }, [projects]);

  async function createProject(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedRepo = repositoryUrl.trim();
    const trimmedJob = jenkinsJobName.trim();
    if (!trimmedName || !trimmedRepo || !trimmedJob) {
      setBannerError("Project name, repository URL, and Jenkins job name are required.");
      return;
    }

    setCreatingProject(true);
    setBannerError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          repositoryUrl: trimmedRepo,
          jenkinsJobName: trimmedJob,
          team: [],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerError(data.error || "Unable to create project.");
        return;
      }
      setProjects((prev) => [data, ...prev]);
      setSelectedProjectId(data._id);
      setName("");
      setRepositoryUrl("");
      setJenkinsJobName("");
      setShowCreateProject(false);
      notifySuccess(`Project "${data.name}" created.`);
    } finally {
      setCreatingProject(false);
    }
  }

  async function assignRole(project: ProjectRow, role: string, userEmail: string) {
    const nextTeam = userEmail
      ? [...project.team.filter((t) => t.role !== role), { userEmail, role }]
      : project.team.filter((t) => t.role !== role);

    const roleKey = `${project._id}:${role}`;
    setSavingRoleKey(roleKey);
    setBannerError(null);
    try {
      const res = await fetch(`/api/projects/${project._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ team: nextTeam }),
      });
      const updated = await res.json();
      if (!res.ok) {
        setBannerError(updated.error || "Unable to update role assignment.");
        return;
      }
      setProjects((prev) => prev.map((p) => (p._id === project._id ? updated : p)));
      const gate = TECHNICAL_GATES.find((item) => item.role === role);
      notifySuccess(
        userEmail
          ? `Assigned ${userEmail} as ${gate?.label || role} on ${project.name}.`
          : `Cleared ${gate?.label || role} on ${project.name}.`
      );
    } finally {
      setSavingRoleKey(null);
    }
  }

  async function persistFunctionalOrder(project: ProjectRow, emails: string[]) {
    const functionalApprovers = emails.map((userEmail, index) => ({
      userEmail: userEmail.trim().toLowerCase(),
      order: index + 1,
    }));

    setSavingFunctionalProjectId(project._id);
    setBannerError(null);
    try {
      const res = await fetch(`/api/projects/${project._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ functionalApprovers }),
      });
      const updated = await res.json();
      if (!res.ok) {
        setBannerError(updated.error || "Unable to save functional approver order.");
        return false;
      }
      setProjects((prev) => prev.map((p) => (p._id === project._id ? updated : p)));
      notifySuccess(
        `Saved functional approval sequence (${functionalApprovers.length} steps).`
      );
      return true;
    } finally {
      setSavingFunctionalProjectId(null);
    }
  }

  async function addFunctionalStep(project: ProjectRow) {
    const email = functionalSelection.trim().toLowerCase();
    if (!email) return;

    const current = orderedFunctionalApprovers.map((item) =>
      item.userEmail.toLowerCase()
    );
    if (current.includes(email)) {
      setBannerError(`${email} is already in the functional approval sequence.`);
      return;
    }

    const ok = await persistFunctionalOrder(project, [...current, email]);
    if (ok) {
      setFunctionalSelection("");
    }
  }

  async function moveFunctionalStep(
    project: ProjectRow,
    index: number,
    direction: -1 | 1
  ) {
    const targetIndex = index + direction;
    const emails = orderedFunctionalApprovers.map((item) => item.userEmail);
    if (targetIndex < 0 || targetIndex >= emails.length) return;

    const next = [...emails];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    await persistFunctionalOrder(project, next);
  }

  async function removeFunctionalStep(project: ProjectRow, index: number) {
    const emails = orderedFunctionalApprovers
      .map((item) => item.userEmail)
      .filter((_, idx) => idx !== index);
    await persistFunctionalOrder(project, emails);
  }

  async function inviteUser(event: React.FormEvent) {
    event.preventDefault();
    const email = inviteEmail.trim().toLowerCase();
    if (!email) {
      setBannerError("Enter an email address to invite a user.");
      return;
    }

    setInvitingUser(true);
    setBannerError(null);
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          name: inviteName.trim() || email,
          canCreateProject: inviteCanCreateProject,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerError(data.error || "Unable to invite user.");
        return;
      }

      setUsers((prev) =>
        [...prev.filter((user) => user._id !== data._id), data].sort((a, b) =>
          a.email.localeCompare(b.email)
        )
      );
      setInviteEmail("");
      setInviteName("");
      setInviteCanCreateProject(false);
      notifySuccess(`Invited ${data.email}.`);
    } finally {
      setInvitingUser(false);
    }
  }

  async function togglePipelinePermission(user: UserRow) {
    setUpdatingUserId(user._id);
    setBannerError(null);
    try {
      const res = await fetch(`/api/users/${user._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canCreateProject: !user.canCreateProject,
        }),
      });
      const updated = await res.json();
      if (!res.ok) {
        setBannerError(updated.error || "Unable to update user permissions.");
        return;
      }
      setUsers((prev) => prev.map((item) => (item._id === user._id ? updated : item)));
      notifySuccess(
        `Pipeline creation ${updated.canCreateProject ? "enabled" : "disabled"} for ${updated.email}.`
      );
    } finally {
      setUpdatingUserId(null);
    }
  }

  async function scanJenkinsBranches(jenkinsJobName: string) {
    if (!jenkinsJobName) return;
    setScanningJob(true);
    setBannerError(null);
    try {
      const res = await fetch("/api/jenkins/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jenkinsJobName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerError(data.error || "Unable to trigger Jenkins branch scan.");
        return;
      }
      notifySuccess(data.message || `Triggered branch scan for "${jenkinsJobName}".`);
    } finally {
      setScanningJob(false);
    }
  }

  async function syncAllRepoWebhooks() {
    setSyncingAllWebhooks(true);
    setBannerError(null);
    try {
      const res = await fetch("/api/github/sync-webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerError(data.error || "Unable to sync GitHub webhooks.");
        return;
      }
      const results = Array.isArray(data.results) ? data.results : [];
      const updatedCount = results.filter((r: { status?: string }) =>
        ["created", "updated", "already_exists"].includes(r.status || "")
      ).length;
      const failedCount = results.filter(
        (r: { status?: string }) => r.status === "failed"
      ).length;
      notifySuccess(
        `Synced ${updatedCount}/${results.length} repo webhook(s) → ${data.webhookUrl}${failedCount ? ` (${failedCount} failed)` : ""}`
      );
    } finally {
      setSyncingAllWebhooks(false);
    }
  }

  if (status === "loading") {
    return (
      <main className={PAGE_SHELL}>
        <div className="mx-auto max-w-7xl">
          <AppHeader />
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-500 shadow-xs dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
            Loading admin workspace…
          </div>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className={PAGE_SHELL}>
        <div className="mx-auto max-w-7xl">
          <AppHeader />
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
            <h1 className="text-xl font-semibold text-slate-950 dark:text-white">
              Sign in required
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Please sign in from the home page to access the Admin Console.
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

  if (!session.user?.isAdmin) {
    return (
      <main className={PAGE_SHELL}>
        <div className="mx-auto max-w-7xl">
          <AppHeader />
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-12 text-center dark:border-rose-500/30 dark:bg-rose-500/5">
            <h1 className="text-xl font-semibold text-slate-950 dark:text-white">
              Administrator access required
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Your account ({session.user?.email}) does not have admin privileges.
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Return to overview
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const pipelineCreatorsCount = users.filter(
    (user) => user.isAdmin || user.canCreateProject
  ).length;
  const configuredProjectsCount = projects.filter(
    (project) => project.team.length === TECHNICAL_GATES.length
  ).length;

  return (
    <main className={PAGE_SHELL}>
      <div className="mx-auto max-w-7xl">
        <AppHeader />

        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-sky-700 dark:text-cyan-400">
              Release Operations Console
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
              Projects, Approval Gates &amp; Access Control
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {projects.length > 0 && (
              <button
                type="button"
                disabled={syncingAllWebhooks}
                onClick={() => void syncAllRepoWebhooks()}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {syncingAllWebhooks ? "Syncing Webhooks…" : "Sync GitHub Webhooks"}
              </button>
            )}
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-800 dark:bg-slate-900/90">
            <button
              onClick={() => setActiveTab("projects")}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                activeTab === "projects"
                  ? "bg-slate-900 text-white shadow-xs dark:bg-slate-800 dark:text-white"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              Projects &amp; Gates ({projects.length})
            </button>
            <button
              onClick={() => setActiveTab("users")}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                activeTab === "users"
                  ? "bg-slate-900 text-white shadow-xs dark:bg-slate-800 dark:text-white"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              Users &amp; Permissions ({users.length})
            </button>
          </div>
          </div>
        </div>

        <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/70">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Tracked Projects
            </p>
            <p className="mt-1 text-2xl font-semibold text-slate-950 dark:text-white">
              {loading ? "—" : projects.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Linked to Jenkins multibranch jobs
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/70">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Tech Gates Ready
            </p>
            <p className="mt-1 text-2xl font-semibold text-emerald-700 dark:text-emerald-300">
              {loading ? "—" : `${configuredProjectsCount}/${projects.length}`}
            </p>
            <p className="mt-1 text-xs text-slate-500">All 4 release roles assigned</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/70">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Invited Users
            </p>
            <p className="mt-1 text-2xl font-semibold text-slate-950 dark:text-white">
              {loading ? "—" : users.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Allowed to sign in via SSO / GitHub
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/70">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Pipeline Creators
            </p>
            <p className="mt-1 text-2xl font-semibold text-sky-700 dark:text-cyan-300">
              {loading ? "—" : pipelineCreatorsCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Can create projects &amp; pipelines
            </p>
          </div>
        </section>

        {bannerError && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
            <span>{bannerError}</span>
            <button
              onClick={() => setBannerError(null)}
              className="text-xs font-semibold text-rose-700 hover:text-rose-950 dark:text-rose-300 dark:hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}
        {bannerSuccess && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200">
            <span>{bannerSuccess}</span>
            <button
              onClick={() => setBannerSuccess(null)}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-950 dark:text-emerald-300 dark:hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === "projects" ? (
          <section className="grid gap-6 lg:grid-cols-[330px_1fr]">
            <aside className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/75">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                    Projects
                  </h2>
                  <div className="flex items-center gap-1.5">
                    <Link
                      href="/pipelines"
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      GitHub
                    </Link>
                    <button
                      onClick={() => setShowCreateProject((prev) => !prev)}
                      className="rounded-lg bg-gradient-to-r from-sky-600 to-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 dark:from-cyan-500 dark:to-indigo-600"
                    >
                      {showCreateProject ? "Close" : "+ New Project"}
                    </button>
                  </div>
                </div>

                {showCreateProject && (
                  <form
                    onSubmit={(e) => void createProject(e)}
                    className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/80"
                  >
                    <p className="text-xs font-semibold uppercase tracking-wider text-sky-700 dark:text-cyan-300">
                      Register Project
                    </p>
                    <label className="block text-xs text-slate-700 dark:text-slate-300">
                      <span className="mb-1 block text-slate-500 dark:text-slate-400">
                        Project name
                      </span>
                      <input
                        required
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:focus:border-cyan-400"
                        placeholder="e.g. approval-spike-2"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </label>
                    <label className="block text-xs text-slate-700 dark:text-slate-300">
                      <span className="mb-1 block text-slate-500 dark:text-slate-400">
                        Repository URL
                      </span>
                      <input
                        required
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:focus:border-cyan-400"
                        placeholder="https://github.com/org/repo"
                        value={repositoryUrl}
                        onChange={(e) => setRepositoryUrl(e.target.value)}
                      />
                    </label>
                    <label className="block text-xs text-slate-700 dark:text-slate-300">
                      <span className="mb-1 block text-slate-500 dark:text-slate-400">
                        Jenkins job name (matches PORTAL_JOB_NAME)
                      </span>
                      <input
                        required
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:focus:border-cyan-400"
                        placeholder="approval-spike-2"
                        value={jenkinsJobName}
                        onChange={(e) => setJenkinsJobName(e.target.value)}
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={creatingProject}
                      className="w-full rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
                    >
                      {creatingProject ? "Creating…" : "Create Project"}
                    </button>
                  </form>
                )}

                <input
                  type="search"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Search projects or Jenkins jobs…"
                  className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500 dark:border-slate-800 dark:bg-slate-950/90 dark:text-slate-200 dark:placeholder:text-slate-500 dark:focus:border-cyan-400"
                />

                <div className="mt-3 space-y-2">
                  {loading ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                      Syncing projects…
                    </div>
                  ) : filteredProjects.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                      {projects.length === 0
                        ? "No projects yet. Click + New Project to get started."
                        : "No matching projects."}
                    </div>
                  ) : (
                    filteredProjects.map((project) => {
                      const isSelected = selectedProject?._id === project._id;
                      const assignedCount = project.team?.length || 0;
                      const functionalCount = project.functionalApprovers?.length || 0;
                      return (
                        <button
                          key={project._id}
                          onClick={() => setSelectedProjectId(project._id)}
                          className={`w-full rounded-xl border p-3 text-left transition ${
                            isSelected
                              ? "border-sky-400 bg-sky-50/90 shadow-xs dark:border-cyan-400/60 dark:bg-cyan-500/10 dark:shadow-[0_0_25px_rgba(34,211,238,0.08)]"
                              : "border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-100/70 dark:border-slate-800/80 dark:bg-slate-950/50 dark:hover:border-slate-700 dark:hover:bg-slate-900/80"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                              {project.name}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                assignedCount === TECHNICAL_GATES.length
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                              }`}
                            >
                              {assignedCount}/4 gates
                            </span>
                          </div>
                          <p className="mt-1 truncate font-mono text-xs text-slate-600 dark:text-slate-400">
                            {project.jenkinsJobName}
                          </p>
                          <p className="mt-1.5 text-[11px] text-slate-500">
                            {functionalCount === 0
                              ? "No functional QA approvers"
                              : `${functionalCount} functional step${functionalCount === 1 ? "" : "s"}`}
                          </p>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </aside>

            <div className="space-y-6">
              {!selectedProject ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-12 text-center dark:border-slate-800 dark:bg-slate-900/50">
                  <p className="text-base font-semibold text-slate-900 dark:text-slate-200">
                    No project selected
                  </p>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Create a project or select one from the sidebar to configure technical and functional approval gates.
                  </p>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800/90 dark:bg-slate-900/75">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="text-xl font-semibold text-slate-950 dark:text-white">
                            {selectedProject.name}
                          </h2>
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                            Active
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                          <span className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 font-mono text-sky-800 dark:border-slate-800 dark:bg-slate-950 dark:text-cyan-300">
                            Jenkins: {selectedProject.jenkinsJobName}
                          </span>
                          {selectedProject.repositoryUrl && (
                            <a
                              href={selectedProject.repositoryUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="truncate font-mono text-slate-600 underline decoration-slate-300 underline-offset-4 hover:text-slate-900 dark:text-slate-400 dark:decoration-slate-700 dark:hover:text-slate-200"
                            >
                              {selectedProject.repositoryUrl}
                            </a>
                          )}
                        </div>
                      </div>
                      {selectedProject.jenkinsJobName && (
                        <button
                          type="button"
                          disabled={scanningJob}
                          onClick={() =>
                            void scanJenkinsBranches(selectedProject.jenkinsJobName)
                          }
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {scanningJob ? "Scanning…" : "Scan Jenkins"}
                        </button>
                      )}
                    </div>

                    <div className="mt-5 border-t border-slate-200 pt-5 dark:border-slate-800/80">
                      <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Promotion Gate Flow
                      </p>
                      <div className="grid gap-2 sm:grid-cols-5">
                        {TECHNICAL_GATES.slice(0, 3).map((gate, idx) => {
                          const assigned = selectedProject.team.find(
                            (member) => member.role === gate.role
                          );
                          return (
                            <div
                              key={gate.role}
                              className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70"
                            >
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                Gate {idx + 1} · {gate.flow}
                              </p>
                              <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                                {gate.label}
                              </p>
                              <p
                                className={`mt-1 truncate text-[11px] ${
                                  assigned?.userEmail
                                    ? "font-mono text-sky-700 dark:text-cyan-300"
                                    : "text-amber-600 dark:text-amber-400"
                                }`}
                              >
                                {assigned?.userEmail || "Unassigned"}
                              </p>
                            </div>
                          );
                        })}

                        <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3 dark:border-amber-500/30 dark:bg-amber-500/5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                            Gate 4 · Post-UAT
                          </p>
                          <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                            Functional QA
                          </p>
                          <p className="mt-1 truncate text-[11px] text-amber-700 dark:text-amber-200/90">
                            {orderedFunctionalApprovers.length > 0
                              ? `${orderedFunctionalApprovers.length} sequential step${orderedFunctionalApprovers.length === 1 ? "" : "s"}`
                              : "Not configured"}
                          </p>
                        </div>

                        {(() => {
                          const deployGate = TECHNICAL_GATES[3];
                          const assigned = selectedProject.team.find(
                            (member) => member.role === deployGate.role
                          );
                          return (
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                Gate 5 · {deployGate.flow}
                              </p>
                              <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                                {deployGate.label}
                              </p>
                              <p
                                className={`mt-1 truncate text-[11px] ${
                                  assigned?.userEmail
                                    ? "font-mono text-sky-700 dark:text-cyan-300"
                                    : "text-amber-600 dark:text-amber-400"
                                }`}
                              >
                                {assigned?.userEmail || "Unassigned"}
                              </p>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800/90 dark:bg-slate-900/75">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                          Technical Gate Approvers
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Assign one accountable reviewer per Jenkins branch promotion gate.
                        </p>
                      </div>
                      {users.length === 0 && (
                        <button
                          onClick={() => setActiveTab("users")}
                          className="text-xs font-semibold text-sky-700 underline underline-offset-4 dark:text-cyan-300"
                        >
                          Invite users first →
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/70 dark:divide-slate-800/80 dark:border-slate-800 dark:bg-slate-950/60">
                      {TECHNICAL_GATES.map((gate) => {
                        const assigned = selectedProject.team.find(
                          (member) => member.role === gate.role
                        );
                        const currentEmail = assigned?.userEmail || "";
                        const isSaving =
                          savingRoleKey === `${selectedProject._id}:${gate.role}`;

                        return (
                          <div
                            key={gate.role}
                            className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                  {gate.label}
                                </span>
                                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                                  {gate.flow}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                {gate.summary}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 sm:w-72">
                              <select
                                disabled={isSaving}
                                value={currentEmail}
                                onChange={(event) =>
                                  void assignRole(
                                    selectedProject,
                                    gate.role,
                                    event.target.value
                                  )
                                }
                                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-sky-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-cyan-400"
                              >
                                <option value="">Unassigned</option>
                                {users.map((user) => (
                                  <option key={user._id} value={user.email}>
                                    {user.email}
                                  </option>
                                ))}
                              </select>
                              {isSaving && (
                                <span className="shrink-0 text-xs text-sky-700 dark:text-cyan-300">
                                  Saving…
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-amber-200 bg-white p-5 shadow-xs sm:p-6 dark:border-amber-500/25 dark:bg-slate-900/75">
                    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                            Functional Approver Order (Post-UAT)
                          </h3>
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                            Sequential
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                          When Preprod merges to UAT, functional testers and business owners review strictly in this order before production deployment begins.
                        </p>
                      </div>
                      {savingFunctionalProjectId === selectedProject._id && (
                        <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-300">
                          Saving order…
                        </span>
                      )}
                    </div>

                    {orderedFunctionalApprovers.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center dark:border-slate-700 dark:bg-slate-950/60">
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          No functional approvers configured yet
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Select an invited user below to add Step 1 of the UAT functional sign-off chain.
                        </p>
                      </div>
                    ) : (
                      <ol className="space-y-2.5">
                        {orderedFunctionalApprovers.map((approver, index) => {
                          const userMeta = users.find(
                            (user) =>
                              user.email.toLowerCase() ===
                              approver.userEmail.toLowerCase()
                          );
                          const isBusy =
                            savingFunctionalProjectId === selectedProject._id;

                          return (
                            <li
                              key={`${approver.userEmail}-${index}`}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/80"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-300 bg-amber-50 text-xs font-bold text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
                                  #{index + 1}
                                </span>
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-cyan-300">
                                  {getInitials(approver.userEmail)}
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate font-mono text-sm font-medium text-slate-900 dark:text-white">
                                    {approver.userEmail}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {userMeta?.name && userMeta.name !== approver.userEmail
                                      ? `${userMeta.name} · `
                                      : ""}
                                    Notified {formatOrdinal(index + 1)} after UAT merge
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy || index === 0}
                                  onClick={() =>
                                    void moveFunctionalStep(selectedProject, index, -1)
                                  }
                                  title="Move up"
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-35 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white"
                                >
                                  ↑ Up
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    isBusy ||
                                    index === orderedFunctionalApprovers.length - 1
                                  }
                                  onClick={() =>
                                    void moveFunctionalStep(selectedProject, index, 1)
                                  }
                                  title="Move down"
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-35 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-500 dark:hover:text-white"
                                >
                                  ↓ Down
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void removeFunctionalStep(selectedProject, index)
                                  }
                                  title="Remove approver"
                                  className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-40 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                                >
                                  Remove
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    )}

                    <div className="mt-4 flex flex-col gap-2 border-t border-slate-200 pt-4 sm:flex-row dark:border-slate-800/80">
                      <select
                        value={functionalSelection}
                        onChange={(event) => setFunctionalSelection(event.target.value)}
                        className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-amber-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-amber-400"
                      >
                        <option value="">
                          Select invited user to append as next step…
                        </option>
                        {users.map((user) => {
                          const alreadyAdded = orderedFunctionalApprovers.some(
                            (item) =>
                              item.userEmail.toLowerCase() === user.email.toLowerCase()
                          );
                          return (
                            <option
                              key={user._id}
                              value={user.email}
                              disabled={alreadyAdded}
                            >
                              {user.email}
                              {alreadyAdded ? " (Already in sequence)" : ""}
                            </option>
                          );
                        })}
                      </select>
                      <button
                        type="button"
                        disabled={
                          !functionalSelection ||
                          savingFunctionalProjectId === selectedProject._id
                        }
                        onClick={() => void addFunctionalStep(selectedProject)}
                        className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        + Add Step {orderedFunctionalApprovers.length + 1}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        ) : (
          <section className="space-y-6">
            <form
              onSubmit={(e) => void inviteUser(e)}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800/90 dark:bg-slate-900/75"
            >
              <div>
                <h2 className="text-base font-semibold text-slate-950 dark:text-white">
                  Invite Team Member
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Sign-in is strictly invite-only. Users must match an email listed here when signing in with Microsoft (Outlook) or GitHub (must be a verified email on their GitHub account).
                </p>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-[1.2fr_1fr_auto]">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teammate@nexucon.com"
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-cyan-400"
                />
                <input
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Display name (optional)"
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-cyan-400"
                />
                <button
                  type="submit"
                  disabled={invitingUser}
                  className="rounded-xl bg-gradient-to-r from-sky-600 to-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50 dark:from-cyan-500 dark:to-indigo-600"
                >
                  {invitingUser ? "Inviting…" : "Invite User"}
                </button>
              </div>

              <label className="mt-3 inline-flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={inviteCanCreateProject}
                  onChange={(e) => setInviteCanCreateProject(e.target.checked)}
                  className="h-4 w-4 accent-sky-600 dark:accent-cyan-400"
                />
                <span>
                  Grant <strong className="text-slate-950 dark:text-white">Pipeline Creator</strong> permission (allows creating projects &amp; Jenkins pipelines from the portal)
                </span>
              </label>
            </form>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-slate-800/90 dark:bg-slate-900/75">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: "all", label: `All (${users.length})` },
                      {
                        id: "creators",
                        label: `Pipeline Creators (${pipelineCreatorsCount})`,
                      },
                      {
                        id: "admins",
                        label: `Admins (${users.filter((u) => u.isAdmin).length})`,
                      },
                    ] as const
                  ).map((filter) => (
                    <button
                      key={filter.id}
                      onClick={() => setUserFilter(filter.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        userFilter === filter.id
                          ? "bg-slate-900 text-white dark:bg-slate-800 dark:text-white"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/50 dark:hover:text-slate-200"
                      }`}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>

                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Filter by name or email…"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500 sm:w-72 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:placeholder:text-slate-500 dark:focus:border-cyan-400"
                />
              </div>

              {filteredUsers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                  No users match your filter.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/60">
                  <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/80 dark:text-slate-400">
                        <th className="px-4 py-3">User</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Pipeline Creation</th>
                        <th className="px-4 py-3">Project Assignments</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                      {filteredUsers.map((user) => {
                        const assignments =
                          userAssignments.get(user.email.toLowerCase()) || [];
                        const isToggling = updatingUserId === user._id;
                        const enabled = Boolean(user.isAdmin || user.canCreateProject);

                        return (
                          <tr
                            key={user._id}
                            className="transition hover:bg-slate-50 dark:hover:bg-slate-900/50"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-cyan-300">
                                  {getInitials(user.email)}
                                </div>
                                <div>
                                  <p className="font-medium text-slate-900 dark:text-white">
                                    {user.name || user.email}
                                  </p>
                                  <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                                    {user.email}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              {user.isAdmin ? (
                                <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300">
                                  Admin
                                </span>
                              ) : (
                                <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                                  Member
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {user.isAdmin ? (
                                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                  Always enabled (Admin)
                                </span>
                              ) : (
                                <div className="flex items-center gap-2.5">
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={enabled}
                                    disabled={isToggling}
                                    onClick={() => void togglePipelinePermission(user)}
                                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition disabled:opacity-50 ${
                                      enabled
                                        ? "border-emerald-600/30 bg-emerald-600 dark:border-emerald-400/50 dark:bg-emerald-500/80"
                                        : "border-slate-300 bg-slate-200 dark:border-slate-700 dark:bg-slate-800"
                                    }`}
                                  >
                                    <span
                                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                                        enabled ? "translate-x-6" : "translate-x-1"
                                      }`}
                                    />
                                  </button>
                                  <span
                                    className={`text-xs font-semibold ${
                                      enabled
                                        ? "text-emerald-700 dark:text-emerald-300"
                                        : "text-slate-500 dark:text-slate-400"
                                    }`}
                                  >
                                    {isToggling ? "Saving…" : enabled ? "ON" : "OFF"}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {assignments.length === 0 ? (
                                <span className="text-xs text-slate-400 dark:text-slate-500">
                                  No project gates assigned
                                </span>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {assignments.map((badge) => (
                                    <span
                                      key={badge}
                                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                    >
                                      {badge}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

"use client";

const STAGES = [
  { key: "FEATURE_TO_DEV", label: "Feature → Dev", role: "Team Lead" },
  { key: "DEV_TO_PREPROD", label: "Dev → Preprod", role: "Manager" },
  { key: "PREPROD_TO_UAT", label: "Preprod → UAT", role: "Release Mgr" },
  { key: "FUNCTIONAL_APPROVAL", label: "Functional QA", role: "Ordered Sign-off" },
  { key: "UAT_TO_PROD", label: "UAT → Prod", role: "Deploy Mgr" },
];

export default function StagePipeline({
  currentStage,
  functionalStep,
  functionalTotal,
}: {
  currentStage: string;
  functionalStep?: number;
  functionalTotal?: number;
}) {
  const activeIndex = STAGES.findIndex((stage) => stage.key === currentStage);

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {STAGES.map((stage, index) => {
        const isCompleted = activeIndex > index;
        const isCurrent = activeIndex === index;
        const roleLabel =
          stage.key === "FUNCTIONAL_APPROVAL" &&
          isCurrent &&
          functionalStep &&
          functionalTotal
            ? `Step ${functionalStep} of ${functionalTotal}`
            : stage.role;

        return (
          <div
            key={stage.key}
            className={`rounded-xl border px-2.5 py-2 text-left transition ${
              isCurrent
                ? "border-sky-300 bg-sky-50/90 shadow-xs dark:border-cyan-400/60 dark:bg-cyan-500/10 dark:shadow-[0_0_20px_rgba(34,211,238,0.12)]"
                : isCompleted
                  ? "border-emerald-200 bg-emerald-50/80 dark:border-emerald-500/30 dark:bg-emerald-500/10"
                  : "border-slate-200 bg-slate-50/90 opacity-75 dark:border-slate-800 dark:bg-slate-950/60 dark:opacity-65"
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span
                className={`text-[10px] font-semibold uppercase tracking-wider ${
                  isCurrent
                    ? "text-sky-700 dark:text-cyan-300"
                    : isCompleted
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-slate-500"
                }`}
              >
                {isCompleted ? "Passed" : isCurrent ? "Active Gate" : `Gate ${index + 1}`}
              </span>
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isCurrent
                    ? "bg-sky-600 dark:bg-cyan-400"
                    : isCompleted
                      ? "bg-emerald-600 dark:bg-emerald-400"
                      : "bg-slate-300 dark:bg-slate-700"
                }`}
              />
            </div>
            <p className="mt-1 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
              {stage.label}
            </p>
            <p className="truncate text-[11px] text-slate-600 dark:text-slate-400">
              {roleLabel}
            </p>
          </div>
        );
      })}
    </div>
  );
}

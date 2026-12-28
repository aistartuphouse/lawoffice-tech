"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Loader2,
} from "lucide-react";
import type { MatterWorkspace } from "@/lib/domain/types";
import {
  daysUntil,
  formatDay,
  type ClientTask,
} from "@/lib/client/case-overview";

interface TasksSectionProps {
  matterId: string;
  tasks: ClientTask[];
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onAction: (task: ClientTask) => void;
  onViewAll: () => void;
}

const VISIBLE = 4;

const ACTION_LABEL: Record<ClientTask["action"], string> = {
  answer: "Answer now",
  upload: "Upload records",
  calendar: "View on calendar",
  steps: "See checklist",
};

function dueNote(task: ClientTask): string | null {
  const days = task.dueDate ? daysUntil(task.dueDate) : null;
  if (days === null || task.completed) return null;
  if (days < 0) return days === -1 ? "1 day overdue" : `${-days} days overdue`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return days <= 7 ? `Due in ${days} days` : null;
}

export function TasksSection({
  matterId,
  tasks,
  onWorkspaceUpdated,
  onAction,
  onViewAll,
}: TasksSectionProps) {
  const [open, setOpen] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openCount = tasks.filter((t) => !t.completed).length;
  const visible = tasks.slice(0, VISIBLE);

  async function toggle(task: ClientTask) {
    setBusyKey(task.key);
    setError(null);
    try {
      const isStep = task.kind === "step";
      const res = await fetch(
        isStep
          ? `/api/matters/${matterId}/next-steps`
          : `/api/matters/${matterId}/deadlines/${task.sourceId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(isStep ? { stepId: task.sourceId } : {}),
            completed: !task.completed,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.workspace) {
        setError(data.error || "Could not update that task. Please try again.");
        return;
      }
      onWorkspaceUpdated(data.workspace);
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section className="cp-section" aria-labelledby="cp-tasks-title">
      <h2 id="cp-tasks-title" className="cp-collapse-head">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="cp-tasks-body"
          onClick={() => setOpen((v) => !v)}
        >
          Tasks &amp; Deadlines
          <span>{openCount > 0 ? `${openCount} open` : "All done"}</span>
          <ChevronDown
            className={`cp-chevron${open ? " open" : ""}`}
            aria-hidden="true"
          />
        </button>
      </h2>
      <div id="cp-tasks-body" className={`lot-accordion${open ? " open" : ""}`}>
        <div className="lot-accordion-inner">
          {error && (
            <p role="alert" className="cp-inline-error">
              {error}
            </p>
          )}
          {tasks.length === 0 ? (
            <p className="cp-quiet">Nothing for you to do right now.</p>
          ) : (
            <ul className="cp-tasks">
              {visible.map((task) => {
                const note = dueNote(task);
                return (
                  <li
                    key={task.key}
                    className={`cp-task ${task.urgency}${task.completed ? " done" : ""}`}
                  >
                    {task.canComplete ? (
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={task.completed}
                        aria-label={`Mark "${task.title}" ${task.completed ? "not done" : "done"}`}
                        disabled={busyKey !== null}
                        onClick={() => void toggle(task)}
                        className="cp-task-check"
                      >
                        {busyKey === task.key ? (
                          <Loader2 className="h-5 w-5 animate-spin" />
                        ) : task.completed ? (
                          <CheckCircle2 className="h-5 w-5" />
                        ) : (
                          <Circle className="h-5 w-5" />
                        )}
                      </button>
                    ) : (
                      <span
                        className="cp-task-check static"
                        title={
                          task.kind === "deadline"
                            ? "Tracked by your legal team"
                            : undefined
                        }
                      >
                        {task.completed ? (
                          <CheckCircle2 className="h-5 w-5" aria-label="Done" />
                        ) : (
                          <Clock
                            className="h-5 w-5"
                            aria-label={
                              task.kind === "deadline"
                                ? "Tracked by your legal team"
                                : "Waiting for you"
                            }
                          />
                        )}
                      </span>
                    )}
                    <div className="cp-task-body">
                      <p className="cp-task-title">{task.title}</p>
                      {task.awaitingReview && (
                        <p className="cp-task-detail">
                          You suggested this date. Waiting for your legal team to confirm.
                        </p>
                      )}
                      {!task.completed && (
                        <button
                          type="button"
                          onClick={() => onAction(task)}
                          aria-label={`${ACTION_LABEL[task.action]}: ${task.title}`}
                          className="cp-link"
                        >
                          {ACTION_LABEL[task.action]}
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    {task.dueDate && (
                      <p className="cp-task-due">
                        <span>{formatDay(task.dueDate)}</span>
                        {note && <small>{note}</small>}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <button type="button" onClick={onViewAll} className="cp-link cp-tasks-all">
            {tasks.length > VISIBLE
              ? `View all ${tasks.length} tasks and dates`
              : "Open tasks and calendar"}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}

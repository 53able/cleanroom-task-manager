import { type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  type Bucket,
  errorMessage,
  getKanbanView,
  holdAuthRedirect,
  type Label,
  PRIORITIES,
  type Task,
  type View,
} from "../api";
import { fromDateInput, toDateInput } from "../dates";
import { LabelPicker } from "./LabelPicker";

const FOCUSABLE = "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])";

/** Task editor dialog. The parent reloads its list in onClose (once), whether or not anything was saved. */
export function TaskDetail({ taskId, projectId, onClose }: { taskId: number; projectId: number; onClose: () => void }) {
  const [task, setTask] = useState<Task | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [due, setDue] = useState("");
  // The date input value as loaded; due_date is only sent when the input differs, so a time set elsewhere survives.
  const [initialDue, setInitialDue] = useState("");
  const [priority, setPriority] = useState(0);
  const [bucketId, setBucketId] = useState(0);
  const [labels, setLabels] = useState<Label[]>([]);
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  // A 401 inside the dialog must not unmount it with the user's input; the login redirect waits until close (W2).
  useEffect(() => holdAuthRedirect(), []);

  // Focus the title on open and give focus back to the opener on close (W3).
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    titleRef.current?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const t = await api.get<Task>(`/tasks/${taskId}`);
        if (cancelled) return;
        setTask(t);
        setTitle(t.title);
        setDescription(t.description ?? "");
        setDue(toDateInput(t.due_date));
        setInitialDue(toDateInput(t.due_date));
        setPriority(t.priority);
        setBucketId(t.bucket_id);
        setLabels(t.labels ?? []);
        const v = await getKanbanView(projectId);
        const b = await api.get<Bucket[]>(`/projects/${projectId}/views/${v.id}/buckets`);
        if (cancelled) return;
        setView(v);
        setBuckets(b ?? []);
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [taskId, projectId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  // Keep Tab / Shift+Tab inside the dialog.
  function trapTab(e: ReactKeyboardEvent<HTMLElement>) {
    if (e.key !== "Tab" || !dialogRef.current) return;
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  const showError = useCallback((m: string) => setError(m), []);

  async function save() {
    if (!task) return;
    setError("");
    setSaving(true);
    try {
      await api.post(`/tasks/${task.id}`, {
        title,
        description,
        ...(due !== initialDue ? { due_date: fromDateInput(due) } : {}),
        priority,
        done: task.done,
      });
      if (view && bucketId !== task.bucket_id) {
        await api.post(`/projects/${projectId}/views/${view.id}/buckets/${bucketId}/tasks`, {
          task_id: task.id,
          bucket_id: bucketId,
          project_view_id: view.id,
        });
      }
      onClose();
    } catch (e) {
      // 入力内容は state に残したまま、エラーだけ表示する (AC22)
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="overlay">
      <section
        ref={dialogRef}
        className="detail"
        role="dialog"
        aria-modal="true"
        aria-label="タスク詳細"
        onKeyDown={trapTab}
      >
        <h1>{task?.identifier ?? ""} タスク詳細</h1>
        <label htmlFor="task-title">タイトル</label>
        <input id="task-title" ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} />

        <label htmlFor="task-description">説明</label>
        <textarea id="task-description" value={description} onChange={(e) => setDescription(e.target.value)} />

        <label htmlFor="task-due">期限</label>
        <input id="task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />

        <label htmlFor="task-priority">優先度</label>
        <select id="task-priority" value={priority} onChange={(e) => setPriority(Number(e.target.value))}>
          {PRIORITIES.map((p, i) => (
            <option key={p} value={i}>
              {p}
            </option>
          ))}
        </select>

        <label htmlFor="task-bucket">列</label>
        <select id="task-bucket" value={bucketId} onChange={(e) => setBucketId(Number(e.target.value))}>
          {buckets.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
        </select>

        {task && <LabelPicker taskId={task.id} labels={labels} onChange={setLabels} onError={showError} />}

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="detail-actions">
          <button type="button" id="task-save" className="primary" onClick={save} disabled={saving || !task}>
            保存
          </button>
          <button type="button" id="task-close" onClick={onClose} disabled={saving}>
            閉じる
          </button>
        </div>
      </section>
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import {
  api,
  type Bucket,
  EMPTY_DATE,
  errorMessage,
  getKanbanView,
  isEmptyDate,
  type Label,
  PRIORITIES,
  type Task,
  type View,
} from "../api";
import { LabelPicker } from "./LabelPicker";

export function TaskDetail({
  taskId,
  projectId,
  onClose,
  onSaved,
}: {
  taskId: number;
  projectId: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [task, setTask] = useState<Task | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState(0);
  const [bucketId, setBucketId] = useState(0);
  const [labels, setLabels] = useState<Label[]>([]);
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const t = await api.get<Task>(`/tasks/${taskId}`);
        if (cancelled) return;
        setTask(t);
        setTitle(t.title);
        setDescription(t.description ?? "");
        setDue(isEmptyDate(t.due_date) ? "" : t.due_date.slice(0, 10));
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
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const showError = useCallback((m: string) => setError(m), []);

  async function save() {
    if (!task) return;
    setError("");
    setSaving(true);
    try {
      await api.post(`/tasks/${task.id}`, {
        title,
        description,
        due_date: due ? `${due}T00:00:00Z` : EMPTY_DATE,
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
      onSaved();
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
      <section className="detail" role="dialog" aria-modal="true" aria-label="タスク詳細">
        <h1>{task?.identifier ?? ""} タスク詳細</h1>
        <label htmlFor="task-title">タイトル</label>
        <input id="task-title" value={title} onChange={(e) => setTitle(e.target.value)} />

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
          <button type="button" id="task-close" onClick={onClose}>
            閉じる
          </button>
        </div>
      </section>
    </div>
  );
}

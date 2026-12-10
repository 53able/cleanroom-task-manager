import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api, errorMessage, getAll, getListView, type Project, type Task } from "../api";
import { ProjectHeader } from "../components/ProjectHeader";
import { TaskDetail } from "../components/TaskDetail";
import { TaskRow } from "../components/TaskRow";

export function ProjectList({ projectId }: { projectId: number }) {
  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, view] = await Promise.all([api.get<Project>(`/projects/${projectId}`), getListView(projectId)]);
      setProject(p);
      setTasks(await getAll<Task>(`/projects/${projectId}/views/${view.id}/tasks`));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [projectId]);
  useEffect(() => {
    load();
  }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    // Ignore Enter/clicks while a create is in flight so one input cannot create two tasks (W1).
    if (busy || !title.trim()) return;
    setError("");
    setBusy(true);
    try {
      const t = await api.put<Task>(`/projects/${projectId}/tasks`, { title: title.trim() });
      setTasks((prev) => [...prev, t]);
      setTitle("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(t: Task) {
    setError("");
    try {
      const updated = await api.post<Task>(`/tasks/${t.id}`, {
        title: t.title,
        description: t.description,
        due_date: t.due_date,
        priority: t.priority,
        done: !t.done,
      });
      setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, ...updated } : x)));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section>
      <ProjectHeader projectId={projectId} title={project?.title ?? ""} tab="list" />
      <form className="inline-form" onSubmit={add}>
        <input
          id="new-task-title"
          aria-label="新しいタスク"
          placeholder="新しいタスクを入力して Enter"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit" id="add-task" className="primary" disabled={busy}>
          追加
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {tasks.length === 0 ? (
        <p className="empty">タスクがありません</p>
      ) : (
        <ul className="task-list">
          {tasks.map((t) => (
            <TaskRow key={t.id} task={t} onToggle={toggle} onOpen={(x) => setOpenId(x.id)} />
          ))}
        </ul>
      )}
      {openId !== null && (
        <TaskDetail
          taskId={openId}
          projectId={projectId}
          onClose={() => {
            setOpenId(null);
            load();
          }}
        />
      )}
    </section>
  );
}

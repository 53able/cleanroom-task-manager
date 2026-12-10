import { useCallback, useEffect, useState } from "react";
import { api, type Bucket, errorMessage, getKanbanView, type Project, type View } from "../api";
import { KanbanColumn } from "../components/KanbanColumn";
import { ProjectHeader } from "../components/ProjectHeader";
import { TaskDetail } from "../components/TaskDetail";

export function ProjectKanban({ projectId }: { projectId: number }) {
  const [project, setProject] = useState<Project | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, v] = await Promise.all([api.get<Project>(`/projects/${projectId}`), getKanbanView(projectId)]);
      setProject(p);
      setView(v);
      setBuckets((await api.get<Bucket[]>(`/projects/${projectId}/views/${v.id}/tasks`)) ?? []);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [projectId]);
  useEffect(() => {
    load();
  }, [load]);

  async function move(taskId: number, bucketId: number) {
    if (!view) return;
    const from = buckets.find((b) => (b.tasks ?? []).some((t) => t.id === taskId));
    if (!from || from.id === bucketId) return;
    setError("");
    try {
      await api.post(`/projects/${projectId}/views/${view.id}/buckets/${bucketId}/tasks`, {
        task_id: taskId,
        bucket_id: bucketId,
        project_view_id: view.id,
      });
    } catch (e) {
      setError(errorMessage(e));
    }
    // done 連動はサーバー側で決まるので、成否に関わらず取得し直す
    await load();
  }

  return (
    <section>
      <ProjectHeader projectId={projectId} title={project?.title ?? ""} tab="kanban" />
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="kanban">
        {buckets.map((b) => (
          <KanbanColumn
            key={b.id}
            bucket={b}
            isDone={b.id === view?.done_bucket_id}
            onDropTask={move}
            onOpen={(t) => setOpenId(t.id)}
          />
        ))}
      </div>
      {openId !== null && (
        <TaskDetail
          taskId={openId}
          projectId={projectId}
          onClose={() => {
            setOpenId(null);
            load();
          }}
          onSaved={load}
        />
      )}
    </section>
  );
}

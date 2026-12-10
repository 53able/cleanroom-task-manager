import { useState } from "react";
import { type Bucket, isEmptyDate, PRIORITIES, type Task } from "../api";
import { formatDue } from "./TaskRow";

export const DRAG_TYPE = "text/x-task-id";

export function KanbanColumn({
  bucket,
  isDone,
  onDropTask,
  onOpen,
}: {
  bucket: Bucket;
  isDone: boolean;
  onDropTask: (taskId: number, bucketId: number) => void;
  onOpen: (t: Task) => void;
}) {
  const [over, setOver] = useState(false);
  const tasks = bucket.tasks ?? [];
  return (
    <section
      className={`kanban-col${over ? " drag-over" : ""}`}
      data-bucket-id={bucket.id}
      aria-label={bucket.title}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = Number(e.dataTransfer.getData(DRAG_TYPE));
        if (id) onDropTask(id, bucket.id);
      }}
    >
      <h2>
        <span>{bucket.title}</span>
        <span className="count">{tasks.length}</span>
      </h2>
      {tasks.map((t) => {
        const done = t.done || isDone;
        return (
          <article
            key={t.id}
            className={`card${done ? " done" : ""}`}
            data-task-id={t.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_TYPE, String(t.id));
              e.dataTransfer.effectAllowed = "move";
            }}
          >
            <button type="button" className="task-title" onClick={() => onOpen(t)}>
              {t.title}
            </button>
            <div className="card-meta">
              {t.priority > 0 && <span className={`prio p${t.priority}`}>{PRIORITIES[t.priority]}</span>}
              {!isEmptyDate(t.due_date) && <span className="due">{formatDue(t.due_date)}</span>}
              {(t.labels ?? []).map((l) => (
                <span key={l.id} className="chip">
                  {l.title}
                </span>
              ))}
            </div>
          </article>
        );
      })}
    </section>
  );
}

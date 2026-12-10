import { isEmptyDate, PRIORITIES, type Task } from "../api";

export function formatDue(s: string): string {
  const d = new Date(s);
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

export function TaskRow({
  task,
  onToggle,
  onOpen,
}: {
  task: Task;
  onToggle: (t: Task) => void;
  onOpen: (t: Task) => void;
}) {
  const overdue = !task.done && !isEmptyDate(task.due_date) && new Date(task.due_date) < new Date();
  return (
    <li className={`task-row${task.done ? " done" : ""}`} data-task-id={task.id}>
      <input type="checkbox" checked={task.done} aria-label={task.title} onChange={() => onToggle(task)} />
      <span className="task-id">{task.identifier}</span>
      <button type="button" className="task-title" onClick={() => onOpen(task)}>
        {task.title}
      </button>
      <span className="chips">
        {(task.labels ?? []).map((l) => (
          <span key={l.id} className="chip">
            {l.title}
          </span>
        ))}
      </span>
      {task.priority > 0 && <span className={`prio p${task.priority}`}>{PRIORITIES[task.priority]}</span>}
      {!isEmptyDate(task.due_date) && (
        <span className={`due${overdue ? " overdue" : ""}`}>{formatDue(task.due_date)}</span>
      )}
    </li>
  );
}

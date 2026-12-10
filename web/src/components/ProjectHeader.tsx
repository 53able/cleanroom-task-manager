export function ProjectHeader({ projectId, title, tab }: { projectId: number; title: string; tab: "list" | "kanban" }) {
  return (
    <>
      <div className="page-head">
        <h1>{title}</h1>
      </div>
      <nav className="tabs" aria-label="表示切り替え">
        <a href={`#/projects/${projectId}/list`} className={`tab${tab === "list" ? " active" : ""}`}>
          リスト
        </a>
        <a href={`#/projects/${projectId}/kanban`} className={`tab${tab === "kanban" ? " active" : ""}`}>
          カンバン
        </a>
      </nav>
    </>
  );
}

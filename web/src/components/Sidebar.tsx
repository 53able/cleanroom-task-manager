import { useCallback, useEffect, useState } from "react";
import { clearToken, getAll, type Project } from "../api";
import { navigate, useRoute } from "../router";

export const PROJECTS_CHANGED = "projects-changed";

export function Sidebar() {
  const route = useRoute();
  const [projects, setProjects] = useState<Project[]>([]);

  const load = useCallback(async () => {
    try {
      setProjects(await getAll<Project>("/projects"));
    } catch {
      // 401 は api.ts がログイン画面へ戻す。それ以外は一覧を空のままにする。
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(PROJECTS_CHANGED, load);
    return () => window.removeEventListener(PROJECTS_CHANGED, load);
  }, [load]);

  function logout() {
    clearToken();
    window.dispatchEvent(new Event("auth-changed"));
    navigate("/login");
  }

  const activeId = route.name === "list" || route.name === "kanban" ? route.id : null;

  return (
    <aside className="sidebar">
      <a className="brand" href="#/">
        Cleanroom Tasks
      </a>
      <nav aria-label="プロジェクト">
        <h2>プロジェクト</h2>
        <ul className="project-nav">
          {projects.map((p) => (
            <li key={p.id}>
              <a href={`#/projects/${p.id}/list`} className={activeId === p.id ? "active" : ""}>
                {p.title}
              </a>
            </li>
          ))}
        </ul>
        <a className="side-link" href="#/">
          新しいプロジェクト
        </a>
      </nav>
      <div className="sidebar-bottom">
        <a className={`side-link${route.name === "labels" ? " active" : ""}`} href="#/labels">
          ラベル
        </a>
        <button type="button" className="side-link as-button" onClick={logout}>
          ログアウト
        </button>
      </div>
    </aside>
  );
}

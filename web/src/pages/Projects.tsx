import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api, errorMessage, type Project } from "../api";
import { PROJECTS_CHANGED } from "../components/Sidebar";
import { navigate } from "../router";

export function Projects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setProjects((await api.get<Project[]>("/projects")) ?? []);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError("");
    try {
      const p = await api.put<Project>("/projects", { title: title.trim() });
      setTitle("");
      window.dispatchEvent(new Event(PROJECTS_CHANGED));
      navigate(`/projects/${p.id}/list`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section>
      <h1>プロジェクト</h1>
      <form className="inline-form" onSubmit={create}>
        <input
          id="new-project-title"
          aria-label="新しいプロジェクト名"
          placeholder="新しいプロジェクト名"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit" id="create-project" className="primary">
          作成
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {projects.length === 0 && !error && <p className="empty">プロジェクトがありません</p>}
      <div className="project-grid">
        {projects.map((p) => (
          <a key={p.id} className="project-card" href={`#/projects/${p.id}/list`}>
            {p.title}
          </a>
        ))}
      </div>
    </section>
  );
}

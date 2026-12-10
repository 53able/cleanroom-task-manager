import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { getToken } from "./api";
import { Layout } from "./components/Layout";
import { Labels } from "./pages/Labels";
import { Login } from "./pages/Login";
import { ProjectKanban } from "./pages/ProjectKanban";
import { ProjectList } from "./pages/ProjectList";
import { Projects } from "./pages/Projects";
import { navigate, useRoute } from "./router";
import "./styles.css";

function App() {
  const route = useRoute();
  const [authed, setAuthed] = useState(() => getToken() !== null);

  useEffect(() => {
    const on = () => setAuthed(getToken() !== null);
    window.addEventListener("auth-changed", on);
    return () => window.removeEventListener("auth-changed", on);
  }, []);

  const isAuthPage = route.name === "login" || route.name === "register";
  useEffect(() => {
    if (!authed && !isAuthPage) navigate("/login");
    else if (authed && isAuthPage) navigate("/");
  }, [authed, isAuthPage]);

  if (!authed) {
    if (route.name === "register") return <Login mode="register" />;
    return <Login mode="login" />;
  }
  if (isAuthPage) return null;

  return (
    <Layout>
      {route.name === "projects" && <Projects />}
      {route.name === "list" && <ProjectList key={route.id} projectId={route.id} />}
      {route.name === "kanban" && <ProjectKanban key={route.id} projectId={route.id} />}
      {route.name === "labels" && <Labels />}
      {route.name === "notfound" && <p className="empty">ページが見つかりません</p>}
    </Layout>
  );
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

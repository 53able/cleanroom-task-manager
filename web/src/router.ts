import { useEffect, useState } from "react";

export type Route =
  | { name: "login" }
  | { name: "register" }
  | { name: "projects" }
  | { name: "list"; id: number }
  | { name: "kanban"; id: number }
  | { name: "labels" }
  | { name: "notfound" };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, "") || "/";
  if (path === "/login") return { name: "login" };
  if (path === "/register") return { name: "register" };
  if (path === "/") return { name: "projects" };
  if (path === "/labels") return { name: "labels" };
  const m = path.match(/^\/projects\/(\d+)\/(list|kanban)$/);
  if (m) return { name: m[2] as "list" | "kanban", id: Number(m[1]) };
  return { name: "notfound" };
}

export function navigate(path: string) {
  window.location.hash = `#${path}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

import { type FormEvent, useEffect, useState } from "react";
import { api, errorMessage, setToken } from "../api";

export function Login({ mode }: { mode: "login" | "register" }) {
  const isRegister = mode === "register";
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  // App renders <Login> at the same place for both modes, so state survives a mode switch: drop the old error,
  // and keep the "registered" notice only on the login screen (N2).
  useEffect(() => {
    setError("");
    if (mode === "register") setNotice("");
  }, [mode]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      if (isRegister) {
        await api.post("/register", { username, email, password });
        // 登録後はログイン画面へ遷移し、登録できたことを知らせる。
        setNotice("登録しました。ログインしてください");
        window.location.hash = "#/login";
        return;
      }
      const res = await api.post<{ token: string }>("/login", { username, password });
      setToken(res.token);
      window.dispatchEvent(new Event("auth-changed"));
      window.location.hash = "#/";
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <h1>{isRegister ? "アカウント登録" : "ログイン"}</h1>
        <label htmlFor="username">ユーザー名</label>
        <input
          id="username"
          name="username"
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        {isRegister && (
          <>
            <label htmlFor="email">メールアドレス</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </>
        )}
        <label htmlFor="password">パスワード</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={isRegister ? "new-password" : "current-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {notice && !isRegister && (
          <p role="status" className="notice">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button type="submit" id="auth-submit" className="primary" disabled={busy}>
          {isRegister ? "登録" : "ログイン"}
        </button>
        <p className="auth-switch">
          {isRegister ? <a href="#/login">ログインへ戻る</a> : <a href="#/register">アカウントを作成</a>}
        </p>
      </form>
    </main>
  );
}

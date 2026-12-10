import { type FormEvent, useCallback, useEffect, useState } from "react";
import { api, errorMessage, type Label } from "../api";

export function Labels() {
  const [labels, setLabels] = useState<Label[]>([]);
  const [title, setTitle] = useState("");
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setLabels((await api.get<Label[]>("/labels")) ?? []);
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
      await api.put("/labels", { title: title.trim() });
      setTitle("");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function update(l: Label) {
    const next = (edits[l.id] ?? l.title).trim();
    setError("");
    try {
      await api.put(`/labels/${l.id}`, { title: next });
      setEdits(({ [l.id]: _, ...rest }) => rest);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function remove(l: Label) {
    setError("");
    try {
      await api.delete(`/labels/${l.id}`);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section>
      <h1>ラベル</h1>
      <form className="inline-form" onSubmit={create}>
        <input
          id="new-label-title"
          aria-label="新しいラベル名"
          placeholder="新しいラベル名"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit" className="primary">
          作成
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {labels.length === 0 ? (
        <p className="empty">ラベルがありません</p>
      ) : (
        <ul className="label-table">
          {labels.map((l) => (
            <li key={l.id}>
              <input
                type="text"
                aria-label={`ラベル名 ${l.title}`}
                value={edits[l.id] ?? l.title}
                onChange={(e) => setEdits({ ...edits, [l.id]: e.target.value })}
              />
              <button type="button" onClick={() => update(l)}>
                保存
              </button>
              <button type="button" className="danger" onClick={() => remove(l)}>
                削除
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

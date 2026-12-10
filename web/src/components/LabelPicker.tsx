import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import { api, errorMessage, getAll, type Label } from "../api";

export function LabelPicker({
  taskId,
  labels,
  onChange,
  onError,
}: {
  taskId: number;
  labels: Label[];
  onChange: Dispatch<SetStateAction<Label[]>>;
  onError: (message: string) => void;
}) {
  const [all, setAll] = useState<Label[]>([]);
  const [selected, setSelected] = useState("");
  const [newTitle, setNewTitle] = useState("");
  // Guards create-and-attach against a double Enter creating the same label twice (re-review #1).
  const creating = useRef(false);

  useEffect(() => {
    getAll<Label>("/labels")
      .then(setAll)
      .catch((e) => onError(errorMessage(e)));
  }, [onError]);

  const available = all.filter((l) => !labels.some((x) => x.id === l.id));

  async function attach(label: Label) {
    await api.put(`/tasks/${taskId}/labels`, { label_id: label.id });
    // Functional update: consecutive attaches must not overwrite each other with a stale `labels` (N1).
    onChange((prev) => (prev.some((x) => x.id === label.id) ? prev : [...prev, label]));
  }

  async function addSelected() {
    const label = all.find((l) => String(l.id) === selected);
    if (!label) return;
    try {
      await attach(label);
      // Only clear if the user has not picked another label while the request was in flight.
      setSelected((s) => (s === String(label.id) ? "" : s));
    } catch (e) {
      onError(errorMessage(e));
    }
  }

  async function createAndAttach() {
    const title = newTitle.trim();
    if (!title || creating.current) return;
    creating.current = true;
    try {
      const created = await api.put<Label>("/labels", { title });
      setAll((prev) => [...prev, created]);
      await attach(created);
      setNewTitle("");
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      creating.current = false;
    }
  }

  async function remove(label: Label) {
    try {
      await api.delete(`/tasks/${taskId}/labels/${label.id}`);
      onChange((prev) => prev.filter((x) => x.id !== label.id));
    } catch (e) {
      onError(errorMessage(e));
    }
  }

  return (
    <fieldset className="label-picker">
      <legend>ラベル</legend>
      <div className="chips" data-testid="task-labels">
        {labels.map((l) => (
          <span key={l.id} className="chip">
            {l.title}
            <button type="button" aria-label={`ラベル ${l.title} を外す`} onClick={() => remove(l)}>
              ×
            </button>
          </span>
        ))}
        {labels.length === 0 && <span className="empty">ラベルなし</span>}
      </div>
      <div className="row">
        <select
          id="label-select"
          aria-label="既存のラベル"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
        >
          <option value="">ラベルを選択</option>
          {available.map((l) => (
            <option key={l.id} value={l.id}>
              {l.title}
            </option>
          ))}
        </select>
        <button type="button" id="label-add" onClick={addSelected}>
          追加
        </button>
      </div>
      <div className="row">
        <input
          id="new-label-title"
          aria-label="新しいラベル名"
          placeholder="新しいラベル名"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              createAndAttach();
            }
          }}
        />
        <button type="button" id="label-create" onClick={createAndAttach}>
          作成
        </button>
      </div>
    </fieldset>
  );
}

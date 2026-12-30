// "Done: <task>" with Undo, at the bottom of the window for 3 seconds after a task is ticked off (Trash.swift DoneToast).
import { useEffect } from "react";
import { CircleCheck } from "lucide-react";
import { useWorkspace } from "@/store/workspace";

const editing = (el: Element | null) => !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable);

export function DoneToast() {
  const id = useWorkspace((s) => s.justDone);
  const task = useWorkspace((s) => (id ? s.ws.tasks.find((t) => t.id === id) : undefined));
  const undo = useWorkspace((s) => s.undoDone);
  useEffect(() => {
    if (!id) return;
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z" && !editing(document.activeElement)) { e.preventDefault(); undo(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [id, undo]);
  if (!id || !task) return null;
  return (
    <div className="tk-donetoast" role="status">
      <CircleCheck size={16} color="#fff" fill="var(--t-green)" />
      <span className="one">Done: {task.title}</span>
      <button type="button" onClick={undo} title="Undo (Ctrl+Z)">Undo</button>
    </div>
  );
}

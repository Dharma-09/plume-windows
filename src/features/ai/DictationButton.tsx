import { useEffect } from "react";
import { AudioLines, Mic } from "lucide-react";
import { cx, toast } from "@/ui";
import { useVoiceInput } from "./dictation";
import "./ai.css";

/**
 * The microphone beside a text box: the words fill the box as you speak (`onText`), and after a short pause what was said is
 * sent (`onDone`). Click again to send now. Errors go to `onError`, or to a toast.
 */
export function DictationButton({ onText, onDone, onError, onListening, disabled, size = 30, title, shortcut = false }: {
  onText?: (text: string) => void;
  onDone?: (text: string) => void;
  onError?: (message: string | null) => void;
  onListening?: (on: boolean) => void;
  disabled?: boolean;
  size?: number;
  title?: string;
  /** Ctrl+Shift+D toggles it (one button per window should take this). */
  shortcut?: boolean;
}) {
  const voice = useVoiceInput();
  useEffect(() => { onListening?.(voice.listening); }, [voice.listening, onListening]);
  useEffect(() => {
    if (onError) onError(voice.error);
    else if (voice.error) toast(voice.error, { ms: 6000 });
  }, [voice.error, onError]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (shortcut && e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "d" && !disabled) {
        e.preventDefault();
        voice.toggle((t) => onText?.(t), (t) => onDone?.(t));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [voice, disabled, onText, onDone, shortcut]);
  const label = voice.listening ? "Stop listening" : "Talk to Plume";
  return (
    <button type="button" className={cx("ai-mic", voice.listening && "on")} disabled={disabled} aria-label={label}
      title={title ?? (voice.listening ? "Listening… pause to send, or click to send now" : "Talk to Plume: say what you want, like “set up a meeting with Sam tomorrow at 3” (Ctrl+Shift+D)")}
      style={{ width: size, height: size }}
      onClick={() => voice.toggle((t) => onText?.(t), (t) => onDone?.(t))}>
      {voice.listening ? <AudioLines size={size * 0.55} /> : <Mic size={size * 0.55} />}
    </button>
  );
}

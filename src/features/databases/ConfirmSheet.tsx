// A destructive confirmation with a title and a line of explanation (the Mac's .alert with a message).
import { Button, Sheet } from "@/ui";

export function ConfirmSheet({ title, message, ok, onOk, onCancel }: { title: string; message?: string; ok: string; onOk: () => void; onCancel: () => void }) {
  return (
    <Sheet width={400} onClose={onCancel} footer={<><Button onClick={onCancel}>Cancel</Button><Button variant="danger" autoFocus onClick={onOk}>{ok}</Button></>}>
      <p style={{ margin: "14px 0 4px", fontWeight: 600 }}>{title}</p>
      {message && <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>{message}</p>}
    </Sheet>
  );
}

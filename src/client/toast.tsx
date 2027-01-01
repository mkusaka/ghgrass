import { useLayoutEffect, useRef, useState } from "hono/jsx/dom";

import { Icon } from "../icons";

type Toast = { id: number; message: string; tone: "success" | "error" };

export function useToast() {
  const [toast, setToast] = useState<Toast>();
  const timer = useRef<number | undefined>(undefined);
  const sequence = useRef(0);
  useLayoutEffect(() => () => clearTimeout(timer.current), []);

  function notify(message: string, tone: Toast["tone"] = "success") {
    clearTimeout(timer.current);
    setToast({ id: ++sequence.current, message, tone });
    timer.current = window.setTimeout(() => setToast(undefined), 3200);
  }
  return { toast, notify };
}

export function Toaster({ toast }: { toast?: Toast }) {
  return (
    <div class="toast-viewport" role="status" aria-live="polite" aria-atomic="true">
      {toast && (
        <div class="toast" data-tone={toast.tone} key={toast.id}>
          <Icon name={toast.tone === "success" ? "check" : "error"} />{toast.message}
        </div>
      )}
    </div>
  );
}

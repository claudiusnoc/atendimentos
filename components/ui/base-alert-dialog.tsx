import React, { useEffect, useRef, useState } from "react";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { TriangleAlert } from "lucide-react";

type Request = { site: string; finish: (remove: boolean) => void };

export function RowRemovalDialog() {
  const [request, setRequest] = useState<Request | null>(null);
  const [open, setOpen] = useState(false);
  const confirmed = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const show = (event: Event) => {
      confirmed.current = false;
      setRequest((event as CustomEvent<Request>).detail);
      setOpen(true);
    };
    window.addEventListener("report:confirm-removal", show);
    return () => window.removeEventListener("report:confirm-removal", show);
  }, []);

  return <AlertDialog.Root open={open} onOpenChange={setOpen} onOpenChangeComplete={visible => {
    if (!visible && request) {
      request.finish(confirmed.current);
      setRequest(null);
    }
  }}>
    <AlertDialog.Portal>
      <AlertDialog.Backdrop className="removal-backdrop"/>
      <div className="removal-viewport">
        <AlertDialog.Popup className="removal-popup" initialFocus={cancel} finalFocus={false}>
          <span className="removal-symbol"><TriangleAlert size={22} aria-hidden="true"/></span>
          <AlertDialog.Title>Remover este atendimento?</AlertDialog.Title>
          <AlertDialog.Description>
            {request?.site ? <><strong>{request.site}</strong> vai sair do relatório.</> : "Esta linha vai sair do relatório."}
            {" Você pode desfazer com "}<kbd>Ctrl</kbd> + <kbd>Z</kbd>.
          </AlertDialog.Description>
          <footer>
            <AlertDialog.Close ref={cancel}>Cancelar</AlertDialog.Close>
            <AlertDialog.Close className="removal-confirm" onClick={() => { confirmed.current = true; }}>Remover linha</AlertDialog.Close>
          </footer>
        </AlertDialog.Popup>
      </div>
    </AlertDialog.Portal>
  </AlertDialog.Root>;
}

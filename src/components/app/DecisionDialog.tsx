import { useEffect, useState, useRef } from "react";
import type { Question } from "@/lib/decision";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
export function DecisionDialog() {
  const [q, set] = useState<Question>();
  const [paused, pause] = useState(false);
  const ref = useRef<Question | undefined>(undefined);
  useEffect(() => {
    function ask(e: Event) {
      const question = (e as CustomEvent<Question>).detail;
      e.preventDefault();
      if (ref.current) {
        question.resolve(false);
        return;
      }
      ref.current = question;
      pause(false);
      set(question);
    }
    window.addEventListener("carblock:decision", ask);
    return () => {
      window.removeEventListener("carblock:decision", ask);
      ref.current?.resolve(false);
      ref.current = undefined;
    };
  }, []);
  function finish(yes: boolean) {
    const current = ref.current;
    ref.current = undefined;
    set(undefined);
    current?.resolve(yes);
  }
  if (!q) return null;
  return (
    <AlertDialog
      open
      onOpenChange={(v) => {
        if (!v) finish(false);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{q.title}</AlertDialogTitle>
          <AlertDialogDescription className="whitespace-pre-line break-words">
            {q.detail}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {paused && (
          <p role="alert" className="rounded-md bg-amber-100 p-3 text-sm text-amber-950">
            Registro pausado. Envie o pedido à operadora agora. Só confirme depois do envio. Você
            pode voltar sem alterar a linha.
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel
            onClick={(e) => {
              if (q.carrier && !paused) {
                e.preventDefault();
                pause(true);
              }
            }}
          >
            {paused ? "Voltar sem registrar" : "Não"}
          </AlertDialogCancel>
          <Button type="button" onClick={() => finish(true)}>
            {q.carrier ? "Sim, já enviei" : "Sim"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

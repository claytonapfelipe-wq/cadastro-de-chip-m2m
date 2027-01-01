import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { managePinFn, recoverPinFn } from "@/lib/api/app.functions";
import type { AskPin } from "@/lib/api/pin-middleware";
import { acceptablePin, invalidPin } from "@/lib/pin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export function PinField({
  label,
  value,
  set,
}: {
  label: string;
  value: string;
  set: (v: string) => void;
}) {
  return (
    <label className="block space-y-1 text-sm font-medium">
      {label}
      <Input
        type="text"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        data-bwignore="true"
        data-1p-ignore
        data-lpignore="true"
        inputMode="numeric"
        maxLength={6}
        className="h-11 text-center text-lg tracking-[.6em]"
        placeholder="••••••"
        required
        minLength={6}
        value={"•".repeat(value.length)}
        onChange={(e) => {
          // Only the mask stays in the input. Keep untouched digits on both sides of the edit.
          const input = e.currentTarget;
          const raw = input.value;
          const end = input.selectionStart ?? raw.length;
          const left = raw.slice(0, end);
          const before = left.match(/^•*/)?.[0].length ?? 0;
          const digits = left.replace(/\D/g, "");
          const after = raw.length - end;
          const next = (value.slice(0, before) + digits + value.slice(value.length - after)).slice(
            0,
            6,
          );
          const caret = before + digits.length;
          input.value = "•".repeat(next.length);
          input.setSelectionRange(caret, caret);
          set(next);
        }}
      />
    </label>
  );
}

export function CodeCard({ code }: { code: string }) {
  const [feedback, setFeedback] = useState("");
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setFeedback("Código copiado!");
    } catch {
      setFeedback("Selecione o código acima e copie manualmente.");
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
      <h3 className="font-bold">Guarde sua chave de recuperação</h3>
      <p>
        Ela aparece só agora e permite recuperar sua conta de administrador. Guarde em um cofre
        pessoal fora deste computador. Não envie pelo chat.
      </p>
      <code className="block select-all break-all rounded-lg border bg-background p-3 font-mono">
        {code}
      </code>
      <Button
        type="button"
        variant="outline"
        className="w-full whitespace-normal h-auto"
        onClick={copyCode}
      >
        Copiar código de recuperação
      </Button>
      <p role="status" className="empty:hidden">
        {feedback}
      </p>
    </div>
  );
}

type Mode = "approve" | "change" | "reset" | "rotate";
type Request = { mode: Mode; target?: string; name?: string; ask?: AskPin };
export function showPinSettings(target?: string, name?: string) {
  window.dispatchEvent(
    new CustomEvent("carblock:pin-settings", {
      detail: { mode: target ? "reset" : "change", target, name },
    }),
  );
}
export function PinDialogs({ admin }: { admin: boolean }) {
  const [request, set] = useState<Request | null>(null);
  const pending = useRef<AskPin | null>(null);
  useEffect(() => {
    function settings(e: Event) {
      set((e as CustomEvent<Request>).detail);
    }
    function ask(e: Event) {
      const detail = (e as CustomEvent<AskPin>).detail;
      if (pending.current) return;
      e.preventDefault();
      pending.current = detail;
      set({ mode: "approve", ask: detail });
    }
    window.addEventListener("carblock:confirm", ask);
    window.addEventListener("carblock:pin-settings", settings);
    return () => {
      pending.current?.reject(new Error("Sessão encerrada."));
      window.removeEventListener("carblock:confirm", ask);
      window.removeEventListener("carblock:pin-settings", settings);
    };
  }, []);
  return request ? (
    <PinDialog
      request={request}
      admin={admin}
      close={() => {
        pending.current = null;
        set(null);
      }}
    />
  ) : null;
}
function PinDialog({
  request,
  admin,
  close,
}: {
  request: Request;
  admin: boolean;
  close: () => void;
}) {
  const manage = useServerFn(managePinFn);
  const [confirmed, proceed] = useState(request.mode !== "change");
  const [verified, verify] = useState(false);
  const [mode, change] = useState(request.mode);
  const [pin, setPin] = useState("");
  const [candidate, setCandidate] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const validChange =
    verified && acceptablePin(candidate) && candidate !== pin && candidate === repeat;
  async function validateCurrent() {
    setBusy(true);
    setError("");
    try {
      await manage({ data: { op: "verify_current", pin } });
      verify(true);
    } catch (err) {
      setPin("");
      setError(err instanceof Error ? err.message : invalidPin);
    } finally {
      setBusy(false);
    }
  }
  const title = {
    approve: "Confirme esta operação",
    change: "Trocar meu PIN",
    reset: "Redefinir PIN de colaborador",
    rotate: "Renovar chave de recuperação",
  }[mode];
  function cancel() {
    if (!busy && !code) {
      request.ask?.reject(new Error("Operação cancelada."));
      close();
    }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (mode === "approve") {
      request.ask?.resolve(pin);
      close();
      return;
    }
    if (mode === "change" && !validChange) {
      setError("Confirme os mesmos seis números, sem sequências ou repetições simples.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await manage({
        data:
          mode === "reset"
            ? { op: mode, target: request.target!, pin }
            : mode === "change"
              ? { op: mode, pin, candidate }
              : { op: mode, pin },
      });
      if (r.code) {
        setCode(r.code);
        return;
      }
      toast.success(
        mode === "reset"
          ? "O colaborador deverá criar um PIN ao entrar novamente."
          : "PIN alterado.",
      );
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : invalidPin);
    } finally {
      setBusy(false);
      setPin("");
      verify(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) cancel();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {mode === "reset"
              ? "As sessões de " +
                request.name +
                " serão invalidadas. Confirme a identidade da pessoa antes de liberar o novo cadastro."
              : mode === "rotate"
                ? "A chave anterior perderá a validade. Guarde a nova em um local seguro."
                : "Use seu PIN pessoal de seis números. Cinco erros bloqueiam o acesso por 15 minutos."}
          </DialogDescription>
        </DialogHeader>
        {!confirmed ? (
          <div className="space-y-4">
            <p>Deseja apagar o PIN atual e criar outro? A troca só acontece ao salvar.</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={cancel}>
                Não
              </Button>
              <Button onClick={() => proceed(true)}>Sim</Button>
            </div>
          </div>
        ) : code ? (
          <>
            <CodeCard code={code} />
            <Button onClick={close}>Guardei minha chave</Button>
          </>
        ) : (
          <form autoComplete="off" className="space-y-4" onSubmit={submit}>
            <fieldset disabled={busy}>
              <PinField
                label="Seu PIN atual"
                value={pin}
                set={(v) => {
                  setPin(v);
                  verify(false);
                  setError("");
                }}
              />
              {mode === "change" &&
                (verified ? (
                  <p className="text-sm text-primary">PIN atual confirmado</p>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-2"
                    disabled={pin.length !== 6}
                    onClick={validateCurrent}
                  >
                    Validar PIN atual
                  </Button>
                ))}
              {mode === "change" && (
                <>
                  <PinField label="Novo PIN" value={candidate} set={setCandidate} />
                  <PinField label="Repita o novo PIN" value={repeat} set={setRepeat} />
                </>
              )}
              {mode === "change" && candidate.length === 6 && (
                <p className="text-sm text-destructive" role="status">
                  {candidate === pin
                    ? "Escolha um PIN diferente do atual."
                    : !acceptablePin(candidate)
                      ? "Evite sequências e repetições simples."
                      : repeat.length === 6 && candidate !== repeat
                        ? "Os PINs não coincidem."
                        : ""}
                </p>
              )}
            </fieldset>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={cancel} disabled={busy}>
                Voltar
              </Button>
              <Button disabled={busy || pin.length !== 6 || (mode === "change" && !validChange)}>
                {mode === "approve" ? "Confirmar" : mode === "change" ? "Salvar PIN" : title}
              </Button>
            </div>
            {admin && mode === "change" && (
              <Button
                type="button"
                variant="link"
                disabled={busy}
                onClick={() => {
                  setPin("");
                  change("rotate");
                  setError("");
                }}
              >
                Renovar chave de recuperação
              </Button>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
export function Recovery({ back }: { back: (username?: string) => void }) {
  const recover = useServerFn(recoverPinFn);
  const [code, key] = useState("");
  const [password, pw] = useState("");
  const [pin, set] = useState("");
  const [repeat, confirm] = useState("");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  return (
    <form
      className="mt-5 space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!acceptablePin(pin) || pin !== repeat) {
          fail("Confira o novo PIN e evite sequências ou repetições simples.");
          return;
        }
        wait(true);
        try {
          const r = await recover({ data: { code, password, pin } });
          back(r.username);
        } catch {
          fail("Confira a chave de recuperação, use uma senha forte e tente outro PIN.");
        } finally {
          wait(false);
        }
      }}
    >
      <p className="text-sm">
        Colaborador, solicite a redefinição ao administrador. Administrador, use sua chave pessoal
        para recuperar o usuário e definir uma nova senha e um novo PIN.
      </p>
      <label className="block text-sm">
        Chave de recuperação
        <Input
          type="password"
          autoComplete="off"
          required
          minLength={64}
          maxLength={64}
          value={code}
          onChange={(e) => key(e.target.value.trim())}
        />
      </label>
      <label className="block text-sm">
        Nova senha (mínimo de 8 caracteres)
        <Input
          type="password"
          required
          autoComplete="new-password"
          minLength={8}
          maxLength={72}
          value={password}
          onChange={(e) => pw(e.target.value)}
        />
      </label>
      <PinField label="Novo PIN" value={pin} set={set} />
      <PinField label="Repita o PIN" value={repeat} set={confirm} />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button className="w-full" disabled={busy}>
        Recuperar minha conta
      </Button>
      <Button type="button" variant="outline" disabled={busy} onClick={() => back()}>
        Voltar ao login
      </Button>
    </form>
  );
}

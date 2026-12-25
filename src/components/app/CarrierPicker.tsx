import { saveFeedback } from "@/lib/save-feedback";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Pencil, Power, PowerOff } from "lucide-react";
import { toast } from "sonner";
import {
  createCarrierFn,
  saveCarrierFn,
  setCarrierActiveFn,
} from "@/lib/api/suppliers.functions";
import { normalizeName } from "@/lib/supplier-rules";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type CarrierOption = { id: string; name: string; active: boolean };

/**
 * Escolha de operadoras do fornecedor.
 *
 * Além de marcar as que ele atende, permite renomear e inativar a operadora
 * sem sair do cadastro. Excluir não existe: o histórico (chips, auditoria)
 * continua apontando para ela — o que dá para fazer é inativar, e o banco
 * recusa inativar uma operadora que ainda está em algum chip.
 */
export function CarrierPicker({
  carriers,
  selected,
  onChange,
  onError,
}: {
  carriers: CarrierOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  onError?: (msg: string | null) => void;
}) {
  const qc = useQueryClient();
  const addCarrier = useServerFn(createCarrierFn);
  const saveCarrier = useServerFn(saveCarrierFn);
  const setCarrierActive = useServerFn(setCarrierActiveFn);

  const [novo, setNovo] = useState("");
  const [editar, setEditar] = useState<{ id: string; name: string } | null>(null);
  const [alternar, setAlternar] = useState<CarrierOption | null>(null);

  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: ["fornecedores"] });
  };

  const criar = useMutation({
    mutationFn: (name: string) => addCarrier({ data: { name } }),
    onSuccess: (c) => {
      saveFeedback.success(`Operadora "${c.name}" criada.`);
      setNovo("");
      if (!selected.includes(c.id)) onChange([...selected, c.id]);
      recarregar();
    },
    onError: (e) => {
      saveFeedback.error(e);
      onError?.(e instanceof Error ? e.message : "Erro ao criar operadora.");
    },
  });

  const renomear = useMutation({
    mutationFn: (v: { id: string; name: string }) =>
      saveCarrier({ data: { id: v.id, name: v.name } }),
    onSuccess: (r) => {
      saveFeedback.success(`Operadora renomeada para "${r.name}".`);
      setEditar(null);
      recarregar();
    },
    onError: (e) => {
      saveFeedback.error(e);
      onError?.(e instanceof Error ? e.message : "Erro ao renomear.");
    },
  });

  const trocarStatus = useMutation({
    mutationFn: (v: { id: string; active: boolean }) => setCarrierActive({ data: v }),
    onSuccess: (r) => {
      toast.success(r.active ? `"${r.name}" reativada.` : `"${r.name}" inativada.`);
      // Inativou: tira dos selecionados, para nao gravar vinculo com ela.
      if (!r.active) onChange(selected.filter((x) => x !== r.id));
      recarregar();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Erro na operadora."),
    onSettled: () => setAlternar(null),
  });

  function adicionar() {
    const nome = normalizeName(novo);
    if (!nome) return;
    const existe = carriers.find((c) => normalizeName(c.name) === nome);
    if (existe) {
      if (!selected.includes(existe.id)) onChange([...selected, existe.id]);
      setNovo("");
      toast.info(`"${existe.name}" já existe e foi selecionada.`);
      return;
    }
    criar.mutate(novo);
  }

  return (
    <fieldset className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <legend className="text-sm font-medium">Operadoras / MVNOs</legend>
        <p className="text-xs text-muted-foreground">
          Marque as que este fornecedor atende. Use os botões para renomear ou inativar.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-1 rounded-md border p-3 sm:grid-cols-2">
        {carriers.map((c) => {
          const marcada = selected.includes(c.id);
          return (
            <div
              key={c.id}
              className="group flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-accent/50"
            >
              <Checkbox
                id={`carrier-${c.id}`}
                checked={marcada}
                onCheckedChange={(v) =>
                  onChange(v ? [...selected, c.id] : selected.filter((x) => x !== c.id))
                }
              />
              <Label
                htmlFor={`carrier-${c.id}`}
                className={`flex-1 cursor-pointer truncate font-normal ${
                  c.active ? "" : "text-muted-foreground line-through"
                }`}
                title={c.active ? c.name : `${c.name} (inativa)`}
              >
                {c.name}
                {!c.active && <span className="ml-1 text-[10px] uppercase">inativa</span>}
              </Label>
              <div className="flex shrink-0 gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  title={`Renomear ${c.name}`}
                  aria-label={`Renomear ${c.name}`}
                  onClick={() => {
                    onError?.(null);
                    setEditar({ id: c.id, name: c.name });
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  title={c.active ? `Inativar ${c.name}` : `Reativar ${c.name}`}
                  aria-label={c.active ? `Inativar ${c.name}` : `Reativar ${c.name}`}
                  onClick={() => setAlternar(c)}
                >
                  {c.active ? (
                    <PowerOff className="h-3.5 w-3.5" />
                  ) : (
                    <Power className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex gap-2">
        <Input
          aria-label="Nova operadora"
          placeholder="Nova operadora (ex.: Nome MVNO)"
          maxLength={60}
          value={novo}
          onChange={(e) => setNovo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              adicionar();
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={!novo.trim() || criar.isPending}
          onClick={adicionar}
        >
          {criar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Adicionar"}
        </Button>
      </div>

      {/* Renomear */}
      <Dialog open={!!editar} onOpenChange={(o) => !o && setEditar(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Editar operadora</DialogTitle>
          </DialogHeader>
          {editar && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                onError?.(null);
                if (editar.name.trim().length < 2) {
                  saveFeedback.warning("Informe o nome da operadora antes de salvar.");
                  onError?.("Informe o nome da operadora.");
                  return;
                }
                renomear.mutate(editar);
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="c-name">Nome da operadora *</Label>
                <Input
                  id="c-name"
                  maxLength={60}
                  value={editar.name}
                  onChange={(e) => setEditar({ ...editar, name: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  O novo nome vale para todos os fornecedores e chips que usam esta
                  operadora. O histórico continua ligado a ela.
                </p>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditar(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={renomear.isPending}>
                  {renomear.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  Salvar
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Inativar / reativar */}
      <AlertDialog open={!!alternar} onOpenChange={(o) => !o && setAlternar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {alternar?.active ? "Inativar operadora?" : "Reativar operadora?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {alternar?.active ? (
                <>
                  &quot;{alternar?.name}&quot; deixa de aparecer para marcar em novos
                  fornecedores e chips. Ela não é excluída: o histórico continua apontando
                  para ela. Se algum chip estiver usando esta operadora, a inativação é
                  recusada.
                </>
              ) : (
                <>
                  &quot;{alternar?.name}&quot; volta a aparecer na lista de operadoras.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction
              disabled={trocarStatus.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (alternar)
                  trocarStatus.mutate({ id: alternar.id, active: !alternar.active });
              }}
            >
              {alternar?.active ? "Inativar" : "Reativar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </fieldset>
  );
}

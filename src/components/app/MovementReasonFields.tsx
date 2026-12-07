import { useId } from "react";
import { movementReasons, type MovementOperation } from "@/lib/movement-reasons";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

export type MovementReasonValue = { reason: string; description: string };
export function MovementReasonFields({ operation, value, onChange, disabled = false }: {
  operation: MovementOperation;
  value: MovementReasonValue;
  onChange: (value: MovementReasonValue) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return <fieldset disabled={disabled} className="space-y-3 rounded-md border p-3">
    <legend className="px-1 text-sm font-semibold">Justificativa da movimentação</legend>
    <div className="space-y-1">
      <Label htmlFor={id}>Motivo *</Label>
      <Select disabled={disabled} value={value.reason} onValueChange={reason => onChange({ ...value, reason })}>
        <SelectTrigger id={id}><SelectValue placeholder="Selecione o motivo" /></SelectTrigger>
        <SelectContent>{movementReasons[operation].map(reason => <SelectItem key={reason} value={reason}>{reason}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    <div className="space-y-1">
      <Label htmlFor={id+"-description"}>Descrição complementar {value.reason === "Outros" ? "*" : "(opcional)"}</Label>
      <Textarea id={id+"-description"} value={value.description} maxLength={2000} required={value.reason === "Outros"} minLength={value.reason === "Outros" ? 5 : undefined} onChange={e => onChange({ ...value, description: e.target.value })} />
    </div>
  </fieldset>;
}

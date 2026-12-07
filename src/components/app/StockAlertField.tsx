import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type StockAlertValue = { enabled: boolean; min_stock: number };

/**
 * Aviso de estoque baixo deste fornecedor.
 *
 * Cada fornecedor tem o seu próprio: quem não ligar nunca aparece no aviso da
 * entrada do sistema. O número é o mínimo de chips livres — a conta é feita no
 * banco e ignora chip com cliente, com revendedor ou cancelado.
 */
export function StockAlertField({
  value,
  onChange,
}: {
  value: StockAlertValue;
  onChange: (v: StockAlertValue) => void;
}) {
  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex items-start gap-3">
        <Checkbox
          id="s-stock-alert"
          checked={value.enabled}
          onCheckedChange={(v) => onChange({ ...value, enabled: v === true })}
        />
        <div className="space-y-1">
          <Label htmlFor="s-stock-alert" className="cursor-pointer">
            Avisar quando o estoque deste fornecedor estiver baixo
          </Label>
          <p className="text-xs text-muted-foreground">
            O aviso aparece na entrada do sistema, para toda a equipe. Conta só os chips
            livres — os que já estão com um cliente ou revendedor não entram na conta.
            Cada fornecedor tem o seu.
          </p>
        </div>
      </div>
      {value.enabled && (
        <div className="space-y-2 pl-7">
          <Label htmlFor="s-min-stock">Avisar quando o estoque chegar a</Label>
          <div className="flex items-center gap-2">
            <Input
              id="s-min-stock"
              type="number"
              min={0}
              max={100000}
              inputMode="numeric"
              className="w-28"
              value={String(value.min_stock)}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                onChange({ ...value, min_stock: Number.isFinite(n) ? Math.max(0, n) : 0 });
              }}
            />
            <span className="text-sm text-muted-foreground">chips ou menos</span>
          </div>
        </div>
      )}
    </div>
  );
}

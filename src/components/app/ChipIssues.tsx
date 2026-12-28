import { chipFields, chipIssues, type ChipField } from "@/lib/quality";

export function ChipIssues({
  line,
  active,
  disabled,
  edit,
}: {
  line: Parameters<typeof chipIssues>[0] & { msisdn: string | null; iccid: string };
  active: boolean;
  disabled: boolean;
  edit: (field: ChipField) => void;
}) {
  const fields = chipIssues(line, active);
  if (!fields.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1 text-xs">
      <span className="text-amber-800 dark:text-amber-300">Preencher</span>
      {fields.map((k) => (
        <button
          type="button"
          key={k}
          className="rounded-md border bg-background px-2 py-1.5 font-medium text-primary underline underline-offset-2 hover:bg-muted disabled:opacity-50"
          disabled={disabled}
          aria-label={"Preencher " + chipFields[k] + " da linha " + (line.msisdn || line.iccid)}
          onClick={() => edit(k)}
        >
          {chipFields[k]}
        </button>
      ))}
    </div>
  );
}

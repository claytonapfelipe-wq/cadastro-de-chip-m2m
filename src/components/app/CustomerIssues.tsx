import type { Customer } from "@/lib/customer-rules";
import { customerIssues, fieldLabels, type ReviewField } from "@/lib/quality";
import { plural } from "@/lib/utils";

export function CustomerIssues({
  customer,
  edit,
}: {
  customer: Customer;
  edit: (field: ReviewField) => void;
}) {
  const fields = customerIssues(customer);
  if (!fields.length) return null;
  return (
    <details className="my-1 text-xs font-medium">
      <summary className="cursor-pointer text-amber-800 dark:text-amber-300">
        {plural(fields.length, "campo")} para revisar
      </summary>
      <div className="mt-1 flex flex-wrap gap-1">
        {fields.map((k) => (
          <button
            type="button"
            key={k}
            aria-label={"Revisar " + fieldLabels[k] + " de " + customer.name}
            className="rounded-md border bg-background px-2 py-2 text-primary underline underline-offset-2 hover:bg-muted"
            onClick={() => edit(k)}
          >
            {fieldLabels[k]}
          </button>
        ))}
      </div>
    </details>
  );
}

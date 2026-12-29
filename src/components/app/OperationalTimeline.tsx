import {ChangeDetails} from "@/components/app/ChangeDetails";
import { formatDateTimeBR } from "@/lib/datetime";
import { CUSTOMER_ACTIONS } from "@/lib/customer-rules";
import { ACTION_LABELS } from "@/lib/chip-rules";
export function OperationalTimeline({
  entries,
}: {
  entries: {
    id: number;
    action: string;
    actor_name: string;
    created_at: string;
    before_data: unknown;
    after_data: unknown;
  }[];
}) {
  return (
    <ol className="border-l pl-4">
      {entries.map((e) => (
        <li key={e.id} className="pb-5">
          <div className="font-semibold">
            {CUSTOMER_ACTIONS[e.action] ?? ACTION_LABELS[e.action] ?? e.action}
          </div>
          <div className="text-xs text-muted-foreground">
            {e.actor_name} · {formatDateTimeBR(e.created_at)}
          </div>
              <ChangeDetails before={e.before_data} after={e.after_data}/>
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-primary">Situação, antes e depois</summary>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <pre className="overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">
                {JSON.stringify(e.before_data, null, 2) ?? "—"}
              </pre>
              <pre className="overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">
                {JSON.stringify(e.after_data, null, 2) ?? "—"}
              </pre>
            </div>
          </details>
        </li>
      ))}
    </ol>
  );
}

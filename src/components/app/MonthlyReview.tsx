import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { monthlyReviewFn } from "@/lib/api/settings.functions";
import { formatDateTimeBR } from "@/lib/datetime";
import { Button } from "@/components/ui/button";

export function MonthlyReview({ notice }: { notice?: string }) {
  const call = useServerFn(monthlyReviewFn);
  const cache = useQueryClient();
  const list = useQuery({
    queryKey: ["monthly-review"],
    queryFn: () => call({ data: {} }),
    staleTime: 15000,
    refetchInterval: 60000,
  });
  const save = useMutation({
    mutationFn: (id: string) => call({ data: { notice: id } }),
    retry: false,
    onSuccess: (data) => {
      cache.setQueryData(["monthly-review"], data);
      for (const key of ["avisos-admin", "avisos-historico", "monthly-review"])
        void cache.invalidateQueries({ queryKey: [key] });
      toast.success("Conferência registrada.");
    },
    onError: () =>
      toast.error("Não foi possível registrar a conferência. Atualize e tente novamente."),
  });
  const rows = list.data ?? [];
  const action = (x: (typeof rows)[number]) =>
    x.mine && !x.confirmed ? (
      <Button
        size="sm"
        type="button"
        disabled={save.isPending}
        onClick={() => {
          if (
            window.confirm(
              "Você conferiu a mensalidade no sistema financeiro?\n" +
                x.title +
                "\nA confirmação será registrada com seu nome, data e hora.",
            )
          )
            save.mutate(x.notice);
        }}
      >
        Mensalidade conferida
      </Button>
    ) : null;
  if (notice) {
    const item = rows.find((x) => x.notice === notice || x.reminder === notice);
    return item ? action(item) : null;
  }
  if (list.error)
    return <p role="alert">Não foi possível consultar as conferências de mensalidades.</p>;
  if (!rows.length) return null;
  const pending = rows.filter((x) => !x.confirmed);
  const done = rows.filter((x) => x.confirmed);
  return (
    <section className="rounded-xl border bg-card p-4 space-y-3 text-sm">
      <h2 className="font-semibold">Conferência de mensalidades · {pending.length} pendentes</h2>
      {pending.map((x) => (
        <details key={x.notice} className="border-t pt-2">
          <summary className="cursor-pointer">
            {x.title} · {x.staff} · {formatDateTimeBR(x.created)}
          </summary>
          <p className="whitespace-pre-line py-3">{x.body}</p>
          {action(x)}
        </details>
      ))}
      {!!done.length && (
        <details>
          <summary className="cursor-pointer">
            Conferidas nos últimos 30 dias ({done.length})
          </summary>
          {done.map((x) => (
            <p className="py-1" key={x.notice}>
              {x.title} · {x.staff} · {formatDateTimeBR(x.confirmed!)}
            </p>
          ))}
        </details>
      )}
    </section>
  );
}

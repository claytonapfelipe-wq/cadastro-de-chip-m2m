import { createFileRoute } from "@tanstack/react-router";
import { AirTags } from "@/components/app/AirTags";
export const Route = createFileRoute("/_authenticated/airtags")({
  head: () => ({ meta: [{ title: "AirTags | Carblock Rastreadores" }] }),
  component: () => (
    <main className="mx-auto max-w-6xl space-y-4 p-4">
      <p className="text-sm text-muted-foreground">
        Cadastros / AirTags · Controle de planos sem chip
      </p>
      <AirTags />
    </main>
  ),
});

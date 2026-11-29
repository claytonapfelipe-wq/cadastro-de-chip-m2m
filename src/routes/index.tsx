import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Cadastro de Chips M2M | CarBlock" },
      {
        name: "description",
        content: "Acesso ao sistema interno de chips M2M da CarBlock Rastreadores.",
      },
      { property: "og:title", content: "Cadastro de Chips M2M | CarBlock" },
      {
        property: "og:description",
        content: "Acesso ao sistema interno de chips M2M da CarBlock Rastreadores.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: () => {
    throw redirect({ to: "/painel" });
  },
});

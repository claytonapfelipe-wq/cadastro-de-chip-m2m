import { createFileRoute } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";

export const Route = createFileRoute("/_authenticated/revendedores")({
  component: RevendedoresPage,
});

const sections = [
  ["Dados", "Cadastro, identificação, contatos e situação do revendedor."],
  ["Quantidades", "Quantidade contratada, veículos ativos e histórico de alterações."],
  ["Preços", "Plano contratado, faixas de preço, valor mínimo e vigência."],
  ["Chips", "Linhas vinculadas, situação operacional e responsabilidade financeira."],
  ["Módulos", "Serviços adicionais e recursos contratados."],
  ["Faturamento", "Competência, valores previstos, ajustes e fechamento mensal."],
  ["Histórico", "Movimentações, responsáveis, datas e justificativas."],
] as const;

function RevendedoresPage() {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Revendedores</h1>
        <Badge variant="outline">Prévia de homologação</Badge>
      </div>
      <p className="text-sm text-muted-foreground">Navegação disponível para avaliação. Cadastro e faturamento ainda não conectados ao banco.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {["Revendedores ativos","Veículos contratados","Chips vinculados","Receita prevista"].map(label => (
          <Card key={label}><CardContent className="p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="text-2xl font-bold">—</p><p className="text-xs text-muted-foreground">Dados indisponíveis</p></CardContent></Card>
        ))}
      </div>
      <Tabs defaultValue="Dados">
        <div className="overflow-x-auto"><TabsList className="h-auto min-w-max">
          {sections.map(([label]) => <TabsTrigger key={label} value={label}>{label}</TabsTrigger>)}
        </TabsList></div>
        {sections.map(([label,description]) => <TabsContent key={label} value={label}>
          <Card><CardContent className="space-y-3 p-6">
            <h2 className="text-lg font-semibold">{label}</h2>
            <p>{description}</p>
            <p className="text-sm text-muted-foreground">Funcionalidade em desenvolvimento. Nenhum registro pode ser criado ou alterado nesta prévia.</p>
          </CardContent></Card>
        </TabsContent>)}
      </Tabs>
    </div>
  );
}

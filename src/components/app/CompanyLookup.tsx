import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { address, profileSchema } from "@/lib/customer-profile";
import { normalizeDocument } from "@/lib/customer-rules";

const captions = {
  name: "Razão social",
  nome_fantasia: "Nome fantasia",
  data_nascimento_fundacao: "Data de abertura",
  ...address,
};
type Field = keyof typeof captions;
type Values = Record<Field, string>;
const fields = Object.keys(captions) as Field[];
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const canonical = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

function company(raw: unknown, doc: string) {
  const data = z.record(z.string(), z.unknown()).parse(raw);
  if (normalizeDocument(text(data["cnpj"])) !== doc) throw Error();
  const cep = profileSchema.cep.safeParse(text(data["cep"]));
  const uf = profileSchema.uf.safeParse(text(data["uf"]));
  const date = z.iso.date().safeParse(data["data_inicio_atividade"]);
  const street = text(data["logradouro"]);
  const prefix = text(data["descricao_tipo_de_logradouro"]);
  const values: Values = {
    pais: "Brasil",
    ponto_referencia: "",
    name: text(data["razao_social"]),
    nome_fantasia: text(data["nome_fantasia"]),
    data_nascimento_fundacao: date.success ? date.data : "",
    cep: cep.data?.replace(/^(\d{5})(\d{3})$/, "$1-$2") ?? "",
    logradouro:
      street && prefix && !street.toUpperCase().startsWith(prefix.toUpperCase() + " ")
        ? prefix + " " + street
        : street,
    numero: text(data["numero"]),
    complemento: text(data["complemento"]),
    bairro: text(data["bairro"]),
    cidade: text(data["municipio"]),
    uf: uf.data ?? "",
  };
  for (const key of fields) if (values[key].length > (key === "name" ? 160 : 254)) values[key] = "";
  if (!values.name) throw Error();
  return { values, status: text(data["descricao_situacao_cadastral"]) };
}

export function CompanyLookup({
  doc,
  current,
  apply,
  disabled,
}: {
  doc: string;
  current: Values;
  apply: (patch: Partial<Values>) => void;
  disabled: boolean;
}) {
  const request = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<ReturnType<typeof company> | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function consult() {
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(() => controller.abort(), 12000);
    setLoading(true);
    setMessage("");
    setResult(null);
    try {
      const res = await fetch("https://brasilapi.com.br/api/cnpj/v1/" + doc, {
        signal: controller.signal,
        referrerPolicy: "no-referrer",
        credentials: "omit",
      });
      if (!res.ok) {
        setMessage(
          res.status === 429
            ? "Limite de consultas atingido. Tente novamente mais tarde."
            : res.status === 404
              ? "CNPJ não encontrado. Confira o número ou preencha manualmente."
              : "Consulta indisponível. Preencha manualmente.",
        );
        return;
      }
      const data = company(await res.json(), doc);
      if (!controller.signal.aborted) setResult(data);
    } catch {
      setMessage(
        "Não foi possível consultar a BrasilAPI. Tente novamente ou preencha manualmente.",
      );
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }
  const conflict =
    result &&
    fields.some(
      (k) =>
        k in address &&
        current[k].trim() &&
        result.values[k] &&
        canonical(current[k]) !== canonical(result.values[k]),
    );
  const available = fields.filter((k) => result?.values[k]);
  const missing = available.filter((k) => !current[k].trim() && !(conflict && k in address));
  return (
    <div className="space-y-2 pt-1 text-sm">
      <Button type="button" variant="outline" disabled={loading || disabled} onClick={consult}>
        <Search aria-hidden />
        {loading ? "Consultando…" : "Consultar CNPJ"}
      </Button>
      {message && <p role="status">{message}</p>}
      {result && (
        <section className="space-y-3 rounded-xl border bg-muted/40 p-3">
          <h3 className="font-semibold">Confira os dados da BrasilAPI</h3>
          <p>Situação cadastral · {result.status || "Não informada"}</p>
          <dl className="grid gap-2 sm:grid-cols-2">
            {available.map((k) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{captions[k]}</dt>
                <dd className="break-words">
                  {k === "data_nascimento_fundacao"
                    ? result.values[k].split("-").reverse().join("/")
                    : result.values[k]}
                  {missing.includes(k) && (
                    <span className="text-xs font-medium text-primary"> · Preencher</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {conflict && (
            <p role="alert">
              O endereço consultado diverge do cadastro. Confira os campos de endereço manualmente
              para evitar misturar locais.
            </p>
          )}
          <p>
            {missing.length
              ? "Os campos já preenchidos serão mantidos."
              : "Não há campos para preencher automaticamente."}
          </p>
          <div className="flex flex-wrap gap-2">
            {missing.length > 0 && (
              <Button
                type="button"
                disabled={disabled}
                onClick={() => {
                  apply(Object.fromEntries(missing.map((k) => [k, result.values[k]])));
                  setResult(null);
                  setMessage("Dados preenchidos. Confira e salve o cliente para confirmar.");
                }}
              >
                Preencher campos vazios
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => setResult(null)}>
              Fechar consulta
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

import { fleetFn } from "./api/fleet.functions";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
export type Model = {
  ref: string;
  parent: string | null;
  revision: number;
  aliases: string[];
  key: string;
  model: string;
  tech: string;
};
export async function fleet<T>(p: Record<string, string | number | null>) {
  return (await fleetFn({ data: p })) as T;
}
export function useFleet(customer: string) {
  const cache = useQueryClient();
  const { data, isError } = useQuery({
    queryKey: ["fleet", customer],
    queryFn: () => fleet<{ admin: boolean; manage?:boolean; models?:boolean; stages?:boolean; lines: Line[] }>({ op: "list", customer }),
  });
  const catalog = useQuery({
    queryKey: ["fleet", "models"],
    queryFn: () => fleet<Model[]>({ op: "catalog" }),
  });
  const progress = useQuery({
    queryKey: ["fleet", customer, "progress"],
    enabled: data?.admin === true || data?.stages === true,
    queryFn: () => fleet<Record<string, string | null>>({ op: "progress", customer }),
  });
  const save = useMutation({
    mutationFn: (p: Record<string, string | number | null>) => fleet({ ...p, customer }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["fleet"] });
      await cache.invalidateQueries({ queryKey: ["customer-details", customer] });
      await cache.invalidateQueries({ queryKey: ["customers"] });
      toast.success("Registro atualizado");
    },
    onError: (e) => toast.error(e.message),
  });
  const tech = (m: string) =>
    catalog.data?.find((t) =>
      [t.key, ...(t.aliases ?? [])].includes(m.toUpperCase().replace(/[ ._-]/g, "")),
    )?.tech ?? "Revisar";
  return { data, save, tech, catalog, progress, isError, customer };
}
export type Line = {
  id: string;
  model: string;
  phone: string;
  imei: string;
  iccid: string | null;
  plate: string;
  vehicle: string;
  platform: number;
};

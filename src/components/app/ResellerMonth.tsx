import { createContext, useContext, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { currentCompetence } from "@/lib/reseller-contracts";
import { invoiceListFn } from "@/lib/api/reseller-invoices.functions";

const Month = createContext<[string, (month: string) => void] | null>(null);
export function ResellerMonth({ children }: { children: ReactNode }) {
  const [month, set] = useState(currentCompetence);
  return (
    <Month.Provider
      value={[
        month,
        (v) => {
          if (/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) set(v);
        },
      ]}
    >
      {children}
    </Month.Provider>
  );
}
export function useResellerMonth() {
  const value = useContext(Month);
  if (!value) throw new Error("Competência indisponível");
  return value;
}
export function useMonthInvoices(competence: string) {
  const list = useServerFn(invoiceListFn);
  return useQuery({
    queryKey: ["invoice-list", competence],
    queryFn: () => list({ data: { competence } }),
    refetchInterval: 30000,
  });
}

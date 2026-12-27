export type ActiveLine = {
  id: string;
  client_id: string | null;
  reseller_id: string | null;
  cost_cents: number | null;
  sale_cents: number | null;
  msisdn: string | null;
  iccid: string;
};

export function analyzeMargins(lines: ActiveLine[]) {
  const clients = new Map<
    string,
    {
      id: string;
      linhas: number;
      previsto_cents: number;
      sem_preco: number;
      cost: number;
      missingCost: number;
    }
  >();
  const losses: {
    id: string;
    client: string;
    label: string;
    cost: number;
    sale: number;
    balance: number;
  }[] = [];
  const pending: {
    id: string;
    client: string;
    label: string;
    missingCost: boolean;
    missingSale: boolean;
  }[] = [];
  let completeCount = 0,
    completeBalance = 0;
  let idleCost = 0,
    idleCount = 0,
    idleUnknown = 0;
  for (const l of lines) {
    if (l.reseller_id) continue;
    if (!l.client_id) {
      if (l.cost_cents === null) idleUnknown++;
      else if (l.cost_cents > 0) {
        idleCost += l.cost_cents;
        idleCount++;
      }
      continue;
    }
    const c = clients.get(l.client_id) ?? {
      id: l.client_id,
      linhas: 0,
      previsto_cents: 0,
      sem_preco: 0,
      cost: 0,
      missingCost: 0,
    };
    c.linhas++;
    if (l.cost_cents === null) c.missingCost++;
    else c.cost += l.cost_cents;
    if (!l.sale_cents || l.sale_cents <= 0) c.sem_preco++;
    else c.previsto_cents += l.sale_cents;
    clients.set(c.id, c);
    if (l.cost_cents === null || !l.sale_cents || l.sale_cents <= 0) {
      pending.push({
        id: l.id,
        client: c.id,
        label: l.msisdn || l.iccid,
        missingCost: l.cost_cents === null,
        missingSale: (l.sale_cents ?? 0) <= 0,
      });
      continue;
    }
    completeCount++;
    completeBalance += l.sale_cents - l.cost_cents;
    if (l.cost_cents > l.sale_cents)
      losses.push({
        id: l.id,
        client: c.id,
        label: l.msisdn || l.iccid,
        cost: l.cost_cents,
        sale: l.sale_cents,
        balance: l.sale_cents - l.cost_cents,
      });
  }
  losses.sort((a, b) => a.balance - b.balance);
  const customers = [...clients.values()].map((c) => ({
    ...c,
    balance: c.missingCost || c.sem_preco ? null : c.previsto_cents - c.cost,
  }));
  return {
    customers,
    summary: {
      idleCount,
      idleCost,
      idleUnknown,
      incomplete: pending.length,
      pending,
      completeCount,
      completeBalance,
      losses,
      shortfall: losses.reduce((sum, l) => sum - l.balance, 0),
    },
  };
}

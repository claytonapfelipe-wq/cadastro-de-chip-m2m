export function reviewBatch<T extends { id: string; supplier_id: string; available: boolean }>(
  rows: T[],
  ids: ReadonlySet<string>,
) {
  const available = rows.filter((row) => row.available);
  const selected = available.filter((row) => ids.has(row.id));
  const supplier = selected[0]?.supplier_id;
  const eligible = available.filter((row) => !supplier || row.supplier_id === supplier);
  const valid =
    ids.size > 0 &&
    ids.size <= 500 &&
    selected.length === ids.size &&
    selected.every((row) => row.supplier_id === supplier);
  const canSelectAll =
    eligible.length > 0 &&
    eligible.length <= 500 &&
    eligible.every((row) => row.supplier_id === eligible[0]?.supplier_id);
  return { selected, supplier, eligible, valid, canSelectAll };
}

export function pendingCosts(rows: { cost_cents: number | null; ja_podia_conferir: boolean }[]) {
  let known = 0,
    missing = 0,
    due = 0;
  for (const row of rows) {
    if (row.cost_cents == null) missing++;
    else {
      known += row.cost_cents;
      if (row.ja_podia_conferir) due += row.cost_cents;
    }
  }
  return { known, missing, due };
}

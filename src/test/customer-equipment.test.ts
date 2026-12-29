import { expect, it } from "vitest";
import { customerList } from "@/lib/customer-rules";
import { exportGrid } from "@/lib/file-exports";

it("preserva contagens independentes na lista e na exportação", () => {
  const base = { name: "Teste", document: "", phone: "", email: "", active: true, revision: 1 };
  const { rows } = customerList.parse({
    rows: [
      { ...base, id: "1", chip_count: 3, tracker_count: 1, tag_count: 2 },
      { ...base, id: "2", chip_count: 0, tracker_count: 0, tag_count: 1 },
    ],
    total: 2,
    pageSize: 25,
  });
  expect(exportGrid("clientes", rows).map(row => row.slice(-3))).toEqual([
    ["Chips", "Rastreadores", "AirTags"],
    ["3", "1", "2"],
    ["0", "0", "1"],
  ]);
});

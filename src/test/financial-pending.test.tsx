import {cleanup,render,screen,fireEvent} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {afterEach,expect,it,vi} from "vitest";
import {FinancialPending} from "@/components/app/FinancialPending";
import {pendingGroups} from "@/lib/financial-lines";

const load=vi.hoisted(()=>vi.fn());
vi.mock("@tanstack/react-start",()=>({useServerFn:(fn:unknown)=>fn}));
vi.mock("@/lib/api/dashboard-indicadores.functions",()=>({financialPendingFn:load}));
afterEach(()=>{cleanup();load.mockReset()});
function show(){
 const open=vi.fn();
 render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><FinancialPending open={open}/></QueryClientProvider>);
 return open;
}
it("separa as filas e reconsulta as contagens",async()=>{
 load.mockResolvedValueOnce(pendingGroups.map(group=>({group,count:group==="livresComImei"?20:0})))
 .mockResolvedValue(pendingGroups.map(group=>({group,count:group==="livresComImei"?19:0})));
 const open=show();
 fireEvent.click(await screen.findByText("20"));
 expect(open).toHaveBeenCalledWith("livresComImei");
 fireEvent.click(screen.getByText("Cliente sem mensalidade"));
 expect(open).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByText("Atualizar"));
 await screen.findByText("19");
});
it("não apresenta falha como fila vazia",async()=>{
 load.mockRejectedValue(new Error("erro"));
 show();
 await screen.findByRole("alert");
 expect(screen.queryByText("Em dia")).toBeNull();
});

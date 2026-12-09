import type {ImportCell} from "./import-rules";

export const CHIP_MAPPING_FIELDS=[
 ["iccid","ICCID",true],["msisdn","MSISDN / Linha",false],["supplier_id","Fornecedor",true],["carrier_id","Operadora",true],
 ["purchase_date","Data de Pedido / Compra",true],["plan_name","Plano",false],["negotiated_value","Custo por linha",false],["apn","APN",false],
 ["customer","Cliente (nome ou CPF/CNPJ)",false],["client_id","ID do cliente (UUID)",false],["imei","IMEI",false],
 ["activation_date","Data de ativação",false],["activation_deadline_override","Limite de ativação",false],["status","Situação",false],
 ["cancellation_sent_at","Pedido de cancelamento",false],["cancellation_effective_at","Cancelamento efetivado",false],
 ["reactivation_requested_at","Pedido de reativação",false],["reactivation_date","Data de reativação",false],["last_connection_at","Última conexão",false],
 ["vehicle_model","Modelo do veículo",false],["vehicle_plate","Placa",false],["notes","Observações",false]
] as const;
export type ChipMappingField=(typeof CHIP_MAPPING_FIELDS)[number][0];
export type ChipColumnMapping=Partial<Record<ChipMappingField,number>>;
// "negotiated_value" é o CUSTO que a CarBlock paga à operadora por linha.
// Os fornecedores chamam essa coluna de jeitos diferentes: a plataforma Arya
// exporta "VALOR NEGOCIADO"; M2Data e Meta Telecon exportam "Mensalidade".
// Sem "mensalidade" aqui, a planilha da Meta entrava com o custo em branco.
const aliases:Record<ChipMappingField,readonly string[]>={
 iccid:["iccid","sim serial","serial do chip"],msisdn:["msisdn","linha","linha msisdn","linha simcard","simcard","telefone","numero da linha"],
 supplier_id:["fornecedor","supplier","supplier_id","id fornecedor"],carrier_id:["operadora","mvno","operadora mvno","carrier","carrier_id"],
 purchase_date:["data de pedido","data do pedido","data pedido","data da compra","data de compra","compra","pedido","purchase_date"],
 plan_name:["plano","nome do plano","plan_name"],
 negotiated_value:["valor negociado","valor","preco negociado","negotiated_value","mensalidade","valor mensal","mensalidade r$","custo","custo mensal","valor do plano","valor da linha","price"],
 apn:["apn"],
 customer:["cliente","cliente nome ou cpf cnpj","nome do cliente","cpf cnpj","cpf","cnpj"],client_id:["client_id","id cliente","id do cliente","id do cliente uuid"],
 imei:["imei","imei remoto"],activation_date:["data de ativacao","ativacao","activation_date"],activation_deadline_override:["limite de ativacao","prazo de ativacao","activation_deadline_override"],
 status:["situacao","status"],cancellation_sent_at:["pedido de cancelamento","data de pedido de cancelamento","cancellation_sent_at"],
 cancellation_effective_at:["cancelamento efetivado","data de cancelamento","cancellation_effective_at"],reactivation_requested_at:["pedido de reativacao","reactivation_requested_at"],
 reactivation_date:["data de reativacao","reativacao","reactivation_date"],last_connection_at:["ultima conexao","last_connection_at"],
 vehicle_model:["modelo do veiculo","modelo veiculo","veiculo","vehicle_model"],vehicle_plate:["placa","placa do veiculo","vehicle_plate"],notes:["observacoes","observacao","obs","notes"]
};
const normalize=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export function detectChipMapping(header:ImportCell[]):ChipColumnMapping{
 const mapping:ChipColumnMapping={};
 for(const [index,cell] of header.entries()){
  if(cell.kind==="formula"||cell.kind==="error")continue;
  const name=normalize(String(cell.value??""));
  // Comparação por igualdade exata: "VALOR EXCEDIDO" (Arya) não pode casar
  // com o custo da linha, e "ICCID 2" não pode roubar o campo do "ICCID".
  const field=CHIP_MAPPING_FIELDS.find(([key,label])=>[key,label,...aliases[key]].some(v=>normalize(v)===name))?.[0];
  if(field&&mapping[field]===undefined)mapping[field]=index;
 }
 return mapping;
}
export function mapChipColumn(mapping:ChipColumnMapping,index:number,field:ChipMappingField|"ignore"):ChipColumnMapping{
 const next={...mapping};
 for(const [key] of CHIP_MAPPING_FIELDS)if(next[key]===index)delete next[key];
 if(field!=="ignore")next[field]=index;
 return next;
}
export function validateChipMapping(header:ImportCell[],mapping:ChipColumnMapping):string[]{
 const errors:string[]=[];
 if(!header.some(c=>c.kind!=="formula"&&c.kind!=="error"&&String(c.value??"").trim()))errors.push("Selecione uma linha de cabeçalho válida.");
 const used=new Set<number>();
 for(const [field,label,required] of CHIP_MAPPING_FIELDS){
  const index=mapping[field];
  if(index===undefined){if(required)errors.push("Mapeie o campo obrigatório: "+label+".");continue;}
  if(!Number.isInteger(index)||index<0||index>=header.length)errors.push("Coluna inválida para "+label+".");
  else if(used.has(index))errors.push("Uma coluna não pode preencher dois campos.");
  else used.add(index);
 }
 return errors;
}
export function chipColumnLabel(cell:ImportCell|undefined,index:number):string{
 return String(cell?.value??"").trim()||"Coluna sem título "+(index+1);
}
export function chipMappingSamples(grid:ImportCell[][],headerRow:number,mapping:ChipColumnMapping,limit=5){
 return grid.slice(headerRow).map((cells,i)=>({row:headerRow+i+1,cells})).filter(r=>r.cells.some(c=>String(c.value??"").trim())).slice(0,limit).map(r=>({row:r.row,values:CHIP_MAPPING_FIELDS.flatMap(([key,label])=>{const i=mapping[key];if(i===undefined)return [];const cell=r.cells[i];return [{key,label,value:cell?.kind==="formula"?"[Fórmula]":cell?.kind==="error"?"[Erro]":String(cell?.formatted??cell?.value??"")}];})}));
}

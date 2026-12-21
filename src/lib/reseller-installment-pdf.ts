import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { formatBRL } from "./reseller-calculator";
type Installment={installment_no:number;due_date:string;amount_cents:number;paid_cents:number};
type Plan={description:string;kind:string;cadence:string;total_cents:number;installments_count:number;installments:Installment[]};
export async function gerarCarnePdf(plan:Plan,owner:{nome:string;documento:string}):Promise<Blob>{
 const d=await PDFDocument.create(),b=await d.embedFont(StandardFonts.HelveticaBold),f=await d.embedFont(StandardFonts.Helvetica);
 const width=595.28,height=841.89,color=rgb(.09,.28,.46),gray=rgb(.35,.39,.44);
 const safe=(v:unknown)=>String(v??"").replace(/[^\u0020-\u007e\u00a0-\u00ff]/g," ");
 let page=d.addPage([width,height]);let idx=0;
 const rowHeight=235;
 for(const item of plan.installments){
   if(idx>0&&idx%3===0)page=d.addPage([width,height]);
   const slot=idx%3,top=height-36-slot*260;
   const rectY=top-rowHeight;
   page.drawRectangle({x:30,y:rectY,width:535,height:rowHeight,borderColor:rgb(.72,.77,.82),borderWidth:1});
   page.drawRectangle({x:30,y:top-46,width:535,height:46,color});
   page.drawText("CARBLOCK RASTREADORES - CARNÊ",{x:43,y:top-20,font:b,size:13,color:rgb(1,1,1)});
   page.drawText("Documento para controle do pagamento. Não é boleto bancário.",{x:43,y:top-36,font:f,size:8,color:rgb(1,1,1)});
   const line=(label:string,value:string,y:number)=>{page.drawText(label,{x:44,y,font:b,size:9,color:gray});page.drawText(safe(value),{x:164,y,font:f,size:9});};
   line("Contratante",owner.nome,top-65);
   line("CPF/CNPJ",owner.documento||"Não informado",top-82);
   line("Descrição",plan.description.slice(0,65),top-99);
   line("Parcela",`${item.installment_no} de ${plan.installments_count} - ${plan.cadence}`,top-116);
   line("Vencimento",item.due_date.split("-").reverse().join("/"),top-133);
   line("Valor",formatBRL(item.amount_cents),top-150);
   line("Pago registrado",formatBRL(item.paid_cents),top-167);
   line("Saldo",formatBRL(item.amount_cents-item.paid_cents),top-184);
   page.drawText("CarBlock | contato@carblock.com.br | (41) 99736-8337",{x:43,y:rectY+16,font:f,size:8,color:gray});
   idx++;
 }
 return new Blob([new Uint8Array(await d.save())],{type:"application/pdf"});
}

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { formatBRL } from "./reseller-calculator";

type Item={description:string;quantity:number;unit_cents:number};
export type OrdemImpressao={
  number:number; service_date:string; title:string;location?:string|null;
  technician?:string|null;notes?:string|null;items:Item[];total_cents:number;
};
export type ContratanteOrdem={nome:string;razao:string;documento:string;telefone:string;email:string;contato:string};

export async function gerarOrdemServicoPdf(os:OrdemImpressao,empresa:ContratanteOrdem):Promise<Blob>{
  const doc=await PDFDocument.create();
  const regular=await doc.embedFont(StandardFonts.Helvetica);
  const bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const blue=rgb(0.08,0.25,0.46);const grey=rgb(0.37,0.42,0.49);
  const A4:[number,number]=[595.28,841.89];const margin=42;const width=A4[0]-margin*2;
  let page=doc.addPage(A4);let y=A4[1]-margin;
  const sanitize=(s:unknown)=>String(s??"").replace(/[\u0000-\u001f]/g," ").replace(/[^\u0020-\u007e\u00a0-\u00ff]/g,"-");
  function newPage(){
    page=doc.addPage(A4);y=A4[1]-margin;
    page.drawText("CarBlock Rastreadores  |  Ordem de Serviço",{x:margin,y:16,size:8,font:regular,color:grey});
  }
  function ensure(h:number){if(y-h<75)newPage();}
  function line(x:number,top:number,w:number,color=grey){page.drawLine({start:{x,y:top},end:{x:x+w,y:top},thickness:.65,color});}
  function text(value:string,x:number,size=10,isBold=false,color=rgb(.12,.16,.22)){
    page.drawText(sanitize(value),{x,y,size,font:isBold?bold:regular,color});
  }
  function wrap(value:string,w:number,size=10,font=regular):string[]{
    const words=sanitize(value).split(/\s+/),result:string[]=[];let current="";
    for(const word of words){
      const trial=current?current+" "+word:word;
      if(font.widthOfTextAtSize(trial,size)>w && current){result.push(current);current=word;}
      else current=trial;
    }
    if(current)result.push(current);
    return result.length?result:[""];
  }
  function paragraph(value:string,size=10,widthLimit=width, x=margin){
    const lines=wrap(value,widthLimit,size);
    ensure(lines.length*(size+5)+10);
    for(const l of lines){text(l,x,size);y-=size+5;}
  }
  page.drawRectangle({x:0,y:A4[1]-112,width:A4[0],height:112,color:blue});
  page.drawText("CARBLOCK RASTREADORES",{x:margin,y:A4[1]-58,size:20,font:bold,color:rgb(1,1,1)});
  page.drawText("Ordem de Serviço / Relatório de Atendimento",{x:margin,y:A4[1]-80,size:10,font:regular,color:rgb(1,1,1)});
  y=A4[1]-138;
  text("OS Nº "+String(os.number).padStart(6,"0"),margin,15,true,blue);
  page.drawText("Data: "+sanitize(os.service_date.split("-").reverse().join("/")),{x:A4[0]-margin-125,y,size:10,font:regular,color:grey});
  y-=22;line(margin,y,width);y-=25;
  text("PRESTADORA",margin,10,true,blue);y-=17;
  paragraph("CarBlock Rastreadores | contato@carblock.com.br | (41) 99736-8337 | carblock.com.br",9);
  y-=7;
  text("CONTRATANTE",margin,10,true,blue);y-=17;
  paragraph(empresa.razao&&empresa.razao!==empresa.nome?empresa.razao+" ("+empresa.nome+")":empresa.nome,11);
  paragraph("CPF/CNPJ: "+(empresa.documento||"Não informado")+"  |  Contato: "+(empresa.contato||empresa.telefone||"Não informado"),9);
  paragraph("Telefone: "+(empresa.telefone||"Não informado")+"  |  E-mail: "+(empresa.email||"Não informado"),9);
  y-=8;line(margin,y,width);y-=24;
  text("IDENTIFICAÇÃO DO SERVIÇO",margin,10,true,blue);y-=19;
  paragraph(os.title,11);
  if(os.location)paragraph("Local: "+os.location,9);
  if(os.technician)paragraph("Responsável: "+os.technician,9);
  y-=10;ensure(70);
  page.drawRectangle({x:margin,y:y-11,width,height:25,color:rgb(.91,.94,.97)});
  page.drawText("SERVIÇO OU PRODUTO",{x:margin+8,y:y-2,size:9,font:bold,color:blue});
  page.drawText("QTD",{x:margin+338,y:y-2,size:9,font:bold,color:blue});
  page.drawText("UNITÁRIO",{x:margin+382,y:y-2,size:9,font:bold,color:blue});
  page.drawText("TOTAL",{x:margin+465,y:y-2,size:9,font:bold,color:blue});
  y-=36;
  for(const item of os.items){
    const lines=wrap(item.description,320,9);
    ensure(lines.length*13+15);
    const top=y;
    for(const l of lines){text(l,margin+8,9);y-=13;}
    const rightTop=top;
    page.drawText(String(item.quantity),{x:margin+341,y:rightTop,size:9,font:regular});
    page.drawText(sanitize(formatBRL(item.unit_cents)),{x:margin+381,y:rightTop,size:9,font:regular});
    page.drawText(sanitize(formatBRL(item.quantity*item.unit_cents)),{x:margin+457,y:rightTop,size:9,font:bold});
    y-=8;line(margin,y,width,rgb(.82,.85,.89));y-=16;
  }
  ensure(115);
  page.drawRectangle({x:margin,y:y-15,width,height:35,color:rgb(.91,.94,.97)});
  page.drawText("TOTAL DO SERVIÇO",{x:margin+10,y:y-3,size:12,font:bold,color:blue});
  const total=sanitize(formatBRL(os.total_cents));
  page.drawText(total,{x:A4[0]-margin-bold.widthOfTextAtSize(total,14)-10,y:y-3,size:14,font:bold,color:blue});
  y-=67;
  if(os.notes){text("OBSERVAÇÕES",margin,10,true,blue);y-=18;paragraph(os.notes,9);y-=10;}
  ensure(125);
  paragraph("Documento de registro dos serviços/produtos discriminados. Pagamentos e vencimentos constam em faturas ou carnês emitidos separadamente.",8);
  y-=32;line(margin,y,205);line(margin+295,y,205);y-=15;
  text("Responsável CarBlock",margin,9);text("Contratante / ciência",margin+295,9);
  const totalPages=doc.getPageCount();
  doc.getPages().forEach((p,i)=>p.drawText("CarBlock Rastreadores - Página "+(i+1)+"/"+totalPages,{
    x:margin,y:20,size:8,font:regular,color:grey,
  }));
  return new Blob([new Uint8Array(await doc.save())],{type:"application/pdf"});
}

import {mkdir,writeFile} from "node:fs/promises";
import {createAdaptionProvider,defaultAdaptionModel} from "./adaption.mjs";
import {fail} from "./validation.mjs";

export const topics=["欲しい超能力","100万円当たったら最初にすること","校長先生に言ってほしい一言"];
export async function hq43Provider(key,{run="hq43",allowed=topics,model=defaultAdaptionModel}={}){
 if(!key) throw new Error("Existing server credential required");
 const folder=new URL("../../evidence/"+run+"/",import.meta.url);
 await mkdir(folder,{recursive:true});
 const evidence=new URL("responses.json",folder);
 const attempts=[];
 await writeFile(evidence,"[]",{flag:"wx"});
 let stopped=false;
 return async ({topic,avoid},signal)=>{
  if(stopped || allowed[attempts.length]!==topic || avoid.length){
   fail(429,"verification_limit","検証の送信範囲に達しました。");
  }
  const row={topic,model};
  attempts.push(row);
  const save=()=>writeFile(evidence,JSON.stringify(attempts,null,2));
  await save();
  const start=performance.now();
  try {
   const generate=createAdaptionProvider({key,model,fetcher:async(url,options)=>{
    const {input,instructions}=JSON.parse(options.body);
    row.sent={input,instructions};
    await save();
    const response=await fetch(url,options);
    row.http=response.status;
    if(row.http===429) stopped=true;
    const data=await response.clone().json().catch(()=>null);
    row.usage=data?.usage??null;
    row.status=data?.status??null;
    row.raw=(data?.output_text??data?.output?.filter(p=>p.type==="message").flatMap(p=>p.content??[])
     .filter(p=>p.type==="output_text").map(p=>p.text).join("")??"").replaceAll(key,"[redacted]");
    return response;
   }});
   row.result=await generate({topic,avoid:[]},signal);
   return row.result;
  } catch(error){
   row.error=error.code??error.name;
   stopped=true;
   throw error;
  } finally {
   row.ms=Math.round(performance.now()-start);
   await save();
  }
 };
}

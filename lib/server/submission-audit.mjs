import {mkdir,readFile,writeFile} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
import {fail} from "./validation.mjs";

export async function createSubmissionAudit(fixtureFile,key){
 const {cases,expectedPayloads}=JSON.parse(await readFile(fixtureFile,"utf8"));
 const allowed=new Set(cases.map(row=>row.topic));
 if(!allowed.size||allowed.size!==cases.length)throw new Error("Invalid acceptance topics");
 const directory=pathToFileURL(dirname(resolve(fixtureFile))+"/");
 const expected=expectedPayloads
  ? JSON.parse(await readFile(new URL(expectedPayloads,directory),"utf8")).captures : null;
 if(expected && expected.length!==cases.length)throw new Error("Invalid reference payload coverage");
 await mkdir(directory,{recursive:true});
 const evidence=new URL("live-responses.json",directory);
 let records=[];
 try {await writeFile(evidence,"[]",{flag:"wx"});}
 catch(error){
  if(error.code!=="EEXIST")throw error;
  records=JSON.parse(await readFile(evidence,"utf8"));
  if(records.some(row=>!allowed.has(row.topic)||row.http!==200||row.status!=="completed"))
   throw new Error("Cannot resume an unfinished audit");
 }
 const used=new Set(records.map(row=>row.topic));
 let stopped=false;
 return async({topic,attempt,payload,referenceId},send)=>{
  if(stopped||!allowed.has(topic)||used.has(topic)||attempt!==1){
   fail(429,"acceptance_scope","検証対象のお題と送信回数を確認してください。");
  }
  const comparison=expected?.find(row=>row.payload.input===payload.input);
  if(expected && (!comparison||comparison.referenceId!==referenceId||!isDeepStrictEqual(comparison.payload,payload))){
   fail(409,"acceptance_payload_changed","比較条件と送信内容が一致しません。");
  }
  used.add(topic);
  const row={topic,payload,referenceId};
  records.push(row);
  const save=()=>writeFile(evidence,JSON.stringify(records,null,2));
  await save();
  const start=performance.now();
  try {
   const response=await send();
   row.http=response.status;
   row.elapsedMs=Math.round(performance.now()-start);
   if(response.status===429||!response.ok)stopped=true;
   const data=await response.clone().json().catch(()=>null);
   row.status=data?.status??null;
   row.usage=data?.usage??null;
   const raw=data?.output_text??data?.output?.filter(part=>part.type==="message")
    .flatMap(part=>part.content??[]).filter(part=>part.type==="output_text").map(part=>part.text).join("");
   row.raw=typeof raw==="string"?raw.replaceAll(key,"[redacted]"):null;
   return response;
  } catch(error){
   stopped=true;
   row.transportError=error.cause?.code??error.name;
   row.elapsedMs=Math.round(performance.now()-start);
   throw error;
  } finally {await save();}
 };
}

import {mkdir} from "node:fs/promises";
import {fileURLToPath,pathToFileURL} from "node:url";
import {PGlite} from "@electric-sql/pglite";
import {persistentHandler} from "../../lib/server/persistence.mjs";
import {localSupabaseAuth} from "../../lib/server/supabase-local.mjs";
import {makeLocalServer} from "./local.mjs";
import {hq43Provider} from "../../lib/server/hq43-provider.mjs";
import {configuredAdaptionModel} from "../../lib/server/adaption.mjs";
import {adaptPostgresClient} from "../../lib/server/postgres-client.mjs";

export async function openPersistentLocal(directory,{supabase,relational=false,adminMember,generate,generationMode,knowledgeStub,submissionAdaption,seed,multipleExamples,postgresUrl}={}){
 let db;
 if(postgresUrl){
  if(!relational) throw new Error("PostgreSQL requires relational storage");
  const url=new URL(postgresUrl);
  if(!["postgres:","postgresql:"].includes(url.protocol)||url.hostname!=="127.0.0.1") throw new Error("PostgreSQL requires an isolated loopback database");
  const {Client}=await import("pg");
  const client=new Client({connectionString:postgresUrl});
  await client.connect();
  db=adaptPostgresClient(client);
 }else{
  await mkdir(directory,{recursive:true});
  db=new PGlite(fileURLToPath(directory));
 }
 try {
  const api=await persistentHandler(db,supabase?store=>localSupabaseAuth(store,supabase):undefined,
   {relational,adminMember,generate,generationMode,knowledgeStub,submissionAdaption,multipleExamples});
  if(seed) await seed(db);
  return {api,db,server:makeLocalServer(undefined,api),close:()=>db.close()};
 } catch(error){
  await db.close();
  throw error;
 }
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 const env=process.env;
 const supabase=env.BEST26_LOCAL_SUPABASE_URL?
  {url:env.BEST26_LOCAL_SUPABASE_URL,publicKey:env.BEST26_LOCAL_SUPABASE_ANON_KEY}:undefined;
 const hq43=env.BEST26_HQ43==="1";
 const hq45=env.BEST26_HQ45==="1";
 const live=hq43||hq45;
 if(live && supabase) throw new Error("Verification requires isolated local authentication");
 const hq45Topics=["花見に持っていきたいもの","電車で地味に助かる瞬間","町の靴修理屋さんに言ってほしい一言"];
 const generate=live?await hq43Provider(env.ADAPTION_API_KEY,{
  model:configuredAdaptionModel(env),...(hq45?{run:"hq45",allowed:hq45Topics}:{}),
 }):undefined;
 const data=hq45?"sns45-live-db":hq43?"sns17-live-db":"sns05-data";
 const runtime=await openPersistentLocal(new URL("../../.work-tmp/"+data+"/",import.meta.url),
  {supabase,relational:live,generate,generationMode:live?"remote":"mock"});
 const {server}=runtime;
 server.listen(Number(process.argv[2]??20267),"127.0.0.1",()=>console.log("http://127.0.0.1:"+server.address().port+"/"));
 const shutdown=()=>server.close(async()=>{await runtime.close();});
 process.once("SIGINT",shutdown);
 process.once("SIGTERM",shutdown);
}

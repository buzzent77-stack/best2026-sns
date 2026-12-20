import {createHandler} from "../../app/api/handler.mjs";
import {createStore} from "./store.mjs";
import {initializeRelational,readState,writeChanges} from "./relational-state.mjs";
import {createModeration} from "../../app/api/moderation.mjs";
import {createLocalKnowledge} from "./local-knowledge.mjs";
import {createAdaptionProvider} from "./adaption.mjs";
import {createShortReference} from "./short-reference.mjs";
import {selectOwnerExample} from "./owner-example.mjs";

export async function persistentHandler(db,makeAuth,{relational=false,adminMember,generate,generationMode,knowledgeStub,submissionAdaption,multipleExamples=false}={}){
 if(relational) await initializeRelational(db);
 else {
 await db.exec(`create table if not exists local_sns_state (
  singleton boolean primary key check(singleton), state jsonb not null
 )`);
 }
 const snapshot=relational?null:(await db.query("select state from local_sns_state where singleton")).rows[0]?.state;
 const trial=relational?null:createStore({state:snapshot});
 const moderation=relational?createModeration(db):undefined;
 if(knowledgeStub && (!relational || generate || makeAuth)) throw new Error("Knowledge review requires isolated stub mode");
 const knowledge=knowledgeStub||submissionAdaption?await createLocalKnowledge(db):undefined;
 const shortReference=knowledge?await createShortReference(db):undefined;
 const approvedExample=knowledge?async(topic,history)=>selectOwnerExample(topic,history)??await knowledge.select(topic,history)??await shortReference.select(topic,history):undefined;
 const provider=submissionAdaption?createAdaptionProvider({...submissionAdaption,
  approvedExample:async(topic,history)=>{
   const owner=selectOwnerExample(topic,history);
   if(owner?.mechanism)return {...owner,mechanismOnly:true};
   return await knowledge.select(topic,{...history,mechanismOnly:true})??await shortReference.select(topic,history);
  },allowApprovedExamples:true}):
 knowledgeStub?async(input,signal)=>{
  const stub=createAdaptionProvider({
   key:"local-fixture",fetcher:(url,request)=>knowledgeStub(url,request,input),
   approvedExample:multipleExamples?undefined:approvedExample,
   experimentalExamples:multipleExamples?(topic,history)=>shortReference.selectPair(topic,history):undefined,
  });
  const result=await stub(input,signal);
  return {...result,mode:"mock"};
 }:generate;
 let tail=Promise.resolve();
 let unavailable=false;
 return async (req,res)=>{
  const adminRoute=req.url.split("?")[0]==="/admin" || req.url.startsWith("/api/admin/");
  if(!req.url.startsWith("/api/") && !adminRoute) return false;
  const operation=tail.then(async()=>{
   const headers=new Map();
   let status, output;
   try {
    if(unavailable) throw new Error("database unavailable");
    const before=relational?await readState(db):null;
    const store=relational?createStore({state:structuredClone(before),generate:provider,generationMode}):trial;
    const admin=adminRoute?await adminMember?.(req):null;
    const auth=adminRoute?{member:()=>admin}:makeAuth?.(store);
    const incoming=adminRoute?{url:req.url,method:req.method,
     headers:{...req.headers,cookie:admin?"best26-local=admin":""},
     [Symbol.asyncIterator]:req[Symbol.asyncIterator].bind(req)}:req;
    if(req.url.split("?")[0]==="/admin" && !admin) headers.set("WWW-Authenticate",'Basic realm="Best2026 local admin"');
    const handle=createHandler(store,auth,{moderation,knowledge,shortReference});
    const handled=await handle(incoming,{
     setHeader:(name,value)=>headers.set(name,value),
     writeHead:(code,values={})=>{status=code;for(const entry of Object.entries(values)) headers.set(...entry);},
     end:value=>{output=value;},
    });
    if(!handled) return res.writeHead(404).end();
    if(req.method!=="GET" && status!==403 && status!==401){
     if(relational) await writeChanges(db,before,store.snapshot());
     else await db.query(`insert into local_sns_state values(true,$1::jsonb)
      on conflict(singleton) do update set state=excluded.state`,[JSON.stringify(store.snapshot())]);
    }
    res.writeHead(status,Object.fromEntries(headers));
    res.end(output);
   } catch {
    unavailable=true;
    res.writeHead(503,{"Content-Type":"application/json","Cache-Control":"no-store"});
    res.end(JSON.stringify({code:"database_unavailable",message:"保存先に接続できません。"}));
   }
  });
  tail=operation.catch(()=>{});
  await operation;
  return true;
 };
}

import {createServer} from "node:http";
import {fileURLToPath} from "node:url";
import {basename,dirname} from "node:path";
import {openPersistentLocal} from "./persistent-local.mjs";
import {localAdmin} from "../../lib/server/local-admin.mjs";
import {hq43Provider} from "../../lib/server/hq43-provider.mjs";
import {configuredAdaptionModel} from "../../lib/server/adaption.mjs";
import {seedSubmission,submissionTypeGuidance} from "../../lib/server/submission.mjs";
import {createSubmissionAudit} from "../../lib/server/submission-audit.mjs";
import {createEditorialPreview} from "../../lib/server/editorial-preview.mjs";
import {createHandler} from "./handler.mjs";
import {generateMock} from "../../lib/server/mock.mjs";

process.env.NEXT_TELEMETRY_DISABLED="1";
const {default:next}=await import("next");
const dir=fileURLToPath(new URL("../../",import.meta.url));
process.chdir(dir);
const port=Number(process.argv[2]??20268);
const publicMode=process.env.BEST26_PUBLIC_HOST==="best2026.buzzent.net";
if(publicMode && (!process.env.BEST26_LOCAL_POSTGRES_URL || !process.env.ADAPTION_API_KEY ||
 !process.env.BEST26_GUEST_SESSION_SECRET || process.env.BEST26_GUEST_SESSION_SECRET.length<32 ||
 process.env.BEST26_SUBMISSION!== "1" || process.env.BEST26_SUBMISSION_LIVE!== "1" ||
 process.env.BEST26_NEXT_PRODUCTION!== "1" || process.env.BEST26_HQ93_AUTH==="1" ||
 process.env.BEST26_LOCAL_SUPABASE_URL)) throw new Error("Public release configuration incomplete");
const hostname=publicMode?"0.0.0.0":"127.0.0.1";
const hq43=process.env.BEST26_HQ43==="1";
const web=next({dev:process.env.BEST26_NEXT_PRODUCTION!=="1",dir,hostname,port});
await web.prepare();
const request=web.getRequestHandler();
const supabase=process.env.BEST26_LOCAL_SUPABASE_URL?{
 url:process.env.BEST26_LOCAL_SUPABASE_URL,publicKey:process.env.BEST26_LOCAL_SUPABASE_ANON_KEY,
}:undefined;
const relational=process.env.BEST26_TRIAL_JSON!=="1";
const formalAuth=process.env.BEST26_HQ93_AUTH==="1";
const combined=process.env.BEST26_HQ96_COMBINED==="1";
const combinedSmoke=combined && process.env.BEST26_HQ96_OFFLINE==="1";
const hq50=process.env.BEST26_HQ50_PREVIEW==="1";
const submission=process.env.BEST26_SUBMISSION==="1";
const submissionLive=submission && process.env.BEST26_SUBMISSION_LIVE==="1";
const submissionTest=submission && process.env.BEST26_SUBMISSION_TEST==="1";
if(combined && (!formalAuth||!submissionLive||port!==(combinedSmoke?20497:20493)||!process.env.ADAPTION_API_KEY)){
 throw new Error("HQ-96 combined candidate requires formal auth and live generation on its dedicated port");
}
if(formalAuth && ((submission&&!combined)||hq43||hq50||!relational||
 supabase?.url!=="https://ynizeisnpveggbviwyxb.supabase.co"||!supabase.publicKey)){
 throw new Error("HQ-93 requires the dedicated Supabase Free test project");
}
const multipleExamples=process.env.BEST26_HQ92_PREVIEW==="1";
if(multipleExamples&&!submissionTest)throw new Error("HQ-92 requires submission test mode");
if(submissionLive && submissionTest) throw new Error("Submission acceptance uses stub responses");
const editorial=process.env.BEST26_HQ48_PREVIEW==="1";
if(submission && (!relational||(supabase&&!combined)||hq43||hq50||editorial)){
 throw new Error("Submission requires its dedicated local database");
}
if(hq50 && (!relational||supabase||hq43||process.env.BEST26_HQ48_PREVIEW==="1")){
 throw new Error("HQ-50 requires its isolated local fixture database");
}
const auditCases=process.env.BEST26_SUBMISSION_AUDIT_CASES;
const auditName=auditCases?basename(dirname(auditCases)):null;
if(auditName && !/^hq\d+$/u.test(auditName))throw new Error("Invalid submission audit directory");
const retainedFormalDb=process.env.BEST26_RETAINED_FORMAL_DB;
if(retainedFormalDb&&(!formalAuth||!/^hq93-formal-\d+$/u.test(retainedFormalDb)))throw new Error("Invalid retained formal test database");
const retainedCombinedDb=process.env.BEST26_RETAINED_COMBINED_DB;
if(retainedCombinedDb&&process.env.BEST26_LOCAL_POSTGRES_URL)throw new Error("Retained PGlite database cannot be replaced by PostgreSQL");
if(retainedCombinedDb&&(!combined||combinedSmoke||!/^hq96-combined-\d+$/u.test(retainedCombinedDb))){
 throw new Error("Invalid retained combined database");
}
const data=combined?(retainedCombinedDb??`hq96-combined-${process.pid}`):formalAuth?(retainedFormalDb??`hq93-formal-${process.pid}`):submissionTest?`submission-test-${process.pid}`:submissionLive&&auditName?`submission-audit-${auditName}-db`:
 submissionLive?"submission-live-db":submission?"submission-db":
 hq50?"hq50-next-db":relational?"sns09-next-db":"sns05-next-data";
const knowledgeStub=hq50||(submission&&!submissionLive)?async(_url,{body},{attempt})=>{
 const payload=JSON.parse(body);
 const {topic}=JSON.parse(payload.input);
 if(submission && process.env.BEST26_SUBMISSION_CAPTURE==="1") console.log(JSON.stringify({submissionStub:payload}));
 return Response.json({status:"completed",output_text:submission
  ? `「${topic}」のローカル試遊用回答（${attempt}案目）。`
  : await generateMock({topic,avoid:[]})});
}:undefined;
const adminMember=localAdmin(process.env.BEST26_LOCAL_ADMIN_ID,process.env.BEST26_LOCAL_ADMIN_PASSWORD);
if(hq43 && (!relational || supabase)) throw new Error("HQ-43 requires the isolated local database");
const generate=hq43?await hq43Provider(process.env.ADAPTION_API_KEY,{model:configuredAdaptionModel(process.env)}):undefined;
const blockExternal=async()=>{throw new Error("HQ-96 offline candidate blocks external requests");};
const submissionAdaption=submissionLive?{key:process.env.ADAPTION_API_KEY,model:configuredAdaptionModel(process.env),
 ...(combinedSmoke?{fetcher:blockExternal}:{}),
 typeGuidance:auditName==="hq89"?submissionTypeGuidance:undefined,
 audit:auditCases?await createSubmissionAudit(auditCases,process.env.ADAPTION_API_KEY):undefined}:undefined;
if(editorial && (hq43||supabase)) throw new Error("Editorial preview must be isolated");
const directory=new URL("../../.work-tmp/"+(hq43?"sns17-live-db":data)+"/",import.meta.url);
if(retainedCombinedDb){
 const {access}=await import("node:fs/promises");
 await access(new URL("PG_VERSION",directory));
}
const runtime=editorial?{api:createHandler(await createEditorialPreview()),close:async()=>{}}:
 await openPersistentLocal(directory,
  {postgresUrl:process.env.BEST26_LOCAL_POSTGRES_URL,supabase:formalAuth?{...supabase,cloudTest:true,formal:true,...(combinedSmoke?{fetcher:blockExternal}:{})}:supabase,relational,adminMember,generate,knowledgeStub,submissionAdaption,multipleExamples,generationMode:hq43||submissionLive?"remote":"mock",
   seed:!retainedCombinedDb&&(submission||formalAuth)?db=>seedSubmission(db,{copyApprovals:submission}):undefined});
const server=createServer(async(req,res)=>{
 if(await runtime.api(req,res)) return;
 await request(req,res);
});
server.listen(port,hostname,()=>console.log(`http://${hostname}:${port}/`));
function shutdown(){
 server.close(async()=>{
  await runtime.close();
  await web.close();
 });
}
process.once("SIGINT",shutdown);
process.once("SIGTERM",shutdown);

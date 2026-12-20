import {createStore} from "../../lib/server/store.mjs";
import {ApiError,fail,uuid} from "../../lib/server/validation.mjs";
import {handleModeration} from "./moderation.mjs";
import {randomUUID,createHmac,timingSafeEqual} from "node:crypto";

const cookieName="best26-local";
const flowCookie="best26-auth-flow";
const cookie=(name,value,age)=>`${name}=${value}; Path=/; HttpOnly; SameSite=Lax${age===undefined?"":"; Max-Age="+age}`;
function json(res,status,data){
 res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
 res.end(JSON.stringify(data));
}
function empty(res){res.writeHead(204,{"Cache-Control":"no-store"});res.end();}
async function body(req){
 if(req.headers["content-type"]?.split(";")[0]!=="application/json") fail(400,"content_type","JSONを送信してください。");
 const chunks=[];
 let size=0;
 for await (const chunk of req){
  size+=chunk.length;
  if(size>8192) fail(400,"too_large","入力が長すぎます。");
  chunks.push(chunk);
 }
 try {
  const value=JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if(!value || typeof value!=="object" || Array.isArray(value)) throw new Error("invalid body");
  return value;
 } catch {fail(400,"invalid_json","入力を読めませんでした。");}
}

const publicHost=process.env.BEST26_PUBLIC_HOST==="best2026.buzzent.net"?"best2026.buzzent.net":null;
function guestAuth(store){
 const secret=process.env.BEST26_GUEST_SESSION_SECRET;
 if(publicHost&&!secret)throw new Error("Guest session secret required");
 const sign=id=>createHmac("sha256",secret).update(id).digest("hex");
 return {
  member(token){
   if(!publicHost)return store.member(token);
   const [id,signature,...rest]=token.split(".");
   if(rest.length||!signature||!/^[a-f0-9]{64}$/.test(signature))return null;
   if(!timingSafeEqual(Buffer.from(signature,"hex"),Buffer.from(sign(id),"hex")))return null;
   return store.member(id);
  },
  issue(){const member=store.issue();return {member,token:publicHost?member.id+"."+sign(member.id):member.id};}
 };
}
export function createHandler(store=createStore(),auth=guestAuth(store), {moderation=store.moderation,knowledge,shortReference}={}){
 return async function handle(req,res){
  const url=new URL(req.url??"/","http://localhost");
  const {pathname,searchParams}=url;
  if(!pathname.startsWith("/api/") && !(moderation && pathname==="/admin")) return false;
  try {
   const host=req.headers.host??"";
   if(publicHost?host!==publicHost:!/^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(host)) fail(403,"host","ローカル専用です。");
   const origin=(publicHost?"https":"http")+"://"+host;
   const method=req.method;
   const isPreview=!!auth.account?.previewLink;
   const sessionCookie=isPreview?"best26-account-preview":cookieName;
   const stateCookie=isPreview?"best26-account-preview-flow":flowCookie;
   const write=method!=="GET";
   if(write && (req.headers.origin!==origin || req.headers["sec-fetch-site"]==="cross-site")){
    fail(403,"origin","同一オリジンから操作してください。");
   }
   const token=req.headers.cookie?.split(";").map(part=>part.trim()).find(part=>part.startsWith(sessionCookie+"="))?.slice(sessionCookie.length+1);
   let member=token?await auth.member(token):null;
   if(pathname==="/api/account" && method==="GET"){
    json(res,200,{enabled:!!auth.account,signedIn:!!member,preview:isPreview});
    return true;
   }
   if(auth.account && pathname.startsWith("/api/account/") && method==="POST"){
    if(pathname==="/api/account/logout"){
     await auth.account.logout(token);
     res.setHeader("Set-Cookie",[cookie(sessionCookie,"",0),cookie(stateCookie,"",0)]);
     empty(res);
     return true;
    }
    const input=await body(req);
    if(pathname==="/api/account/start"){
     const {flow,email}=input;
     if(!["login","register"].includes(flow)||typeof email!=="string"||
      email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)){
      fail(400,"invalid_account_input","メールアドレスを確認してください。");
     }
     if(flow==="register"&&!member)fail(403,"guest_required","先にマイページで表示名を設定してください。");
     const nonce=randomUUID();
     const callback=`http://${host}/auth?state=${nonce}`;
     await auth.account.start({flow,email,token,redirectTo:callback});
     res.setHeader("Set-Cookie",cookie(stateCookie,[nonce,flow,flow==="register"?member.id:""].join("."),900));
     if(isPreview)json(res,200,{previewLink:auth.account.previewLink(callback)});
     else empty(res);
    }else if(pathname==="/api/account/complete"){
     const pending=req.headers.cookie?.split(";").map(part=>part.trim()).find(part=>part.startsWith(stateCookie+"="))
      ?.slice(stateCookie.length+1).split(".");
     if(!pending||pending[0]!==input.state||!["login","register"].includes(pending[1]))
      fail(403,"invalid_confirmation","メールを送信したブラウザでリンクを開いてください。");
     await auth.account.accept(input.accessToken,pending[1]==="register"?uuid(pending[2]):null);
     res.setHeader("Set-Cookie",[cookie(sessionCookie,input.accessToken),cookie(stateCookie,"",0)]);
     empty(res);
    }else fail(404,"not_found","認証操作が見つかりません。");
    return true;
   }
   if(knowledge && pathname.startsWith("/api/admin/knowledge")){
    if(!member) fail(401,"admin_required","管理者としてサインインしてください。");
    if(!await moderation.authorize(member.id)) fail(403,"admin_required","管理者権限が必要です。");
    if(shortReference && method==="PATCH" && /^\/api\/admin\/knowledge\/short-reference\/[^/]+$/u.test(pathname)){
     await shortReference.decide(pathname.split("/").at(-1),member.id,await body(req));empty(res);
    } else if(pathname==="/api/admin/knowledge" && method==="GET") json(res,200,await knowledge.list());
    else if(pathname==="/api/admin/knowledge/education/export" && method==="POST"){
     const input=await body(req);
     json(res,200,await knowledge.education.export(member.id,input.version,input.untrainedOnly===true));
    } else if(pathname==="/api/admin/knowledge/education/collect" && method==="POST"){
     const input=await body(req);
     json(res,200,await knowledge.education.collect(member.id,input.limit));
    } else if(pathname==="/api/admin/knowledge/education/runs" && method==="GET"){
     json(res,200,await knowledge.education.history(member.id));
    } else if(pathname==="/api/admin/knowledge/education/status" && method==="GET"){
     json(res,200,await knowledge.education.status(member.id));
    } else if(pathname==="/api/admin/knowledge/education/runs" && method==="POST"){
     json(res,200,await knowledge.education.recordRun(member.id,await body(req)));
    } else if(method==="PUT" && /^\/api\/admin\/knowledge\/education\/[^/]+$/u.test(pathname)){
     await knowledge.education.clear(pathname.split("/").at(-1),member.id,await body(req));empty(res);
    }
    else if(pathname==="/api/admin/knowledge" && method==="POST"){
     await knowledge.register((await body(req)).postId);empty(res);
    } else if(method==="PATCH" && /^\/api\/admin\/knowledge\/[^/]+$/u.test(pathname)){
     await knowledge.decide(pathname.split("/").at(-1),member,await body(req));empty(res);
    } else fail(404,"not_found","候補操作が見つかりません。");
    return true;
   }
   if(moderation && await handleModeration({req,res,url,member,moderation,json,empty,body})) return true;
   if(write && token && !member){
    res.setHeader("Set-Cookie",sessionCookie+"=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"+(publicHost?"; Secure":""));
    fail(401,"expired_session","セッションが失効しました。");
   }
   const requireMember=async()=>{
    if(!member){
     const session=await auth.issue();
     member=session.member;
     res.setHeader("Set-Cookie",`${sessionCookie}=${session.token}; Path=/; HttpOnly; SameSite=Strict${publicHost?"; Secure":""}`);
    }
    return member;
   };
   const cursor=searchParams.get("cursor")??undefined;
   if(method==="GET" && pathname==="/api/posts"){
    const sort=searchParams.get("sort")??"new";
    if(!["new","popular","following"].includes(sort)) fail(400,"invalid_sort","並び順が正しくありません。");
    const topic=searchParams.get("topicId");
    json(res,200,store.list(member,{sort,cursor,topicId:topic?uuid(topic):undefined}));
   } else if(method==="GET" && pathname==="/api/topics"){
    json(res,200,store.topicList({query:searchParams.get("q")??"",cursor}));
   } else if(pathname==="/api/me" && method==="GET"){
    json(res,200,{...store.me(member),...(auth.account?
     {accountEnabled:true,signedIn:!!member,registered:auth.account.isRegistered(member),accountPreview:isPreview}:{})});
   } else if(pathname==="/api/me" && method==="PATCH"){
    const input=await body(req);
    json(res,200,store.setNickname(await requireMember(),input.nickname));
   } else if(pathname==="/api/me/posts" && method==="GET"){
    const kind=searchParams.get("kind")??"mine";
    if(!["mine","liked"].includes(kind)) fail(400,"invalid_kind","一覧の種類が正しくありません。");
    json(res,200,store.list(member,{kind,cursor}));
   } else if(pathname==="/api/generate" && method==="POST"){
    const input=await body(req);
    json(res,200,await store.generateAnswer(await requireMember(),input));
   } else if(pathname==="/api/posts" && method==="POST"){
    const input=await body(req);
    json(res,201,{post:store.publish(await requireMember(),input)});
   } else if(pathname.startsWith("/api/profiles/")){
    const match=pathname.match(/^\/api\/profiles\/([^/]+)(?:\/(follow|following|followers))?$/u);
    if(!match)fail(404,"not_found","プロフィールが見つかりません。");
    const [,id,action]=match;
    if(method==="GET"&&!action)json(res,200,store.publicProfile(member,id,cursor));
    else if(method==="GET"&&(action==="following"||action==="followers"))json(res,200,{items:store.connections(id,action)});
    else if(method==="PUT"&&action==="follow"){
     if(!member)fail(401,"profile_required","マイページで表示名を設定してください。");
     json(res,200,store.follow(member,id,(await body(req)).following));
    }else fail(404,"not_found","操作が見つかりません。");
   } else {
    const match=pathname.match(/^\/api\/posts\/([^/]+)(?:\/(like|reports|author))?$/u);
    if(!match) fail(404,"not_found","操作が見つかりません。");
    const [,id,action]=match;
    if(!action && method==="GET") json(res,200,store.detail(member,id));
    else if(action==="author" && method==="GET") json(res,200,store.authorPosts(member,id,cursor));
    else if(!action && method==="DELETE"){store.remove(await requireMember(),id);empty(res);}
    else if(action==="like" && method==="PUT"){
     const input=await body(req);
     json(res,200,store.like(await requireMember(),id,input.side));
    } else if(action==="reports" && method==="POST"){
     const input=await body(req);
     store.report(await requireMember(),id,input.reason);empty(res);
    } else fail(404,"not_found","操作が見つかりません。");
   }
  } catch(error){
   if(!(error instanceof ApiError)) {
    json(res,500,{code:"internal",message:"処理を完了できませんでした。"});
   } else {
    if(error.retryAfterSeconds) res.setHeader("Retry-After",String(error.retryAfterSeconds));
    json(res,error.status,{code:error.code,message:error.message,
     ...(error.retryAfterSeconds?{retryAfterSeconds:error.retryAfterSeconds}:{})});
   }
  }
  return true;
 };
}

import {fail,uuid} from "./validation.mjs";

export function localSupabaseAuth(store,{url,publicKey,fetcher=fetch,cloudTest=false,formal=false,previewLink}){
 const base=new URL(url);
 const local=base.protocol==="http:" && ["127.0.0.1","localhost"].includes(base.hostname);
 const isolatedCloud=cloudTest && base.origin==="https://ynizeisnpveggbviwyxb.supabase.co";
 if((!local&&!isolatedCloud) ||
    base.username || base.password || !publicKey) throw new Error("Local Supabase configuration required");
 if(formal&&!isolatedCloud&&!local)throw new Error("Formal authentication requires the dedicated test project");
 if(previewLink&&(!formal||!local||fetcher===fetch))throw new Error("Account preview requires a local stub");
 const registered=new WeakSet();
 async function call(path,token,method="GET",payload){
  return fetcher(new URL("/auth/v1/"+path,base),{method,redirect:"error",signal:AbortSignal.timeout(5000),
   headers:{apikey:publicKey,...(token?{Authorization:"Bearer "+token}:{}),"Content-Type":"application/json"},
   ...(payload!==undefined?{body:JSON.stringify(payload)}:method==="POST"?{body:"{}"}:{})});
 }
 const verifiedUser=async token=>{
  if(typeof token!=="string"||token.length>4096||!/^[-\w]+\.[-\w]+\.[-\w]+$/u.test(token))return null;
  const response=await call("user",token);
  if([401,403].includes(response.status))return null;
  if(!response.ok)fail(503,"auth_unavailable","認証サービスに接続できません。");
  return response.json();
 };
 return {
  async member(token){
   if(formal){
    const user=await verifiedUser(token);
    const member=user?store.member(uuid(user.id)):null;
    if(member&&user.is_anonymous===false&&user.email_confirmed_at)registered.add(member);
    return member;
   }
   if(!/^[\w.-]+$/u.test(token)) return null;
   const response=await call("user",token);
   if([401,403].includes(response.status)) return null;
   if(!response.ok) fail(503,"auth_unavailable","認証サービスに接続できません。");
   const user=await response.json();
   return user.is_anonymous===true?store.member(uuid(user.id)):null;
  },
  async issue(){
   const response=await call("signup",null,"POST");
   if(!response.ok) fail(503,"auth_unavailable","匿名セッションを発行できません。");
   const {user,access_token:token}=await response.json();
   if(user?.is_anonymous!==true || typeof token!=="string" || !/^[\w.-]+$/u.test(token)){
    fail(503,"auth_unavailable","匿名セッションを確認できません。");
   }
   return {member:store.issue(uuid(user.id)),token};
  },
  account:!formal?undefined:{
   previewLink,
   isRegistered:member=>registered.has(member),
   async start({flow,email,token,redirectTo}){
    const query="?redirect_to="+encodeURIComponent(redirectTo);
    if(flow==="register"){
     const guest=await verifiedUser(token);
     if(!guest||guest.is_anonymous!==true||!store.member(uuid(guest.id)))fail(403,"guest_required","ゲストとして投稿または表示名を設定してください。");
     const response=await call("user"+query,token,"PUT",{email});
     if(!response.ok)fail(response.status===429?429:422,"registration_unavailable","登録用メールを送信できませんでした。");
    }else{
     const response=await call("otp"+query,null,"POST",{email,create_user:false});
     if(response.status===429)
      fail(429,"login_rate_limited","認証メールの送信上限に達しました。時間をおいてからお試しください。");
     if(!response.ok)
      fail([400,422].includes(response.status)?422:503,"login_unavailable","ログイン用メールの送信を受け付けられませんでした。");
    }
   },
   async accept(token,ownerId){
    const user=await verifiedUser(token);
    if(!user||user.is_anonymous!==false||!user.email_confirmed_at)
     fail(401,"identity_unconfirmed","確認済みのメール認証が必要です。");
    const userId=uuid(user.id);
    if(ownerId&& (ownerId!==userId||!store.member(userId)))
     fail(403,"identity_mismatch","この環境に登録したアカウントを使用してください。");
    if(!ownerId) store.issue(userId);
   },
   async logout(token){
    if(token){
     const response=await call("logout?scope=local",token,"POST");
     if(!response.ok&&response.status!==401&&response.status!==403)
      fail(503,"logout_unavailable","ログアウトを完了できませんでした。");
    }
   },
  },
 };
}

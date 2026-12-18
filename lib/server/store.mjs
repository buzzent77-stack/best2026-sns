import {randomUUID} from "node:crypto";
import {ApiError,comparable,fail,line,normalize,topicText,uuid} from "./validation.mjs";
import {generateMock} from "./mock.mjs";

const editor="ベスト2026位編集部";
const day=86_400_000;
const pageSize=20;
const limit=Object.freeze({user:12,global:120,windowMs:60_000});
const key=(...parts)=>parts.join(":");
const desc=(a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||b.id.localeCompare(a.id);

function paginate(rows,cursor,makeKey,compare){
 if(cursor){
  let after;
  try {after=JSON.parse(Buffer.from(cursor,"base64url").toString("utf8"));}
  catch {fail(400,"invalid_cursor","ページ位置が正しくありません。");}
  if(!Array.isArray(after) || typeof after[0]!=="number" || !Number.isFinite(after[0]) ||
     typeof after[1]!=="number" || !Number.isFinite(after[1])) fail(400,"invalid_cursor","ページ位置が正しくありません。");
  uuid(after[2]);
  rows=rows.filter(row=>compare(makeKey(row),after)>0);
 }
 const items=rows.slice(0,pageSize);
 return {items,nextCursor:rows.length>pageSize?Buffer.from(JSON.stringify(makeKey(items.at(-1)))).toString("base64url"):null};
}

export function createStore({generate=generateMock,generationMode="mock",now=Date.now,timeoutMs=15000,state={}}={}){
 const profiles=new Map(state.profiles), topics=new Map(state.topics), generations=new Map(state.generations);
 for(const profile of profiles.values())profile.publicId??=randomUUID();
 const posts=new Map(state.posts), reports=new Map(state.reports), postRequests=new Map(state.postRequests);
 const votes=new Map(state.votes?.map(([id,rows])=>[id,new Map(rows)]));
 const follows=new Set(state.follows);
 const generationRequests=new Map(state.generationRequests);
 const recent=state.recent??[];
 const issue=(id=randomUUID())=>{
  if(profiles.has(id)) return profiles.get(id);
  const member={id,nickname:null,publicId:randomUUID()};
  profiles.set(member.id,member);
  return member;
 };
 const timestamp=()=>new Date(now()).toISOString();
 const published=id=>{
  const post=posts.get(uuid(id));
  if(post?.status!=="published") fail(404,"not_found","公開中の投稿が見つかりません。");
  return post;
 };
 const findTopic=title=>{
  const normalized=normalize(title);
  if(!topics.has(normalized)) topics.set(normalized,{id:randomUUID(),title,createdAt:timestamp()});
  return topics.get(normalized);
 };
 const postVotes=post=>votes.get(post.id)??new Map();
 const view=(post,member)=>{
  const likes={ai:0,human:0};
  const ballot=postVotes(post);
  const nickname=profiles.get(post.authorId).nickname;
  for(const {side} of ballot.values()) likes[side]++;
  return {
   id:post.id,topic:{id:post.topic.id,title:post.topic.title},
   parentId:posts.get(post.parentId)?.status==="published"?post.parentId:null,
   author:{nickname,isSeed:nickname===editor},
   aiAnswer:generations.get(post.generationId).answer,aiMode:generations.get(post.generationId).mode??"mock",
   aiPath:post.parentId&&!post.requestedGenerationId?"inherited":(generations.get(post.generationId).path??"new"),humanAnswer:post.humanAnswer,
   likes,mySide:ballot.get(member?.id)?.side??null,isMine:post.authorId===member?.id,createdAt:post.createdAt,
  };
 };
 const children=()=>[...posts.values()].filter(post=>post.status==="published");
 const filter=(member,{kind,topicId,authorId,editorial=false})=>children().filter(post=>
  (!topicId || post.topic.id===topicId) &&
  (!authorId || (editorial?profiles.get(post.authorId).nickname===editor:post.authorId===authorId)) && (!kind ||
   (kind==="mine"?post.authorId===member?.id:postVotes(post).has(member?.id))));
 const list=(member,{sort="new",kind,topicId,cursor,authorId,editorial}={})=>{
  const cutoff=now()-day;
  const popularity=post=>sort==="popular"?[...postVotes(post).values()].filter(v=>v.at>=cutoff).length:0;
  const makeKey=post=>[popularity(post),Date.parse(post.createdAt),post.id];
  const compare=(a,b)=>b[0]-a[0]||b[1]-a[1]||b[2].localeCompare(a[2]);
  const posts=filter(member,{kind,topicId,authorId,editorial});
  const visible=sort==="following"?posts.filter(post=>follows.has(key(member?.id,post.authorId))):posts;
  const page=paginate(visible.sort((a,b)=>compare(makeKey(a),makeKey(b))),cursor,makeKey,compare);
  return {...page,items:page.items.map(post=>view(post,member))};
 };
 const topicList=({query="",cursor}={})=>{
  const q=query===""?"":normalize(line(query,30));
  const active=new Map();
  for(const post of children()){
   if(normalize(post.topic.title).includes(q)){
    if(!active.has(post.topic.id)) active.set(post.topic.id,{...post.topic,count:0});
    active.get(post.topic.id).count++;
   }
  }
  const makeKey=item=>[0,Date.parse(item.createdAt),item.id];
  const page=paginate([...active.values()].sort(desc),cursor,makeKey,(a,b)=>b[1]-a[1]||b[2].localeCompare(a[2]));
  return {...page,items:page.items.map(({id,title,count})=>({id,title,count}))};
 };
 const setNickname=(member,value)=>{
  const nickname=line(value,16);
  if(comparable(nickname)===comparable(editor)) fail(403,"reserved_name","この表示名は使用できません。");
  member.nickname=nickname;
  return {nickname};
 };
 function reserve(member){
  const time=now();
  while(recent.length && recent[0].at<=time-limit.windowMs) recent.shift();
  const own=recent.filter(row=>row.userId===member.id);
  if(own.length>=limit.user || recent.length>=limit.global){
   const error=new ApiError(429,"rate_limited","時間をおいて再試行してください。");
   error.retryAfterSeconds=Math.max(1,Math.ceil(Math.max(
    own.length>=limit.user?own[0].at+limit.windowMs-time:0,
    recent.length>=limit.global?recent[0].at+limit.windowMs-time:0)/1000));
   throw error;
  }
  recent.push({userId:member.id,at:time});
 }
 async function generateAnswer(member,body){
  const requestId=uuid(body.requestId), draftId=uuid(body.draftId);
  const derived=body.parentId!==undefined;
  if(derived===(body.topic!==undefined)) fail(400,"invalid_source","お題か元投稿を一つ指定してください。");
  const parentId=derived?uuid(body.parentId):null;
  const title=derived?null:topicText(body.topic);
  const fingerprint=JSON.stringify([draftId,parentId,title&&normalize(title)]);
  const requestKey=key(member.id,requestId);
  const prior=generationRequests.get(requestKey);
  if(prior){
   if(prior.fingerprint!==fingerprint) fail(409,"request_conflict","送信IDが別の入力に使用されています。");
   if(prior.error) fail(prior.error.status,prior.error.code,prior.error.message);
   const result=await (prior.promise??prior.result);
   return result.mode==="remote"?{...result,path:"replay"}:result;
  }
  let parent;
  if(derived) {
   parent=posts.get(parentId);
   if(parent?.status!=="published") fail(409,"parent_unavailable","元投稿を利用できません。新規のお題から作成してください。");
  }
  const existing=[...generations.values()].filter(g=>g.ownerId===member.id && g.draftId===draftId);
  const normalized=derived?normalize(parent.topic.title):normalize(title);
  if(existing.some(g=>g.parentId!==parentId || normalize(g.topic.title)!==normalized)){
   fail(409,"draft_conflict","お題の変更には新しい下書きIDが必要です。");
  }
  if(existing.some(g=>g.state==="pending")) fail(409,"generation_pending","この下書きの回答を生成中です。");
  const maximum=derived?1:3;
  if(existing.length>=maximum) fail(429,"draft_limit","この下書きの生成回数に達しました。");
  reserve(member);
  const topic=derived?parent.topic:findTopic(title);
  const row={id:randomUUID(),ownerId:member.id,draftId,topic,parentId,state:"pending",requestId,
   attempt:existing.length+1,createdAt:timestamp()};
  const avoid=[...new Set([...(parent?[generations.get(parent.generationId).answer]:[]),
   ...existing.filter(g=>g.state==="completed").map(g=>g.answer)])].slice(0,2);
  generations.set(row.id,row);
  const record={fingerprint};
  const promise=Promise.resolve().then(async()=>{
   const controller=new AbortController();
   const {signal}=controller;
   let timer;
   try {
    const timeout=new Promise((_,reject)=>{
     timer=setTimeout(()=>{
      controller.abort();
      reject(new Error("generation timeout"));
     },timeoutMs);
    });
    const response=await Promise.race([generate({topic:topic.title,avoid,attempt:row.attempt,
     used:existing.flatMap(item=>item.exampleId?.split(",")??[]),onSelection:id=>{row.exampleId=id;}},signal),timeout]);
    if(response?.status==="rate_limited"){
     const error=new ApiError(429,"provider_rate_limited","実生成が制限されました。");
     error.retryAfterSeconds=response.retryAfterSeconds;
     throw error;
    }
    const answer=line(typeof response==="string"?response:response.answer,80);
    row.mode=["remote","editorial"].includes(response?.mode)?response.mode:"mock";
    if(row.mode==="remote")row.model=response.model;
    row.path=response?.path==="replay"?"replay":"new";
    if(avoid.some(item=>comparable(item)===comparable(answer))) throw new Error("duplicate output");
    row.answer=answer;
    row.state="completed";
    record.result={generationId:row.id,topicId:topic.id,answer,remaining:maximum-existing.length-1,mode:row.mode,path:row.path};
    return record.result;
   } catch (error) {
    row.state="failed";
    record.error=signal.aborted
     ? {status:504,code:"generation_timeout",message:"生成が時間内に完了しませんでした。"}
     : {status:502,code:"generation_failed",message:"回答を生成できませんでした。"};
    if(error?.status===429) record.error={status:429,code:error.code,message:error.message};
    row.errorCode=record.error.code;
    if(error?.status===429) throw error;
    fail(record.error.status,record.error.code,record.error.message);
   } finally {clearTimeout(timer);}
  });
  record.promise=promise;
  generationRequests.set(requestKey,record);
  return promise;
 }
 function publish(member,body){
  const requestId=uuid(body.requestId);
  const parentId=body.parentId===undefined?null:uuid(body.parentId);
  const generationId=body.generationId===undefined?null:uuid(body.generationId);
  const humanAnswer=line(body.humanAnswer,80);
  const requestKey=key(member.id,requestId);
  const fingerprint=JSON.stringify([parentId,generationId,humanAnswer]);
  const prior=postRequests.get(requestKey);
  if(prior){
   if(prior.fingerprint!==fingerprint) fail(409,"request_conflict","送信IDが別の入力に使用されています。");
   return view(published(prior.post.id),member);
  }
  if(!member.nickname) fail(409,"nickname_required","初投稿の前に表示名を登録してください。");
  const parent=parentId?posts.get(parentId):null;
  if(parentId && parent?.status!=="published") fail(409,"parent_unavailable","元投稿を利用できません。新規のお題から作成してください。");
  const generation=generations.get(generationId??parent?.generationId);
  if(generation?.state!=="completed" || (generationId && generation.ownerId!==member.id) ||
     (parent && generation.topic.id!==parent.topic.id) || (!parent && generation.parentId)){
   fail(400,"invalid_generation","この投稿に使える生成回答を選んでください。");
  }
  if(!comparable(humanAnswer) || comparable(humanAnswer)===comparable(generation.answer)){
   fail(422,"similar_answer","AIの回答と異なる回答を入力してください。");
  }
  const post={id:randomUUID(),authorId:member.id,topic:generation.topic,generationId:generation.id,
   parentId,requestId,requestedGenerationId:generationId,humanAnswer,createdAt:timestamp(),status:"published"};
  posts.set(post.id,post);
  postRequests.set(requestKey,{fingerprint,post});
  return view(post,member);
 }
 const like=(member,id,side)=>{
  const post=published(id);
  if(!["ai","human",null].includes(side)) fail(400,"invalid_side","有効ないいねを指定してください。");
  const ballot=postVotes(post);
  if(side===null) ballot.delete(member.id);
  else if(ballot.get(member.id)?.side!==side) ballot.set(member.id,{side,at:now()});
  votes.set(post.id,ballot);
  const {mySide,likes}=view(post,member);
  return {mySide,likes};
 };
 const publicMember=id=>{
  const wanted=uuid(id);
  const profile=[...profiles.values()].find(row=>row.publicId===wanted&&row.nickname&&row.nickname!==editor);
  if(!profile)fail(404,"not_found","プロフィールが見つかりません。");
  return profile;
 };
 const connections=(id,direction)=>[...follows].map(relation=>relation.split(":"))
  .filter(([from,to])=>direction==="following"?from===id:to===id)
  .map(([from,to])=>profiles.get(direction==="following"?to:from));
 const counts=profile=>({
  postCount:filter(profile,{kind:"mine"}).length,
  followingCount:connections(profile?.id,"following").length,
  followerCount:connections(profile?.id,"followers").length,
 });
 const publicProfile=(member,profile,cursor)=>({
  author:{nickname:profile.nickname,isSeed:false},publicId:profile.publicId,
  isMine:member?.id===profile.id,isFollowing:follows.has(key(member?.id,profile.id)),
  ...counts(profile),...list(member,{authorId:profile.id,cursor}),
 });
 return {
  snapshot:()=>({profiles:[...profiles],topics:[...topics],generations:[...generations],posts:[...posts],
   reports:[...reports],follows:[...follows],postRequests:[...postRequests],recent,
   votes:[...votes].map(([id,rows])=>[id,[...rows]]),
   generationRequests:[...generationRequests].map(([id,{fingerprint,result,error}])=>[id,{fingerprint,result,error}])}),
  issue,member:id=>profiles.get(id),list,topicList,setNickname,generateAnswer,publish,like,
  authorPosts:(member,id,cursor)=>{
   const post=published(id);
   const {author}=view(post,member);
   if(!author.isSeed)return publicProfile(member,profiles.get(post.authorId),cursor);
   const options={authorId:post.authorId,editorial:true};
   return {author,postCount:filter(member,options).length,followingCount:0,followerCount:0,...list(member,{...options,cursor})};
  },
  publicProfile:(member,id,cursor)=>publicProfile(member,publicMember(id),cursor),
  connections:(id,direction)=>connections(publicMember(id).id,direction)
   .map(({nickname,publicId})=>({nickname,publicId})),
  follow(member,id,following){
   const target=publicMember(id);
   if(!member.nickname)fail(409,"nickname_required","マイページで表示名を設定してください。");
   if(member.id===target.id)fail(400,"self_follow","自分自身はフォローできません。");
   if(typeof following!=="boolean")fail(400,"invalid_follow","フォロー状態が不正です。");
   const relation=key(member.id,target.id);
   if(following)follows.add(relation);
   else follows.delete(relation);
   return {isFollowing:following,...counts(target)};
  },
  me:member=>({nickname:member?.nickname??null,publicId:member?.nickname?member.publicId:null,...counts(member),generationMode}),
  detail:(member,id)=>{
   const post=published(id);
   return {post:view(post,member),related:filter(member,{topicId:post.topic.id}).filter(row=>row!==post)
    .sort(desc).slice(0,3).map(row=>view(row,member))};
  },
  remove(member,id){
   const post=published(id);
   if(post.authorId!==member.id) fail(403,"not_owner","この投稿は削除できません。");
   post.status="deleted";
  },
  report(member,id,reason){
   const post=published(id);
   if(!["privacy","abuse","spam","other"].includes(reason)) fail(400,"invalid_reason","通報理由を選んでください。");
   const idempotencyKey=key(post.id,member.id);
   if(!reports.has(idempotencyKey)) reports.set(idempotencyKey,{reason,createdAt:timestamp()});
  },
 };
}

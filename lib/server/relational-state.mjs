import {readFile} from "node:fs/promises";

const generationMode=model=>model==="mock"||model==="editorial"?model:"remote";

export async function initializeRelational(db){
 const {rows}=await db.query("select to_regclass('best26.posts') as posts");
 if(!rows[0].posts){
  await db.exec("create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key)");
  for(const name of ["20261216011500_best26.sql","20261216061400_moderation.sql"]){
   await db.exec(await readFile(new URL("../../supabase/migrations/"+name,import.meta.url),"utf8"));
  }
 }
 await db.exec(`create table if not exists best26.local_generation_context (
  id uuid primary key references best26.ai_generations, parent_id uuid references best26.posts
 );
 create table if not exists best26.local_post_context (
  id uuid primary key references best26.posts, requested_generation_id uuid
 );
 alter table best26.local_generation_context add column if not exists display_path text not null default 'new'
 check(display_path in ('new','replay'));
 alter table best26.local_generation_context add column if not exists example_id text;
 alter table best26.profiles add column if not exists public_id uuid not null default gen_random_uuid();
 create unique index if not exists profile_public_id on best26.profiles(public_id);
 create table if not exists best26.follows(
  follower_id uuid not null references best26.profiles(id),
  followed_id uuid not null references best26.profiles(id),
  primary key(follower_id,followed_id), check(follower_id<>followed_id)
 );
 create index if not exists follows_followed on best26.follows(followed_id,follower_id)`);
}

export async function readState(db){
 const query=async sql=>(await db.query(sql)).rows;
 const profiles=(await query('select id,nickname,public_id as "publicId" from best26.profiles')).map(row=>[row.id,row]);
 const topics=(await query("select id,title,normalized,created_at from best26.topics"))
  .map(row=>[row.normalized,{id:row.id,title:row.title,createdAt:row.created_at}]);
 const topicById=new Map(topics.map(([,row])=>[row.id,row]));
 const generations=[],generationRequests=[],recent=[];
 for(const row of await query(`select g.*,c.parent_id,c.display_path,c.example_id from best26.ai_generations g
  left join best26.local_generation_context c on g.id=c.id order by g.created_at`)){
  const topic=topicById.get(row.topic_id),errorCode=row.error_code, parentId=row.parent_id;
  generations.push([row.id,{id:row.id,topic,parentId,ownerId:row.owner_id,draftId:row.draft_id,
   requestId:row.request_id,attempt:row.attempt,state:row.state,answer:row.answer,errorCode,createdAt:row.created_at,
   mode:generationMode(row.model),path:row.display_path??"new",exampleId:row.example_id}]);
  const fingerprint=JSON.stringify([row.draft_id,parentId,parentId?null:topics.find(([,item])=>item.id===topic.id)[0]]);
  const result={generationId:row.id,topicId:topic.id,answer:row.answer,remaining:(parentId?1:3)-row.attempt,
   mode:generationMode(row.model),path:row.display_path??"new"};
  const error=errorCode==="generation_timeout"?
   {status:504,code:errorCode,message:"生成が時間内に完了しませんでした。"}:
   {status:502,code:"generation_failed",message:"回答を生成できませんでした。"};
  generationRequests.push([row.owner_id+":"+row.request_id,{fingerprint,...(row.state==="completed"?{result}:{error})}]);
  recent.push({userId:row.owner_id,at:Date.parse(row.created_at)});
 }
 const posts=[],postRequests=[];
 for(const row of await query(`select p.*,c.requested_generation_id from best26.posts p
  left join best26.local_post_context c on p.id=c.id`)){
  const post={id:row.id,authorId:row.author_id,topic:topicById.get(row.topic_id),generationId:row.generation_id,
   parentId:row.parent_id,requestId:row.request_id,requestedGenerationId:row.requested_generation_id,
   humanAnswer:row.human_answer,createdAt:row.created_at,status:row.status};
  posts.push([row.id,post]);
  postRequests.push([row.author_id+":"+row.request_id,{post,fingerprint:JSON.stringify([post.parentId,post.requestedGenerationId,post.humanAnswer])}]);
 }
 const votes=new Map();
 for(const row of await query("select * from best26.likes")){
  if(!votes.has(row.post_id)) votes.set(row.post_id,[]);
  votes.get(row.post_id).push([row.user_id,{side:row.side,at:Date.parse(row.updated_at)}]);
 }
 const reports=(await query("select * from best26.reports")).map(row=>
  [row.post_id+":"+row.reporter_id,{reason:row.reason,createdAt:row.created_at}]);
 const follows=(await query("select follower_id,followed_id from best26.follows")).map(row=>row.follower_id+":"+row.followed_id);
 return {profiles,topics,generations,generationRequests,recent,posts,postRequests,votes:[...votes],reports,follows};
}

export async function writeChanges(db,before,after){
 const old=Object.fromEntries(["profiles","topics","generations","posts","votes","reports"].map(name=>[name,new Map(before[name])]));
 await db.transaction(async tx=>{
  const q=(sql,...args)=>tx.query(sql,args);
  for(const [id,row] of after.profiles){
   if(!old.profiles.has(id)) await q("insert into auth.users(id) values($1) on conflict do nothing",id);
   if(old.profiles.get(id)?.nickname!==row.nickname) await q(
    "insert into best26.profiles(id,nickname,public_id) values($1,$2,coalesce($3,gen_random_uuid())) on conflict(id) do update set nickname=excluded.nickname",id,row.nickname,row.publicId??null);
  }
  for(const [normalized,row] of after.topics) if(!old.topics.has(normalized)){
   await q("insert into best26.topics(id,title,normalized,created_at) values($1,$2,$3,$4)",row.id,row.title,normalized,row.createdAt);
  }
  for(const [id,row] of after.generations) if(!old.generations.has(id)){
   await q(`insert into best26.ai_generations
    (id,owner_id,topic_id,draft_id,request_id,attempt,state,model,answer,error_code,created_at)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,id,row.ownerId,row.topic.id,row.draftId,row.requestId,
    row.attempt,row.state,row.mode==="remote"?(row.model??"gemma-4-31b-it"):row.mode??"mock",row.answer??null,row.errorCode??null,row.createdAt);
   await q("insert into best26.local_generation_context(id,parent_id,display_path,example_id) values($1,$2,$3,$4)",
    id,row.parentId,row.path??"new",row.exampleId??null);
  }
  for(const [id,row] of after.posts){
   const previous=old.posts.get(id);
   if(!previous){
    await q(`insert into best26.posts(id,author_id,topic_id,generation_id,parent_id,request_id,human_answer,created_at)
     values($1,$2,$3,$4,$5,$6,$7,$8)`,id,row.authorId,row.topic.id,row.generationId,row.parentId,row.requestId,row.humanAnswer,row.createdAt);
    await q("insert into best26.local_post_context values($1,$2)",id,row.requestedGenerationId);
   } else if(previous.status!==row.status && row.status==="deleted"){
    await q("select best26.delete_own_post($1,$2)",id,row.authorId);
   }
  }
  for(const [id,rows] of after.votes){
   const previous=new Map(old.votes.get(id));
   const current=new Map(rows);
   for(const user of new Set([...previous.keys(),...current.keys()])){
    const side=current.get(user)?.side;
    if(previous.get(user)?.side!==side) await q("select best26.set_like($1,$2,$3)",id,user,side??null);
   }
  }
  const previousFollows=new Set(before.follows);
  const currentFollows=new Set(after.follows);
  for(const relation of previousFollows)if(!currentFollows.has(relation)){
   await q("delete from best26.follows where follower_id=$1 and followed_id=$2",...relation.split(":"));
  }
  for(const relation of currentFollows)if(!previousFollows.has(relation)){
   await q("insert into best26.follows values($1,$2) on conflict do nothing",...relation.split(":"));
  }
  for(const [key,row] of after.reports) if(!old.reports.has(key)){
   const [id,user]=key.split(":");
   await q("insert into best26.reports(post_id,reporter_id,reason,created_at) values($1,$2,$3,$4)",id,user,row.reason,row.createdAt);
  }
 });
}

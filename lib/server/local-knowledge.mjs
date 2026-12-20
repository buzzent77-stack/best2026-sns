import {classify} from "./hq47/selector.mjs";
import {comparable,fail,line,uuid} from "./validation.mjs";
import {createEducationExport,sensitive} from "./education-export.mjs";

export async function createLocalKnowledge(db){
 await db.exec(`create table if not exists best26.local_knowledge (
 post_id uuid primary key references best26.posts,
 state text not null default 'pending' check(state in ('pending','adopted','rejected','revoked')),
 answer text, mechanism text, reason text, reviewer uuid references best26.profiles,
 reviewed_at timestamptz
 );
 alter table best26.local_knowledge add column if not exists revocation_reason text`);
 return {
  education:await createEducationExport(db),
  async list(){
   const {rows}=await db.query(`select k.*,t.title,(select count(*)::int from best26.likes l
    where l.post_id=p.id and l.side='human') as votes
    from best26.local_knowledge k join best26.posts p on p.id=k.post_id
    join best26.topics t on t.id=p.topic_id order by votes desc,p.created_at desc,p.id`);
   return {items:rows};
  },
  async register(id){
   const {rows}=await db.query("select id from best26.posts where id=$1 and status='published'",[uuid(id)]);
   if(!rows.length) fail(404,"not_found","公開中の候補投稿がありません。");
   await db.query("insert into best26.local_knowledge(post_id) values($1) on conflict do nothing",[id]);
  },
  async decide(id,member,input){
   const state=input.state;
   if(!["adopted","rejected","revoked"].includes(state)) fail(400,"invalid_state","採否を指定してください。");
   const reason=line(input.reason,120);
   const answer=state==="adopted"?line(input.answer,80):null;
   const mechanism=state==="adopted" || state==="rejected"?line(input.mechanism,100):null;
   if(state==="adopted" && input.publicExample!==true) fail(400,"public_example_required","公開可能な編集作例であることを確認してください。");
   const {rows}=await db.query(`update best26.local_knowledge set state=$2,
    reason=case when $2='revoked' then reason else $3 end,
    revocation_reason=case when $2='revoked' then $3 else revocation_reason end,
    answer=coalesce($4,answer),mechanism=coalesce($5,mechanism),reviewer=$6,reviewed_at=now()
    where post_id=$1 and (($2='revoked' and state='adopted') or ($2 in ('adopted','rejected') and state='pending'))
    and ($2<>'adopted' or exists(select from best26.posts where id=$1 and status='published')) returning post_id`,
   [uuid(id),state,reason,answer,mechanism,member.id]);
   if(!rows.length) fail(409,"invalid_transition","現在の候補状態から変更できません。");
  },
  async select(topic,{used=[],avoid=[],mechanismOnly=false}={}){
   const kind=classify(topic);
   if(!kind) return;
   const {rows}=await db.query(`select k.post_id as id,k.answer,k.mechanism,t.title,p.human_answer
    from best26.local_knowledge k join best26.posts p on p.id=k.post_id
    join best26.topics t on t.id=p.topic_id where k.state='adopted' and p.status='published' and (not $1::boolean or exists(select 1 from best26.education_clearance c where c.post_id=k.post_id and c.answer=k.answer))
    order by k.reviewed_at desc,k.post_id`,[mechanismOnly]);
   const row=rows.find(item=>{
    if(comparable(item.title)===comparable(topic)||classify(item.title)!==kind||
       used.includes(item.id)||avoid.some(answer=>comparable(answer)===comparable(item.answer)))return false;
    if(!mechanismOnly)return true;
    const mechanism=comparable(item.mechanism??"");
    return !!mechanism && !sensitive.test(item.mechanism.normalize("NFKC")) && [item.answer,item.human_answer,item.title].every(value=>{
     const original=comparable(value??"");
     return !original||!mechanism.includes(original);
    });
   });
   if(!row)return;
   return {id:row.id,answer:row.answer,mechanism:row.mechanism,...(mechanismOnly?{mechanismOnly:true,checkReferenceSimilarity:true}:{})};
  },
 };
}

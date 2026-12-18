import outputs from "../../content/hq64/outputs.json" with {type:"json"};
import delta from "../../content/hq65/integration-review-delta.json" with {type:"json"};
import decisions from "../../content/hq67/short-reference-decisions.json" with {type:"json"};
import provenance from "../../content/hq68/verified-originals.json" with {type:"json"};
import {createHash} from "node:crypto";
import {selectExample} from "../../content/hq64/select-example.mjs";
import {comparable,fail,line} from "./validation.mjs";

const byId=new Map(outputs.map(row=>[row.id,row]));
const clearedForReview=new Set(delta.permission.idsNotHeld);
const quarantine=new Set(provenance.excluded.map(row=>row.id));
const eligible=new Set(decisions.entries.filter(row=>row.decision==="eligible_after_permission" &&
 row.origin==="original synthetic" && !quarantine.has(row.id)).map(row=>row.id));
const version=id=>{
 const row=byId.get(id);
 return row && createHash("sha256").update(JSON.stringify([id,row.topic,row.kind,row.answer])).digest("hex");
};
const nearGroups=delta.nearMechanisms.map(row=>new Set([...row.ids,...(row.legacyIds??[])]));

export async function createShortReference(db){
 await db.exec(`create table if not exists best26.short_reference_review (
  example_id text primary key, approved boolean not null, meaning_key text not null,
  reason text not null, reviewer uuid not null references best26.profiles, reviewed_at timestamptz not null default now()
 );
 alter table best26.short_reference_review add column if not exists content_sha256 text;
 create unique index if not exists short_reference_meaning on best26.short_reference_review(meaning_key) where approved;
 revoke all on best26.short_reference_review from public, anon, authenticated, best26_app`);
 async function selectMany(topic,{used,avoid,preferredIds=[]},limit){
  const {rows}=await db.query("select example_id,content_sha256 from best26.short_reference_review where approved");
  const approvedIds=rows.filter(row=>row.content_sha256===version(row.example_id)).map(row=>row.example_id)
   .filter(id=>clearedForReview.has(id)&&eligible.has(id));
  const previous=new Set(used);
  const selected=[];
  while(selected.length<limit){
   const blocked=nearGroups.filter(group=>[...group].some(id=>previous.has(id))).flatMap(group=>[...group]);
   const next=selectExample(topic,{approvedIds,used:[...previous,...blocked],avoid,preferredIds});
   if(!next)break;
   selected.push(next);
   previous.add(next.id);
  }
  return selected;
 }
 return {
  async decide(id,actor,input){
   if(!byId.has(id)) fail(404,"not_found","短文候補が見つかりません。");
   const reason=line(input.reason,120);
   if(input.state==="revoked"){
    const result=await db.query(`update best26.short_reference_review set approved=false,reason=$2,
     reviewer=$3,reviewed_at=now() where example_id=$1 and approved returning example_id`,[id,reason,actor]);
    if(!result.rows.length) fail(409,"invalid_transition","採用中の短文がありません。");
    return;
   }
   if(!clearedForReview.has(id)||!eligible.has(id)) fail(409,"reference_on_hold","査読差分で参照対象外の短文です。");
   if(input.state!=="adopted" || input.permissionReviewed!==true || input.meaningReviewed!==true){
    fail(400,"review_required","利用許可と意味重複の確認が必要です。");
   }
   const meaningKey=comparable(line(input.meaningKey,100));
   if(!meaningKey) fail(400,"review_required","発想を識別できる分類を指定してください。");
   try {
    await db.query(`insert into best26.short_reference_review(example_id,approved,meaning_key,reason,reviewer,content_sha256)
     values($1,true,$2,$3,$4,$5) on conflict(example_id) do update set approved=true,
     meaning_key=excluded.meaning_key,reason=excluded.reason,reviewer=excluded.reviewer,
     content_sha256=excluded.content_sha256,reviewed_at=now()`,[id,meaningKey,reason,actor,version(id)]);
   } catch(error) {
    if(error.code==="23505") fail(409,"meaning_duplicate","同じ発想の短文が採用済みです。");
    throw error;
   }
  },
  async select(topic,history){return (await selectMany(topic,history,1))[0]??null;},
  selectPair:(topic,history)=>selectMany(topic,history,2),
 };
}

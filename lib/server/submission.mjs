import {PGlite} from "@electric-sql/pglite";
import {access} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import approved from "../../content/hq68/verified-originals.json" with {type:"json"};
import {createShortReference} from "./short-reference.mjs";
import {createEditorialPreview} from "./editorial-preview.mjs";
import {readState,writeChanges} from "./relational-state.mjs";

export const submissionTypeGuidance={
 持ち物:"その場で起きがちな一つの困り事に使う物。定番の品を思いついたら、現地の小さな一手間に着目する。",
 瞬間:"直前まで残っていた一手間が消えたと分かる、目に見える動作で終える。",
 台詞:"相手の小さな迷いや妙なこだわりを見抜いた一言。その場所についての感想だけで終えない。",
};

export async function seedSubmission(db,{copyApprovals=false,
 registry=new URL("../../.work-tmp/hq50-next-db/",import.meta.url)}={}){
 const state=await readState(db);
 if(state.posts.length===0){
  const editorial=await createEditorialPreview();
  const seed=editorial.snapshot();
  for(const [,profile] of seed.profiles) profile.nickname="ベスト2026位編集部";
  seed.profiles.push(...state.profiles);
  await writeChanges(db,state,seed);
 }
 if(!copyApprovals)return;
 try {await access(new URL("PG_VERSION",registry));}
 catch(error){
  if(error.code!=="ENOENT")throw error;
  await importReviewedManifest(db);
  return;
 }
 const source=new PGlite(fileURLToPath(registry));
 try {
  const {rows}=await source.query("select * from best26.short_reference_review");
  await db.transaction(async tx=>{
   for(const row of rows){
    await tx.query("insert into auth.users(id) values($1) on conflict do nothing",[row.reviewer]);
    await tx.query("insert into best26.profiles(id) values($1) on conflict do nothing",[row.reviewer]);
    await tx.query(`insert into best26.short_reference_review
     (example_id,approved,meaning_key,reason,reviewer,reviewed_at,content_sha256)
     values($1,$2,$3,$4,$5,$6,$7) on conflict(example_id) do update
     set approved=false where not excluded.approved`,
     [row.example_id,row.approved,row.meaning_key,row.reason,row.reviewer,row.reviewed_at,row.content_sha256]);
   }
  });
 } finally {await source.close();}
}

async function importReviewedManifest(db){
 const actor="71a00000-0000-4000-8000-000000000001";
 await db.transaction(async tx=>{
  await tx.query("insert into auth.users(id) values($1) on conflict do nothing",[actor]);
  await tx.query("insert into best26.profiles(id) values($1) on conflict do nothing",[actor]);
  const review=await createShortReference(tx);
  const {rows}=await tx.query("select example_id from best26.short_reference_review");
  const known=new Set(rows.map(row=>row.example_id));
  for(const {id,topic,answer,meaningKey,recordSha256} of approved.records){
   if(known.has(id))continue;
   if(createHash("sha256").update(JSON.stringify({id,topic,answer})).digest("hex")!==recordSha256){
    throw new Error("Invalid approved reference: "+id);
   }
   await review.decide(id,actor,{state:"adopted",reason:"HQ-71 統括受入済みローカル参照",
    permissionReviewed:true,meaningReviewed:true,meaningKey});
  }
 });
}

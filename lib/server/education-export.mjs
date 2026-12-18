import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {comparable,fail,line,topicText,uuid} from "./validation.mjs";

const sha=value=>createHash("sha256").update(value).digest("hex");
const sensitive=/(?:https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\+?81[- ()]?)?0\d{1,4}[- ()]?\d{1,4}[- ]?\d{4}|\b\d{12,19}\b)/iu;
const load=async file=>JSON.parse(await readFile(new URL("../../content/"+file,import.meta.url),"utf8"));

export async function createEducationExport(db) {
  await db.exec(`
    create table if not exists best26.education_clearance (
      post_id uuid primary key references best26.local_knowledge,
      topic text not null,
      answer text not null,
      source_kind text not null check(source_kind in ('editorial','synthetic')),
      source_ref text not null,
      version text not null,
      rationale text not null,
      reviewer uuid not null references best26.profiles,
      reviewed_at timestamptz not null default now()
    );
    create table if not exists best26.education_exports (
      id uuid primary key default gen_random_uuid(),
      dataset_version text not null,
      dataset_sha256 text not null,
      evaluation_sha256 text not null,
      selection jsonb not null,
      actor uuid not null references best26.profiles,
      created_at timestamptz not null default now()
    );
    create table if not exists best26.education_runs (
      generation integer generated always as identity primary key,
      run_id uuid not null unique,
      export_id uuid not null references best26.education_exports,
      dataset_id uuid not null,
      model text not null,
      status text not null check(status in ('pending','running','succeeded','failed','cancelled')),
      win_rate double precision check(win_rate between 0 and 1),
      artifact_ref text,
      actor uuid not null references best26.profiles,
      updated_at timestamptz not null default now()
    );
    revoke all on best26.education_clearance, best26.education_exports, best26.education_runs
      from public, anon, authenticated, best26_app;
  `);
  const [holdout,evaluation]=await Promise.all([load("hq48-holdout.json"),load("hq44-evaluation.json")]);
  const reserved=[...holdout,...evaluation.cases];
  const reservedTopics=new Set(reserved.map(row=>comparable(topicText(row.topic))));
  const reservedAnswers=new Set(reserved.flatMap(row=>[row.humanAnswer,row.answer].filter(Boolean).map(comparable)));
  const evaluationHash=sha(JSON.stringify(reserved));

  async function requireAdmin(client,actor) {
    const {rows}=await client.query("select id from best26.profiles where id=$1 and role='admin' for share",[uuid(actor)]);
    if (!rows.length) fail(403,"admin_required","教育用出力には管理者権限が必要です。");
  }

  const pair=(topic,answer)=>JSON.stringify({prompt:JSON.stringify({topic}),completion:JSON.stringify({answer})});
  async function trainedHashes(tx) {
    const {rows}=await tx.query(`select item->>'pairHash' as hash from best26.education_runs r
      join best26.education_exports e on e.id=r.export_id
      cross join lateral jsonb_array_elements(e.selection) item
      where r.status='succeeded' and item ? 'pairHash'`);
    return new Set(rows.map(row=>row.hash));
  }

  return {
    async status(actor) {
      return db.transaction(async tx=>{
        await requireAdmin(tx,actor);
        const hashes=await trainedHashes(tx);
        const {rows}=await tx.query(`select k.post_id,k.state,p.status,c.topic,c.answer,c.version,
          coalesce(c.answer=k.answer,false) as matches from best26.local_knowledge k
          join best26.posts p on p.id=k.post_id left join best26.education_clearance c on c.post_id=k.post_id
          order by k.post_id`);
        return {items:rows.map(row=>({postId:row.post_id,state:row.state,postStatus:row.status,version:row.version,
          eligible:row.state==="adopted" && row.status==="published" && row.matches,
          trained:row.version!==null && hashes.has(sha(pair(row.topic,row.answer)))}))};
      });
    },
    async collect(actor,limit=25) {
      if (!Number.isInteger(limit) || limit<1 || limit>100) fail(400,"invalid_limit","収集件数は1〜100件です。");
      return db.transaction(async tx=>{
        await requireAdmin(tx,actor);
        const {rows}=await tx.query(`insert into best26.local_knowledge(post_id)
          select p.id from best26.posts p where p.status='published' and not exists
          (select 1 from best26.local_knowledge k where k.post_id=p.id)
          order by p.created_at desc,p.id limit $1 on conflict do nothing returning post_id`,[limit]);
        return {count:rows.length};
      });
    },
    async recordRun(actor,input) {
      const status=input.status,winRate=input.winRate??null,artifact=input.artifactRef??null;
      if (!["pending","running","succeeded","failed","cancelled"].includes(status) ||
          (winRate!==null && (typeof winRate!=="number" || !Number.isFinite(winRate) || winRate<0 || winRate>1)) ||
          (status!=="succeeded" && (winRate!==null || artifact!==null))) fail(400,"invalid_run","RUNの記録が正しくありません。");
      return db.transaction(async tx=>{
        await requireAdmin(tx,actor);
        const {rows}=await tx.query(`insert into best26.education_runs as existing
          (run_id,export_id,dataset_id,model,status,win_rate,artifact_ref,actor)
          select $1,e.id,$3,$4,$5,$6,$7,$8 from best26.education_exports e
          where e.id=$2 and jsonb_array_length(e.selection)>0
          on conflict(run_id) do update set status=excluded.status,win_rate=excluded.win_rate,
          artifact_ref=excluded.artifact_ref,updated_at=now()
          where existing.export_id=excluded.export_id and existing.dataset_id=excluded.dataset_id
            and existing.model=excluded.model
            and (existing.status=excluded.status or
              (existing.status in ('pending','running') and excluded.status<>'pending'))
          returning generation,run_id,status`,
          [uuid(input.runId),uuid(input.exportId),uuid(input.datasetId),line(input.model,120),status,
            winRate,artifact===null?null:line(artifact,180),actor]);
        if (!rows.length) fail(409,"invalid_run_transition","出力履歴またはRUNの状態を確認してください。");
        return rows[0];
      });
    },
    async history(actor) {
      return db.transaction(async tx=>{
        await requireAdmin(tx,actor);
        const {rows}=await tx.query(`select r.generation,r.run_id,r.dataset_id,r.model,r.status,r.win_rate,r.artifact_ref,
          e.dataset_version,e.dataset_sha256,e.evaluation_sha256,e.id as export_id,jsonb_array_length(e.selection) as rows
          from best26.education_runs r join best26.education_exports e on e.id=r.export_id order by r.generation desc`);
        return {items:rows};
      });
    },
    async clear(postId,actor,input) {
      if (!reserved.length) fail(503,"evaluation_unavailable","固定評価データを使用できないため、教育用出力は停止しています。");
      const topic=topicText(input.topic);
      const answer=line(input.answer,80);
      const kind=input.sourceKind;
      if (!["editorial","synthetic"].includes(kind) || input.consentVerified!==true ||
          input.rightsVerified!==true || input.privacyReviewed!==true || input.evaluationOverlapReviewed!==true ||
          sensitive.test((topic+" "+answer).normalize("NFKC"))) {
        fail(400,"clearance_required","出所・同意・権利・個人情報・評価分離を確認してください。");
      }
      if (reservedTopics.has(comparable(topic)) || reservedAnswers.has(comparable(answer))) {
        fail(400,"evaluation_overlap","固定評価セットに含まれています。");
      }
      const source=line(input.sourceRef,180),version=line(input.version,80),reason=line(input.rationale,120);
      await db.transaction(async tx=>{
        await requireAdmin(tx,actor);
        const {rows}=await tx.query(`select k.reason,p.human_answer from best26.local_knowledge k join best26.posts p on p.id=k.post_id
          where k.post_id=$1 and k.state='adopted' and p.status='published' and k.answer=$2 for share of k,p`,[uuid(postId),answer]);
        if (!rows.length || !rows[0].reason) fail(409,"not_eligible","公開中の採用作例と回答が一致しません。");
        if (comparable(rows[0].human_answer)===comparable(answer)) {
          fail(400,"user_original","利用者の投稿原文は教育用出力の対象外です。");
        }
        await tx.query(`insert into best26.education_clearance(post_id,topic,answer,source_kind,source_ref,version,rationale,reviewer)
          values($1,$2,$3,$4,$5,$6,$7,$8)
          on conflict(post_id) do update set topic=excluded.topic,answer=excluded.answer,source_kind=excluded.source_kind,
          source_ref=excluded.source_ref,version=excluded.version,rationale=excluded.rationale,
          reviewer=excluded.reviewer,reviewed_at=now()`,[postId,topic,answer,kind,source,version,reason,actor]);
      });
    },
    async export(actor,version,untrainedOnly=false) {
      if (!reserved.length) fail(503,"evaluation_unavailable","固定評価データを使用できないため、教育用出力は停止しています。");
      const datasetVersion=line(version,80);
      return db.transaction(async tx=>{
        await requireAdmin(tx,actor);
        const {rows}=await tx.query(`select c.*,k.reason from best26.education_clearance c
          join best26.local_knowledge k on k.post_id=c.post_id join best26.posts p on p.id=k.post_id
          where k.state='adopted' and p.status='published' and k.answer=c.answer
          order by c.post_id for share of c,k,p`);
        const trained=await trainedHashes(tx);
        const topics=new Set(reservedTopics),answers=new Set(reservedAnswers);
        const selected=[];
        const pairs=[];
        for (const row of rows) {
          const topicKey=comparable(row.topic),answerKey=comparable(row.answer);
          if (!topicKey || !answerKey || topics.has(topicKey) || answers.has(answerKey) ||
              sensitive.test((row.topic+" "+row.answer).normalize("NFKC"))) continue;
          const record=pair(row.topic,row.answer),pairHash=sha(record);
          if (untrainedOnly && trained.has(pairHash)) continue;
          topics.add(topicKey);
          answers.add(answerKey);
          pairs.push(record);
          selected.push({postId:row.post_id,pairHash,version:row.version,source:row.source_ref,kind:row.source_kind,
            reviewedBy:row.reviewer,selectedBecause:row.reason,clearanceReason:row.rationale});
        }
        const jsonl=pairs.length?pairs.join("\n")+"\n":"";
        const digest=sha(jsonl);
        const receipt=await tx.query(`insert into best26.education_exports(dataset_version,dataset_sha256,evaluation_sha256,selection,actor)
          values($1,$2,$3,$4,$5) returning id,created_at`,
          [datasetVersion,digest,evaluationHash,JSON.stringify(selected),actor]);
        return {...receipt.rows[0],rowCount:pairs.length,trainedCount:selected.filter(row=>trained.has(row.pairHash)).length,
          sha256:digest,evaluationHash,jsonl};
      });
    },
  };
}

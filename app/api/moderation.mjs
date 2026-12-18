import {readFile} from "node:fs/promises";
import {fail,uuid} from "../../lib/server/validation.mjs";

export function createModeration(db) {
  return {
    async authorize(uid) {
      const {rows}=await db.query("select 1 from best26.profiles where id=$1 and role='admin'",[uid]);
      return rows.length===1;
    },
    async reports(cursor) {
      const {rows}=await db.query(`
        with report_counts as (
          select r.post_id, r.reason, count(*)::int as count, p.status
          from best26.reports r join best26.posts p on p.id=r.post_id
          where r.state='open' and p.status <> 'deleted'
          group by r.post_id,r.reason,p.status
        ), ranked as (
          select *, sum(count) over (partition by post_id)::int as priority from report_counts
        )
        select post_id as "postId",reason,count,status,priority from ranked
        where $1::int is null or (-priority,post_id,reason) > (-$1::int,$2::uuid,$3::text)
        order by priority desc,post_id,reason limit 21`,cursor??[null,null,null]);
      const last=rows[19];
      const nextCursor=rows.length>20?Buffer.from(JSON.stringify([last.priority,last.postId,last.reason])).toString("base64url"):null;
      return {items:rows.slice(0,20).map(({postId,reason,count,status})=>({postId,reason,count,status,state:"open"})),nextCursor};
    },
    async apply(postId,uid,action) {
      await db.query("select best26.moderate_post($1,$2,$3)",[postId,uid,action]);
    },
  };
}

function readCursor(encoded) {
  if (!encoded) return undefined;
  try {
    const cursor=JSON.parse(Buffer.from(encoded,"base64url").toString("utf8"));
    if (!Array.isArray(cursor) || cursor.length!==3 || !Number.isInteger(cursor[0]) ||
        cursor[0]<1 || cursor[0]>2147483647 || !["privacy","abuse","spam","other"].includes(cursor[2])) throw new Error();
    uuid(cursor[1]);
    return cursor;
  } catch {
    fail(400,"invalid_cursor","ページ位置が正しくありません。");
  }
}

export async function handleModeration({req,res,url,member,moderation,json,empty,body}) {
  const {pathname}=url;
  if (pathname!=="/admin" && !pathname.startsWith("/api/admin/")) return false;
  if (!member) fail(401,"admin_required","管理者としてサインインしてください。");
  if (!await moderation.authorize(member.id)) fail(403,"admin_required","管理者権限が必要です。");
  const {method}=req;
  if (method==="GET" && pathname==="/admin") {
    const html=await readFile(new URL("../../public/admin/moderation.html",import.meta.url));
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'"});
    res.end(html);
  } else if (method==="GET" && pathname==="/api/admin/reports") {
    json(res,200,await moderation.reports(readCursor(url.searchParams.get("cursor"))));
  } else {
    const match=/^\/api\/admin\/posts\/([^/]+)$/u.exec(pathname);
    if (!match || method!=="PATCH") fail(404,"not_found","管理操作が見つかりません。");
    const {action}=await body(req);
    if (!["hide","restore","dismiss"].includes(action)) fail(400,"invalid_action","操作が正しくありません。");
    try {
      await moderation.apply(uuid(match[1]),member.id,action);
    } catch(error) {
      if(error.code==="P0002") fail(404,"not_found","操作可能な投稿が見つかりません。");
      if(error.code==="42501") fail(403,"admin_required","管理者権限が必要です。");
      throw error;
    }
    empty(res);
  }
  return true;
}

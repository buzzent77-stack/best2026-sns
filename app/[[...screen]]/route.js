import {readFile} from "node:fs/promises";
import {join} from "node:path";

export const dynamic = "force-dynamic";

export async function GET(request){
 const path=new URL(request.url).pathname;
 if(!/^(?:\/|\/sns03\/?|\/new\/?|\/search\/?|\/me\/?|\/auth\/?|\/(?:p|t|profile)\/[0-9a-f-]+\/?)$/iu.test(path)){
  return new Response(null,{status:404});
 }
 const html=await readFile(join(process.cwd(),"public","sns03","index.html"));
 return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}});
}

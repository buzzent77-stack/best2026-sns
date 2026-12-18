import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {createHandler} from "./handler.mjs";

const assets=new Map([
 ["/sns03/screen.css",["screen.css","text/css"]],
 ["/sns03/app.mjs",["app.mjs","text/javascript"]],
 ["/sns03/screen.mjs",["screen.mjs","text/javascript"]],
]);
export function makeLocalServer(store,api=createHandler(store)){
 return createServer(async(req,res)=>{
  if(await api(req,res)) return;
  const pathname=new URL(req.url??"/","http://localhost").pathname;
  const asset=assets.get(pathname);
  const page=/^(?:\/|\/sns03\/?|\/new\/?|\/search\/?|\/me\/?|\/auth\/?|\/(?:p|t|profile)\/[0-9a-f-]+\/?)$/iu.test(pathname);
  if(req.method!=="GET" || (!asset && !page)) return res.writeHead(404).end();
  const [file,type]=asset??["index.html","text/html"];
  try {
   const data=await readFile(new URL("../../public/sns03/"+file,import.meta.url));
   res.writeHead(200,{"Content-Type":type+"; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
   res.end(data);
  } catch(error){res.writeHead(error.code==="ENOENT"?404:500).end();}
 });
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=Number(process.argv[2]??20266);
 const server=makeLocalServer();
 server.listen(port,"127.0.0.1",()=>console.log("http://127.0.0.1:"+server.address().port+"/"));
}

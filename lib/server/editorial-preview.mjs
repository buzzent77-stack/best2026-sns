import {randomUUID} from "node:crypto";
import cards from "../../content/hq48-editorial-cards.json" with {type:"json"};
import {createStore} from "./store.mjs";
import {generateMock} from "./mock.mjs";

export async function createEditorialPreview(){
 const now=Date.now();
 let seed=null;
 const store=createStore({
  now:()=>seed?now-cards.indexOf(seed)*60000:Date.now(),
  generate:(input,signal)=>seed?{answer:seed.leftDraft,mode:"editorial"}:generateMock(input,signal),
 });
 const posts=new Map();
 for(const card of [...cards.filter(row=>!row.parent),...cards.filter(row=>row.parent)]){
  seed=card;
  const editor=store.issue();
  store.setNickname(editor,"編集部（試作原稿）");
  const parentId=posts.get(card.parent);
  if(card.parent && !parentId) throw new Error("Missing editorial parent");
  const generation=parentId?null:await store.generateAnswer(editor,{topic:card.topic,requestId:randomUUID(),draftId:randomUUID()});
  const post=store.publish(editor,{requestId:randomUUID(),humanAnswer:card.rightDraft,
   ...(parentId?{parentId}:{generationId:generation.generationId})});
  posts.set(card.id,post.id);
 }
 seed=null;
 return store;
}

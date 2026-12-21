const root=document.querySelector("#screen");
const notice=document.querySelector("#notice");
const n=(tag,text,attrs={})=>{
  const item=document.createElement(tag);
  if(text!==undefined)item.textContent=text;
  for(const [key,value] of Object.entries(attrs)) item.setAttribute(key,value);
  return item;
};
const link=(text,href)=>n("a",text,{href});
const action=(text,fn,attrs={})=>{
  const item=n("button",text,{type:"button",...attrs});
  item.onclick=async()=>{try{await fn(item);}catch(error){notice.textContent=error.message;}};
  return item;
};
const uuid=()=>crypto.randomUUID();
const topicBody=text=>text.replace(/(?:ランキング)+$/u,"");
const title=text=>topicBody(text)+"ランキング";
const aiLabel=()=>"AIの回答";
function topicHeading(text,href){
  const heading=href?link("",href):n("span");
  const body=topicBody(text);
  if(body.startsWith("100万円当たったら最初")){
    heading.append(n("span","100万円当たったら",{class:"topic-opening"}),document.createElement("wbr"),n("span","最初",{class:"topic-opening-word"}),n("span",body.slice("100万円当たったら最初".length)));
  }else heading.append(n("span",body));
  heading.append(document.createElement("wbr"),n("span","ランキング",{class:"topic-suffix"}));
  return heading;
}
async function api(path,method="GET",payload){
  const response=await fetch("/api"+path,{method,...(payload===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)})});
  if(response.status===204)return;
  const data=await response.json();
  if(!response.ok)throw Object.assign(new Error(data.message??"操作を完了できませんでした。"),{status:response.status});
  return data;
}
let version=0, sort="new", profileTab="mine";
const scrollPositions=new Map();
let currentUrl=location.pathname+location.search;
function navigate(url){scrollPositions.set(currentUrl,window.scrollY);history.pushState(null,"",url);render();}
document.addEventListener("click",event=>{
  const a=event.target.closest("a[href^='/']");
  if(a&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey){event.preventDefault();navigate(a.getAttribute("href"));}
});
addEventListener("popstate",()=>{scrollPositions.set(currentUrl,scrollY);render(true);});

const avatarStorageKey="best26-local-avatar";
function avatar(name,editorial=false,own=false){
  const badge=n("span",undefined,{class:"avatar"+(editorial?" avatar-editorial":""),"aria-hidden":"true"});
  const stored=own?localStorage.getItem(avatarStorageKey):null;
  if(editorial||stored)badge.append(n("img",undefined,{src:editorial?"/sns03/brand.png":stored,alt:""}));
  else{
    let color=0;
    for(const letter of name||"ゲスト")color=(color+letter.codePointAt(0))%4;
    badge.classList.add("avatar-character","avatar-tone-"+color);
    badge.append(n("span",undefined,{class:"avatar-face"}));
  }
  return badge;
}
async function saveAvatar(file){
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=144;
    const edge=Math.min(bitmap.width,bitmap.height);
    canvas.getContext("2d").drawImage(bitmap,(bitmap.width-edge)/2,(bitmap.height-edge)/2,edge,edge,0,0,144,144);
    localStorage.setItem(avatarStorageKey,canvas.toDataURL("image/webp",0.86));
  }finally{bitmap.close();}
}
function authorRow(post,menu){
  const {nickname,isSeed}=post.author;
  const editorial=isSeed||nickname==="ベスト2026位編集部";
  const profile=link("",post.isMine?"/me":"/p/"+post.id+"?profile=1");
  profile.className="author-link";
  profile.append(avatar(nickname,editorial,post.isMine),n("strong",nickname));
  const date=new Date(post.createdAt);
  const time=n("time",new Intl.DateTimeFormat("ja-JP",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"}).format(date),{datetime:post.createdAt});
  const row=n("div",undefined,{class:"post-author"});
  row.append(profile,time,menu);
  return row;
}
function card(post,{preview=false}={}){
  const box=n("article");
  const head=n("h2");
  head.append(topicHeading(post.topic.title,preview?undefined:"/t/"+post.topic.id));
  const sourceLabel=aiLabel();
  const sourceMode=post.aiMode ?? post.generationMode ?? post.mode;
  const sourceNote=post.author.isSeed?"公式作例":sourceMode==="editorial"?"公式作例から継承":sourceMode==="mock"?"模擬回答":"";
  const answers=n("div",undefined,{class:"answers"});
  let side=post.mySide, likes={...post.likes}, pending=false;
  const buttons=new Map();
  const refresh=()=>{
    for(const [key,b] of buttons){
      const selected=key===side;
      b.textContent=(selected?"♥":"♡")+" "+likes[key];
      b.setAttribute("aria-pressed",String(selected));
      b.disabled=pending;
    }
  };
  for(const [key,name,answer] of [["ai",sourceLabel,post.aiAnswer],["human",post.author.nickname||"ゲスト",post.humanAnswer]]){
    const column=n("div",undefined,{class:"side"});
    column.append(n("strong",name),n("p",answer,{class:"answer"}));
    if(!preview){
      const b=action("♡",async()=>{
        pending=true;refresh();
        try{({mySide:side,likes}=await api("/posts/"+post.id+"/like","PUT",{side:side===key?null:key}));}
        catch(error){try{const {post:fresh}=await api("/posts/"+post.id); side=fresh.mySide;likes=fresh.likes;}catch{}throw error;}
        finally{pending=false;refresh();}
      },{class:"like","aria-label":key==="ai"?"AIの回答にいいね":name+"の回答にいいね"});
      buttons.set(key,b);column.append(b);
    }
    answers.append(column);
  }
  refresh();
  box.append(head);
  if(sourceNote)box.append(n("p",sourceNote,{class:"editorial-note"}));
  box.append(n("p","第2026位",{class:"rank"}),answers);
  if(preview)return box;
  const actions=n("div",undefined,{class:"actions card-actions"});
  const derive=link("同じお題で投稿","/new?from="+post.id);
  const isDetail=location.pathname==="/p/"+post.id;
  derive.className=isDetail?"action derive primary-derive":"action derive";
  if(isDetail)box.append(n("p","左の回答を引き継いで、右に自分の答えを投稿できます。",{class:"derive-hint"}));
  actions.append(derive);
  if(!isDetail)actions.append(link("詳細","/p/"+post.id));
  const share=action("共有",()=>{
    const url=new URL("/p/"+post.id,location.origin).href;
    const text=["あなたが選ぶベスト2026位","くだらない発想が、AIを育てる。",title(post.topic.title),"第2026位",...(sourceNote?[sourceNote]:[]),sourceLabel+": "+post.aiAnswer,post.author.nickname+": "+post.humanAnswer,url].join("\n");
    const panel=n("fieldset",undefined,{class:"share-panel"});panel.append(n("legend","共有"));
    const field=n("input",undefined,{value:url,readonly:"","aria-label":"投稿URL"});
    const shareActions=n("div",undefined,{class:"share-actions"});
    const shareBrand=n("div",undefined,{class:"share-brand"});
    shareBrand.append(n("img",undefined,{src:"/sns03/brand.png",alt:"",width:"26",height:"26"}),n("strong","あなたが選ぶベスト2026位"),n("span",title(post.topic.title)));
    panel.append(shareBrand,field,shareActions);
    shareActions.append(action("URLをコピー",async()=>{await navigator.clipboard.writeText(url);notice.textContent="投稿URLをコピーしました。";}));
    if(navigator.share)shareActions.append(action("端末の共有を開く",async()=>{try{await navigator.share({title:"あなたが選ぶベスト2026位｜"+title(post.topic.title),text});}catch(e){if(e.name!=="AbortError")throw e;}}));
    shareActions.append(action("閉じる",()=>{panel.remove();share.hidden=false;share.focus();}));
    share.hidden=true;actions.after(panel);field.focus({preventScroll:true});field.select();panel.scrollIntoView({block:"center"});
  });
  share.className="share-trigger";
  actions.append(share);
  const more=n("details",undefined,{class:"author-menu"});
  const menuActions=n("div",undefined,{class:"author-menu-actions"});
  more.append(n("summary","その他",{ "aria-label":"投稿のその他の操作" }),menuActions);
  if(post.isMine)menuActions.append(action("投稿を削除",async()=>{if(confirm("この投稿を削除しますか？")){await api("/posts/"+post.id,"DELETE");navigate("/");}}));
  else for(const [reason,label] of [["privacy","個人情報"],["abuse","嫌がらせ"],["spam","スパム"],["other","その他"]])menuActions.append(action("通報："+label,async()=>{await api("/posts/"+post.id+"/reports","POST",{reason});notice.textContent="通報を受け付けました。";more.open=false;}));
  box.prepend(authorRow(post,more));box.append(actions);
  return box;
}
async function list(path,target,initial){
  const {items,nextCursor}=initial??await api(path);
  target.append(...items.map(p=>card(p)));
  if(!items.length){
    if(path==="/posts?sort=following"){
      const empty=n("section",undefined,{class:"follow-empty"});
      const find=link("探す","/search");find.className="action primary";
      empty.append(n("h2","フォロー中の投稿はまだありません"),n("p","お題や投稿を探して、気になる投稿者を見つけましょう。"),find);
      target.append(empty);
    }else target.append(n("p","まだ投稿がありません。"),link("新規投稿","/new"));
  }
  if(nextCursor)target.append(action("もっと見る",async b=>{
    b.disabled=true;
    try{const next=n("div");await list(path+(path.includes("?")?"&":"?")+"cursor="+encodeURIComponent(nextCursor),next);b.replaceWith(...next.childNodes);}
    finally{b.disabled=false;}
  }));
}
function profileCounts(profile){
  const row=n("dl",undefined,{class:"profile-counts","aria-label":"アカウントの件数"});
  for(const [kind,label,total] of [
    [null,"投稿",profile.postCount],["following","フォロー",profile.followingCount],["followers","フォロワー",profile.followerCount],
  ]){
    const item=n("div",undefined,{class:"profile-count"});
    const count=n("dd");
    const href=kind&&profile.publicId?"/profile/"+profile.publicId+"?connections="+kind:null;
    count.append(href?n("a",String(total??0),{href,"aria-label":label+" "+(total??0)+"件の一覧"}):n("span",String(total??0)));
    item.append(n("dt",label),count);row.append(item);
  }
  return row;
}
async function showAuthor(target,path,profile,back){
  const {author}=profile;
  const heading=n("div",undefined,{class:"profile-heading"});
  heading.append(avatar(author.nickname,author.isSeed),n("h1",author.nickname));
  if(back)target.append(link("← 投稿に戻る",back));
  target.append(heading,profileCounts(profile));
  if(profile.publicId&&!profile.isMine){
    target.append(action(profile.isFollowing?"フォローを解除":"フォローする",async button=>{
      button.disabled=true;
      try{await api("/profiles/"+profile.publicId+"/follow","PUT",{following:!profile.isFollowing});await render();}
      finally{button.disabled=false;}
    },{class:"follow-button","aria-pressed":String(profile.isFollowing)}));
  }
  target.append(n("h2","投稿一覧"));
  await list(path,target,profile);
}
async function composer(target,parentId){
  const parent=parentId?(await api("/posts/"+parentId)).post:null;
  const profile=await api("/me");
  const key="best26-draft:"+(parentId??"new");
  let draft;
  try{draft=JSON.parse(sessionStorage.getItem(key));}catch{}
  draft??={id:uuid(),topic:parent?.topic.title??"",human:"",answer:parent?.aiAnswer??"",mode:parent?.aiMode??parent?.generationMode??parent?.mode,remaining:parent?1:3};
  const save=()=>sessionStorage.setItem(key,JSON.stringify(draft));
  const form=n("form"), topic=n("input",undefined,{value:draft.topic,required:""}), human=n("textarea",undefined,{required:""});
  const nickname=n("input",undefined,{value:profile.nickname??"ゲスト",required:""});
  topic.readOnly=Boolean(parent);human.value=draft.human;
  const label=(text,control)=>{const item=n("label",text);item.append(control);return item;};
  const preview=n("section");
  const inheritedAnswer=n("p",undefined,{class:"answer"});
  const inheritedLabel=n("strong");
  let generationBusy=false, publishing=false, editVersion=0;
  const generationStatus=n("p","",{class:"generation-status",role:"status"});
  const update=()=>{
    if(parent){
      inheritedAnswer.textContent=draft.answer;
      inheritedLabel.textContent=aiLabel();
    }
    preview.replaceChildren(card({topic:{title:draft.topic||"お題"},author:{nickname:nickname.value||"あなた"},aiMode:draft.answer?draft.mode:undefined,
     aiPath:parent && !draft.generationId?"inherited":"new",aiAnswer:draft.answer||"AIの回答がここに入ります",humanAnswer:draft.human||"あなたの回答がここに入ります"},{preview:true}));
    generate.disabled=generationBusy||draft.remaining===0;
    generate.textContent=generationBusy?"AIが回答を考えています…":parent?"別のAI回答にする":"AI回答を作る";
    submit.disabled=publishing||!draft.answer;
  };
  const generate=action(parent?"別のAI回答にする":"AI回答を作る",async()=>{
    const value=topic.value.trim().replace(/(?:ランキング)+$/u,"").trim();
    if(!value||[...value].length>30||/[\r\n]/u.test(value))throw new Error("お題は1〜30文字で入力してください。");
    const revision=editVersion;
    generationBusy=true;generationStatus.textContent="AIが回答を考えています。自分の回答は先に書けます。";update();
    try{
      const result=await api("/generate","POST",{requestId:uuid(),draftId:draft.id,...(parent?{parentId}:{topic:value})});
      if(revision===editVersion){
        Object.assign(draft,{answer:result.answer,mode:result.mode,generationId:result.generationId,remaining:result.remaining});
        save();generationStatus.textContent="AIの回答ができました。プレビューで左右の回答を確認できます。";
      }
    }catch(error){
      if(revision===editVersion)generationStatus.textContent=error.message+" 入力を保持しました。再試行できます。";
    }finally{generationBusy=false;update();}
  });
  const submit=n("button","投稿する",{class:"primary",type:"submit"});
  topic.oninput=()=>{editVersion++;generationStatus.textContent="";Object.assign(draft,{topic:topic.value,answer:"",generationId:undefined,remaining:3,id:uuid(),postRequest:undefined});save();update();};
  human.oninput=()=>{draft.human=human.value;draft.postRequest=undefined;save();update();};
  nickname.oninput=update;
  const generationNotice=profile.generationMode==="remote"
    ?"生成ボタンを押すと、入力したお題をAdaptionに送信します。個人情報は入力しないでください。"
    :profile.generationMode==="replay"?"保存済みの応答を再生します。":"模擬回答を表示します。";
  form.append(label("お題",topic));
  const humanLabel=label("あなたの回答",human);
  if(parent){
    const pair=n("div",undefined,{class:"answers"});
    const left=n("div",undefined,{class:"side"});
    left.append(inheritedLabel,inheritedAnswer);
    humanLabel.className="side";
    pair.append(left,humanLabel);
    form.append(pair,n("p",generationNotice),generate,generationStatus);
  }else form.append(n("p",generationNotice),generate,generationStatus,humanLabel);
  if(!profile.nickname)form.append(label("表示名（1〜16文字）",nickname));
  form.append(n("h2","公開前プレビュー"),preview,submit,action("下書きを破棄",()=>{if(confirm("この下書きを破棄しますか？")){sessionStorage.removeItem(key);navigate("/");}}));
  form.onsubmit=async event=>{
    event.preventDefault();if(publishing||!draft.answer)return;
    const value=draft.human.trim(), name=nickname.value.trim();
    if(!value||[...value].length>80||/[\r\n]/u.test(value)){notice.textContent="回答は改行なしの1〜80文字で入力してください。";return;}
    if(value.normalize("NFKC").replace(/\s/gu,"")===draft.answer.normalize("NFKC").replace(/\s/gu,"")){notice.textContent="AI欄とは別の回答を入力してください。";return;}
    if(!name||[...name].length>16){notice.textContent="表示名は1〜16文字で入力してください。";return;}
    publishing=true;update();
    try{
      if(!profile.nickname){await api("/me","PATCH",{nickname:name});profile.nickname=name;}
      draft.postRequest??=uuid();save();
      const {post}=await api("/posts","POST",{requestId:draft.postRequest,...(parent?{parentId}:{}),...(draft.generationId?{generationId:draft.generationId}:{}),humanAnswer:value});
      sessionStorage.removeItem(key);navigate("/p/"+post.id);
    }catch(error){
      notice.textContent=error.message;
      if(error.status===409&&parent)form.append(action("回答を引き継いで新規作成",()=>{sessionStorage.setItem("best26-draft:new",JSON.stringify({id:uuid(),topic:draft.topic,human:draft.human,answer:"",remaining:3}));navigate("/new");}));
    }finally{publishing=false;update();}
  };
  target.append(n("h1",parent?"同じお題で投稿":"お題と回答を投稿"),form);update();
}

async function render(restore=false){
  const token=++version, {pathname,search}=location;
  currentUrl=pathname+search;
  notice.textContent="";
  for(const item of document.querySelectorAll("nav a")){
    if(item.getAttribute("href")===pathname)item.setAttribute("aria-current","page");
    else item.removeAttribute("aria-current");
  }
  const target=n("div");root.replaceChildren(target);
  try{
    if(pathname==="/auth"){
      const callback=new URLSearchParams(location.hash.slice(1));
      if(location.hash)history.replaceState(null,"",location.pathname+location.search);
      const account=await api("/account");
      if(!account.enabled){target.append(n("h1","この環境では認証を利用できません。"),link("ホーム","/"));return;}
      const state=new URLSearchParams(search).get("state");
      if(state&&callback.get("access_token")){
        await api("/account/complete","POST",{state,accessToken:callback.get("access_token")});
        history.replaceState(null,"","/me");
        await render();
        notice.textContent="認証が完了しました。";
        return;
      }
      target.append(n("h1","メールで登録・ログイン"));
      if(account.preview)target.append(n("p","本人確認用のローカル版です。メールの代わりに、この画面に確認リンクを表示します。"));
      const confirmation=n("p");
      const form=n("form",undefined,{class:"auth-form"});
      const buttons=n("div",undefined,{class:"account-actions"});
      const email=n("input",undefined,{type:"email",required:"",autocomplete:"email","aria-label":"メールアドレス",maxlength:"254"});
      const emailLabel=n("label","メールアドレス");emailLabel.append(email);
      form.append(emailLabel,buttons);
      form.onsubmit=event=>event.preventDefault();
      for(const [flow,text] of [["register","ゲストから登録"],["login",account.preview?"模擬確認リンクを表示":"ログインリンクを送る"]]){
        if(flow==="register"&&!account.signedIn)continue;
        buttons.append(action(text,async button=>{
          if(!email.reportValidity())return;
          button.disabled=true;
          try{
            const result=await api("/account/start","POST",{flow,email:email.value.trim()});
            if(account.preview){
              confirmation.replaceChildren(result?.previewLink?link("模擬確認リンクを開く",result.previewLink):n("span","このアドレスの模擬登録がありません。"));
            }else notice.textContent="同じブラウザで、届いた確認リンクを開いてください。";
          }
          finally{button.disabled=false;}
        }));
      }
      target.append(form,confirmation,link("マイページ","/me"));
    }else if(pathname==="/new")await composer(target,new URLSearchParams(search).get("from"));
    else if(pathname.startsWith("/profile/")){
      const path="/profiles/"+encodeURIComponent(pathname.split("/")[2]);
      const connections=new URLSearchParams(search).get("connections");
      if(connections==="following"||connections==="followers"){
        const {items}=await api(path+"/"+connections);
        target.append(link("← プロフィール","/profile/"+pathname.split("/")[2]),
         n("h1",connections==="following"?"フォロー一覧":"フォロワー一覧"));
        const rows=n("ul");
        for(const user of items){const row=n("li");row.append(link(user.nickname,"/profile/"+user.publicId));rows.append(row);}
        target.append(items.length?rows:n("p","まだ登録がありません。"));
      }else await showAuthor(target,path,await api(path));
    }
    else if(pathname.startsWith("/p/")){
      const id=encodeURIComponent(pathname.slice(3));
      if(new URLSearchParams(search).has("profile")){
        const path="/posts/"+id+"/author";
        await showAuthor(target,path,await api(path),"/p/"+id);
        return;
      }
      const result=await api("/posts/"+id);
      const date=n("time",new Date(result.post.createdAt).toLocaleString("ja-JP"),{datetime:result.post.createdAt});
      const metadata=n("div",undefined,{class:"post-metadata"});
      metadata.append(date);
      target.append(link("← タイムライン","/"),card(result.post),metadata);
      if(result.post.parentId){
        try{await api("/posts/"+result.post.parentId);metadata.append(link("元の投稿","/p/"+result.post.parentId));}
        catch(error){if(error.status!==404)throw error;}
      }
      target.append(n("h2","同じお題の投稿"),...result.related.slice(0,3).map(p=>card(p)),link("同じお題の全件","/t/"+result.post.topic.id));
    }else if(pathname.startsWith("/t/")){
      const path="/posts?topicId="+encodeURIComponent(pathname.slice(3));
      const page=await api(path);
      const {items}=page;
      target.append(link("← タイムライン","/"),n("h1",items[0]?title(items[0].topic.title):"同じお題の投稿"));
      await list(path,target,page);
    }else if(pathname==="/search"){
      const form=n("form",undefined,{class:"topic-search"});
      const input=n("input",undefined,{type:"search",placeholder:"お題で探す","aria-label":"お題で探す"});
      const found=n("ul",undefined,{class:"topic-results"});
      let searchRevision=0;
      const searchTopics=async()=>{
        const revision=++searchRevision;
        const {items}=await api("/topics?q="+encodeURIComponent(input.value.trim()));
        if(revision!==searchRevision)return;
        found.replaceChildren(...items.map(topic=>{
          const item=n("li"), result=link("","/t/"+topic.id);
          result.append(n("strong",title(topic.title)),n("span",topic.count+"件"));
          item.append(result);return item;
        }));
        if(!items.length)found.append(n("li","一致するお題がありません。"));
      };
      form.append(input,n("button","探す",{type:"submit",class:"primary"}));
      form.onsubmit=event=>{event.preventDefault();searchTopics().catch(error=>notice.textContent=error.message);};
      target.append(n("h1","探す"),form,found);await searchTopics();
    }else if(pathname==="/me"){
      const profile=await api("/me");const {nickname}=profile;
      const input=n("input",undefined,{value:nickname??"","aria-label":"表示名"});
      const displayName=n("label","表示名");displayName.append(input);
      const profileHeading=n("div",undefined,{class:"profile-heading"});
      profileHeading.append(avatar(nickname,false,true),n("h1",nickname||"ゲスト"));
      const identitySettings=n("section",undefined,{class:"identity-settings","aria-label":"アカウント設定"});
      const accountState=profile.registered?(profile.accountPreview?"メール認証済み（模擬）":"メール認証済み"):"ゲスト利用";
      const identityText=profile.registered?"別のブラウザでも同じメールアドレスでログインできます。":"端末データを消去すると、このアカウントを復元できません。";
      target.append(profileHeading,profileCounts(profile),identitySettings);
      identitySettings.append(n("strong",accountState,{class:"account-state"}),n("p",identityText),displayName,action("表示名を保存",async()=>{
        await api("/me","PATCH",{nickname:input.value});
        await render();
        notice.textContent="表示名を保存しました。";
      }));
      if(profile.accountEnabled){
        if(profile.accountPreview)identitySettings.append(n("p","本人確認用・認証は模擬"));
        const accountActions=n("div",undefined,{class:"account-actions"});
        const authLink=link("メールで登録・ログイン","/auth");authLink.className="action";
        accountActions.append(authLink);identitySettings.append(accountActions);
        if(profile.signedIn)accountActions.append(action("ログアウト",async()=>{
          await api("/account/logout","POST",{});await render();
          notice.textContent="ログアウトしました。";
        }));
      }
      const avatarSettings=n("details",undefined,{class:"avatar-settings"});
      const file=n("input",undefined,{type:"file",accept:"image/png,image/jpeg,image/webp","aria-label":"プロフィール画像"});
      file.onchange=async()=>{
        const selected=file.files[0];
        if(!selected)return;
        try{await saveAvatar(selected);await render();notice.textContent="このブラウザのプロフィール画像を保存しました。";}
        catch{notice.textContent="画像を読み込めませんでした。PNG・JPEG・WebPを選んでください。";}
      };
      avatarSettings.append(n("summary","プロフィール画像を設定"),n("p","画像はこのブラウザの自分の画面に保存されます。"),file);
      if(localStorage.getItem(avatarStorageKey))avatarSettings.append(action("初期アバターに戻す",async()=>{
        localStorage.removeItem(avatarStorageKey);await render();notice.textContent="初期アバターに戻しました。";
      }));
      target.append(avatarSettings);
      const tabs=n("div",undefined,{class:"tabs profile-tabs","aria-label":"投稿の種類"});
      for(const [kind,label] of [["mine","自分の投稿"],["liked","いいねした投稿"]])tabs.append(action(label,()=>{profileTab=kind;return render();},{"aria-pressed":String(profileTab===kind)}));
      target.append(tabs);
      await list("/me/posts?kind="+profileTab,target);
    }else{
      const tabs=n("div",undefined,{class:"tabs"});
      for(const [key,label] of [["new","新着"],["popular","人気"],["following","フォロー中"]])tabs.append(action(label,()=>{sort=key;return render();},{"aria-pressed":String(sort===key)}));
      const heading=n("div",undefined,{class:"feed-heading"});
      const create=link("新規投稿","/new");create.className="action primary";
      heading.append(n("h1","タイムライン"),create);
      const tagline=n("p","くだらない発想が、AIを育てる。",{class:"feed-explanation"});
      target.append(heading,tabs,tagline);
      const path="/posts?sort="+sort;
      const initial=await api(path);
      if(path==="/posts?sort=new"&&initial.nextCursor){
        const followingPage=await api(path+"&cursor="+encodeURIComponent(initial.nextCursor));
        initial.items.push(...followingPage.items);
        initial.nextCursor=followingPage.nextCursor;
      }
      if(token===version)await list(path,target,initial);
    }
    if(token===version)scrollTo(0,restore?(scrollPositions.get(currentUrl)??0):0);
  }catch(error){if(token===version)target.replaceChildren(n("h1","表示できませんでした"),n("p",error.message),link("ホーム","/"));}
}
render();
















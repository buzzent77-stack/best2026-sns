const element = (tag, text, attributes={}) => {
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
  return node;
};

export function mountAccountAccess(target,{signedIn=false,onRegister,onLogin,onLogout,onChange}){
  const callout=element("p","認証テスト環境です。登録したテストアカウントは、別のブラウザでも同じメールアドレスとパスワードでログインできます。",{class:"account-note"});
  const status=element("p","",{class:"account-status",role:"status"});
  const section=element("section","",{class:"account-access","aria-label":"認証テスト"});
  section.append(element("h2","アカウント"),callout);
  if(signedIn){
    const logout=element("button","ログアウト",{type:"button"});
    section.append(element("p","テストアカウントでログイン中"),logout,status);
    logout.onclick=async()=>{
      logout.disabled=true;
      status.textContent="ログアウトしています…";
      try{
        await onLogout();
        await onChange?.("loggedOut");
      }catch(error){
        status.textContent=error.message||"ログアウトできませんでした。もう一度お試しください。";
        logout.disabled=false;
      }
    };
  }else{
    const tabs=element("div","",{class:"account-tabs"});
    const logTab=element("button","ログイン",{type:"button","aria-pressed":"true"});
    const regTab=element("button","アカウント登録",{type:"button","aria-pressed":"false"});
    tabs.append(logTab,regTab);
    const form=element("form");
    const email=element("input","",{name:"email",type:"email",autocomplete:"username",required:""});
    const pass=element("input","",{name:"password",type:"password",autocomplete:"current-password",required:""});
    const label=(name,input)=>{
      const container=element("label",name);
      container.append(input);
      return container;
    };
    const submit=element("button","ログイン",{type:"submit",class:"primary"});
    form.append(label("メールアドレス",email),label("パスワード",pass),submit,status);
    section.append(tabs,form);
    let registering=false;
    function select(next){
      registering=next;
      logTab.setAttribute("aria-pressed",String(!next));
      regTab.setAttribute("aria-pressed",String(next));
      pass.value="";
      pass.autocomplete=next?"new-password":"current-password";
      submit.textContent=next?"登録する":"ログイン";
      status.textContent="";
    }
    logTab.onclick=()=>select(false);
    regTab.onclick=()=>select(true);
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled)return;
      const isRegistration=registering;
      submit.disabled=logTab.disabled=regTab.disabled=true;
      status.textContent=isRegistration?"登録しています…":"ログインしています…";
      try{
        const result=await (isRegistration?onRegister:onLogin)({email:email.value.trim(),password:pass.value});
        pass.value="";
        if(result?.confirmationRequired){
          select(false);
          status.textContent="確認メールの案内に従って登録を完了し、ログインしてください。";
        }else if(result?.signedIn===false){
          select(false);
          status.textContent="登録を受け付けました。ログインしてください。";
        }else await onChange?.("loggedIn");
      }catch(error){
        pass.value="";
        status.textContent=error.message||"操作を完了できませんでした。もう一度お試しください。";
      }finally{submit.disabled=logTab.disabled=regTab.disabled=false;}
    };
  }
  target.replaceChildren(section);
}

/* Importação de extrato e entrada por biometria. */
(() => {
"use strict";
const BIO="santinho-finance-bio",$=s=>document.querySelector(s),enc=new TextEncoder();
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))),unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)),rand=n=>crypto.getRandomValues(new Uint8Array(n));
const read=()=>{try{return JSON.parse(localStorage.getItem(BIO))}catch{return null}};

function money(v){let s=String(v).replace(/[^\d,.+-]/g,"");if(/,\d{1,2}$/.test(s))s=s.replace(/\./g,"").replace(",",".");else s=s.replace(/,/g,"");return Number(s)||0;}
function date(v){v=String(v).trim();let m=v.match(/^(\d{4})-?(\d{2})-?(\d{2})/);if(m)return`${m[1]}-${m[2]}-${m[3]}`;m=v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);return m?`${m[3]}-${m[2]}-${m[1]}`:"";}
function ofx(text){return text.split(/<STMTTRN>/i).slice(1).map(b=>{const g=t=>(b.match(new RegExp(`<${t}>([^<\\r\\n]*)`,"i"))?.[1]||"").trim();return{date:date(g("DTPOSTED")),value:money(g("TRNAMT")),text:g("MEMO")||g("NAME")}});}
function csv(text){const lines=text.replace(/^\uFEFF/,"").split(/\r?\n/).filter(l=>l.trim()),sep=(lines[0]?.split(";").length||0)>1?";":",";
  const row=l=>{const out=[""];let q=false;for(let i=0;i<l.length;i++){const c=l[i];if(c==='"'){if(q&&l[i+1]==='"'){out[out.length-1]+='"';i++}else q=!q}else if(c===sep&&!q)out.push("");else out[out.length-1]+=c}return out};
  const head=row(lines[0]||"").map(h=>h.trim().toLowerCase()),col=re=>head.findIndex(h=>re.test(h)),d=col(/^(data|date)/),v=col(/^(valor|amount)/),t=col(/descri|^title|hist|memo|lan[çc]amento/),card=head.includes("title");
  if(d<0||v<0||t<0)return[];
  return lines.slice(1).map(row).map(r=>({date:date(r[d]||""),value:money(r[v]||"")*(card?-1:1),text:(r[t]||"").trim()}));}
async function importFile(file){if(!file)return;const status=$("#importStatus");try{if(file.size>2e6)throw 0;const buf=await file.arrayBuffer();let text;try{text=new TextDecoder("utf-8",{fatal:true}).decode(buf)}catch{text=new TextDecoder("windows-1252").decode(buf)}
    const rows=(/<STMTTRN>/i.test(text)?ofx(text):csv(text)).filter(r=>r.date&&r.value);if(!rows.length)return status.textContent="Não reconheci lançamentos nesse arquivo.";
    const key=t=>[t.date,t.type,t.amount,t.description].join("|"),have={};window.santinho.getData().transactions.forEach(t=>have[key(t)]=(have[key(t)]||0)+1);
    const list=rows.map(r=>({type:r.value<0?"expense":"income",amount:Math.abs(r.value),date:r.date,description:r.text.slice(0,80)||"Extrato",category:window.santinho.category(r.text),note:"Importado do extrato"})).filter(t=>have[key(t)]?!(have[key(t)]--):true);
    if(!list.length)return status.textContent="Tudo desse arquivo já estava importado.";
    const out=list.filter(t=>t.type==="expense").length;if(!confirm(`Importar ${list.length} lançamentos (${out} despesas, ${list.length-out} entradas)?`))return;
    window.santinho.add(list);status.textContent=`${list.length} lançamentos importados.`;
  }catch{status.textContent="Não foi possível ler o arquivo."}finally{$("#importInput").value=""}}

// Biometria: a senha fica cifrada com uma chave que só o autenticador do aparelho libera (extensão PRF).
async function prf(id,salt){const c=await navigator.credentials.get({publicKey:{challenge:rand(32),allowCredentials:[{type:"public-key",id}],userVerification:"required",extensions:{prf:{eval:{first:salt}}}}});const out=c.getClientExtensionResults().prf?.results?.first;if(!out)throw new Error("prf");return crypto.subtle.importKey("raw",out,"AES-GCM",false,["encrypt","decrypt"]);}
function paint(){const on=!!read();$("#bioToggle").textContent=on?"Desativar biometria":"Ativar biometria";$("#bioLogin").classList.toggle("hidden",!on);}
async function toggle(){const note=m=>$("#importStatus").textContent=m;if(read()){localStorage.removeItem(BIO);paint();return note("Biometria desativada.")}
  if(!window.PublicKeyCredential)return note("Este navegador não tem suporte a biometria.");
  const pw=prompt("Digite sua senha do app para ativar:");if(!pw)return;if(!await window.santinho.checkPassword(pw))return note("Senha incorreta.");
  try{const c=await navigator.credentials.create({publicKey:{challenge:rand(32),rp:{name:"Santinho Finance"},user:{id:rand(16),name:"santinho",displayName:"Santinho Finance"},pubKeyCredParams:[{type:"public-key",alg:-7},{type:"public-key",alg:-257}],authenticatorSelection:{authenticatorAttachment:"platform",userVerification:"required"},extensions:{prf:{}}}});
    const id=new Uint8Array(c.rawId),salt=rand(32),iv=rand(12),data=await crypto.subtle.encrypt({name:"AES-GCM",iv},await prf(id,salt),enc.encode(pw));
    localStorage.setItem(BIO,JSON.stringify({id:b64(id),salt:b64(salt),iv:b64(iv),data:b64(data)}));paint();note("Biometria ativada.");
  }catch{note("Não foi possível ativar a biometria neste aparelho.")}}
async function login(){const c=read();if(!c)return;try{const pw=new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(c.iv)},await prf(unb64(c.id),unb64(c.salt)),unb64(c.data)));
    const snap=JSON.parse(localStorage.getItem("santinho-finance-snapshot-v1")||"null");$("#loginIdentifier").value=snap?.credentials?.identifier||"";$("#loginPassword").value=pw;$("#loginForm").requestSubmit();
  }catch{$("#authMessage").textContent="Biometria não confirmada. Use a senha."}}

// Recibo: OCR no próprio aparelho (Tesseract, baixado só quando usado; a foto não sai do celular).
const CDN="https://cdn.jsdelivr.net/npm/";
function loadOcr(){if(window.Tesseract)return Promise.resolve();return new Promise((res,rej)=>{const s=document.createElement("script");s.src=CDN+"tesseract.js@7.0.0/dist/tesseract.min.js";s.integrity="sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM";s.crossOrigin="anonymous";s.onload=res;s.onerror=()=>{s.remove();rej()};document.head.appendChild(s)});}
function receipt(text){const lines=text.split("\n"),values=l=>(l.match(/\d{1,3}(?:\.\d{3})*\s?,\s?\d{2}(?!\d)/g)||[]).map(v=>money(v.replace(/\s/g,"")));
  const totals=lines.filter(l=>/total|valor a pagar|valor pago/i.test(l)&&!/sub|tribut|imposto|desconto|itens/i.test(l)).flatMap(values),all=lines.flatMap(values),d=text.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return{amount:totals.length?Math.max(...totals):all.length?Math.max(...all):0,date:d?`${d[3]}-${d[2]}-${d[1]}`:"",name:(lines.map(l=>l.trim()).find(l=>/[a-zà-ú]{3}/i.test(l))||"").slice(0,60)};}
async function scan(file){if(!file)return;const form=$("#modalForm"),note=m=>{const x=form?.querySelector("#scanStatus");if(x)x.textContent=m};let worker;try{note("Lendo... (na 1ª vez baixa alguns MB)");await loadOcr();
    worker=await Tesseract.createWorker("por",1,{workerPath:CDN+"tesseract.js@7.0.0/dist/worker.min.js",corePath:CDN+"tesseract.js-core@7.0.0",langPath:CDN+"@tesseract.js-data/por@1.0.0/4.0.0_best_int"});
    const r=receipt((await worker.recognize(file)).data.text);if(!form.isConnected)return;const f=form.elements;
    if(r.amount)f.amount.value=r.amount.toFixed(2).replace(".",",");if(r.date)f.date.value=r.date;if(r.name&&!f.description.value)f.description.value=r.name;const cat=window.santinho.category(r.name);if(cat!=="Outros")f.category.value=cat;
    note(r.amount?"Confira os campos antes de salvar.":"Não achei o valor. Preencha à mão.");
  }catch{note("Não consegui ler. Verifique a internet ou preencha à mão.")}finally{worker?.terminate()}}
document.addEventListener("click",e=>{if(e.target.id==="scanReceipt")$("#scanInput").click()});
document.addEventListener("change",e=>{if(e.target.id==="scanInput")scan(e.target.files?.[0])});

document.addEventListener("DOMContentLoaded",()=>{$("#importBank").onclick=()=>$("#importInput").click();$("#importInput").onchange=e=>importFile(e.target.files?.[0]);$("#bioToggle").onclick=toggle;$("#bioLogin").onclick=login;paint();});
})();

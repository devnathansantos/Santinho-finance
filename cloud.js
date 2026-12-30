/* Nuvem opcional: os dados são cifrados no aparelho antes de sair dele. */
(() => {
"use strict";
const API="https://santinho-api.ntweb.workers.dev",KEY="santinho-finance-cloud";
const $=s=>document.querySelector(s),enc=new TextEncoder();
const get=()=>window.santinho.getCloud();
const put=c=>{if(JSON.stringify(c)!==JSON.stringify(get()))window.santinho.setCloud(c)};
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const bytes=h=>new Uint8Array(h.match(/../g).map(x=>parseInt(x,16)));
const b64=b=>{const a=new Uint8Array(b);let s="";for(let i=0;i<a.length;i+=32768)s+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const digest=async s=>hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));
const local=()=>JSON.stringify(window.santinho.getData());
async function derive(u,pw){const k=await crypto.subtle.importKey("raw",enc.encode(pw),"PBKDF2",false,["deriveBits"]),h=hex(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:enc.encode("santinho:"+u),iterations:210000},k,512));return{auth:h.slice(0,64),aes:h.slice(64)};}
const aes=c=>crypto.subtle.importKey("raw",bytes(c.aes),"AES-GCM",false,["encrypt","decrypt"]);
async function api(c,method,path,body){const r=await fetch(API+path,{method,headers:{"Content-Type":"application/json","X-User":encodeURIComponent(c.u),Authorization:"Bearer "+c.auth},body:body&&JSON.stringify(body)}),j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(j.error||"Falha na nuvem."),{status:r.status});return j;}
function paint(msg){const c=get();$("#cloudLogin").classList.toggle("hidden",!!c);$("#cloudActions").classList.toggle("hidden",!c);$("#cloudStatus").textContent=msg??(c?`Conectado como ${c.u}.`:"Desconectado.");}
async function push(c,version=c.v){const plain=local(),iv=crypto.getRandomValues(new Uint8Array(12)),ct=await crypto.subtle.encrypt({name:"AES-GCM",iv},await aes(c),enc.encode(plain)),r=await api(c,"PUT","/data",{data:b64(iv)+"."+b64(ct),version});if(!get())return;put({...c,v:r.version,h:await digest(plain)});paint("Sincronizado.");}
async function pull(c,r){const[iv,ct]=r.data.split("."),plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(iv)},await aes(c),unb64(ct));window.santinho.setData(JSON.parse(new TextDecoder().decode(plain)));put({...c,v:r.version,h:await digest(local())});paint("Dados baixados da nuvem.");}

let queue=Promise.resolve(),timer;
const run=fn=>queue=queue.then(fn).catch(e=>paint(e.status?e.message:"Sem conexão com a nuvem. Tentarei de novo."));
const sync=()=>run(async()=>{const c=get();if(!c||$("#mainView").classList.contains("hidden"))return;const dirty=await digest(local())!==c.h,r=await api(c,"GET","/data");if(r.version===c.v){if(dirty)await push(c)}else if(!dirty&&r.data)await pull(c,r);else paint("Conflito: escolha Enviar ou Baixar.");});
const later=()=>{clearTimeout(timer);timer=setTimeout(sync,1500)};

async function connect(create){const u=$("#cloudUser").value.trim().toLowerCase(),pw=$("#cloudPass").value;if(u.length<3||pw.length<8)return paint("Usuário com 3+ letras e senha com 8+ caracteres.");paint("Conectando...");
  await run(async()=>{const c={u,...await derive(u,pw),v:0,h:""};if(create)await api(c,"POST","/register",{invite:prompt("Código de convite:")||""});const r=await api(c,"GET","/data");put(c);$("#cloudPass").value="";paint();
    if(!r.data)await push(c,r.version);else if(confirm("Baixar os dados da nuvem? Eles substituem os deste aparelho."))await pull(c,r);else paint("Conectado. Escolha Enviar ou Baixar.");});}

window.santinhoCloud={connected:()=>!!get(),remove:async()=>{const c=get();if(c){clearTimeout(timer);await queue;await api(c,"DELETE","/account");put(null)}},forget:()=>localStorage.removeItem(KEY)};
document.addEventListener("santinho:save",later);
document.addEventListener("santinho:enter",()=>{try{const old=JSON.parse(localStorage.getItem(KEY));if(old&&!get())put(old)}catch{}localStorage.removeItem(KEY);paint();sync()});
addEventListener("online",sync);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)sync()});
document.addEventListener("DOMContentLoaded",()=>{
  $("#cloudForm").onsubmit=e=>{e.preventDefault();connect(false)};
  $("#cloudCreate").onclick=()=>connect(true);
  $("#cloudSend").onclick=()=>{const c=get();if(c&&confirm("Substituir os dados da nuvem pelos deste aparelho?"))run(async()=>push(c,(await api(c,"GET","/data")).version))};
  $("#cloudReceive").onclick=()=>{const c=get();if(c&&confirm("Substituir os dados deste aparelho pelos da nuvem?"))run(async()=>{const r=await api(c,"GET","/data");if(r.data)await pull(c,r)})};
  $("#cloudExit").onclick=()=>{put(null);paint()};
});
})();

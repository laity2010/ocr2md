/** V2 client of Frame's shared server lease. No persistence, per-tab identity. */
const api='/labs/lab-ocr-v2/api/mineru-base/';
const session=Array.from(crypto.getRandomValues(new Uint8Array(24)),v=>v.toString(16).padStart(2,'0')).join('');
let workspace='',token='',deadline=0,timer=null,revision=0,listener=()=>{},busy=false,renewing=false;
const notify=()=>listener();
export const leaseState=()=>({workspace,held:!!token&&Date.now()<deadline,busy});
export function leaseHeaders(book){
  if(book!==workspace||!leaseState().held)throw Error('当前文档没有有效编辑权');
  return {'X-OCR2MD-Edit-Session':session,'X-OCR2MD-Edit-Token':token};
}
export function observeLease(fn){listener=fn;}
async function call(op,book,secret=''){
  const start=Date.now();
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),12000);
  try{
  const res=await fetch(api+'edit-'+op,{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,
    headers:{'Content-Type':'application/json','X-OCR2MD-Edit-Session':session,...(secret?{'X-OCR2MD-Edit-Token':secret}:{})},
    body:JSON.stringify({workspace:book})});
  const data=await res.json();
  if(!res.ok){const e=Error(data?.error||'HTTP '+res.status);e.reason=data?.reason;e.status=res.status;throw e;}
  return {data,start};
  }finally{clearTimeout(timeout);}
}
function stop(){clearTimeout(timer);timer=null;}
function schedule(){stop();if(token)timer=setTimeout(()=>void heartbeat(),20000);}
function lose(){stop();token='';deadline=0;notify();}
export function rejectLease(book){if(book===workspace)lose();}
export async function heartbeat(){
  if(!token||busy||renewing)return;
  renewing=true;
  const book=workspace,secret=token,stamp=revision;
  try{
    const {data,start}=await call('renew',book,secret);
    if(stamp!==revision||secret!==token)return;
    deadline=start+data.remainingMs;
    if(deadline<=Date.now())lose();else{notify();schedule();}
  }catch{
    if(stamp===revision&&secret===token)lose();
  }finally{renewing=false;}
}
export async function releaseLease(){
  if(busy)throw Error('编辑权请求尚未结束');
  const book=workspace,secret=token;
  ++revision;stop();token='';deadline=0;notify();
  if(secret)await call('release',book,secret);
}
export async function acquireLease(book){
  if(busy)throw Error('编辑权请求尚未结束');
  if(book===workspace&&leaseState().held)return true;
  if(token)try{await releaseLease();}catch{} // expiry handles unreachable old server
  workspace=book;token='';deadline=0;busy=true;const stamp=++revision;notify();
  try{
    const {data,start}=await call('acquire',book);
    if(stamp!==revision){await call('release',book,data.token).catch(()=>{});return false;}
    if(typeof data.token!=='string'||!Number.isFinite(data.remainingMs))throw Error('编辑权回执无效');
    token=data.token;deadline=start+data.remainingMs;
    if(deadline<=Date.now()){lose();return false;}
    schedule();return true;
  }catch(e){if(e.reason==='lease_busy')return false;throw e;}
  finally{if(stamp===revision){busy=false;notify();}}
}
window.addEventListener('online',()=>void heartbeat());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void heartbeat();});

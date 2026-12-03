/** WP08C: public PDF.js PDFDataRangeTransport only.
 * Fine-grained requested bytes; batch independent spans to avoid hundreds
 * of HTTPS round trips. No worker patch, no page-tree validation bypass.
 */
export const V2_PDF_CHUNK=8192;
export const V2_PDF_BATCH_BYTES=1024*1024;
export const V2_PDF_BATCH_RANGES=96;
const LARGE_PDF=8*1024*1024;
const TRANSIENT=new Set([408,429,500,502,503,504]);
const abortError=()=>new DOMException('PDF 加载已取消','AbortError');
const delay=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal.aborted){reject(abortError());return;}
  const cancel=()=>{clearTimeout(timer);reject(abortError());};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve();},ms);
  signal.addEventListener('abort',cancel,{once:true});
});
async function retryRead(url,method,signal,fetchImpl,validate){
  let last;
  for(let attempt=0;attempt<3;attempt++){
    if(signal.aborted)throw abortError();
    const ctl=new AbortController();
    const cancel=()=>ctl.abort();
    signal.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(cancel,20000);
    try{
      const response=await fetchImpl(url,{method,credentials:'same-origin',cache:'no-store',signal:ctl.signal});
      if(!response.ok){
        const error=Error(response.status===409?'PDF 原件已变化，请重新加载': 'PDF 读取 HTTP '+response.status);
        error.permanent=!TRANSIENT.has(response.status);throw error;
      }
      return await validate(response);
    }catch(error){
      if(signal.aborted)throw abortError();
      if(error.permanent)throw error;
      last=error;
    }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);}
    if(attempt<2)await delay(250*(attempt+1),signal);
  }
  throw Error('PDF 分段读取重试失败：'+(last?.message||'网络连接中断'));
}
const permanent=message=>Object.assign(Error(message),{permanent:true});
export async function prepareV2PdfLoad(url,{RangeTransport,signal,fetchImpl=fetch,onProgress=()=>{},onFailure=()=>{}}={}){
  if(!signal||!RangeTransport)throw Error('缺少 PDF 传输接口');
  const meta=await retryRead(url,'HEAD',signal,fetchImpl,async r=>{
    const length=Number(r.headers.get('content-length')),version=r.headers.get('x-ocr2md-pdf-version');
    if(!Number.isSafeInteger(length)||length<8||r.headers.get('accept-ranges')!=='bytes'||!version||!(/^[a-f0-9]{64}$/u).test(version))
      throw permanent('PDF 原件元数据无效，请刷新页面');
    return {length,version};
  });
  const options={url,disableRange:false,disableStream:true,disableAutoFetch:true,rangeChunkSize:262144,stopAtErrors:true};
  if(meta.length<LARGE_PDF)return options;
  const life=new AbortController();
  const stop=()=>life.abort();
  signal.addEventListener('abort',stop,{once:true});
  if(signal.aborted)stop();
  let timer=null,active=0,loaded=0,requests=0,failed=false;
  let pending=[];
  const cancel=()=>{
    stop();signal.removeEventListener('abort',stop);
    if(timer!==null)clearTimeout(timer);timer=null;pending=[];
  };
  life.signal.addEventListener('abort',()=>{if(timer!==null)clearTimeout(timer);timer=null;pending=[];},{once:true});
  const fail=error=>{
    if(failed||life.signal.aborted)return;
    failed=true;cancel();onFailure(error);
  };
  const transport=new class extends RangeTransport{
    constructor(){super(meta.length,new Uint8Array(0),true);}
    requestDataRange(begin,end){
      if(life.signal.aborted)return;
      if(!Number.isSafeInteger(begin)||!Number.isSafeInteger(end)||begin<0||begin>=end||end>meta.length){
        fail(Error('PDF.js 请求范围无效'));return;
      }
      // PDF.js expects one response per requested begin. Huge requests
      // are split for server bounds then reassembled exactly once.
      const item={begin,end,bytes:null,remaining:end-begin};
      try{item.bytes=new Uint8Array(item.remaining);}catch(error){fail(error);return;}
      for(let at=begin;at<end;at+=V2_PDF_BATCH_BYTES)
        pending.push({begin:at,end:Math.min(end,at+V2_PDF_BATCH_BYTES),item});
      schedule();
    }
    abort(){cancel();}
  }();
  function schedule(){
    if(life.signal.aborted||timer!==null||active>=3||!pending.length)return;
    // Coalesce PDF.js's root-page-tree dictionary fetch burst.
    timer=setTimeout(()=>{timer=null;while(active<3&&pending.length&&!life.signal.aborted)void send();},20);
  }
  async function send(){
    const batch=[];let bytes=0;
    // Independent, non-overlapping requests are sorted by offset. PDF.js
    // deduplicates chunks, but don't merge overlapping requests unsafely.
    pending.sort((a,b)=>a.begin-b.begin||a.end-b.end);
    let prev=-1;
    while(pending.length&&batch.length<V2_PDF_BATCH_RANGES){
      const next=pending[0],n=next.end-next.begin;
      if(bytes+n>V2_PDF_BATCH_BYTES||next.begin<prev)break;
      pending.shift();batch.push(next);bytes+=n;prev=next.end;
    }
    if(!batch.length){fail(Error('PDF 批量调度异常'));return;}
    active++;
    try{
      const target=new URL(url,globalThis.location?.href||'http://localhost/');
      target.searchParams.set('batch',batch.map(r=>r.begin+'-'+r.end).join(','));
      target.searchParams.set('version',meta.version);
      const data=await retryRead(target.href,'GET',life.signal,fetchImpl,async response=>{
        if(response.headers.get('x-ocr2md-pdf-version')!==meta.version)
          throw permanent('PDF 分段版本不一致，请重新加载');
        if(Number(response.headers.get('x-ocr2md-pdf-ranges'))!==batch.length||
          Number(response.headers.get('content-length'))!==bytes||
          response.headers.get('content-type')?.split(';')[0]!=='application/octet-stream')
          throw Error('PDF 批量响应格式不完整');
        const data=new Uint8Array(await response.arrayBuffer());
        if(data.byteLength!==bytes)throw Error('PDF 分段字节不完整');
        return data;
      });
      if(life.signal.aborted)return;
      loaded+=data.byteLength;requests++;
      onProgress({loaded,total:meta.length,requests});
      let pos=0;
      for(const part of batch){
        const n=part.end-part.begin;
        part.item.bytes.set(data.subarray(pos,pos+n),part.begin-part.item.begin);
        pos+=n;part.item.remaining-=n;
        if(part.item.remaining===0)transport.onDataRange(part.item.begin,part.item.bytes);
      }
    }catch(error){fail(error);}
    finally{active--;schedule();}
  }
  onProgress({loaded:0,total:meta.length,requests:0});
  return {...options,range:transport,rangeChunkSize:V2_PDF_CHUNK};
}

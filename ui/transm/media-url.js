// Public, read-only V2 media-file contract (v2-media-url.js).
// Keep the Markdown source relative; only the sanitized preview receives
// the authorized book-scoped byte URL. Never expose an arbitrary path.
export function mediaFileUrl(workspace,path){
 if(typeof workspace!=='string'||!workspace.startsWith('/')||typeof path!=='string'||
    !/^media\/[0-9a-f]{24}\.(?:jpg|jpeg|png|gif|webp)$/.test(path))return null;
 return '/labs/lab-ocr-v2/api/mineru-base/media-file?'+new URLSearchParams({workspace,path});
}

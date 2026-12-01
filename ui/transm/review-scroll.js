// Scroll-only projection. CM6 remains the owner of every editor's document,
// selection and viewport. The original-section heading is a shared anchor.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export function mapReviewScroll(source,target){
 const a=Math.max(0,source.max),b=Math.max(0,target.max);
 if(!a||!b)return 0;
 const y=clamp(source.top,0,a);
 const x1=clamp(source.original,0,a),x2=clamp(target.original,0,b);
 // If either heading cannot reach the viewport top, the best attainable
 // correspondence is the full scroll range (both ends remain reachable).
 if(x1<=0||x1>=a||x2<=0||x2>=b)return y/a*b;
 return y<=x1?y/x1*x2:x2+(y-x1)/(a-x1)*(b-x2);
}

// Only the pane with the most recent native gesture may drive the group.
// Followers' scroll events (including asynchronous ones) cannot feed back.
// No timer, editor document changes, focus moves, or persistence.
export function createReviewScrollGroup(){
 const ports=new Set();let driver=null;
 return Object.freeze({
  add(port){ports.add(port);},
  remove(port){ports.delete(port);if(driver===port)driver=null;},
  claim(port){if(ports.has(port))driver=port;},
  scroll(port){
   if(driver!==port||!ports.has(port))return;
   const source=port.measure();if(!source||source.max<=0)return;
   // Read all CM6 geometry before setting any scroll offsets.
   const targets=[];
   for(const follower of ports){
    if(follower===port)continue;
    const target=follower.measure();if(!target)continue;
    const top=mapReviewScroll(source,target);
    if(Math.abs(target.top-top)>.75)targets.push([follower,top]);
   }
   for(const [follower,top] of targets)follower.write(top);
  },
  reset(){driver=null;for(const port of ports)port.write(0);}
 });
}

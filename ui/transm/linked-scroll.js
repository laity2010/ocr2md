// Coordinate native CM6 scrollers, not document state. The most recent
// user gesture owns scrolling; programmatic follower events never echo.
export function createLinkedScroll(){
 const ports=new Set();let owner=null;
 return Object.freeze({
  add(port){ports.add(port);},
  remove(port){ports.delete(port);if(owner===port)owner=null;},
  claim(port){if(ports.has(port))owner=port;},
  scroll(port){
   if(owner!==port)return;
   const y=Math.max(0,port.read());
   for(const other of ports){
    if(other===port)continue;
    const to=Math.min(y,Math.max(0,other.max()));
    if(Math.abs(other.read()-to)>1)other.write(to);
   }
  },
  reset(){owner=null;for(const port of ports)port.write(0);}
 });
}

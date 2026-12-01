import test from 'node:test';
import assert from 'node:assert/strict';
import {createLinkedScroll} from '../ui/transm/linked-scroll.js';
test('native offset, boundary clamp, latest gesture ownership and no echo',()=>{
 const g=createLinkedScroll();
 function port(max){
  const p={y:0,read(){return this.y;},max:()=>max,write(y){this.y=y;g.scroll(this);}};
  g.add(p);return p;
 }
 const a=port(1000),b=port(500),c=port(800);
 g.claim(a);a.y=700;g.scroll(a);assert.deepEqual([a.y,b.y,c.y],[700,500,700]);
 g.scroll(b);assert.equal(a.y,700);
 g.claim(c);c.y=200;g.scroll(c);assert.deepEqual([a.y,b.y,c.y],[200,200,200]);
 g.remove(c);c.y=80;g.scroll(c);assert.equal(a.y,200);
 g.reset();assert.deepEqual([a.y,b.y],[0,0]);
 a.y=100;g.scroll(a);assert.equal(b.y,0);
 g.claim(b);b.y=100;g.scroll(b);assert.equal(a.y,100);
});

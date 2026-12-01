import test from 'node:test';
import assert from 'node:assert/strict';
import {mapReviewScroll,createReviewScrollGroup} from '../ui/transm/review-scroll.js';
const a={top:0,max:1000,original:600},b={top:0,max:800,original:200};
test('align the raw heading and progress separately within corrected and raw sections',()=>{
 for(const [top,expected] of [[0,0],[300,100],[600,200],[800,500],[1000,800],[-10,0],[1010,800]])
  assert.equal(mapReviewScroll({...a,top},b),expected);
 assert.equal(mapReviewScroll({...b,top:500},a),800);
 assert.equal(mapReviewScroll({...a,top:500,original:1100},b),400);
 assert.equal(mapReviewScroll({...a,top:500},{...b,max:0}),0);
});
test('latest gesture drives every follower; recursive and delayed scroll cannot feed back; reset and removal release ownership',()=>{
 const group=createReviewScrollGroup();
 const make=metrics=>{
  const port={top:0,writes:0,measure(){return {...metrics,top:this.top};},write(top){this.top=top;this.writes++;group.scroll(this);}};
  group.add(port);return port;
 };
 const first=make(a),second=make(b),third=make({max:1200,original:400});
 group.claim(first);first.top=600;group.scroll(first);
 assert.deepEqual([first.top,second.top,third.top],[600,200,400]);
 group.scroll(second);assert.equal(first.writes,0);assert.equal(third.writes,1);
 group.claim(second);second.top=500;group.scroll(second);
 assert.deepEqual([first.top,second.top,third.top],[800,500,800]);
 group.remove(second);second.top=0;group.scroll(second);assert.equal(first.top,800);
 group.reset();assert.deepEqual([first.top,third.top],[0,0]);first.top=100;group.scroll(first);assert.equal(third.top,0);
 group.claim(third);third.top=400;group.scroll(third);assert.equal(first.top,600);
});

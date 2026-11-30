// Character-level diff in Unicode code points, output offsets in CM6 UTF-16.
// Common prefix/suffix stay unmarked. Bound the LCS memory for extreme OCR lines.
export function correctionDiff(raw,corrected){
 if(raw===corrected)return [];
 const a=Array.from(raw),b=Array.from(corrected);let start=0,end=0;
 while(start<a.length&&start<b.length&&a[start]===b[start])start++;
 while(end<a.length-start&&end<b.length-start&&a[a.length-1-end]===b[b.length-1-end])end++;
 const x=a.slice(start,a.length-end),y=b.slice(start,b.length-end);
 let pos=b.slice(0,start).join('').length;const marks=[];
 function add(t){const from=pos;pos+=t.length;const last=marks.at(-1);if(last?.kind==='added'&&last.to===from)last.to=pos;else marks.push({kind:'added',from,to:pos});}
 function remove(t){const last=marks.at(-1);if(last?.kind==='removed'&&last.pos===pos)last.text+=t;else marks.push({kind:'removed',pos,text:t});}
 const n=x.length,m=y.length;
 if((n+1)*(m+1)>1000000){if(n)remove(x.join(''));if(m)add(y.join(''));return marks;}
 const stride=m+1,dp=new Uint32Array((n+1)*stride);
 for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)dp[i*stride+j]=x[i]===y[j]?1+dp[(i+1)*stride+j+1]:Math.max(dp[(i+1)*stride+j],dp[i*stride+j+1]);
 let i=0,j=0;
 while(i<n||j<m){
  if(i<n&&j<m&&x[i]===y[j]){pos+=y[j].length;i++;j++;}
  else if(i<n&&(j===m||dp[(i+1)*stride+j]>=dp[i*stride+j+1]))remove(x[i++]);
  else add(y[j++]);
 }
 return marks;
}

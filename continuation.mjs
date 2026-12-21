// Plan once at the boundary, so prefetch and the later "ended" event agree.
export function nextRun(count,current,collection,shuffle,albumOf=()=>'',random=Math.random){
 if(!count||current<0)return [];
 if(count===1)return [0];
 const indices=Array.from({length:count-1},(_,i)=>(current+i+1)%count);
 const prior=new Set(collection||[]),album=albumOf(current);
 const tiers=[[],[],[]];
 for(const i of indices){
  const outside=!prior.has(i);
  tiers[outside&&(!album||albumOf(i)!==album)?0:outside?1:2].push(i);
 }
 if(shuffle)for(const a of tiers){for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}}
 return [...tiers.flat(),current];
}

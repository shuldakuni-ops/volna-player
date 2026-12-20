// Public player code only. Never fetch album covers from outside the user's files.
export function sessionRecord(raw,now){
 try{
  const v=JSON.parse(raw);
  if(!v||typeof v.token!=='string'||!v.token||v.token.length>16384||
     typeof v.expires!=='number'||!Number.isFinite(v.expires)||v.expires<=now||v.expires>now+86400000||
     typeof v.folder!=='string'||!/^[\w-]{10,}$/.test(v.folder)||
     typeof v.cid!=='string'||!/^[\w-]+\.apps\.googleusercontent\.com$/.test(v.cid))return null;
  return {token:v.token,expires:v.expires,folder:v.folder,cid:v.cid};
 }catch{return null;}
}
function board(size=512){const canvas=document.createElement('canvas');canvas.width=canvas.height=size;return [canvas,canvas.getContext('2d')];}
export function coverCard(seed,text){
 let hash=2166136261;for(const c of seed){hash=Math.imul(hash^c.codePointAt(0),16777619)>>>0;}
 const [canvas,c]=board();if(!c)return '';
 const hue=hash%360,angle=((hash>>>12)%160)+30;
 const g=c.createLinearGradient(0,0,512,512);g.addColorStop(0,'hsl('+hue+',54%,32%)');g.addColorStop(1,'hsl('+((hue+angle)%360)+',70%,16%)');
 c.fillStyle=g;c.fillRect(0,0,512,512);c.strokeStyle='rgba(255,255,255,.13)';c.lineWidth=7;
 for(let r=64;r<620;r+=40){c.beginPath();c.arc(505,80,r,0,2*Math.PI);c.stroke();}
 c.fillStyle='#fff';c.font='bold 120px system-ui, sans-serif';c.textBaseline='middle';
 const initials=text.trim().split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]||'').join('').toLocaleUpperCase()||'♪';
 c.fillText(initials,30,360,440);c.font='bold 23px system-ui, sans-serif';c.fillText('ВОЛНА',34,460);
 return canvas.toDataURL('image/png');
}
export async function embeddedCard(pic,size=512){
 const u=URL.createObjectURL(new Blob([pic.bytes],{type:pic.mime}));const img=new Image();
 try{
  await new Promise((ok,no)=>{img.onload=ok;img.onerror=no;img.src=u;});
  if(!(img.naturalWidth>0&&img.naturalHeight>0))return '';
  const [canvas,c]=board(size);if(!c)return '';
  const k=Math.min(size/img.naturalWidth,size/img.naturalHeight),w=img.naturalWidth*k,h=img.naturalHeight*k;
  c.fillStyle='#101622';c.fillRect(0,0,size,size);c.drawImage(img,(size-w)/2,(size-h)/2,w,h);
  return size<512?canvas.toDataURL('image/jpeg',.78):canvas.toDataURL('image/png');
 }finally{URL.revokeObjectURL(u);}
}

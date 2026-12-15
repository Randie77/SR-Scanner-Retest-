/* S/R & Retest background scanner: scans all Deriv synthetic indices and sends CONFIRMED setups to Telegram. */
'use strict';
const CFG={rr:process.env.MIN_RR||'2.5',mc:process.env.MIN_CONF||'60',kind:process.env.KIND||'B',sty:'B',tf:process.env.TF||'3600'};
const $=id=>({value:CFG[id]}),toast=()=>{};
const TG=process.env.TG_TOKEN,CHAT=process.env.TG_CHAT,COOL=(+process.env.COOLDOWN_H||4)*3600e3;
const SYMS={};
[10,25,50,75,100].forEach(n=>SYMS['R_'+n]='Volatility '+n);
[10,15,25,30,50,75,90,100,150,250].forEach(n=>SYMS['1HZ'+n+'V']='Volatility '+n+' (1s)');
[10,25,50,75,100].forEach(n=>SYMS['JD'+n]='Jump '+n);
Object.assign(SYMS,{stpRNG:'Step 100',stpRNG2:'Step 200',stpRNG3:'Step 300',stpRNG4:'Step 400',stpRNG5:'Step 500',RDBULL:'Bull Market',RDBEAR:'Bear Market',DSI10:'Drift Switch 10',DSI20:'Drift Switch 20',DSI30:'Drift Switch 30'});
[300,500,600,900,1000].forEach(n=>{const k=n===500||n===900||n===1000?'':'N';SYMS['BOOM'+n+k]='Boom '+n;SYMS['CRASH'+n+k]='Crash '+n});

const fmt=v=>v.toFixed(v>=1000?2:v>=100?3:4);
const data={},hdata={},res={};
const atr=(h,l,c,p=14)=>{let s=0;for(let i=c.length-p;i<c.length;i++)s+=Math.max(h[i]-l[i],Math.abs(h[i]-c[i-1]),Math.abs(l[i]-c[i-1]));return s/p};
const flip=a=>a.map(x=>-x),flipS=S=>({o:flip(S.o),h:flip(S.l),l:flip(S.h),c:flip(S.c)});
const ema=(a,p)=>{const k=2/(p+1);let e=a[0];return a.map(v=>e=v*k+e*(1-k))};
const pivL=(l,i,k=3)=>{for(let j=1;j<=k;j++)if(!(l[i]<l[i-j]&&l[i]<=l[i+j]))return false;return true};
const pivH=(h,i,k=3)=>{for(let j=1;j<=k;j++)if(!(h[i]>h[i-j]&&h[i]>=h[i+j]))return false;return true};
function trig(L){ // 15m trigger after the touch: engulfing, pin bar or a close above the last 3 highs
 if(!L||L.c.length<8)return false;const m=L.c.length-2,{o,h,l,c}=L,body=Math.abs(c[m]-o[m]),rg=h[m]-l[m]||1e-9,lw=Math.min(o[m],c[m])-l[m];
 return(c[m]>o[m]&&c[m-1]<o[m-1]&&c[m]>=o[m-1])||(lw>2*body&&lw>.5*rg&&c[m]>l[m]+.6*rg)||c[m]>Math.max(h[m-1],h[m-2],h[m-3]);
}
function setup(S,L,up,mr){ // written for longs; shorts reuse it on flipped prices
 const{o,h,l,c}=S,n=c.length;if(n<80)return null;
 const t=n-1,A=atr(h,l,c),p=c[t],kd=$('kind').value,W=up?{sp:'support',rs:'resistance'}:{sp:'resistance',rs:'support'},cap=x=>x[0].toUpperCase()+x.slice(1);
 const cl=(a,fn)=>{const z=[];for(let i=4;i<n-4;i++)if(fn(a,i)){const q=z.find(x=>Math.abs(x.v-a[i])<.35*A);if(q){q.v=(q.v*q.n+a[i])/(q.n+1);q.n++;q.i=i}else z.push({v:a[i],n:1,i})}return z};
 const lows=cl(l,pivL),highs=cl(h,pivH),pool=[];
 if(kd!=='BR')lows.forEach(z=>{if(z.i>t-5)return;for(let j=z.i+1;j<=t;j++)if(c[j]<z.v-.3*A)return;
  pool.push({k:'SR',n:z.n,i:z.i,lvl:z.v,bot:z.v,top:z.v+.3*A,entry:z.v+.3*A,sl:z.v-.4*A})});
 if(kd!=='SR')highs.forEach(z=>{let j=z.i+1;while(j<=t&&c[j]<=z.v+.3*A)j++;if(j>t-1||t-j>40)return;
  for(let q=j;q<=t;q++)if(c[q]<z.v-.3*A)return;
  let mx=z.v;for(let q=j;q<=t;q++)mx=Math.max(mx,h[q]);if(mx<z.v+.8*A)return;
  pool.push({k:'BR',n:z.n,i:z.i,lvl:z.v,bot:z.v-.3*A,top:z.v+.2*A,entry:z.v+.15*A,sl:z.v-.5*A,brk:c[j]-z.v})});
 const z=pool.filter(x=>p>=x.bot&&p-x.entry<=4*A&&x.entry-x.sl>=.25*A&&x.entry-x.sl<=3*A).sort((a,b)=>Math.abs(p-a.entry)-Math.abs(p-b.entry))[0];
 if(!z)return null;
 const lo3=Math.min(l[t],l[t-1],l[t-2]),touched=lo3<=z.entry+.1*A&&lo3>z.sl;
 if(touched&&p-z.entry>1.2*A)return null; // already bounced away: entry would be late
 const risk=z.entry-z.sl,ups=highs.map(x=>x.v).filter(v=>v>=z.entry+mr*risk).sort((a,b)=>a-b),open=!ups.length;
 const tp=open?z.entry+mr*risk:ups[0],rr=(tp-z.entry)/risk;
 const conf=touched&&trig(L),st=conf?'CONFIRMED':(touched||p<=z.entry+.35*A)?'AT LEVEL':'PENDING',e=ema(c,50).at(-1),lv=fmt(Math.abs(z.lvl));
 let sc=40;const why=[];
 why.push(z.k==='SR'?cap(W.sp)+' at '+lv+' tested '+z.n+'x and holding':cap(W.rs)+' at '+lv+' broken, now retested as '+W.sp+' (break and retest)');
 if(z.n>=2)sc+=Math.min(16,8*(z.n-1));
 if(z.k==='BR'){sc+=z.brk>=.6*A?12:6;why.push('Decisive close '+(z.brk/A).toFixed(1)+' ATR beyond the level')}
 if(t-z.i>=25){sc+=6;why.push('Level is '+(t-z.i)+' candles old')}
 if(p>e){sc+=10;why.push('Trade direction agrees with the EMA 50 trend')}else sc-=5;
 if(rr>=4)sc+=8;
 why.push(open?'No structure ahead: target set at '+mr+'R':'Target at the next '+W.rs+' (R:R '+rr.toFixed(1)+')');
 if(st==='CONFIRMED'){sc+=15;why.push('15m confirmation after the touch')}else if(st==='AT LEVEL'){sc+=5;why.push('Price is at the level: wait for the 15m trigger')}
 else why.push('Place a limit order; price is '+((p-z.entry)/A).toFixed(1)+' ATR away');
 return{sc:Math.min(100,sc),why,entry:z.entry,sl:z.sl,tp,zt:z.top,zb:z.bot,lk:z.k==='SR'?'Support/Resistance':'Break & retest',st,dist:(p-z.entry)/A};
}
function analyse(sym){
 const d=data[sym],hd=hdata[sym];if(!d||!hd)return;
 const mr=+$('rr').value||2,g=k=>d.map(x=>x[k]),q=k=>hd.map(x=>x[k]);
 const S={o:g('open'),h:g('high'),l:g('low'),c:g('close')},L={o:q('open'),h:q('high'),l:q('low'),c:q('close')};
 const a=setup(S,L,true,mr),b=setup(flipS(S),flipS(L),false,mr),sy=$('sty').value;
 let r=null;
 if(a&&(!b||a.sc>=b.sc))r={...a,dir:'BUY'};
 else if(b)r={...b,dir:'SELL',entry:-b.entry,sl:-b.sl,tp:-b.tp,zt:-b.zb,zb:-b.zt};
 if(r&&(sy==='A'&&r.st==='PENDING'||sy==='C'&&r.st!=='CONFIRMED'))r=null;
 if(r&&r.st!=='PENDING'&&!(PREV[sym]&&PREV[sym]!=='PENDING')&&r.sc>=+$('mc').value)toast(SYMS[sym]+': '+r.dir+' '+r.lk+' '+r.st.toLowerCase()+' at '+fmt(r.entry));
 PREV[sym]=r?r.st:null;
 res[sym]=r?{...r,sym,d,t0:d.at(-1).epoch}:null;
}
const PREV={};
const PUB='wss://api.derivws.com/trading/v1/options/ws/public',LEGACY='wss://ws.derivws.com/websockets/v3?app_id=1089',HT={1800:900,3600:900,14400:3600};
const sentAt=new Map(),RQ={};let ws,rid=0,retry=0,errShown=false;
const ONCE=process.argv.includes('--once'),STATE=process.env.STATE_FILE||'state.json',fs=require('fs'),pend=[];let got=0,total=0,done=false;
async function tg(text){
 try{const r=await fetch('https://api.telegram.org/bot'+TG+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:CHAT,text})});
  if(!r.ok)console.log('Telegram error',r.status,await r.text())}catch(e){console.log('Telegram failed:',e.message)}
}
const msg=r=>{const rr=Math.abs(r.tp-r.entry)/Math.abs(r.entry-r.sl);
 return(r.dir==='BUY'?'🟢 BUY ':'🔴 SELL ')+SYMS[r.sym]+'\n'+r.lk+' · CONFIRMED · Confidence '+r.sc+'%\n\nEntry: '+fmt(r.entry)+'\nStop loss: '+fmt(r.sl)+'\nTake profit: '+fmt(r.tp)+'\nR:R: '+rr.toFixed(1)+'\n\n'+r.why.map(w=>'• '+w).join('\n')};
function alertIf(sym){
 const r=res[sym];if(!r||r.st!=='CONFIRMED'||r.sc<+CFG.mc)return;
 const k=sym+'|'+r.dir,last=sentAt.get(k);if(last&&Date.now()-last<COOL)return;
 sentAt.set(k,Date.now());console.log(new Date().toISOString(),'ALERT',sym,r.dir,r.lk);pend.push(tg(msg(r)));
}
function onMsg(r){
 const q=RQ[r.req_id];
 if(r.error){if(!errShown){errShown=true;console.log('Deriv said:',r.error.message)}}
 else if(r.candles&&q){(q.g===+CFG.tf?data:hdata)[q.sym]=r.candles;analyse(q.sym);alertIf(q.sym)}
 if(q&&(r.error||r.candles)){delete RQ[r.req_id];got++;if(ONCE&&total&&got>=total)finish(0)}
}
function scan(){
 if(!ws||ws.readyState!==1)return;const g=+CFG.tf;total=Object.keys(SYMS).length*2;
 Object.keys(SYMS).forEach((s,i)=>[g,HT[g]].forEach((gr,j)=>setTimeout(()=>{if(ws.readyState!==1)return;const id=++rid;RQ[id]={sym:s,g:gr};
  ws.send(JSON.stringify({ticks_history:s,end:'latest',count:gr===g?400:120,granularity:gr,style:'candles',req_id:id}))},(i*2+j)*(ONCE?100:220))));
}
function connect(url){
 const WS=require('ws'),w=ws=new WS(url);let opened=false;
 w.on('open',()=>{opened=true;retry=0;console.log('Connected to',url);scan()});
 w.on('message',m=>onMsg(JSON.parse(m)));
 w.on('error',e=>console.log('Socket error:',e.message));
 w.on('close',()=>{if(ws!==w)return;if(ONCE&&!done){if(!opened&&url===PUB)return connect(LEGACY);return finish(1)}const next=!opened&&url===PUB?LEGACY:PUB;setTimeout(()=>connect(next),Math.min(30000,2000*2**retry++))});
}
async function chatId(){
 const r=await(await fetch('https://api.telegram.org/bot'+TG+'/getUpdates')).json();
 const ids=[...new Set((r.result||[]).map(u=>u.message&&u.message.chat&&u.message.chat.id).filter(Boolean))];
 console.log(ids.length?'Your chat id: '+ids.join(', '):'No messages found. Send any message to your bot in Telegram, then run this again.');
}
async function finish(code){
 if(done)return;done=true;await Promise.all(pend);
 const now=Date.now(),o={};sentAt.forEach((v,k)=>{if(now-v<COOL*2)o[k]=v});
 fs.writeFileSync(STATE,JSON.stringify(o,null,1));try{ws.close()}catch(e){}
 console.log('Done:',got,'of',total,'market requests answered');process.exit(code);
}
function once(){
 try{Object.entries(JSON.parse(fs.readFileSync(STATE,'utf8'))).forEach(([k,v])=>sentAt.set(k,v))}catch(e){}
 connect(PUB);setTimeout(()=>finish(0),60000);
}
if(require.main===module){
 process.on('unhandledRejection',e=>console.log('Unhandled:',e&&e.message||e));
 if(process.argv[2]==='--chatid'){if(!TG){console.log('Set TG_TOKEN first');process.exit(1)}chatId()}
 else if(ONCE){if(!TG||!CHAT){console.log('Set TG_TOKEN and TG_CHAT secrets.');process.exit(1)}once()}
 else{if(!TG||!CHAT){console.log('Set TG_TOKEN and TG_CHAT first (see README).');process.exit(1)}
  connect(PUB);setInterval(scan,30000);tg('✅ S/R & Retest scanner is online. You will get a message when a setup is CONFIRMED.')}
}
module.exports={analyse,data,hdata,res,CFG,SYMS};

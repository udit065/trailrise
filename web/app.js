{
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const ic=n=>`<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const nid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);

/* dates, always local */
const iso=(d=new Date())=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const un=s=>{const[a,b,c]=s.split('-');return new Date(+a,b-1,+c)};
const plus=(s,n)=>{const d=un(s);d.setDate(d.getDate()+n);return iso(d)};
const today=()=>iso(), tmrw=()=>plus(iso(),1);
const monday=(s=iso())=>plus(s,-((un(s).getDay()+6)%7));
const fmt=(s,o)=>un(s).toLocaleDateString('en-GB',o);
const dayName=s=>s===today()?'today':s===tmrw()?'tomorrow':s===plus(today(),-1)?'yesterday':fmt(s,Math.abs(un(s)-new Date)<6*864e5?{weekday:'long'}:{day:'numeric',month:'short'});

const H=[['5y','In 5 years','r5','pale','Where do you want to be in 5 years?'],['2y','In 2 years','r2','pale','What should be true 2 years from now?'],
['year','This year','ry','deep','What would make this a good year?'],['month','This month','rm','deep','What can you move forward this month?'],['week','This week','rw','deep','What matters most this week?']];
const newYear=()=>per('year')>iso().slice(0,4);
const hn=k=>k==='year'&&newYear()?'In '+per('year'):H.find(h=>h[0]===k)?.[1]||'';
const per=(k,s=iso())=>k==='week'?monday(s):k==='month'?s.slice(0,7):k==='year'?String(+s.slice(0,4)+(s.slice(5)>='12-15'?1:0)):String(+s.slice(0,4)+(k==='2y'?2:5));
/* a goal may carry its own date (due); it then sits on the nearest ridge and moves closer as time passes */
const ridge=d=>{const n=Math.round((un(d)-un(today()))/864e5);return d<=plus(monday(),6)?'week':n<=31||d.slice(0,7)===iso().slice(0,7)?'month':n<=365||d.slice(0,4)===per('year')?'year':n<=1278?'2y':'5y'};
const eff=g=>{if(!g.due)return g;const h=ridge(g.due);return{...g,h,per:per(h)}};
const dueDay=d=>{const n=Math.round((un(d)-un(today()))/864e5);return n>=-1&&n<7?(n===-1?'yesterday':dayName(d)):fmt(d,{day:'numeric',month:'short',...(d.slice(0,4)===iso().slice(0,4)?{}:{year:'numeric'})})};
const okDate=d=>/^2\d{3}-\d\d-\d\d$/.test(d);
const stale=g=>g.due?g.due<today():g.per<(g.h==='2y'||g.h==='5y'||g.h==='year'?iso().slice(0,4):per(g.h));
const COL=['r5','r2','ry','rm','rw','acc'], INKCOL={r5:'#a8452f',r2:'#8f4a48',ry:'#6d5162',rm:'#3d4c60',rw:'#1f4a56',acc:'#c8371b'};

/* ---------- storage: one document per item, private to the person signed in ---------- */
const D={goals:new Map,tasks:new Map,notes:new Map,vision:new Map};
const Q={}, busy=new Set; let refs=null, local=false, loaded=false, uid=null, assets=null, dl=null;
let out={};
const ls={get(k){try{return JSON.parse(localStorage.getItem(k))}catch{return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}}};
const phone=!!window.native&&native.platform!=='web';
const saveOut=()=>{if(uid)ls.set('gh.out',{uid,ops:out})};
function put(c,o){o={...o,u:Date.now()};D[c].set(o.id,o);queue(c,o.id,o);render();return o}
function patch(c,id,p){const o=D[c].get(id);if(!o)return;const n={...o,...p};if('t'in p&&p.t!==o.t)delete n.ex;return put(c,n)}
function del(c,id){const o=D[c].get(id);D[c].delete(id);queue(c,id,null);render();return o}
function queue(c,id,o){
  if(local){if(!ls.set('gh.local',Object.fromEntries(Object.entries(D).map(([k,m])=>[k,[...m.values()]]))))say('Storage is full, so new things are not being saved. Delete some old notes or photos.');return}
  out[c+'/'+id]=o&&JSON.parse(JSON.stringify(o));saveOut();pump(c+'/'+id);
}
async function pump(key){
  if(!refs||busy.has(key)||!(key in out))return;
  busy.add(key);const v=out[key],[c,id]=key.split('/');let wait=0;
  try{v?await refs[c].doc(id).set(v):await refs[c].doc(id).delete();if(out[key]===v)delete out[key];saveOut();if(!Object.keys(out).length)say('')}
  catch(e){
    if(e?.code==='quota_exceeded'){say('Storage is full, so new things are not being saved. Delete some old notes or photos.');wait=30000}
    else if(e?.code==='invalid_argument'){say(window.cloud?'One change could not be saved.':'This could not be saved. You may only have view access to this app.');wait=60000}
    else{say(window.cloud?'You are offline. Changes are kept on this phone and will sync later.':'Not saved yet. Keep this open and it will try again.');wait=5000}
  }
  busy.delete(key);
  if(key in out)setTimeout(()=>pump(key),wait);
}
function merge(c){
  const m=new Map;
  for(const k in Q)if(k.split(':')[0]===c)for(const o of Q[k])if(!m.has(o.id)||m.get(o.id).u<o.u)m.set(o.id,o);
  for(const k in out){const[cc,id]=k.split('/');if(cc===c)out[k]?m.set(id,out[k]):m.delete(id)}
  D[c]=m;
}
function say(t){$('note').textContent=t;$('note').hidden=!t}
async function boot(){
  const use=n=>window.claude?.use?window.claude.use(n).catch(()=>null):Promise.resolve(null);
  use('assets').then(a=>assets=a);use('downloads').then(a=>dl=a);
  if(window.cloud)return bootCloud();
  const slow=setTimeout(()=>{if(!loaded)say('Still opening your goals. Check your connection.')},10000);
  const[db,user]=await Promise.all([use('db'),use('user')]);
  uid=db&&user?await user.id().catch(()=>null):null;
  if(!uid){
    clearTimeout(slow);local=true;loaded=true;
    const s=ls.get('gh.local');if(s)for(const c in D)for(const o of s[c]||[])if(!D[c].has(o.id))D[c].set(o.id,o);
    if(!phone)say('Not signed in, so this is saved only in this browser.');else if(!s)starter();return render();
  }
  const base='data/users/'+uid+'/lists/';refs=Object.fromEntries(Object.keys(D).map(c=>[c,db.collection(base+c)]));
  const old=ls.get('gh.out');if(old?.uid===uid)out={...old.ops,...out};saveOut();
  const qs={goals:refs.goals,'tasks:open':refs.tasks.where('open','==',true),'tasks:recent':refs.tasks.where('date','>=',plus(today(),-40)),notes:refs.notes,vision:refs.vision};
  const wait=new Set(Object.keys(qs));
  for(const k in qs)qs[k].onSnapshot(s=>{
    Q[k]=s.docs.map(d=>({...d.data(),id:d.id}));merge(k.split(':')[0]);
    if(s.docs.length||!s.metadata.fromCache)wait.delete(k);
    if(!wait.size&&!loaded){loaded=true;clearTimeout(slow);if(!Object.keys(out).length)say('')}
    render();
  },e=>{clearTimeout(slow);loaded=true;say('Lost the connection to your saved goals. Close the app and open it again.');render()});
  Object.keys(out).forEach(pump);
}

/* with an account: cloud.js keeps the four lists in step with the server */
async function bootCloud(){
  const me=await cloud.ready;uid=me.id;refs=cloud.lists;assets=cloud.photos;
  const old=ls.get('gh.out');if(old?.uid===uid)out={...old.ops,...out};saveOut();
  const wait=new Set(Object.keys(D)),slow=setTimeout(()=>{if(!loaded)say('Still opening your goals. The server may be waking up.')},8000);
  for(const c in D)refs[c].onSnapshot(s=>{
    Q[c]=s.docs.map(d=>({...d.data(),id:d.id}));merge(c);
    if(s.docs.length||!s.metadata.fromCache)wait.delete(c);
    if(!wait.size&&!loaded){loaded=true;clearTimeout(slow);if(!Object.keys(out).length)say('');if(cloud.isNew){cloud.isNew=false;moveIn()||starter()}}
    render();
  });
  Object.keys(out).forEach(pump);
  if(window.native?.platform==='web'&&'serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
}
/* goals kept on this phone before there was an account move into the new account; the phone copy goes once they are queued */
function moveIn(){
  const s=ls.get('gh.local');let n=0;if(!s)return 0;
  for(const c in D)for(const o of s[c]||[])if(!D[c].has(o.id)){const pic=/^data:image/.test(o.img||'')&&o.img;put(c,pic?{...o,img:''}:o);n++;if(pic)movePic(o.id,pic)}
  try{if(n)localStorage.removeItem('gh.local')}catch{}
  return n;
}
async function movePic(id,data){
  try{const[h,b]=data.split(','),type=h.slice(5).split(';')[0];const r=await assets.upload(new Blob([Uint8Array.from(atob(b),x=>x.charCodeAt(0))],{type}),{type});patch('vision',id,{img:r.id})}
  catch{toast('A photo could not be moved. Add it to its card again.')}
}
/* a few general examples so a new person can see how it works; `ex` marks them until their words are changed */
function starter(){
  let n=0;const c0=Date.now()-1e5,add=(c,o)=>put(c,{id:'ex-'+(++n),c:c0+n,ex:true,...o}),
    goal=(t,h,x={})=>add('goals',{t,h,per:per(h),st:'open',steps:[],...x}).id,
    task=(t,date,x={})=>add('tasks',{t,date,done:false,open:true,main:false,...x}),
    st=(...a)=>a.map((t,i)=>({id:'s'+i,t:t.replace('*',''),done:t[0]==='*'})),
    first=(()=>{const[y,m]=today().split('-').map(Number);return iso(new Date(y,m,1))})();
  goal('Set up my goal app','week',{st:'done',at:Date.now()});
  goal('Do work I am proud of','5y',{why:'Write the reason here. It helps on slow days.',steps:st('Name the kind of work I want','Talk to one person who does it')});
  const save=goal('Save six months of expenses','2y',{num:{n:1,of:6,unit:'months',by:1}});
  const read=goal('Read 12 books','year',{num:{n:5,of:12,unit:'books',by:1},why:'Swap these examples for your own goals.'});
  goal('Walk 60 km','month',{num:{n:21,of:60,unit:'km',by:3},blocks:[{id:'b1',o:'It rains',p:['Walk indoors for 20 minutes']}]});
  const wk=goal('Read 3 chapters','week',{num:{n:1,of:3,unit:'chapters',by:1},up:read,steps:st('*Choose the book','Put it next to the bed')});
  task('Tap the circle to finish this one',today(),{main:true});
  task('Read for 20 minutes',today(),{when:'After dinner',goal:wk});
  task('Choose three things for tomorrow',today(),{rep:'day',ra:today(),ser:'ex-9'});
  task('Call someone I miss',tmrw());
  task('Move money to savings',first,{rep:'month',ra:first,ser:'ex-11',goal:save});
  add('notes',{t:'Welcome\nWrite any idea here, at any time. Later you can turn it into a goal, do it tomorrow, or keep it as just a thought.',e:Date.now(),pin:true});
  add('notes',{t:'Learn to cook one new dish a month',e:Date.now()-1e3,idea:true});
  add('vision',{t:'I have time for the people I love',img:'',goal:'',col:'r2'});
  add('vision',{t:'I finish what I start',img:'',goal:read,col:'rw'});
}
const examples=()=>Object.keys(D).flatMap(c=>[...D[c].values()].filter(o=>o.ex).map(o=>[c,o]));
function clearEx(){const L=examples();if(sheet)close();L.forEach(([c,o])=>del(c,o.id));toast('Examples cleared','Undo',()=>L.forEach(([c,o])=>put(c,o)))}

/* ---------- views ---------- */
let allUp=false,tab='today',day=0,sheet=null,shown='';
const goals=()=>[...D.goals.values()].filter(g=>g.st==='open').map(eff).sort((a,b)=>a.c-b.c);
/* ---------- repeating tasks: `rep` is how often, `ra` the first date it counts from, `ser` ties the series together.
   Only one open task exists per series; finishing or skipping it adds the next one. ---------- */
const REP={day:'Every day',week:'Every week',month:'Every month',year:'Every year'};
const occ=(t,k)=>{const a=t.ra||t.date;if(t.rep==='day')return plus(a,k);if(t.rep==='week')return plus(a,7*k);
  const[y,m,d]=a.split('-').map(Number),x=new Date(y,m-1+k*(t.rep==='year'?12:1),1);x.setDate(Math.min(d,new Date(x.getFullYear(),x.getMonth()+1,0).getDate()));return iso(x)};
const occK=(t,d)=>{const n=(un(d)-un(t.ra||t.date))/864e5;let k=Math.floor(n/{day:1,week:7,month:30.44,year:365.25}[t.rep]);while(occ(t,k)>d)k--;while(occ(t,k+1)<=d)k++;return k};
/* a missed one moves up to its latest date, so a daily task is always today's */
const due=t=>{if(!REP[t.rep]||t.done||t.date>=today())return t.date;const l=occ(t,occK(t,today()));return l>t.date?l:t.date};
const nextOn=t=>{const d=due(t),b=d>today()?d:today();return occ(t,occK(t,b)+1)};
function addNext(t){const date=nextOn(t),ser=t.ser||t.id,id=ser+'-'+date;
  if(!D.tasks.has(id))put('tasks',{id,t:t.t,date,done:false,open:true,main:false,when:t.when||'',goal:t.goal||'',rep:t.rep,ra:t.ra||t.date,ser,c:Date.now()});return id}
const dropNext=id=>{const n=D.tasks.get(id);if(n&&!n.done)del('tasks',id)};
function skip(id){const t=D.tasks.get(id),nx=addNext(t),n=D.tasks.get(nx);del('tasks',id);toast('Skipped. Next one: '+dueDay(n.date),'Undo',()=>{dropNext(nx);put('tasks',t)})}
const ticked=id=>{const t=D.tasks.get(id),n=t.done&&D.tasks.get(t.nx);return t.done?n?'Done. Next one: '+dueDay(n.date):'Done. Nice work.':'Back on your list'};
const ahead=()=>[...D.tasks.values()].filter(t=>!t.done&&t.date>tmrw()).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.c-b.c);
const inDay=d=>[...D.tasks.values()].filter(t=>due(t)===d).sort((a,b)=>(b.main?1:0)-(a.main?1:0)||a.done-b.done||a.c-b.c);
const carried=()=>[...D.tasks.values()].filter(t=>!t.done&&due(t)<today()).sort((a,b)=>a.date<b.date?-1:1);
const next=g=>(g.steps||[]).find(s=>!s.done&&s.t);
/* obstacles: a list of {id,o,p:[plans]}; older goals hold one plan as text, or one pair in obs and plan */
const blk=g=>(g.blocks||(g.obs||g.plan?[{id:'b0',o:g.obs,p:g.plan}]:[])).map(b=>({id:b.id,o:b.o||'',p:Array.isArray(b.p)?b.p:b.p?[b.p]:[]}));
const setBlk=(id,b)=>patch('goals',id,{blocks:b,obs:'',plan:''});
/* a goal can count something: num is {n: now, of: target, unit, by: added per tap} */
const nf=n=>(+n||0).toLocaleString(undefined,{maximumFractionDigits:2});
const hasNum=g=>!!g.num&&g.num.of>0;
const numText=g=>nf(g.num.n)+' of '+nf(g.num.of)+(g.num.unit?' '+g.num.unit:'');
const pct=g=>{if(hasNum(g))return Math.max(0,Math.min(100,g.num.n/g.num.of*100));const s=(g.steps||[]).filter(x=>x.t);return s.length?s.filter(x=>x.done).length/s.length*100:0};
const incBtn=g=>`<button class="inc" data-a="inc" data-id="${esc(g.id)}" aria-label="Add ${esc(nf(g.num.by||1)+' to '+g.t)}">+${esc(nf(g.num.by||1))}</button>`;
/* "Apply to 25 good jobs" already says what to count */
const guess=t=>{const m=/(\d[\d,]*(?:\.\d+)?)\s*([^\d.,;]*)/.exec(t||'');if(!m)return{of:0,unit:''};const w=m[2].trim().split(/\s+/).slice(0,3),u=w.find(x=>/^(km|kg|l|h|hrs?)$|[^s]s$/i.test(x))||'';return{of:+m[1].replace(/,/g,''),unit:u}};
function inc(id,by){
  const g=D.goals.get(id);if(!g||!hasNum(g))return;const was=g.num.n,n=Math.max(0,Math.round((was+by)*100)/100);
  patch('goals',id,{num:{...g.num,n}});const now=D.goals.get(id);if(cur===id&&sheet==='goal')numbers();
  if(was<g.num.of&&n>=g.num.of&&g.st==='open')toast('That is all '+nf(g.num.of)+(g.num.unit?' '+g.num.unit:'')+'.','I reached it',()=>{if(cur===id)close();reached(id)});
  else toast(numText(now),'Undo',()=>{patch('goals',id,{num:{...D.goals.get(id).num,n:was}});if(cur===id&&sheet==='goal')numbers()});
}
function numbers(){
  const g=D.goals.get(cur),e=$('gn');if(!g||!e)return;
  if(!g.num){const q=guess(g.t);e.innerHTML=`<button class="more" data-a="numon">${ic('plus')}${q.of?'Count to '+esc(nf(q.of)+(q.unit?' '+q.unit:'')):'Count this goal with a number'}</button>`;return}
  const by=g.num.by||1;
  e.innerHTML=`<div class="num"><div class="row"><button class="nb" data-a="dec" aria-label="Take away ${esc(nf(by))}">−</button><p><b>${esc(nf(g.num.n))}</b><span>of ${esc(nf(g.num.of)+(g.num.unit?' '+g.num.unit:''))}</span></p><button class="nb go" data-a="inc" data-id="${esc(g.id)}" aria-label="Add ${esc(nf(by))}">+${esc(nf(by))}</button></div><i class="bar"><i style="width:${pct(g)}%"></i></i>
  <details ${g.num.of?'':'open'}><summary>Change the numbers</summary><div class="ng">${[['n','So far','0'],['of','Target','25'],['unit','What are you counting?','jobs'],['by','Add each time','1']].map(([k,l,h])=>`<label>${l}<input data-num="${k}" value="${esc(k==='n'||g.num[k]?g.num[k]:'')}" placeholder="${h}" ${k==='unit'?'maxlength="20" autocapitalize="off"':'inputmode="decimal"'} autocomplete="off"></label>`).join('')}</div><button class="quiet" data-a="numoff">Stop counting this goal</button></details></div>`;
}
/* refreshes the figures without touching the boxes being typed in */
function numHead(){const g=D.goals.get(cur),e=$('gn');if(!g?.num||!e?.querySelector('.num'))return;const by=nf(g.num.by||1);
  e.querySelector('p b').textContent=nf(g.num.n);e.querySelector('p span').textContent='of '+nf(g.num.of)+(g.num.unit?' '+g.num.unit:'');e.querySelector('.go').textContent='+'+by;e.querySelector('.bar i').style.width=pct(g)+'%'}
const num=v=>{const n=parseFloat(String(v).replace(/[^\d.]/g,''));return Number.isFinite(n)?Math.min(n,1e12):0};
const prog=g=>{if(hasNum(g))return nf(g.num.n)+' of '+nf(g.num.of);const s=(g.steps||[]).filter(s=>s.t);return s.length?s.filter(x=>x.done).length+' of '+s.length:''};

const taskRow=(t,old)=>`<li class="task ${t.done?'on':''} ${t.main&&!old?'first':''}"><button class="tick" data-a="tick" data-id="${esc(t.id)}" aria-label="${t.done?'Mark as not done':'Mark as done'}" aria-pressed="${!!t.done}"><i>${ic('check')}</i></button>
<button class="txt" data-a="task" data-id="${esc(t.id)}"><b>${esc(t.t)}</b>${sub(t,old)}</button>
${old?`<button class="pill" style="align-self:center" data-a="letgo" data-id="${esc(t.id)}">${t.rep?'Skip':'Let go'}</button>`:`<button class="star" data-a="star" data-id="${esc(t.id)}" aria-pressed="${!!t.main}" aria-label="Most important">${ic('star')}</button>`}</li>`;
const sub=(t,old)=>{const g=D.goals.get(t.goal),a=[],d=due(t);if(old)a.push('From '+dayName(d)+(!t.rep&&d<=plus(today(),-3)?'. Still want this?':''));if(t.when)a.push(t.when);if(g)a.push('For: '+g.t);return a.map(x=>`<small>${esc(x)}</small>`).join('')+(REP[t.rep]?`<small class="rep">${ic('rep')}${REP[t.rep]}</small>`:'')};

function vToday(){
  const d=day?tmrw():today(),L=inDay(d),done=L.filter(t=>t.done).length,old=day?[]:carried();
  $('date').textContent=fmt(d,{weekday:'long'});$('dm').textContent=fmt(d,{day:'numeric',month:'long'});
  $('count').textContent=!loaded?'Opening your goals…':!L.length?(day?'Nothing planned yet':'A clear day so far'):day?L.length+(L.length>1?' things planned':' thing planned'):done===L.length?'All done. The rest of the day is yours.':done+' of '+L.length+' done';
  $('sun').style.transform=`translateY(${day?58:58-96*(L.length?done/L.length:0)}px)`;
  document.querySelectorAll('.seg button').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.v===day));
  $('tasks').innerHTML=L.map(t=>taskRow(t)).join('');
  $('hint').textContent=!loaded?'':!L.length?(day?'Pick one to three things for tomorrow, so you wake up knowing where to start.':'What are the one to three things that matter today?'):
    L.length>5&&!done?'That is a full day. Three good ones beat seven half-done.':L.length>1&&!L.some(t=>t.main)&&!done?'Tap the star on the one that matters most.':'';
  $('hint').hidden=!$('hint').textContent;
  $('addi').placeholder=day?'Add something for tomorrow':'Add something for today';$('addi').setAttribute('aria-label',$('addi').placeholder);
  const wk=goals().filter(g=>g.h==='week'),hr=new Date().getHours(),dow=new Date().getDay();
  const up=ahead(),nUp=allUp?up.length:4;
  const exs=!day&&examples().length;
  $('more').innerHTML=
    (exs?`<div class="exb"><p>These are examples, so you can look around. Edit them or start clean.</p><button class="pill" data-a="clearex">Clear examples</button></div>`:'')+
    (!day&&loaded&&phone&&!ls.get('gh.remask')?`<div class="exb"><p><b>Shall I remind you at 9 pm?</b> One quiet nudge each evening to plan tomorrow.</p><div class="row"><button class="pill" data-a="remyes">Yes, remind me</button><button class="quiet" data-a="remno">Not now</button></div></div>`:'')+
    (old.length?`<section class="blk"><h2>Carried over</h2><ul>${old.map(t=>taskRow(t,1)).join('')}</ul></section>`:'')+
    (!day&&hr>=17?`<p style="margin-top:22px"><button class="main" data-a="day" data-v="1" style="width:100%">Plan tomorrow</button></p>`:'')+
    (!day&&(dow===0||dow===1)&&loaded&&goals().length&&!reviewed()?`<p style="margin-top:12px"><button class="pill" data-a="review" style="width:100%;text-align:center">Look back at your week</button></p>`:'')+
    (up.length?`<section class="blk"><h2>Coming up</h2><ul>${up.slice(0,nUp).map(t=>`<li class="task"><span class="when"><b>${+t.date.slice(8)}</b>${fmt(t.date,{month:'short'})}</span><button class="txt" data-a="task" data-id="${esc(t.id)}"><b style="font-weight:600">${esc(t.t)}</b>${sub(t)}</button></li>`).join('')}</ul>${up.length>4?`<button class="quiet" data-a="allup">${allUp?'Show fewer':'Show all '+up.length}</button>`:''}</section>`:'')+
    `<section class="blk"><h2>This week’s goals</h2>${wk.length?'<ul>'+wk.map(g=>{const n=next(g);return`<li class="task"><button class="txt" style="padding-left:0" data-a="goal" data-id="${esc(g.id)}"><b style="font-weight:600">${esc(g.t)}</b>${hasNum(g)?`<small><b>${esc(numText(g))}</b></small><i class="bar"><i style="width:${pct(g)}%"></i></i>`:''}${n||!hasNum(g)?`<small>${esc(n?'Next: '+n.t:'No next step yet')}</small>`:''}</button>${hasNum(g)?incBtn(g):n&&!planned(n.id,g.id)?`<button class="pill" style="align-self:center" data-a="plan" data-id="${esc(g.id)}" data-s="${esc(n.id)}" data-v="${day}">Add</button>`:''}</li>`}).join('')+'</ul>':`<p class="soft">Nothing set for this week.</p><button class="quiet" data-a="capture" data-v="goal" data-h="week">Set a goal for this week</button>`}</section>`;
}
const planned=(s,g)=>[...D.tasks.values()].find(t=>t.step===s&&t.goal===g&&!t.done);
const reviewed=()=>[...D.notes.values()].some(n=>n.rev&&n.rev>=plus(today(),-3));

const edge=['M0 46V26Q60 2 130 20T270 14T400 24V46z','M0 46V14Q80 34 160 18T300 24Q360 8 400 14V46z','M0 46V30Q70 30 130 10Q152 2 176 16T290 26T400 12V46z','M0 46V10Q60 26 140 24T280 8Q340 4 400 26V46z','M0 46V24Q90 4 190 18T400 10V46z','M0 46V12Q100 32 210 22T400 28V46z'];
function vGoals(){
  const map=gmode==='map';$('map').hidden=!map;$('glist').hidden=map;$('locate').hidden=!map;
  document.querySelectorAll('#gbar .seg button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===gmode));
  if(map)return vMap();
  const G=goals();
  const band=(i,c,t,title,add,body)=>`<section class="ridge" style="--c:var(--${c});--t:var(--${t})"><svg viewBox="0 0 400 46" preserveAspectRatio="none" aria-hidden="true"><path fill="currentColor" d="${edge[i]}"/></svg><div class="wrap"><div class="row sp"><h2>${title}</h2><button class="plus" ${add} aria-label="Add to ${title}">${ic('plus')}</button></div>${body}</div></section>`;
  $('ridges').innerHTML=H.map(([k,,c,t,ask],i)=>{
    const n=hn(k);if(k==='year'&&newYear())ask='What would make '+per('year')+' a good year?';
    const L=G.filter(g=>g.h===k);
    return band(i,c,t,n,`data-a="capture" data-v="goal" data-h="${k}"`,L.length?L.map(g=>{const p=D.goals.get(g.up),s=[];if(g.due)s.push(stale(g)?'Was due '+dueDay(g.due)+'. Still going?':'Due '+dueDay(g.due));else if(k==='year'&&newYear()&&g.per<per(k))s.push('For '+g.per);else if(stale(g))s.push('From before. Still going?');else if(k==='2y'||k==='5y')s.push('By '+g.per);else if(g.per>per(k))s.push('Starts next '+k);if(p)s.push('Towards: '+p.t);
      return`<button class="g" data-a="goal" data-id="${esc(g.id)}"><span>${esc(g.t)}${s.map(x=>`<small>${esc(x)}</small>`).join('')}</span><em>${prog(g)}</em></button>`}).join(''):`<p class="none">${loaded?ask:'Opening…'}</p>`)}).join('')+
  band(5,'rt','deep','Tomorrow',`data-a="capture" data-v="tomorrow"`,inDay(tmrw()).map(t=>`<button class="g" data-a="task" data-id="${esc(t.id)}"><span>${esc(t.t)}</span></button>`).join('')||'<p class="none">What is the first step you can take tomorrow?</p>');
  const R=[...D.goals.values()].filter(g=>g.st==='done').sort((a,b)=>b.at-a.at);
  $('under').innerHTML=`<p style="margin-top:22px"><button class="main" data-a="review" style="width:100%">Look back at your week</button></p>`+(R.length?`<section class="blk"><h2>Reached</h2>${R.map(g=>`<button class="n" data-a="goal" data-id="${esc(g.id)}"><b>${esc(g.t)}</b><small>${esc(fmt(iso(new Date(g.at)),{day:'numeric',month:'long',year:'numeric'}))}</small></button>`).join('')}</section>`:'');
}

/* ---------- journey map: every goal is a level on one road, nearest at the bottom ---------- */
let gmode=ls.get('gh.gmode')||'map',seek=true,mapHtml='',hereY=0;
const endOf=g=>g.due||(g.h==='week'?plus(g.per,6):g.h==='month'?g.per+'-31':g.per+'-12-31');
const XS=[.24,.4,.76,.6];
/* scenery, drawn around 0,0 at its foot; light comes from the upper right */
const pine=(x,y,k,a='#2f8068',b='#1d5a4d')=>`<g transform="translate(${x} ${y}) scale(${k})"><ellipse cx="-4" cy="1" rx="17" ry="4" fill="#041418" opacity=".25"/><path d="M-3 0V-12H3V0z" fill="#6b4434"/><path d="M0-62L15-36H8L20-10H-20L-8-36H-15z" fill="${a}"/><path d="M0-62L-15-36H-8L-20-10H0z" fill="${b}"/></g>`;
const tree=(x,y,k)=>`<g transform="translate(${x} ${y}) scale(${k})"><ellipse cx="-4" cy="1" rx="17" ry="4" fill="#041418" opacity=".25"/><path d="M-3 0V-22H3V0z" fill="#5a3a34"/><circle cy="-36" r="20" fill="#e98a6d"/><path d="M4-56A20 20 0 10 4-16 26 26 0 01 4-56z" fill="#b95f56"/></g>`;
const tent=(x,y,k)=>`<g transform="translate(${x} ${y}) scale(${k})"><ellipse cy="1" rx="36" ry="5" fill="#041418" opacity=".25"/><path d="M0-44L34 0H-34z" fill="#ffb347"/><path d="M0-44L-34 0H-6z" fill="#e0862c"/><path d="M0-30L12 0H-8z" fill="#4a2620"/></g>`;
const rock=(x,y,k)=>`<g transform="translate(${x} ${y}) scale(${k})"><path d="M-28 0L-20-18-4-28 14-20 26 0z" fill="#fff" opacity=".3"/><path d="M-28 0L-20-18-4-28-8 0z" fill="#041418" opacity=".16"/></g>`;
const puff=(x,y,k)=>`<g transform="translate(${x} ${y}) scale(${k})" fill="#fff"><path d="M-40 0a13 13 0 012-26 21 21 0 0139-8 17 17 0 0129 10A12 12 0 0136 0z" opacity=".78"/></g>`;
const lake=(x,y,k)=>`<g transform="translate(${x} ${y}) scale(${k})"><ellipse rx="46" ry="13" fill="#7fd0d8"/><path d="M-26-3H4M-4 5H28" stroke="#fff" stroke-width="2.500" stroke-linecap="round" opacity=".8"/></g>`;
const SCENE={done:[pine,pine,tree],week:[pine,lake,pine],month:[tent,pine,rock],year:[tree,rock,tree],'2y':[tree,puff,rock],'5y':[puff,puff,puff]};
function vMap(){
  const W=$('map').clientWidth||innerWidth,C=Math.min(W,560),ox=(W-C)/2;
  const open=goals(),R=[...D.goals.values()].filter(g=>g.st==='done').sort((a,b)=>a.at-b.at),gone=Math.max(0,R.length-8);
  const Z=[['done','Reached','rt','deep',R.slice(gone)],...[...H].reverse().map(([k,,c,t])=>[k,hn(k),c,t,open.filter(g=>g.h===k).sort((a,b)=>endOf(a)<endOf(b)?-1:endOf(a)>endOf(b)?1:a.c-b.c)])].filter(z=>z[0]!=='done'||z[4].length);
  /* walk up from the bottom; y counts upwards first, then is flipped */
  let y=170,i=0,no=gone,here=null;const pts=[{x:.5,y:60}],zs=[];
  for(const[k,n,c,t,L]of Z){
    const bottom=zs.length?y-46:0;const z={k,n,c,t,bottom,sign:y-2};zs.push(z);y+=82;
    for(const g of L.length?L:[null]){const st=!g?'none':k==='done'?'done':here?'next':'here',q={x:XS[i++%4],y,g,st,k,no:g?++no:0};if(st==='here'){here=q;y+=34}pts.push(q);y+=128}
    z.top=y-46;
  }
  const last=pts.at(-1),T=last.y+440,fy=v=>T-v,X=v=>Math.round(ox+v*C);
  pts.push({x:.5,y:last.y+122,end:1});
  const P=pts.map(q=>({...q,px:X(q.x),py:fy(q.y)}));
  const seg=(a,b)=>`C${a.px} ${(a.py*.45+b.py*.55).toFixed()} ${b.px} ${(a.py*.55+b.py*.45).toFixed()} ${b.px} ${b.py}`;
  const at=(a,b,t)=>{const u=1-t,c1=a.py*.45+b.py*.55,c2=a.py*.55+b.py*.45,f=(p,q,r,s)=>u*u*u*p+3*u*u*t*q+3*u*t*t*r+t*t*t*s;return[f(a.px,a.px,b.px,b.px),f(a.py,c1,c2,b.py)]};
  const road=n=>`M${P[0].px} ${fy(-20)}L${P[0].px} ${P[0].py}`+P.slice(1,n+1).map((q,j)=>seg(P[j],q)).join('');
  const hi=P.findIndex(q=>q.st==='here'),walked=hi>0?hi:P.filter(q=>q.st==='done').length;
  /* ground: far zones first, so near ones overlap them */
  const wave=(t,o)=>o?`M0 ${t+16}C${W*.2} ${t-26} ${W*.38} ${t+36} ${W*.62} ${t+4}S${W*.86} ${t-14} ${W} ${t+14}`:`M0 ${t-4}C${W*.18} ${t+30} ${W*.4} ${t-30} ${W*.6} ${t+2}S${W*.84} ${t+30} ${W} ${t-8}`;
  let bg='',deco='';
  const pk=fy(last.y+150),cx=P.at(-1).px;
  [...zs].reverse().forEach((z,j)=>{const t=fy(z.top),b=fy(z.bottom)+50,m=(t+b)/2;
    bg+=`<path d="${wave(t,j%2)}V${b}H0z" fill="var(--${z.c})"/><path d="M${j%2?0:W} ${m-30}Q${W*.5} ${m-54} ${j%2?W*.86:W*.14} ${b-40}V${b}H${j%2?0:W}z" fill="#fff" opacity=".055"/>`});
  P.forEach((q,j)=>{if(!q.k)return;const S=SCENE[q.k],a=P[j-1],m=at(a,q,.5);
    [[ox+30,0],[ox+C-30,1]].forEach(([dx,e])=>{if(Math.abs(dx-m[0])<74)return;deco+=S[(j+e)%3](dx+(j*13%17)-8,m[1]+12+(j*29%19),.78+(j*7+e*5)%5*.07)});
    if(ox>90)for(const dx of[ox*.3,ox*.75,W-ox*.65,W-ox*.2])deco+=S[(j+Math.round(dx))%3](dx,m[1]+((j*37+dx)%50),1)});
  const stones=P.slice(1).map((q,j)=>{const g=q.g;if(!g)return'';const s=(g.steps||[]).filter(x=>x.t).slice(0,7);return s.map((x,n)=>{const[a,b]=at(P[j],q,.24+(n+.5)/s.length*.5);return`<circle cx="${a.toFixed(1)}" cy="${(b+2).toFixed(1)}" r="6.500" fill="#5b3a2a" opacity=".35"/><circle cx="${a.toFixed(1)}" cy="${b.toFixed(1)}" r="6.500" fill="${x.done||g.st==='done'?'#e2452a':'#fff'}" stroke="${x.done||g.st==='done'?'#fff':'#b98d5a'}" stroke-width="2"/>`}).join('')}).join('');
  const signs=zs.map(z=>{const y=fy(z.sign),i=P.findIndex(q=>q.k===z.k),m=at(P[i-1],P[i],Math.max(.15,Math.min(.85,(P[i-1].py-y)/(P[i-1].py-P[i].py))))[0]<ox+C/2;return`<h2 class="sign" style="top:${y}px;${m?'right':'left'}:${ox+12}px;--c:var(--${z.c});--t:var(--${z.t})">${esc(z.n)}</h2>`}).join('');
  const lv=P.map(q=>{if(!q.k)return'';const right=q.x<.5,pos=right?`left:${q.px-32}px;width:${ox+C-q.px+24}px`:`right:${W-q.px-32}px;width:${q.px-ox+24}px`;
    if(!q.g)return`<button class="lv none ${right?'':'l'}" style="top:${q.py}px;${pos}" data-a="capture" data-v="goal" data-h="${q.k}"><i>${ic('plus')}</i><span><b>Add a goal</b></span></button>`;
    const s=(q.g.steps||[]).filter(x=>x.t),d=s.filter(x=>x.done).length,sub=[];
    if(q.st==='done')sub.push('Reached '+dueDay(iso(new Date(q.g.at))));else{if(stale(q.g))sub.push('From before. Still going?');else if(q.g.due)sub.push('Due '+dueDay(q.g.due));if(hasNum(q.g))sub.push(numText(q.g));else if(s.length)sub.push(d+' of '+s.length+' steps')}
    return`<div class="lv ${q.st} ${right?'':'l'}" style="top:${q.py}px;${pos};--p:${pct(q.g)}%"><button data-a="goal" data-id="${esc(q.g.id)}" tabindex="-1" aria-hidden="true"><i>${q.st==='done'?ic('check'):q.no}</i></button><span><button data-a="goal" data-id="${esc(q.g.id)}" ${q.st==='here'?'aria-current="step"':''}><b>${esc(q.g.t)}</b>${sub.map(x=>`<small>${esc(x)}</small>`).join('')}</button>${hasNum(q.g)&&q.st!=='done'?incBtn(q.g):''}</span></div>`+(q.st==='here'?`<div class="you" style="left:${q.px}px;top:${q.py-46}px">You are here</div>`:'')}).join('');
  hereY=(P[hi>0?hi:1]||P[0]).py;
  const html=`<svg width="${W}" height="${T}" viewBox="0 0 ${W} ${T}" aria-hidden="true"><defs><linearGradient id="msky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--sky1)"/><stop offset="1" stop-color="var(--sky2)"/></linearGradient></defs>
  <rect width="${W}" height="${fy(zs.at(-1).top)+60}" fill="url(#msky)"/><g fill="var(--sun)"><circle cx="${cx+C*.3}" cy="150" r="74" opacity=".25"/><circle cx="${cx+C*.3}" cy="150" r="46"/></g>${puff(cx-C*.32,196,.9)}${puff(cx+C*.36,250,.7)}
  <path d="M${cx-C*.62} ${pk+190}Q${cx-C*.2} ${pk+110} ${cx-26} ${pk+8}Q${cx} ${pk-14} ${cx+26} ${pk+8}Q${cx+C*.22} ${pk+120} ${cx+C*.62} ${pk+190}z" fill="var(--r2)"/><path d="M${cx-26} ${pk+8}Q${cx} ${pk-14} ${cx+26} ${pk+8}L${cx+52} ${pk+52} ${cx+22} ${pk+38} ${cx+4} ${pk+60} ${cx-18} ${pk+36} ${cx-50} ${pk+50}z" fill="#fff" opacity=".9"/>
  ${bg}${deco}
  <g fill="none" stroke-linecap="round"><path d="${road(P.length-1)}" stroke="#041418" stroke-opacity=".22" stroke-width="36" transform="translate(0 7)"/><path d="${road(P.length-1)}" stroke="#c99a63" stroke-width="35"/><path d="${road(P.length-1)}" stroke="#f3dcb4" stroke-width="27"/><path d="${road(walked)}" stroke="#e59a1c" stroke-width="35"/><path d="${road(walked)}" stroke="#ffd257" stroke-width="27"/></g>${stones}
  <path d="M${cx} ${P.at(-1).py+4}V${P.at(-1).py-78}" stroke="#4a2620" stroke-width="5" stroke-linecap="round"/><path d="M${cx+2} ${P.at(-1).py-78}Q${cx+24} ${P.at(-1).py-88} ${cx+54} ${P.at(-1).py-70}Q${cx+30} ${P.at(-1).py-58} ${cx+2} ${P.at(-1).py-46}z" fill="#e2452a"/><path d="M${cx+2} ${P.at(-1).py-62}Q${cx+28} ${P.at(-1).py-72} ${cx+54} ${P.at(-1).py-70}Q${cx+30} ${P.at(-1).py-58} ${cx+2} ${P.at(-1).py-46}z" fill="#b22f19"/></svg>
  <h1 style="left:${ox+20}px">My goals</h1>${signs}${lv}${gone?`<p class="gone" style="top:${fy(34)}px">${gone} more reached before this</p>`:''}`;
  mapPts=P;mapRoad=road;
  if(html!==mapHtml){mapHtml=html;$('map').innerHTML=html;if(fx)$('map').append(fx)}
  if(seek&&loaded){seek=false;locate()}
}
function locate(smooth){scrollTo({top:hereY-innerHeight*.56,behavior:smooth?'smooth':'auto'})}
/* ---------- reaching a goal: its level pops in gold, confetti flies and the gold road runs on to the next level ---------- */
let fx=null,fxRoad=null,fxT=0,mapPts=[],mapRoad=null,party=null;
const calm=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
function reached(id){
  if(D.goals.get(id)?.st!=='done')patch('goals',id,{st:'done',at:Date.now()});
  celebrate(id);toast('You reached it. Well done.','Undo',()=>{endFx();patch('goals',id,{st:'open'})});
}
function endFx(){clearTimeout(fxT);fx?.remove();fxRoad?.remove();fx=fxRoad=null}
function celebrate(id){
  endFx();const onMap=tab==='goals'&&gmode==='map';gmode='map';if(!onMap)go('goals',0);seek=false;vMap();
  const n=mapPts.findIndex(q=>q.g?.id===id),q=mapPts[n];if(!q)return;
  const still=calm(),wait=still?0:onMap?450:200,mk=(c,p)=>{const e=document.createElement('div');e.className=c;p.append(e);return e};
  scrollTo({top:q.py-innerHeight*.52,behavior:onMap&&!still?'smooth':'auto'});
  fx=document.createElement('div');fx.id='fx';fx.setAttribute('aria-hidden','true');fx.style.cssText=`left:${q.px}px;top:${q.py}px`;
  const tip=mk('you won',fx);tip.textContent='Level '+q.no+' reached';$('map').append(fx);
  if(!still){
    const o={delay:wait,fill:'backwards'},ball=document.querySelector(`#map .lv.done [data-id="${CSS.escape(id)}"] i`);
    ball?.animate([{transform:'scale(.3)'},{transform:'scale(1.28)',offset:.45},{transform:'scale(.94)',offset:.7},{transform:'none'}],{...o,duration:700,easing:'ease-out'});
    tip.animate([{opacity:0,scale:.6},{opacity:1,scale:1}],{...o,delay:wait+350,duration:260,easing:'ease-out'});
    for(const k of[0,160])mk('halo',fx).animate([{transform:'scale(.5)',opacity:.95},{transform:'scale(3.1)',opacity:0}],{...o,delay:wait+120+k,duration:900,easing:'ease-out'});
    const col=['#ffc93a','#e2452a','#ffffff','#7fd0d8','#ff9d80','#2f8068'];
    for(let i=0;i<34;i++){
      const a=-Math.PI/2+(i/33-.5)*Math.PI*1.5,d=80+Math.random()*95,x=Math.cos(a)*d,y=Math.sin(a)*d,e=mk('bit',fx),spin=(Math.random()-.5)*900;
      e.style.cssText=`background:${col[i%6]};width:${6+i%3*2}px;height:${i%4?11:7}px;border-radius:${i%4?2:9}px`;
      e.animate([{transform:'translate(0,0) scale(.4)',opacity:1,easing:'cubic-bezier(.1,.7,.3,1)'},{transform:`translate(${x}px,${y}px) rotate(${spin*.5}deg)`,opacity:1,offset:.42,easing:'cubic-bezier(.5,0,.9,.6)'},{transform:`translate(${x*1.2}px,${y+150+Math.random()*70}px) rotate(${spin}deg)`,opacity:0}],{duration:1500+Math.random()*700,delay:wait+100+Math.random()*90,fill:'both'});
    }
    /* the road to the next level is already gold underneath; a cream copy of that one stretch draws back to show it */
    const z=mapPts.findIndex(p=>p.st==='here'),to=z>n?z:0;
    if(to){
      const y0=mapPts[to].py,h=q.py-y0,d=mapRoad(to).slice(mapRoad(n).length),NS='http://www.w3.org/2000/svg',v=document.createElementNS(NS,'svg');
      v.setAttribute('class','seg1');v.setAttribute('width',$('map').clientWidth);v.setAttribute('height',h);v.setAttribute('viewBox',`0 ${y0} ${$('map').clientWidth} ${h}`);v.style.cssText=`left:0;top:${y0}px`;
      for(const[c,w]of[['#c99a63',35],['#f3dcb4',27]]){const p=document.createElementNS(NS,'path');p.setAttribute('d',`M${q.px} ${q.py}${d}`);p.setAttribute('fill','none');p.setAttribute('stroke',c);p.setAttribute('stroke-width',w);v.append(p)}
      document.querySelector('#map>svg').after(v);fxRoad=v;
      for(const p of v.children){const L=p.getTotalLength();p.style.strokeDasharray=`0 ${L} ${L}`;p.animate([{strokeDasharray:`0 0 ${L}`},{strokeDasharray:`0 ${L} ${L}`}],{...o,delay:wait+550,duration:900,easing:'ease-in-out'}).onfinish=()=>v.remove()}
    }
  }
  fxT=setTimeout(endFx,wait+3600);
}
let mapW=0;const mapRO=new ResizeObserver(()=>{const w=$('map').clientWidth;if(w&&w!==mapW){mapW=w;if(tab==='goals'&&gmode==='map')vMap()}});mapRO.observe($('map'));

const src=v=>window.cloud?photo(v.img):v.img?(v.img.startsWith('data:image/')?v.img:'/_blob/'+encodeURIComponent(v.img)):'';
const PH=new Map;
function photo(id){if(!id)return'';if(!PH.has(id)){PH.set(id,'');cloud.photos.url(id).then(u=>{PH.set(id,u);if(tab==='vision')render();document.querySelectorAll('img[data-p="'+id+'"]').forEach(i=>i.src=u)}).catch(()=>PH.delete(id))}return PH.get(id)||'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='}
const vis=()=>[...D.vision.values()].sort((a,b)=>b.c-a.c);
function vVision(){
  const V=vis();
  const html=V.length?`<div class="row wrapr" style="margin-top:16px"><button class="main" data-a="look" data-i="0" style="flex:1">Take a minute with it</button><button class="pill" data-a="vis" style="min-height:50px">Add a card</button></div>
  <div class="board">${V.map((v,i)=>`<button class="vis ${v.img?'':'w'}" style="--c:${INKCOL[v.col]||INKCOL.rw}" data-a="look" data-i="${i}" ${v.t?'':'aria-label="Photo"'}>${v.img?`<img src="${esc(src(v))}" data-p="${esc(v.img)}" alt="" loading="lazy">`:''}${v.t?`<b>${esc(v.t)}</b>`:''}</button>`).join('')}</div>`:
  `<div class="empty"><svg viewBox="0 0 400 210" aria-hidden="true"><rect width="400" height="210" fill="var(--sky2)"/><circle cx="286" cy="82" r="38" fill="var(--sun)"/><path fill="var(--r5)" d="M0 140Q60 96 120 120T240 104Q320 88 400 130V210H0z"/><path fill="var(--r2)" d="M0 172Q50 140 100 128Q134 92 152 78Q164 72 176 88Q210 134 262 142T400 150V210H0z"/><path fill="var(--ry)" d="M158 75Q170 110 162 128Q186 140 184 160Q240 160 262 142Q210 134 176 88Q166 74 158 75z"/><path fill="var(--rw)" d="M0 196Q100 160 210 180T400 170V211H0z"/></svg>
  <div><h2>${loaded?'See where you are going':'Opening your board…'}</h2><p>Add photos and words for the life you want: a place, a body, a job, a person you want to be. Link each one to a goal, so looking at it leads to a next step.</p><button class="main" data-a="vis">Add the first card</button></div></div>`;
  if(html!==shown){shown=html;$('vbody').innerHTML=html}
}

const split=s=>{const i=s.trim().indexOf('\n');return i<0?[s.trim(),'']:[s.trim().slice(0,i),s.trim().slice(i+1).trim()]};
const when=c=>{const d=new Date(c),s=iso(d);return s===today()?d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):dayName(s)};
function vNotes(){
  const q=$('q').value.trim().toLowerCase(),A=[...D.notes.values()],N=A.filter(n=>n.t.toLowerCase().includes(q)).sort((a,b)=>(b.pin?1:0)-(a.pin?1:0)||b.e-a.e);
  $('q').hidden=A.length<4&&!q;
  $('nlist').innerHTML=N.map(n=>{const[a,b]=split(n.t);return`<button class="n" data-a="note" data-id="${esc(n.id)}"><b>${esc(a||'Empty note')}</b>${b?`<span>${esc(b)}</span>`:''}<small>${n.idea?`<i class="tag">${ic('bulb')}Just a thought</i>`:''}${n.pin?'Pinned, ':''}${esc(when(n.e))}</small></button>`}).join('')||`<p class="soft" style="margin-top:18px">${q?'No notes match that.':loaded?'Ideas arrive at odd times. Write them here before they go, then turn the good ones into goals.':'Opening your notes…'}</p>`;
}
const V={today:vToday,goals:vGoals,vision:vVision,notes:vNotes};
function render(){V[tab]();if(loaded&&window.native){clearTimeout(wt);wt=setTimeout(()=>native.widget(widget()),400)}}
let wt;
function widget(){
  const L=inDay(today()),G=goals().map(g=>[g,endOf(g)]).sort((a,b)=>a[1]<b[1]?-1:a[1]>b[1]?1:a[0].c-b[0].c),g=G[0]?.[0],R=[...D.goals.values()].filter(x=>x.st==='done').length,s=(g?.steps||[]).filter(x=>x.t),mini=t=>({t:t.t.slice(0,80),done:!!t.done});
  return{date:today(),done:L.filter(t=>t.done).length,total:L.length,tasks:L.slice(0,6).map(mini),tomorrow:inDay(tmrw()).slice(0,6).map(mini),map:{reached:R,total:R+G.length},
    goal:g?{t:g.t.slice(0,80),n:hasNum(g)?g.num.n:s.filter(x=>x.done).length,of:hasNum(g)?g.num.of:s.length,unit:hasNum(g)?g.num.unit:s.length?'steps':'',pct:Math.round(pct(g))}:null};
}
function go(t,top=1){if(t==='tomorrow'){t='today';day=1}tab=V[t]?t:'today';for(const k in V)$('v-'+k).hidden=k!==tab;document.querySelectorAll('nav [data-a=tab]').forEach(b=>b.dataset.v===tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));if(top)scrollTo(0,0);if(tab==='goals')seek=true;if(location.hash.slice(1)!==tab)try{history.replaceState(null,'','#'+tab)}catch{}render()}

/* ---------- toast ---------- */
let tt;
function toast(t,btn='',fn){const e=$('toast');clearTimeout(tt);if(e.matches(':popover-open'))e.hidePopover();e.children[0].textContent=t;e.children[1].textContent=btn;e.children[1].onclick=()=>{e.hidePopover();fn?.()};
  const open=[$('look'),$('sheet')].find(d=>d.open);(open||document.body).append(e);e.showPopover();tt=setTimeout(()=>e.matches(':popover-open')&&e.hidePopover(),btn?6000:3000)}

/* ---------- actions on data ---------- */
const addTask=(t,date,x={})=>put('tasks',{id:nid(),t,date,done:false,open:true,main:false,c:Date.now(),...x});
const addGoal=(t,h,x={})=>put('goals',{id:nid(),t,h,per:per(h),st:'open',steps:[],c:Date.now(),...x});
function tick(id){
  const t=D.tasks.get(id);if(!t)return;const done=!t.done,d=due(t);
  const nx=done&&REP[t.rep]?addNext(t):'';if(!done&&t.nx)dropNext(t.nx);
  patch('tasks',id,{done,open:!done,at:done?Date.now():0,...(nx||t.nx?{nx}:{}),...(done?{date:d<today()?today():d}:{})});
  const g=D.goals.get(t.goal);if(g&&t.step)patch('goals',g.id,{steps:g.steps.map(s=>s.id===t.step?{...s,done}:s)});
}
function plan(gid,sid,tom){
  const g=D.goals.get(gid),s=g?.steps.find(s=>s.id===sid);if(!s)return;
  const t=addTask(s.t,tom?tmrw():today(),{goal:gid,step:sid,when:blk(g).length===1&&blk(g)[0].p.length===1?blk(g)[0].p[0]:''});
  toast('Added to '+(tom?'tomorrow':'today'),tom?'Make it today':'Undo',()=>tom?patch('tasks',t.id,{date:today()}):(del('tasks',t.id)));
}

/* ---------- sheets ---------- */
let timers={};
const later=(k,f)=>{clearTimeout(timers[k]?.t);timers[k]={f,t:setTimeout(()=>{delete timers[k];f()},450)}};
const flush=()=>{for(const k in timers){clearTimeout(timers[k].t);const f=timers[k].f;delete timers[k];f()}};
function open(kind,title,html){flush();sheet=kind;$('sh').innerHTML=`<header><h2>${title}</h2><button class="x" data-a="close" aria-label="Close">${ic('x')}</button></header>${html}`;if(!$('sheet').open)$('sheet').showModal();$('sheet').scrollTop=0}
function wrapUp(){flush();settle()}
function close(){wrapUp();$('sheet').close()}
$('sheet').addEventListener('close',()=>{wrapUp();sheet=null;const n=D.notes.get(cur);if(n&&!n.t.trim())del('notes',cur);cur=null;render();const p=party;party=null;if(p&&D.goals.get(p)?.st==='done')celebrate(p)});
let cur=null;
const chips=(name,list,v)=>`<div class="row wrapr" role="radiogroup">${list.map(([k,n])=>`<button class="pill" role="radio" aria-checked="${k===v}" data-a="chip" data-n="${name}" data-v="${k}">${n}</button>`).join('')}</div>`;
const pick=n=>document.querySelector(`#sh [data-n="${n}"][aria-checked=true]`)?.dataset.v;
const gsel=(id,v,not,none='No goal')=>`<select id="${id}"><option value="">${none}</option>${H.map(([k])=>{const n=hn(k),L=goals().filter(g=>g.h===k&&g.id!==not);return L.length?`<optgroup label="${n}">${L.map(g=>`<option value="${esc(g.id)}" ${g.id===v?'selected':''}>${esc(g.t)}</option>`).join('')}</optgroup>`:''}).join('')}</select>`;

const isTask=v=>v==='today'||v==='tomorrow'||v==='later';
function capture(dest='note',h='week',text){
  open('cap','Write it down',`<textarea id="ct" class="big" rows="4" placeholder="What is on your mind?" aria-label="Text"></textarea>
  <div class="f"><p class="l">Keep it as</p>${chips('dest',[['note','Note'],['today','Today'],['tomorrow','Tomorrow'],['later','On a date'],['goal','Goal']],dest)}${dateBox('ce','',dest==='later','task')}</div>
  <div class="f" id="cr" ${isTask(dest)?'':'hidden'}><p class="l">Repeat</p>${chips('crp',REPS,'')}</div>
  <div class="f" id="ch" ${dest==='goal'?'':'hidden'}><p class="l">For when</p>${chips('h',frames(),h)}${dateBox('cd','',h==='date')}</div>
  <button class="main" data-a="savecap" style="width:100%;margin-top:22px">Save</button>`);
  $('ct').value=text??(ls.get('gh.draft')||'');$('ct').focus();
}
function saveCap(){
  const t=$('ct').value.trim(),d=pick('dest'),h=pick('h'),dd=CAL.cd.v;if(!t)return $('ct').focus();
  if(d==='goal'&&h==='date'&&!okDate(dd)){toast('Pick a date first');return showDate('cd',true)}
  const cv=CAL.ce.v,rp=pick('crp');if(d==='later'&&!cv){toast('Pick a date first');return showDate('ce',true)}
  ls.set('gh.draft','');$('ct').value='';
  if(d==='note'){const n=put('notes',{id:nid(),t,c:Date.now(),e:Date.now()});close();toast('Saved to notes','Open',()=>noteSheet(n.id))}
  else if(d==='goal'){const g=h==='date'?addGoal(t.replace(/\s*\n\s*/g,' '),ridge(dd),{due:dd}):addGoal(t.replace(/\s*\n\s*/g,' '),h);close();toast(h==='date'?'Added, due '+dueDay(dd):'Added to '+hn(h).toLowerCase(),'Plan it',()=>goalSheet(g.id))}
  else{const date=d==='today'?today():d==='later'?cv:tmrw(),id=nid();addTask(t.replace(/\s*\n\s*/g,' '),date,{id,...(rp?{rep:rp,ra:date,ser:id}:{})});close();toast((d==='later'?'Added for '+dueDay(date):'Added to '+d)+(rp?', '+REP[rp].toLowerCase():''))}
}

function taskSheet(id){
  const t=D.tasks.get(id);if(!t)return;cur=id;
  open('task','Edit',`<textarea id="tt" class="big" rows="2" aria-label="What to do">${esc(t.t)}</textarea>
  <div class="f"><label for="tw">When and where <small>People follow through more when this is decided in advance.</small></label><input id="tw" value="${esc(t.when)}" placeholder="After lunch, at my desk"></div>
  <div class="f"><p class="l">Day</p>${dateBox('td',due(t),true,'task')}</div>
  <div class="f"><p class="l">Repeat</p>${t.done&&t.nx?'':chips('rp',REPS,t.rep||'')}<div id="rn"></div></div>
  <div class="f"><label for="tg">Moves this goal forward</label>${gsel('tg',t.goal)}</div>
  <div class="foot"><button class="main" data-a="finish">${t.done?'Mark as not done':ic('check')+'Mark as done'}</button><button class="quiet" id="skipb" data-a="skip" hidden>Skip this one</button><button class="quiet danger" data-a="deltask">Delete</button></div>
  <p class="small soft" style="margin-top:12px">Changes save as you type.</p>`);
  repNote();
}
const REPS=[['','Never'],...Object.entries(REP)];
/* says what will happen next, and matches the buttons to it */
function repNote(){
  const t=D.tasks.get(cur);if(sheet!=='task'||!t||!$('rn'))return;const n=t.done&&D.tasks.get(t.nx),on=!t.done&&!!REP[t.rep];
  $('rn').innerHTML=n?`<button class="more" data-a="opentask" data-id="${esc(n.id)}">${ic('rep')}Next one: ${esc(dueDay(n.date))}</button>`:on?`<p class="repn">${ic('rep')}<span>When you mark this done, the next one is added for <b>${esc(dueDay(nextOn(t)))}</b>.</span></p>`:'';
  $('skipb').hidden=!on;$('sh').querySelector('[data-a=deltask]').textContent=on?'Delete and stop repeating':'Delete';
}
const gTitle=g=>g.due?'Due '+esc(dueDay(g.due)):hn(g.h);
const frames=()=>[...[...H].reverse().map(x=>[x[0],hn(x[0])]),['date','Pick a date']];
/* ---------- calendar: a button that shows the date and opens a month below it ---------- */
const CAL={};
const daysTo=d=>Math.round((un(d)-un(today()))/864e5);
const away=d=>{const n=daysTo(d);return n<0?(n===-1?'Yesterday':-n+' days ago'):n===0?'Today':n===1?'Tomorrow':n<60?n+' days away':n<700?'About '+Math.round(n/30.4)+' months away':'About '+Math.round(n/365.25)+' years away'};
const addM=(ym,n)=>{const[y,m]=ym.split('-').map(Number),d=new Date(y,m-1+n,1);return iso(d).slice(0,7)};
const inM=n=>{const t=un(today()),d=new Date(t.getFullYear(),t.getMonth()+n,1),last=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();d.setDate(Math.min(t.getDate(),last));return iso(d)};
const quick={task:()=>[['Today',today()],['Tomorrow',tmrw()],['Saturday',plus(monday(),5)>=today()?plus(monday(),5):plus(monday(),12)],['Next Monday',plus(monday(),7)]],
  goal:()=>[['2 weeks',plus(today(),14)],['1 month',inM(1)],['3 months',inM(3)],['6 months',inM(6)],['1 year',inM(12)]]};
function dateBox(id,v,on,kind='goal'){const ok=okDate(v);CAL[id]={v:ok?v:'',view:(ok&&v>=today()?v:today()).slice(0,7),mode:'d',up:!ok,kind};return`<div id="${id}w" class="calw" data-cal="${id}" ${on?'':'hidden'}>${calHTML(id)}</div>`}
function calHTML(id){
  const c=CAL[id],now=today(),ym=now.slice(0,7),[y,m]=c.view.split('-');
  let h=`<button class="dbtn" data-a="calopen" aria-expanded="${c.up}">${ic('cal')}<span><b>${c.v?fmt(c.v,{weekday:'short',day:'numeric',month:'long',year:'numeric'}):'Choose a date'}</b>${c.v?`<small>${away(c.v)}</small>`:''}</span><svg class="ic chev"><use href="#i-r"/></svg></button>`;
  if(!c.up)return h;
  const yr=c.mode==='m',busyDay=new Set;
  for(const g of goals())if(g.due)busyDay.add(g.due);for(const t of D.tasks.values())if(!t.done)busyDay.add(due(t));
  const back=yr?y>now.slice(0,4):c.view>ym;
  h+=`<div class="cal"><div class="calh"><svg viewBox="0 0 400 130" preserveAspectRatio="none" aria-hidden="true"><path fill="var(--r5)" d="M0 88Q60 58 130 80T260 70T400 84V130H0z"/><path fill="var(--r2)" d="M0 106Q90 78 180 98T330 88T400 98V130H0z"/><path fill="var(--field)" d="M0 122Q110 104 210 116T400 112V131H0z"/></svg><i></i>
  <div class="row"><button class="calt" data-a="calmode" aria-label="${yr?'Back to days':'Choose month and year'}"><b>${yr?y:fmt(c.view+'-01',{month:'long'})}</b>${yr?'':`<span>${y}</span>`}<svg class="ic chev ${yr?'up':''}"><use href="#i-r"/></svg></button>
  <button class="cala" data-a="calgo" data-v="-1" ${back?'':'disabled'} aria-label="${yr?'Previous year':'Previous month'}">${ic('l')}</button><button class="cala" data-a="calgo" data-v="1" aria-label="${yr?'Next year':'Next month'}">${ic('r')}</button></div></div>`;
  if(yr)h+=`<div class="calm">${Array.from({length:12},(_,i)=>{const k=y+'-'+String(i+1).padStart(2,'0');return`<button data-a="calmon" data-v="${k}" ${k<ym?'disabled':''} aria-pressed="${k===(c.v||c.view).slice(0,7)}">${fmt(k+'-01',{month:'short'})}</button>`}).join('')}</div>`;
  else{
    const first=c.view+'-01',lead=(un(first).getDay()+6)%7,n=new Date(+y,+m,0).getDate();let dots=false;
    h+=`<div class="calq">${quick[c.kind]().map(([t,d])=>`<button data-a="calday" data-v="${d}" aria-pressed="${d===c.v}">${t}</button>`).join('')}</div>
    <div class="cald">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>`<span>${d}</span>`).join('')}${Array.from({length:42},(_,i)=>{const k=i-lead+1;if(k<1||k>n)return'<s></s>';const d=c.view+'-'+String(k).padStart(2,'0'),b=busyDay.has(d);if(b)dots=true;
      return`<button data-a="calday" data-v="${d}" class="${d===now?'now':''} ${b?'dot':''}" ${d<now?'disabled':''} aria-pressed="${d===c.v}" aria-label="${fmt(d,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}${b?', something planned':''}"><b>${k}</b></button>`}).join('')}</div>${dots?'<p class="caln">A dot means something is already planned.</p>':''}`;
  }
  return h+'</div>';
}
function calDraw(id,focus){const w=$(id+'w');if(!w)return;w.innerHTML=calHTML(id);if(focus)(w.querySelector(focus+':not(:disabled)')||w.querySelector('.calt')||w.querySelector('.dbtn')).focus({preventScroll:true})}
const calOf=b=>b.closest('[data-cal]').dataset.cal;
function calPick(id,d){
  Object.assign(CAL[id],{v:d,view:d.slice(0,7),up:false,mode:'d'});
  if(id==='gd')setDue(cur,d);if(id==='td'){flush();patch('tasks',cur,D.tasks.get(cur).rep?{date:d,ra:d}:{date:d});repNote()}
  calDraw(id,'.dbtn');$(id+'w').scrollIntoView({block:'nearest'});
}
function calGo(id,n){const c=CAL[id],v=addM(c.view,c.mode==='m'?n*12:n),lo=today().slice(0,7);if(c.mode==='m'?v.slice(0,4)<lo.slice(0,4):v<lo)return;c.view=v<lo?lo:v;calDraw(id,`[data-a=calgo][data-v="${n}"]`)}
function showDate(id,on){$(id+'w').hidden=!on;if(on){if(!CAL[id].v)CAL[id].up=true;calDraw(id);$(id+'w').scrollIntoView({block:'nearest',behavior:'smooth'})}}
function goalSheet(id){
  const g=eff(D.goals.get(id)||{});if(!g.id)return;cur=id;const isDone=g.st==='done';
  open('goal',isDone?'Reached':gTitle(g),`<textarea id="gt" class="big" rows="2" aria-label="Goal">${esc(g.t)}</textarea>
  ${stale(g)&&!isDone?g.due?'<div class="f"><p class="l">Its date has passed. That is fine. <small>Pick a new one under Time frame if you still want this.</small></p></div>':`<div class="f"><p class="l">This one is from before. That is fine.</p><button class="pill" data-a="renew">Keep going with it now</button></div>`:''}
  <div class="f"><p class="l">Number</p><div id="gn"></div></div>
  <div class="f"><p class="l">Steps <small>Small enough to do in one sitting.</small></p><div id="gs"></div><button class="more" data-a="addstep">${ic('plus')}Add a step</button></div>
  <div class="f"><label for="gw">Why it matters to you</label><textarea id="gw" rows="2" placeholder="What changes when you get there?">${esc(g.why)}</textarea></div>
  <div class="f"><p class="l">What could get in the way <small>Decide now what you will do about each one. That is one of the better-tested ways to keep a goal.</small></p><div id="gb"></div>
  <button class="more" data-a="addblk">${ic('plus')}Add another obstacle</button></div>
  <div class="f"><p class="l">Time frame</p>${chips('gh',frames(),g.due?'date':g.h)}${dateBox('gd',g.due,!!g.due)}</div>
  <div class="f"><label for="gu">Part of a bigger goal</label>${gsel('gu',g.up,id,'On its own')}</div>
  <div class="foot"><button class="main" data-a="reach">${isDone?'Open it again':'I reached this'}</button><button class="quiet danger" data-a="delgoal">Delete</button></div>`);
  numbers();steps();blocks();
}
function blocks(){
  const g=D.goals.get(cur);if(!g||!$('gb'))return;
  const L=blk(g),many=L.length>1;
  $('gb').innerHTML=(L.length?L:[{id:nid(),o:'',p:[]}]).map(b=>{const P=b.p.length?b.p:[''];return`<div class="ob" data-b="${esc(b.id)}"><div class="row"><textarea rows="1" data-k="o" aria-label="What could get in the way" placeholder="I am tired after work" enterkeyhint="next">${esc(b.o)}</textarea>${many||b.o?`<button class="x" data-a="delblk" aria-label="Remove this and its plans">${ic('x')}</button>`:''}</div>
  <p>When that happens, I will</p>${P.map((t,i)=>`<div class="row pl"><textarea rows="1" data-k="${i}" aria-label="When that happens, I will" placeholder="${i?'or, do this instead':'do just 10 minutes before dinner'}" enterkeyhint="next">${esc(t)}</textarea>${P.length>1?`<button class="x" data-a="delplan" data-k="${i}" aria-label="Remove this plan">${ic('x')}</button>`:''}</div>`).join('')}
  <button class="more in" data-a="addplan">${ic('plus')}Add another plan</button></div>`}).join('');
}
const box=(id,k)=>document.querySelector(`#gb [data-b="${id}"] textarea[data-k="${k}"]`);
/* writes one box; the first empty card is only stored once something is typed in it */
function setBox(gid,id,k,v){
  const g=D.goals.get(gid);if(!g)return;const L=blk(g);let b=L.find(x=>x.id===id);
  if(!b){if(!v.trim())return;b={id,o:'',p:[]};L.push(b)}
  if(k==='o')b.o=v;else{while(b.p.length<=+k)b.p.push('');b.p[+k]=v}
  setBlk(gid,L);
}
function addPlan(id){
  flush();const g=D.goals.get(cur),L=blk(g),b=L.find(x=>x.id===id),e=b?b.p.findIndex(t=>!t.trim()):0;
  if(!b||!b.p.length)return box(id,0).focus();
  if(e>=0)return box(id,e).focus();
  b.p.push('');setBlk(cur,L);blocks();box(id,b.p.length-1).focus();
}
function addObstacle(){
  flush();const L=blk(D.goals.get(cur)),e=L.find(b=>!b.o.trim());
  if(e||!L.length)return document.querySelector(`#gb ${e?`[data-b="${e.id}"]`:'.ob'} textarea`).focus();
  const id=nid();setBlk(cur,[...L,{id,o:'',p:[]}]);blocks();box(id,'o').focus();
}
function addStep(){
  flush();const g=D.goals.get(cur);let e=(g.steps||[]).find(x=>!x.t.trim());
  if(!e){e={id:nid(),t:'',done:false};patch('goals',cur,{steps:[...(g.steps||[]),e]});steps()}
  document.querySelector(`#gs input[data-s="${e.id}"]`).focus();
}
function setDue(id,d){const h=ridge(d),g=patch('goals',id,{due:d,h,per:per(h)});if(cur===id&&g?.st==='open')$('sh').querySelector('h2').textContent='Due '+dueDay(d)}
/* closing a goal drops rows left empty */
function settle(){
  const g=D.goals.get(cur);if(sheet!=='goal'||!g)return;
  const S=g.steps||[],B=blk(g),n=B.map(b=>({...b,p:b.p.filter(t=>t.trim())})).filter(b=>b.o.trim()||b.p.length);
  if(S.some(x=>!x.t.trim()))patch('goals',cur,{steps:S.filter(x=>x.t.trim())});
  if(JSON.stringify(n)!==JSON.stringify(B))setBlk(cur,n);
}
function steps(){
  const g=D.goals.get(cur);if(!g||!$('gs'))return;
  $('gs').innerHTML=(g.steps||[]).map(s=>{const p=planned(s.id,g.id);return`<div class="step ${s.done?'on':''}"><button class="tick" data-a="stick" data-s="${esc(s.id)}" aria-label="Step done" aria-pressed="${!!s.done}"><i>${ic('check')}</i></button><input data-s="${esc(s.id)}" value="${esc(s.t)}" placeholder="One small step" aria-label="Step" autocomplete="off" enterkeyhint="next">${s.done?'':p?`<span class="small soft" style="padding:0 6px">For ${esc(dayName(p.date<today()?today():p.date))}</span>`:`<button class="pill" data-a="plan" data-id="${esc(g.id)}" data-s="${esc(s.id)}" data-v="1">Tomorrow</button>`}</div>`}).join('');
}
function noteSheet(id){
  const n=D.notes.get(id);if(!n)return;cur=id;
  open('note','Note',`<textarea id="nt" rows="12" style="min-height:44vh" placeholder="Write anything" aria-label="Note">${esc(n.t)}</textarea>
  <p class="small soft" style="margin-top:8px">Saves as you type. Started ${esc(fmt(iso(new Date(n.c)),{day:'numeric',month:'long'}))}.</p>
  <div class="row wrapr" style="margin-top:14px"><button class="pill" data-a="n2goal">Make it a goal</button><button class="pill" data-a="n2tom">Do it tomorrow</button><button class="pill" data-a="idea" aria-pressed="${!!n.idea}">${ic('bulb')}Just a thought</button><button class="pill" data-a="pin" aria-pressed="${!!n.pin}">${n.pin?'Pinned':'Pin'}</button></div>
  <div class="foot"><button class="main" data-a="close">Close</button><button class="quiet danger" data-a="delnote">Delete</button></div>`);
}
let pic=null;
function visSheet(id){
  const v=D.vision.get(id)||{col:'rw'};cur=id||null;pic=null;
  open('vis',id?'Edit card':'New card',`<div id="vp">${v.img?`<img class="pic" src="${esc(src(v))}" data-p="${esc(v.img)}" alt="">`:''}</div>
  ${assets||local?`<label class="file" style="margin-top:10px"><span id="vl">${v.img?'Change the photo':'Choose a photo'}</span><input id="vf" type="file" accept="image/*"></label>`:''}
  <div class="f"><label for="vt">Words <small>Try writing it as already true, or as the thing you do every day.</small></label><textarea id="vt" class="big" rows="3" placeholder="I run by the sea every morning">${esc(v.t)}</textarea></div>
  <div class="f"><p class="l">Colour <small>Used when there is no photo.</small></p><div class="sw">${COL.map((c,i)=>`<button style="--c:${INKCOL[c]}" data-a="sw" data-v="${c}" aria-pressed="${v.col===c}" aria-label="Colour ${i+1}"></button>`).join('')}</div></div>
  <div class="f"><label for="vg">Goal behind it <small>Its next step shows up when you look at the card.</small></label>${gsel('vg',v.goal)}</div>
  <div class="foot"><button class="main" data-a="savevis" id="vs">Save</button>${id?'<button class="quiet danger" data-a="delvis">Delete</button>':''}</div>`);
}
async function shrink(f){
  const url=URL.createObjectURL(f);
  try{const im=new Image;await new Promise((r,j)=>{im.onload=r;im.onerror=j;im.src=url});const k=Math.min(1,(local?700:1600)/Math.max(im.naturalWidth,im.naturalHeight)),c=document.createElement('canvas');c.width=Math.max(1,im.naturalWidth*k);c.height=Math.max(1,im.naturalHeight*k);c.getContext('2d').drawImage(im,0,0,c.width,c.height);
    return await new Promise((r,j)=>c.toBlob(b=>b?r(b):j(Error('blob')),'image/jpeg',local?.7:.85))}finally{URL.revokeObjectURL(url)}
}
async function saveVis(){
  const b=$('vs'),old=D.vision.get(cur),t=$('vt').value.trim(),goal=$('vg').value,col=document.querySelector('.sw [aria-pressed=true]')?.dataset.v||'rw',id=cur;
  if(!t&&!pic&&!old?.img)return toast('Add a photo or some words first');
  let img=old?.img||'';
  if(pic){b.disabled=true;b.textContent='Saving photo…';
    try{img=local?await new Promise(r=>{const f=new FileReader;f.onload=()=>r(f.result);f.readAsDataURL(pic)}):(await assets.upload(pic,{type:'image/jpeg'})).id}
    catch(e){b.disabled=false;b.textContent='Save';return toast(e?.code==='quota_or_state'?'Photo storage is full. Delete an old card first.':'The photo did not upload. Try again.')}
    if(old?.img&&!local)assets.delete(old.img).catch(()=>{});
  }
  put('vision',{...(old||{id:nid(),c:Date.now()}),t,img,goal,col});cur=null;if(sheet==='vis')close();toast(id?'Card updated':'Added to your board');
}

function look(i){
  const V=vis();if(!V.length)return;
  $('reel').innerHTML=V.map(v=>{const g=D.goals.get(v.goal),n=g&&g.st==='open'&&next(g),p=n&&planned(n.id,g.id);
    return`<section class="${v.img?'':'w'}" style="--c:${INKCOL[v.col]||INKCOL.rw}">${v.img?`<img src="${esc(src(v))}" data-p="${esc(v.img)}" alt="">`:''}<div>${v.t?`<h2>${esc(v.t)}</h2>`:''}${g?`<p>${esc(g.st==='done'?'You reached this: '+g.t:n?'Next step: '+n.t:g.t)}</p>`:'<p>What is one small thing that moves you towards this?</p>'}
    ${n&&!p?`<button class="main" data-a="plan" data-id="${esc(g.id)}" data-s="${esc(n.id)}" data-v="1">Do it tomorrow</button>`:p?`<p><b>Planned for ${esc(dayName(p.date<today()?today():p.date))}</b></p>`:g?.st==='done'?'':`<button class="main" data-a="${g?'lgoal':'lcap'}" data-id="${esc(g?.id)}">${g?'Add a first step':'Write it down for tomorrow'}</button>`}
    <button class="quiet" style="color:#fff;margin-top:8px;display:block;width:100%" data-a="lvis" data-id="${esc(v.id)}">Edit card</button></div></section>`}).join('');
  $('look').showModal();$('reel').scrollLeft=i*$('reel').clientWidth;pos();$('reel').focus({preventScroll:true});
}
const at=()=>Math.round($('reel').scrollLeft/($('reel').clientWidth||1));
const pos=()=>$('pos').textContent=(at()+1)+' of '+$('reel').children.length;
const slide=n=>$('reel').scrollTo({left:(at()+n)*$('reel').clientWidth,behavior:'smooth'});
$('reel').addEventListener('scroll',pos,{passive:true});
$('look').addEventListener('keydown',e=>{const n={ArrowRight:1,ArrowLeft:-1}[e.key];if(n){e.preventDefault();slide(n)}});

function weekData(){const a=[];for(let i=6;i>=0;i--){const d=plus(today(),-i);a.push([d,[...D.tasks.values()].filter(t=>t.done&&t.date===d).length])}return a}
const nextWk=()=>[5,6,0].includes(new Date().getDay())?plus(monday(),7):monday();
function review(){
  const W=weekData(),n=W.reduce((a,b)=>a+b[1],0),mx=Math.max(1,...W.map(w=>w[1])),r=ls.get('gh.rev')||{};
  open('rev','Your week',`<p>${n?`You finished ${n} ${n>1?'things':'thing'} in the last 7 days.`:'Nothing ticked off in the last 7 days. This is a good moment to start fresh.'}</p>
  <div class="bars">${W.map(([d,c])=>`<div><span>${c||''}</span><i style="height:${c/mx*84}px"></i>${fmt(d,{weekday:'short'})}</div>`).join('')}</div>
  <div class="f"><p class="l">This week’s goals</p><div id="rg"></div></div>
  <div class="f"><label for="rh">What helped?</label><textarea id="rh" rows="2">${esc(r.h)}</textarea></div>
  <div class="f"><label for="ro">What got in the way, and what will you do about it?</label><textarea id="ro" rows="2">${esc(r.o)}</textarea></div>
  <div class="foot"><button class="main" data-a="saverev">Save to notes</button><button class="quiet" data-a="copyrev">Copy to send a friend</button></div>
  <p class="small soft" style="margin-top:12px">In one small study, people who sent a friend a weekly update made the most progress.</p>`);
  revGoals();
}
function revGoals(){
  const L=goals().filter(g=>g.h==='week'&&g.per<=per('week')),e=$('rg');if(!e)return;
  e.innerHTML=L.map(g=>`<div class="rev"><b>${esc(g.t)}</b>${hasNum(g)?`<small class="soft" style="display:block">${esc(numText(g))}</small>`:''}<div class="row wrapr"><button class="pill" data-a="rdone" data-id="${esc(g.id)}">Reached</button>${g.due?`<button class="pill" data-a="rkeep" data-id="${esc(g.id)}">One more week</button>`:g.per<nextWk()?`<button class="pill" data-a="rkeep" data-id="${esc(g.id)}">${nextWk()>monday()?'Next week':'Keep going'}</button>`:''}<button class="pill" data-a="rdrop" data-id="${esc(g.id)}">Let go</button></div></div>`).join('')||'<p class="soft">All sorted.</p>';
}
function revText(){const n=weekData().reduce((a,b)=>a+b[1],0),R=[...D.goals.values()].filter(g=>g.st==='done'&&g.at>Date.now()-7*864e5),h=$('rh').value.trim(),o=$('ro').value.trim(),w=goals().filter(g=>g.h==='week');
  return['My week, '+fmt(today(),{day:'numeric',month:'long'}),'Finished '+n+(n===1?' thing':' things')+'.',R.length&&'Reached: '+R.map(g=>g.t).join(', '),h&&'What helped: '+h,o&&'What got in the way: '+o,w.length&&'Working on: '+w.map(g=>g.t).join(', ')].filter(Boolean).join('\n')}

function menu(){
  const me=window.cloud?.user;
  open('menu',me||phone?'Settings':'Backup and help',`${me?`<div class="me"><span aria-hidden="true">${esc(me.name.trim()[0]?.toUpperCase()||'?')}</span><div><b>${esc(me.name)}</b><small>${esc(me.email)}</small></div></div>`:phone?'<p>Your goals are kept on this phone only. Save a backup now and then.</p>':'<p>Your goals save to your Claude account, so they are the same on your phone and computer. It needs internet to open.</p>'}
  ${(me||phone)&&window.native?'<div class="f"><div class="row sp"><p class="l" id="rl">Evening reminder <small>One quiet nudge to plan tomorrow.</small></p><button class="switch" role="switch" data-a="rem" id="rs" aria-checked="false" aria-labelledby="rl"><i></i></button></div><div id="rt"></div></div>':''}
  ${examples().length?`<div class="f"><p class="l">Example items <small>Removes only the examples you have not reworded.</small></p><button class="pill" data-a="clearex">Clear the examples</button></div>`:''}
  <div class="f"><p class="l">Keep a copy <small>Everything except the photos themselves, as one file.</small></p><div class="row wrapr"><button class="pill" data-a="backup">Save a backup</button><label class="pill" style="display:inline-flex;align-items:center;cursor:pointer;position:relative">Bring back a backup<input id="rf" type="file" accept=".json,application/json" style="position:absolute;opacity:0;inset:0;width:100%"></label></div></div>
  <div class="f"><p class="l">A rhythm that works</p><p>In the evening, pick one to three things for tomorrow. In the morning, start with the starred one. Once a week, look back and set the next week.</p></div>
  ${me?'<div class="f"><p class="l">Account</p><div class="row wrapr"><button class="pill" data-a="signout">Sign out</button><button class="pill" data-a="pw">Change password</button></div><button class="quiet danger" data-a="erase" style="margin-top:8px">Delete my account</button></div>':''}
  <div class="foot"><button class="main" data-a="close">Close</button></div>`);
  if((me||phone)&&window.native)native.reminder.get().then(showRem);
}
function showRem(r){
  if(r.on)ls.set('gh.remask',1);
  if(sheet!=='menu'||!$('rs'))return;$('rs').setAttribute('aria-checked',!!r.on);$('rs').disabled=!r.supported;
  $('rt').innerHTML=r.on?`<label style="margin-top:8px">Time<input id="rti" type="time" value="${esc(r.time)}"></label>`:r.reason?`<p class="small soft" style="margin-top:6px">${esc(r.reason)}</p>`:'';
}
async function setRem(x){const o=await native.reminder.get();showRem(await native.reminder.set({on:o.on,time:o.time||'21:00',...x}))}
const pwBox=(id,l,a)=>`<div class="f"><label for="${id}">${l}</label><input id="${id}" type="password" autocomplete="${a}" maxlength="200"></div>`;
function pwSheet(){open('pw','Change password',pwBox('p1','Current password','current-password')+pwBox('p2','New password, at least 8 characters','new-password')+'<p class="danger" id="pe" role="alert"></p><div class="foot"><button class="main" data-a="savepw">Save</button></div>')}
async function savePw(b){if($('p2').value.length<8)return $('pe').textContent='Use at least 8 characters.';b.disabled=true;try{await cloud.changePassword($('p1').value,$('p2').value);close();toast('Password changed')}catch(e){b.disabled=false;$('pe').textContent=e?.message||'That did not work. Try again.'}}
function eraseSheet(){open('erase','Delete my account',`<p>This erases your account, goals, tasks, notes and photos for good. It cannot be undone. Save a backup first if you might want them.</p>${pwBox('p1','Your password','current-password')}<p class="danger" id="pe" role="alert"></p><div class="foot"><button class="main" style="background:var(--acc);color:var(--field)" data-a="erasego">Delete everything</button><button class="quiet" data-a="close">Keep my account</button></div>`)}
async function eraseGo(b){b.disabled=true;try{await cloud.deleteAccount($('p1').value)}catch(e){b.disabled=false;$('pe').textContent=e?.message||'That did not work. Try again.'}}
async function backup(){
  const data=JSON.stringify({app:'goal-horizon',v:1,...Object.fromEntries(Object.entries(D).map(([k,m])=>[k,[...m.values()]]))},null,1);
  if(window.cloud&&window.native?.platform==='web'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));a.download='trailrise-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5e3);return toast('Backup saved')}
  if(!dl){try{await navigator.clipboard.writeText(data);toast('Copied. Paste it somewhere safe.')}catch{toast('Backup is not available here')}return}
  try{await dl.save({filename:'goals-'+today()+'.json',data});toast('Backup saved')}catch(e){if(e?.code!=='declined')toast('Could not save here. Try it in a browser.')}
}
async function restore(f){
  try{const j=JSON.parse(await f.text());if(j.app!=='goal-horizon')throw 0;let n=0;
    for(const c in D)for(const o of Array.isArray(j[c])?j[c]:[])if(o&&typeof o.id==='string'&&/^[\w-]{1,60}$/.test(o.id)&&!D[c].has(o.id)&&(c==='vision'||typeof o.t==='string')){D[c].set(o.id,o);queue(c,o.id,o);n++}
    render();toast(n?'Brought back '+n+' items':'Everything in it is already here')}catch{toast('That file is not a backup from this app')}
}

/* ---------- events ---------- */
const dropBlk=f=>{const id=cur,old=blk(D.goals.get(id));setBlk(id,f(old));blocks();toast('Removed','Undo',()=>{setBlk(id,old);if(cur===id)blocks()})};
const undoDel=(c,id,msg)=>{const o=del(c,id);cur=null;close();if(o)toast(msg,'Undo',()=>put(c,o))};
const A={
  allup:()=>{allUp=!allUp;render()},tab:b=>go(b.dataset.v),gmode:b=>{gmode=b.dataset.v;ls.set('gh.gmode',gmode);seek=true;scrollTo(0,0);render()},locate:()=>locate(true),
  day:b=>{day=+b.dataset.v;render();scrollTo(0,0)},menu,capture:b=>capture(b.dataset.v,b.dataset.h),savecap:saveCap,close,
  tick:b=>{const id=b.dataset.id;tick(id);if(D.tasks.get(id).nx)toast(ticked(id),'Undo',()=>tick(id))},task:b=>taskSheet(b.dataset.id),goal:b=>goalSheet(b.dataset.id),note:b=>noteSheet(b.dataset.id),
  finish:()=>{const id=cur;flush();tick(id);const m=ticked(id);close();toast(m,'Undo',()=>tick(id))},
  star:b=>{const t=D.tasks.get(b.dataset.id),m=!t.main;for(const o of inDay(due(t)))if(o.main&&o.id!==t.id)patch('tasks',o.id,{main:false});patch('tasks',t.id,{main:m})},
  skip:()=>{const id=cur;flush();cur=null;close();skip(id)},opentask:b=>taskSheet(b.dataset.id),
  letgo:b=>{if(REP[D.tasks.get(b.dataset.id).rep])return skip(b.dataset.id);const o=del('tasks',b.dataset.id);toast('Let go','Undo',()=>put('tasks',o))},
  plan:b=>{plan(b.dataset.id,b.dataset.s,b.dataset.v==='1');if(sheet==='goal')steps();if($('look').open){b.disabled=true;b.textContent='On tomorrow’s list'}},
  chip:b=>{b.parentNode.querySelectorAll('button').forEach(x=>x.setAttribute('aria-checked',x===b));if(b.dataset.n==='dest'){const v=b.dataset.v;$('ch').hidden=v!=='goal';$('cr').hidden=!isTask(v);showDate('ce',v==='later')}
    if(b.dataset.n==='rp'){flush();const t=D.tasks.get(cur),v=b.dataset.v;patch('tasks',cur,v?{rep:v,date:due(t),ra:due(t),ser:t.ser||t.id}:{rep:'',date:due(t)});repNote()}
    if(b.dataset.n==='h')showDate('cd',b.dataset.v==='date');if(b.dataset.n==='gh'){const v=b.dataset.v;if(v==='date'){if(CAL.gd.v)setDue(cur,CAL.gd.v);showDate('gd',true)}else{const g=patch('goals',cur,{h:v,per:per(v),due:''});showDate('gd',false);if(g.st==='open')$('sh').querySelector('h2').textContent=hn(g.h)}}},
  deltask:()=>undoDel('tasks',cur,'Deleted'),delgoal:()=>undoDel('goals',cur,'Goal deleted'),delnote:()=>{flush();undoDel('notes',cur,'Note deleted')},
  delvis:()=>undoDel('vision',cur,'Card deleted'),
  renew:b=>{const g=D.goals.get(cur);patch('goals',cur,{per:per(g.h)});b.parentNode.remove();toast('Good. It is current again.')},
  reach:()=>{flush();const g=D.goals.get(cur),d=g.st!=='done';close();if(d)return reached(g.id);patch('goals',g.id,{st:'open',at:Date.now()});toast('Open again')},
  stick:b=>{const g=D.goals.get(cur),s=g.steps.find(s=>s.id===b.dataset.s),t=planned(s.id,g.id);flush();if(t&&!s.done)tick(t.id);else patch('goals',cur,{steps:D.goals.get(cur).steps.map(x=>x.id===s.id?{...x,done:!x.done}:x)});steps()},
  calopen:b=>{const id=calOf(b),c=CAL[id];c.up=!c.up;c.mode='d';calDraw(id,'.dbtn');if(c.up)$(id+'w').scrollIntoView({block:'nearest',behavior:'smooth'})},
  calmode:b=>{const id=calOf(b);CAL[id].mode=CAL[id].mode==='m'?'d':'m';calDraw(id,'.calt')},calgo:b=>calGo(calOf(b),+b.dataset.v),
  calmon:b=>{const id=calOf(b);Object.assign(CAL[id],{view:b.dataset.v,mode:'d'});calDraw(id,'.calt')},calday:b=>calPick(calOf(b),b.dataset.v),
  inc:b=>{flush();const g=D.goals.get(b.dataset.id);inc(g.id,g.num.by||1)},dec:()=>{flush();inc(cur,-(D.goals.get(cur).num.by||1))},
  numon:()=>{flush();const q=guess(D.goals.get(cur).t);patch('goals',cur,{num:{n:0,of:q.of,unit:q.unit,by:1}});numbers();if(!q.of)document.querySelector('[data-num=of]').focus()},
  numoff:()=>{flush();const id=cur,o=D.goals.get(id).num;patch('goals',id,{num:null});numbers();toast('No longer counting','Undo',()=>{patch('goals',id,{num:o});if(cur===id)numbers()})},
  remno:()=>{ls.set('gh.remask',1);render()},remyes:async()=>{const r=await native.reminder.set({on:true,time:'21:00'});ls.set('gh.remask',1);render();toast(r.on?'I will remind you at 9 pm every day':r.reason||'Reminders are off')},
  clearex:clearEx,rem:b=>setRem({on:b.getAttribute('aria-checked')!=='true'}),
  signout:async()=>{flush();if(Object.keys(out).length&&!confirm('Some changes have not been saved yet and would be lost. Sign out anyway?'))return;await cloud.signOut().catch(e=>toast(e?.message||'Could not sign out. Try again.'))},
  pw:()=>pwSheet(),savepw:savePw,erase:()=>eraseSheet(),erasego:eraseGo,
  addstep:addStep,addblk:addObstacle,addplan:b=>addPlan(b.closest('.ob').dataset.b),
  delblk:b=>{flush();dropBlk(L=>L.filter(x=>x.id!==b.closest('.ob').dataset.b))},
  delplan:b=>{flush();const id=b.closest('.ob').dataset.b;dropBlk(L=>L.map(x=>x.id===id?{...x,p:x.p.filter((_,i)=>i!==+b.dataset.k)}:x))},
  newnote:()=>{const n=put('notes',{id:nid(),t:'',c:Date.now(),e:Date.now()});noteSheet(n.id);$('nt').focus()},
  pin:b=>{flush();const n=patch('notes',cur,{pin:!D.notes.get(cur).pin});b.textContent=n.pin?'Pinned':'Pin';b.setAttribute('aria-pressed',n.pin)},
  idea:b=>{flush();const n=patch('notes',cur,{idea:!D.notes.get(cur).idea});b.setAttribute('aria-pressed',n.idea);toast(n.idea?'Kept as just a thought. Nothing to do.':'Back to a normal note')},
  n2goal:()=>{flush();const n=D.notes.get(cur),[a,b]=split(n.t);if(!a)return;const g=addGoal(a.slice(0,300),'month',{why:b});cur=null;goalSheet(g.id);toast('Now a goal for this month. The note stays too.')},
  n2tom:()=>{flush();const a=split(D.notes.get(cur).t)[0];if(!a)return;const t=addTask(a.slice(0,300),tmrw());toast('Added to tomorrow','Undo',()=>del('tasks',t.id))},
  vis:()=>visSheet(),savevis:saveVis,sw:b=>b.parentNode.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x===b)),
  look:b=>look(+b.dataset.i),unlook:()=>$('look').close(),slide:b=>slide(+b.dataset.v),
  lvis:b=>{$('look').close();visSheet(b.dataset.id)},lgoal:b=>{$('look').close();goalSheet(b.dataset.id);addStep()},lcap:()=>{$('look').close();capture('tomorrow')},
  review,saverev:()=>{put('notes',{id:nid(),t:revText(),c:Date.now(),e:Date.now(),rev:today()});ls.set('gh.rev',{});close();toast('Saved to notes')},
  copyrev:async()=>{try{await navigator.clipboard.writeText(revText());toast('Copied. Paste it into a message.')}catch{toast('Copying is blocked here. Save it to notes instead.')}},
  rdone:b=>{party=b.dataset.id;patch('goals',b.dataset.id,{st:'done',at:Date.now()});revGoals()},rkeep:b=>{const g=D.goals.get(b.dataset.id);g.due?setDue(g.id,plus(today(),7)):patch('goals',g.id,{per:nextWk()});revGoals()},
  rdrop:b=>{const o=del('goals',b.dataset.id);revGoals();toast('Let go','Undo',()=>{put('goals',o);revGoals()})},backup
};
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(b&&A[b.dataset.a])A[b.dataset.a](b)});
document.addEventListener('submit',e=>{e.preventDefault();
  if(e.target.id==='addf'){const v=$('addi').value.trim();if(v){$('addi').value='';addTask(v,day?tmrw():today())}$('addi').focus()}
});
const F={tt:['tasks','t',1],tw:['tasks','when'],tg:['tasks','goal'],gt:['goals','t',1],gw:['goals','why'],gu:['goals','up'],nt:['notes','t']};
document.addEventListener('input',e=>{const i=e.target.id,f=F[i],id=cur,v=e.target.value;
  if(i==='q')return vNotes();
  if(i==='rti')return v&&setRem({time:v});
  if(i==='ct')return ls.set('gh.draft',v);
  if(i==='rh'||i==='ro')return ls.set('gh.rev',{h:$('rh').value,o:$('ro').value});
  if(f&&id)return later(i,()=>{if(f[2]&&!v.trim())return;patch(f[0],id,{[f[1]]:v,...(i==='nt'?{e:Date.now()}:{})})});
  if(e.target.dataset.s&&sheet==='goal')later('s'+e.target.dataset.s,()=>{const g=D.goals.get(id);if(g)patch('goals',id,{steps:g.steps.map(s=>s.id===e.target.dataset.s?{...s,t:v}:s)})});
  const nk=e.target.dataset.num;
  if(nk&&sheet==='goal')return later('num'+nk,()=>{const g=D.goals.get(id);if(!g?.num)return;const x=nk==='unit'?v.trim():num(v);patch('goals',id,{num:{...g.num,[nk]:nk==='by'?x||1:x}});if(cur===id)numHead()});
  const o=e.target.closest('.ob'),k=e.target.dataset.k;
  if(o&&k&&sheet==='goal')later('b'+o.dataset.b+k,()=>setBox(id,o.dataset.b,k,v));
});
document.addEventListener('change',async e=>{
  if(e.target.id==='rf'&&e.target.files[0])return restore(e.target.files[0]);
  if(e.target.id==='vf'&&e.target.files[0]){const vs=$('vs');vs.disabled=true;$('vl').textContent='Reading the photo…';try{pic=await shrink(e.target.files[0]);const u=URL.createObjectURL(pic);$('vp').innerHTML=`<img class="pic" src="${u}" alt="">`;$('vl').textContent='Change the photo'}catch{pic=null;if($('vl'))$('vl').textContent='That photo could not be read. Choose another.'}finally{vs.disabled=false}}
});
/* calendar: swipe sideways or use the arrow keys */
let sx=null,sy=0;
$('sheet').addEventListener('touchstart',e=>{sx=e.target.closest('.cald,.calm')?e.touches[0].clientX:null;sy=e.touches[0].clientY},{passive:true});
$('sheet').addEventListener('touchend',e=>{if(sx===null)return;const t=e.changedTouches[0],dx=t.clientX-sx,w=e.target.closest('[data-cal]');sx=null;if(w&&Math.abs(dx)>50&&Math.abs(dx)>1.5*Math.abs(t.clientY-sy)){e.preventDefault();calGo(w.dataset.cal,dx<0?1:-1)}});
$('sheet').addEventListener('keydown',e=>{
  const n={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key],b=e.target.closest('.cald button');if(!n||!b)return;
  e.preventDefault();const id=calOf(b),d=plus(b.dataset.v,n);if(d<today())return;CAL[id].view=d.slice(0,7);calDraw(id,`.cald [data-v="${d}"]`);
});
/* Enter moves on: obstacle to its plan, plan to another plan, step to another step */
$('sheet').addEventListener('keydown',e=>{
  if(e.key!=='Enter'||e.shiftKey||e.isComposing)return;const o=e.target.closest('.ob');
  if(o&&e.target.dataset.k){e.preventDefault();if(e.target.value.trim())e.target.dataset.k==='o'?box(o.dataset.b,0).focus():addPlan(o.dataset.b)}
  else if(e.target.dataset.s&&e.target.value.trim()){e.preventDefault();addStep()}
});
addEventListener('hashchange',()=>{const t=location.hash.slice(1);if(t==='tomorrow'||V[t]&&t!==tab)go(t)});
addEventListener('trailrise:back',e=>{if($('look').open)$('look').close();else if(sheet)close();else if(tab!=='today'||day){day=0;go('today')}else return;e.preventDefault()});
let last=today();
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();else{if(last!==today()){last=today();day=0}render();Object.keys(out).forEach(pump)}});
addEventListener('pagehide',flush);

const hot=window.claude?.hot;
hot?.snapshot?.(()=>({tab,day,add:$('addi').value}));
function start(s){day=s?.day||0;if(s?.add)$('addi').value=s.add;go(s?.tab||location.hash.slice(1)||'today',0);boot()}
hot?.ready?hot.ready(start):start(hot?.data??{});
}

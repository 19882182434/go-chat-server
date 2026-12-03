/* ==========================================================
   API 层：页面只通过 API 对象访问数据，不直接读写存储。
   CONFIG.MODE = 'mock'   本地测试（localStorage 模拟两人数据）
   CONFIG.MODE = 'remote' 接入真实后端，需填写 API_BASE
   两种模式返回的数据结构完全一致。
   ========================================================== */
const CONFIG={MODE:'remote',API_BASE:'https://gochat-api.19882182434.workers.dev'};

const err=m=>new Error(m);
const qs=new URLSearchParams(location.search);
if(qs.has('reset')){localStorage.removeItem('gc_mock_v2');localStorage.removeItem('gc_me');}

/* ---------- 测试模式 ----------
   测试身份：
     ?as=GC-000001  A（已连接 GC-000002，有预置聊天记录）
     ?as=GC-000002  B（与 A 同一聊天室）
     ?as=GC-000003  C（未连接，用于测试连接申请）
     ?as=GC-000004  D（未连接，用于测试“对方忙”等提示）
   ?reset=1 可清空测试数据。
   注意：同一浏览器的多个标签页共享测试数据，用 ?as= 区分身份。
*/
const MK='gc_mock_v2';
const wait=()=>new Promise((res,rej)=>setTimeout(()=>navigator.onLine?res():rej(err('网络不可用')),120));
const pad=n=>'GC-'+String(n).padStart(6,'0');

function seed(){
  const n=Date.now(),ago=m=>n-m*60000;
  return {
    seq:5,alias:{},heart:{},
    users:{
      'GC-000001':{uid:'GC-000001',roomId:'R1'},
      'GC-000002':{uid:'GC-000002',roomId:'R1'},
      'GC-000003':{uid:'GC-000003',roomId:null},
      'GC-000004':{uid:'GC-000004',roomId:null}
    },
    rooms:{R1:{id:'R1',members:['GC-000001','GC-000002']}},
    messages:[
      {id:'s1',room:'R1',from:'GC-000002',text:'今天天气真不错啊',t:ago(14)},
      {id:'s2',room:'R1',from:'GC-000001',text:'是啊，适合出去玩',t:ago(12)},
      {id:'s3',room:'R1',from:'GC-000002',text:'要不要下午一起去散步？',t:ago(3)},
      {id:'s4',room:'R1',from:'GC-000001',text:'好呀，三点楼下见',t:ago(1)}
    ],
    requests:[],disconnects:[]
  };
}
function load(){
  try{const d=JSON.parse(localStorage.getItem(MK));if(d)return d;}catch(e){}
  const d=seed();localStorage.setItem(MK,JSON.stringify(d));return d;
}
function store(d){localStorage.setItem(MK,JSON.stringify(d));}
function resolveUid(d,u){let n=0;while(d.alias[u]&&n++<20)u=d.alias[u];return u;}
function ensureMe(d){
  const asUid=qs.get('as');
  let uid=asUid||localStorage.getItem('gc_me');
  if(!uid){uid=pad(++d.seq);}
  const r=resolveUid(d,uid);
  if(!asUid&&r!==localStorage.getItem('gc_me'))localStorage.setItem('gc_me',r);
  if(!asUid&&!localStorage.getItem('gc_me'))localStorage.setItem('gc_me',r);
  if(!d.users[r])d.users[r]={uid:r,roomId:null};
  return r;
}

const MockAPI={
  async identity(){await wait();const d=load();const uid=ensureMe(d);store(d);return{uid};},

  // 当前状态：身份、连接、待处理申请、解除申请
  async status(){
    await wait();const d=load();const me=ensureMe(d);d.heart[me]=Date.now();
    const u=d.users[me];
    const rejMine=d.requests.find(r=>r.from===me&&r.status==='rejected');
    const discRejMine=d.disconnects.find(x=>x.from===me&&x.status==='rejected');
    const incoming=d.requests.find(r=>r.to===me&&r.status==='pending');
    const outgoing=d.requests.find(r=>r.from===me&&r.status==='pending');
    const disc=d.disconnects.find(x=>x.to===me&&x.status==='pending');
    const discOut=d.disconnects.find(x=>x.from===me&&x.status==='pending');
    d.requests=d.requests.filter(r=>r.status==='pending'||(r.status==='rejected'&&r.from!==me));
    d.disconnects=d.disconnects.filter(x=>x.status==='pending'||(x.status==='rejected'&&x.from!==me));
    const room=u.roomId?d.rooms[u.roomId]:null;
    const peerUid=room?room.members.find(x=>x!==me)||null:null;
    store(d);
    return{
      uid:me,roomId:u.roomId||null,peerUid,
      incoming:incoming?{id:incoming.id,from:incoming.from}:null,
      outgoing:!!outgoing,rejected:!!rejMine,
      disc:disc?{id:disc.id,from:disc.from}:null,
      discOut:!!discOut,discRejected:!!discRejMine
    };
  },

  async connect(target){
    await wait();const d=load();const me=ensureMe(d);
    target=String(target||'').trim().toUpperCase();
    if(!target)throw err('请输入对方 UID');
    if(target===me)throw err('不能连接自己');
    const tu=d.users[target];
    if(!tu)throw err('对方 UID 不存在');
    if(d.users[me].roomId)throw err('你已连接其他用户');
    if(tu.roomId)throw err('对方已连接其他用户');
    if(d.requests.some(r=>r.from===me&&r.status==='pending'))throw err('你已发送过申请，请等待对方确认');
    if(d.requests.some(r=>r.to===target&&r.status==='pending'))throw err('对方正在处理其他申请，请稍后再试');
    if(d.requests.some(r=>r.from===target&&r.to===me&&r.status==='pending'))throw err('对方已向你发送申请，请先处理');
    d.requests.push({id:'q'+(++d.seq),from:me,to:target,status:'pending',t:Date.now()});
    store(d);return{ok:true};
  },

  async respondRequest(id,accept){
    await wait();const d=load();const me=ensureMe(d);
    const r=d.requests.find(x=>x.id===id&&x.to===me&&x.status==='pending');
    if(!r)throw err('申请已失效');
    if(accept){
      if(d.users[me].roomId||d.users[r.from].roomId){r.status='rejected';store(d);throw err('无法建立连接，其中一方已连接');}
      const rid='R'+(++d.seq);
      d.rooms[rid]={id:rid,members:[r.from,me]};
      d.users[r.from].roomId=rid;d.users[me].roomId=rid;
      r.status='accepted';
      d.requests.forEach(x=>{if(x.status==='pending'&&[x.from,x.to].some(v=>v===r.from||v===me))x.status='cancelled';});
    }else{r.status='rejected';}
    store(d);return{ok:true};
  },

  async requestDisconnect(){
    await wait();const d=load();const me=ensureMe(d);
    const rid=d.users[me].roomId;
    if(!rid)throw err('当前未连接');
    if(d.disconnects.some(x=>x.room===rid&&x.status==='pending'))throw err('已发送过解除申请，请等待对方同意');
    const peer=d.rooms[rid].members.find(x=>x!==me);
    d.disconnects.push({id:'d'+(++d.seq),room:rid,from:me,to:peer,status:'pending'});
    store(d);return{ok:true};
  },

  async respondDisconnect(id,accept){
    await wait();const d=load();const me=ensureMe(d);
    const x=d.disconnects.find(y=>y.id===id&&y.to===me&&y.status==='pending');
    if(!x)throw err('申请已失效');
    if(accept){
      const members=d.rooms[x.room].members.slice();
      members.forEach(old=>{
        const nu=pad(++d.seq);
        d.users[nu]={uid:nu,roomId:null};
        d.alias[old]=nu;delete d.users[old];
      });
      delete d.rooms[x.room];
      d.disconnects=d.disconnects.filter(y=>y.room!==x.room);
    }else{x.status='rejected';}
    store(d);return{ok:true};
  },

  // 历史消息：返回升序数组；before 为某条消息 id，取它之前的 limit 条
  async messages(roomId,{before,limit=30}={}){
    await wait();const d=load();
    const list=d.messages.filter(m=>m.room===roomId);
    let end=before?list.findIndex(m=>m.id===before):list.length;
    if(end<0)end=list.length;
    const start=Math.max(0,end-limit);
    return{items:list.slice(start,end),hasMore:start>0};
  },

  async send(roomId,text){
    await wait();
    const t=String(text||'').trim();
    if(!t)throw err('消息不能为空');
    if(t.length>1000)throw err('消息不能超过 1000 字');
    const d=load();const me=ensureMe(d);
    if(d.users[me].roomId!==roomId)throw err('当前不在该聊天室');
    const m={id:'m'+(++d.seq),room:roomId,from:me,text:t,t:Date.now()};
    d.messages.push(m);store(d);return m;
  },

  async online(roomId){
    await wait();const d=load();
    const mem=d.rooms[roomId]?d.rooms[roomId].members:[];
    const n=mem.filter(u=>d.heart[u]&&Date.now()-d.heart[u]<8000).length;
    return{online:n,total:2};
  }
};

/* ---------- 远程模式：接入后端时按此路径实现 ---------- */
const RemoteAPI={
  req(method,path,body){
    if(!CONFIG.API_BASE)return Promise.reject(err('未配置后端地址 API_BASE'));
    return fetch(CONFIG.API_BASE+path,{
      method,credentials:'include',
      headers:{'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined
    }).then(async r=>{
      const j=await r.json().catch(()=>({}));
      if(!r.ok)throw err(j.message||'请求失败');
      return j;
    });
  },
  identity(){return this.req('GET','/api/identity');},
  status(){return this.req('GET','/api/status');},
  connect(uid){return this.req('POST','/api/connect',{uid});},
  respondRequest(id,accept){return this.req('POST',`/api/connect/${id}/respond`,{accept});},
  requestDisconnect(){return this.req('POST','/api/disconnect');},
  respondDisconnect(id,accept){return this.req('POST',`/api/disconnect/${id}/respond`,{accept});},
  messages(roomId,o={}){
    const q=new URLSearchParams({limit:o.limit||30});
    if(o.before)q.set('before',o.before);
    return this.req('GET',`/api/rooms/${roomId}/messages?${q}`);
  },
  send(roomId,text){return this.req('POST',`/api/rooms/${roomId}/messages`,{text});},
  online(roomId){return this.req('GET',`/api/rooms/${roomId}/online`);}
};

const API=CONFIG.MODE==='mock'?MockAPI:RemoteAPI;

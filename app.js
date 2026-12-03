/* ==========================================================
   界面逻辑：只调用 API，不关心数据来自本地还是后端。
   ========================================================== */
const $=id=>document.getElementById(id);
const SCR=['scr-connect','scr-chat','scr-settings'];
const st={uid:null,roomId:null,peer:null,ids:new Set(),hasMore:false,loadingOlder:false,
  netErr:false,hadOut:false,shownReq:null,shownDisc:null};
let modalCb=null,busy=false;

const fmtT=t=>new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
const GEAR=(()=>{const n=10,a=2*Math.PI/n,R=11,r=8.6;let d='';
  for(let k=0;k<n;k++){const c=k*a-Math.PI/2;
    [[c-.34*a,r],[c-.2*a,R],[c+.2*a,R],[c+.34*a,r]].forEach(([t,rad],j)=>{d+=(k===0&&j===0?'M':'L')+(12+rad*Math.cos(t)).toFixed(2)+' '+(12+rad*Math.sin(t)).toFixed(2);});}
  d+='Z M12 6.8a5.2 5.2 0 1 0 0.01 0Z';
  return `<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd"><path d="${d}"/><path d="M8.6 14.6Q8.6 9.2 14 8.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`;})();

function show(id){SCR.forEach(s=>$(s).classList.toggle('hide',s!==id));}
function toast(t){const el=$('toast');el.textContent=t;el.classList.add('on');clearTimeout(toast.h);toast.h=setTimeout(()=>el.classList.remove('on'),2400);}
function setConn(t,isErr){const el=$('connStatus');el.textContent=t||'';el.classList.toggle('err',!!isErr);}
function scrollBottom(){const L=$('list');L.scrollTop=L.scrollHeight;}

function openModal(o){
  modalCb=o;$('mTitle').textContent=o.title;$('mBody').textContent=o.body;
  $('mYes').textContent=o.yes;$('mNo').textContent=o.no;$('modal').classList.remove('hide');
}
function closeModal(){modalCb=null;$('modal').classList.add('hide');}
async function respond(fn,okMsg){
  try{await fn();if(okMsg)toast(okMsg);}catch(e){toast(e.message);}
  finally{st.shownReq=null;st.shownDisc=null;poll();}
}
function showReq(r){
  openModal({kind:'req',title:'连接申请',body:`${r.from} 用户请求与你建立连接。`,yes:'确认连接',no:'取消',
    onYes:()=>respond(()=>API.respondRequest(r.id,true),'已建立连接'),
    onNo:()=>respond(()=>API.respondRequest(r.id,false),'已拒绝连接申请')});
}
function showDisc(x){
  openModal({kind:'disc',title:'解除连接申请',body:'对方申请解除连接。同意后双方将获得新的 UID，并返回连接页面。',yes:'同意',no:'拒绝',
    onYes:()=>respond(()=>API.respondDisconnect(x.id,true),'已解除连接'),
    onNo:()=>respond(()=>API.respondDisconnect(x.id,false),'已保持原连接')});
}

/* 消息渲染 */
function addMsg(m,prepend){
  if(st.ids.has(m.id))return;st.ids.add(m.id);
  const L=$('list'),me=m.from===st.uid;
  const el=document.createElement('div');
  el.className='msg '+(me?'me':'peer')+(prepend?'':' pop');
  el.dataset.id=m.id;
  const b=document.createElement('div');b.className='bub';b.textContent=m.text;
  const t=document.createElement('div');t.className='t';t.textContent=fmtT(m.t);
  el.append(b,t);
  if(prepend){L.insertBefore(el,document.querySelector('#list .msg'));return;}
  const near=L.scrollHeight-L.scrollTop-L.clientHeight<140;
  L.appendChild(el);
  if(me||near)scrollBottom();
}
async function openChat(){
  show('scr-chat');
  $('peerName').textContent=st.peer||'对方';
  $('peerAv').textContent=(st.peer||'?').slice(-2);
  document.querySelectorAll('#list .msg').forEach(n=>n.remove());
  st.ids=new Set();
  try{
    const r=await API.messages(st.roomId,{limit:30});
    st.hasMore=r.hasMore;$('more').classList.toggle('hide',!st.hasMore);
    r.items.forEach(m=>addMsg(m));scrollBottom();
  }catch(e){toast(e.message);}
}
async function loadOlder(){
  if(!st.hasMore||st.loadingOlder||!st.roomId)return;
  st.loadingOlder=true;
  try{
    const first=document.querySelector('#list .msg');
    const r=await API.messages(st.roomId,{before:first?first.dataset.id:undefined,limit:30});
    st.hasMore=r.hasMore;$('more').classList.toggle('hide',!st.hasMore);
    const L=$('list'),h=L.scrollHeight;
    r.items.slice().reverse().forEach(m=>addMsg(m,true));
    L.scrollTop+=L.scrollHeight-h;
  }catch(e){toast(e.message);}
  finally{st.loadingOlder=false;}
}
async function doSend(){
  const inp=$('inp'),v=inp.value.trim();
  if(!v||!st.roomId)return;
  inp.value='';
  try{const m=await API.send(st.roomId,v);addMsg(m);scrollBottom();}
  catch(e){inp.value=v;toast('发送失败：'+e.message);}
}
async function pollChat(){
  const r=await API.messages(st.roomId,{limit:200});
  r.items.forEach(m=>addMsg(m));
  const o=await API.online(st.roomId);
  $('online').textContent=`${o.online}/${o.total}`;
}

/* 轮询：身份、连接状态、申请、新消息 */
async function poll(){
  if(busy)return;busy=true;
  try{
    const s=await API.status();
    if(st.netErr){st.netErr=false;toast('网络已恢复');}
    if(st.uid!==s.uid){
      const had=!!st.uid;st.uid=s.uid;
      $('myUid').textContent=s.uid;$('setMy').textContent=s.uid;
      if(had)toast('身份已更新，新的 UID 已生成');
    }
    if(s.roomId){
      if(st.roomId!==s.roomId){
        st.roomId=s.roomId;st.peer=s.peerUid;st.hadOut=false;
        await openChat();toast('已连接');
      }
      st.peer=s.peerUid;
      await pollChat();
    }else if(st.roomId){
      st.roomId=null;st.peer=null;st.hadOut=false;show('scr-connect');toast('连接已解除');
    }
    if(!s.roomId){
      if(s.outgoing){st.hadOut=true;setConn('已发送申请，等待对方确认…');}
      else if(st.hadOut){st.hadOut=false;setConn('');}
      $('connectBtn').disabled=!$('peer').value.trim()||st.hadOut;
    }
    if(s.rejected)toast('对方拒绝了连接申请');
    $('disconnectBtn').disabled=!!s.discOut;
    $('setStatus').textContent=s.discOut?'等待对方同意解除连接…':'';
    if(s.discRejected)toast('对方拒绝了解除连接，保持原连接');
    if(s.incoming){if(s.incoming.id!==st.shownReq&&!modalCb){st.shownReq=s.incoming.id;showReq(s.incoming);}}
    else if(modalCb&&modalCb.kind==='req')closeModal();
    if(s.disc){if(s.disc.id!==st.shownDisc&&!modalCb){st.shownDisc=s.disc.id;showDisc(s.disc);}}
    else if(modalCb&&modalCb.kind==='disc')closeModal();
  }catch(e){
    if(!st.netErr){st.netErr=true;toast('网络异常，恢复后将自动重连');}
  }finally{busy=false;}
}

function bind(){
  $('copyBtn').onclick=async()=>{
    try{await navigator.clipboard.writeText(st.uid);toast('UID 已复制');}
    catch(e){toast('复制失败，请长按 UID 手动复制');}
  };
  $('peer').oninput=()=>{$('connectBtn').disabled=!$('peer').value.trim()||st.hadOut;};
  $('peer').onkeydown=e=>{if(e.key==='Enter'&&!$('connectBtn').disabled)$('connectBtn').click();};
  $('connectBtn').onclick=async()=>{
    const target=$('peer').value.trim().toUpperCase();
    try{
      await API.connect(target);
      st.hadOut=true;$('connectBtn').disabled=true;
      setConn('已发送申请，等待对方确认…');
    }catch(e){setConn(e.message,true);}
  };
  $('send').onclick=doSend;
  $('inp').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)doSend();};
  $('list').onscroll=()=>{if($('list').scrollTop<40)loadOlder();};
  $('more').onclick=loadOlder;
  $('gear').onclick=()=>{
    const g=$('gear').querySelector('svg');
    if(g){g.classList.remove('spin');void g.getBoundingClientRect();g.classList.add('spin');}
    $('setMy').textContent=st.uid||'—';$('setPeer').textContent=st.peer||'—';
    setTimeout(()=>show('scr-settings'),150);
  };
  $('back').onclick=()=>show('scr-chat');
  $('disconnectBtn').onclick=()=>openModal({
    title:'解除连接',body:'确定要向对方发送解除连接申请吗？需要对方同意后才会解除。',yes:'发送申请',no:'取消',
    onYes:async()=>{
      try{await API.requestDisconnect();toast('已发送解除申请，等待对方同意');poll();}
      catch(e){toast(e.message);}
    }
  });
  $('mYes').onclick=async()=>{const o=modalCb;closeModal();if(o&&o.onYes)await o.onYes();};
  $('mNo').onclick=async()=>{const o=modalCb;closeModal();if(o&&o.onNo)await o.onNo();};
  window.addEventListener('online',()=>poll());
  window.addEventListener('offline',()=>toast('网络已断开，恢复后自动重连'));
}

async function init(){
  $('mode').textContent=CONFIG.MODE==='mock'?'测试模式（本地模拟数据）':'已接入后端';
  $('gear').innerHTML=GEAR;
  bind();
  try{const me=await API.identity();st.uid=me.uid;$('myUid').textContent=me.uid;}
  catch(e){toast(e.message);}
  await poll();
  setInterval(poll,1000);
}
document.addEventListener('DOMContentLoaded',init);

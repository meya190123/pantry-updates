/* Pantry v1.3: account-scoped cache and authenticated Supabase REST sync. */
(() => {
'use strict';
const URL_ROOT='https://uyymyqwbvhxvfwtolgdr.supabase.co';
const API_KEY='sb_publishable_EH-vpP7Whr1rLtiis5WjmA_avcTwBDY';
const SESSION='pantry-v13-session';
const $=id=>document.getElementById(id);
const copy=x=>JSON.parse(JSON.stringify(x));
const stable=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
const same=(a,b)=>stable(a)===stable(b);
const rowKey=r=>JSON.stringify([r.record_type,r.record_id]);
const mapRows=a=>new Map(a.map(r=>[rowKey(r),r]));
const clean=r=>({record_type:r.record_type,record_id:r.record_id,data:r.data,deleted:!!r.deleted});
let adapter, session=null, store=null, rows=new Map(), pending=new Map(), lastView=new Map(), hasCache=false, active=false, busy=false, syncTask=null, timer, mode='login', releaseLock=null;
let lastSync=0, lastAutoSlot=-1, autoChecking=false, serverRows=new Map(), bases=new Map(), conflicts=new Map(), refreshTask=null, lastAttempt=0;
const SYNC_PREF='pantry-v132-sync';
const cap=window.Capacitor, native=!!cap?.isNativePlatform?.();
// Korea is UTC+09:00 year round; epoch-hour boundaries also fall on KST :00.
const hourSlot=(t=Date.now())=>Math.floor((t+9*3600000)/3600000);
let prefs={auto:true,wifi:false};
try{const v=JSON.parse(localStorage.getItem(SYNC_PREF)||'null');if(v){prefs={auto:v.auto!==false,wifi:native&&v.wifi===true};}}catch{}
function controls(){const a=$('syncAuto'),w=$('syncWifi');a.checked=prefs.auto;w.checked=prefs.wifi;$('syncWifiRow').hidden=!native;$('syncKeepLocal').hidden=!conflicts.size;$('syncUseServer').hidden=!conflicts.size;$('syncConflictText').textContent=conflicts.size?'동시에 수정된 항목 '+conflicts.size+'개: '+[...conflicts].slice(0,6).map(([k,r])=>pending.get(k)?.data?.name||r?.data?.name||({'category':'분류','location':'보관 장소','correction':'이름 보정','shopping':'장보기','ingredient':'식재료'}[pending.get(k)?.record_type]||'항목')).join(', ')+'. 사용할 내용을 선택하세요.':'';}
function savePrefs(){prefs={auto:$('syncAuto').checked,wifi:native&&$('syncWifi').checked};try{localStorage.setItem(SYNC_PREF,JSON.stringify(prefs));}catch{}controls();if(prefs.auto){schedule();void maybeAuto();}else{clearTimeout(timer);status(queuePrefix()+'자동 동기화 꺼짐');}}
function queuePrefix(){return pending.size?'기기 저장 · '+pending.size+'건 대기 · ':'';}
function autoAllowed(){return prefs.auto&&!document.hidden;}
async function networkOK(){if(navigator.onLine===false){status(queuePrefix()+'오프라인');return false;}if(prefs.wifi){try{if(cap.isPluginAvailable&&!cap.isPluginAvailable('Network'))throw Error('Network unavailable');const n=await (cap.Plugins?.Network||cap.registerPlugin('Network')).getStatus();if(!n.connected||n.connectionType!=='wifi'){status(queuePrefix()+'Wi-Fi 연결 대기');return false;}}catch{status(queuePrefix()+'Wi-Fi 상태 확인 실패');return false;}}return true;}
async function checkNetwork(){if(!await networkOK())throw new Error('network_policy');}
function updateConflictUI(){if($('syncConflictText'))controls();}

class ApiError extends Error {constructor(status,msg){super(msg);this.status=status;}}
async function request(path,{method='GET',body,token,headers={}}={}){
  const response=await fetch(URL_ROOT+path,{method,cache:'no-store',credentials:'omit',headers:{apikey:API_KEY,...(token?{Authorization:'Bearer '+token}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(18000)});
  const raw=await response.text(); let data=null;try{data=raw?JSON.parse(raw):null;}catch{}
  if(!response.ok)throw new ApiError(response.status,data?.error_description||data?.message||data?.msg||(typeof data?.error==='string'?data.error:'서버 응답 오류 ('+response.status+')'));
  return data;
}
function jwt(token){try{let s=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(s.padEnd(Math.ceil(s.length/4)*4,'=')));}catch{throw Error('로그인 정보가 올바르지 않습니다.');}}
function sessionFrom(d,username){const p=jwt(d.access_token);if(!/^[0-9a-f-]{36}$/i.test(p.sub||'')||!d.refresh_token||!Number.isFinite(p.exp))throw Error('로그인 정보가 올바르지 않습니다.');return {username,uid:p.sub,access_token:d.access_token,refresh_token:d.refresh_token,exp:p.exp};}
const cacheKey=()=>`pantry-v13-data:${session.uid}`;
function status(s){$('cloudStatus').textContent=s;$('cloudStatusDetail').textContent=s;}
function setMessage(s){$('authMessage').textContent=s;}
function displayError(e){if(e instanceof ApiError)return e.message;return '서버 연결 실패. 인터넷을 확인하세요.';}
function saveSession(){store.setItem(SESSION,JSON.stringify(session));}
function loadSession(){for(const s of [localStorage,sessionStorage]){try{let x=JSON.parse(s.getItem(SESSION)||'null');if(x){const valid=sessionFrom(x,x.username);if(valid.uid!==x.uid)continue;store=s;return valid;}}catch{}}return null;}
function persist(){if(!session)throw Error('로그인이 필요합니다.');localStorage.setItem(cacheKey(),JSON.stringify({rows:[...rows.values()],pending:[...pending.values()],bases:[...bases.entries()],serverRows:[...serverRows.values()],lastSync,lastAutoSlot}));}
function loadCache(){rows=new Map();pending=new Map();lastView=new Map();serverRows=new Map();bases=new Map();conflicts=new Map();hasCache=false;lastSync=0;lastAutoSlot=-1;updateConflictUI();try{let x=JSON.parse(localStorage.getItem(cacheKey())||'null');if(x&&Array.isArray(x.rows)&&Array.isArray(x.pending)){rows=mapRows(x.rows.map(clean));pending=mapRows(x.pending.map(clean));serverRows=mapRows(Array.isArray(x.serverRows)?x.serverRows:x.rows.filter(r=>!pending.has(rowKey(r))).map(clean));bases=new Map(Array.isArray(x.bases)?x.bases:[]);lastSync=x.lastSync||0;lastAutoSlot=Math.max(Number.isFinite(x.lastAutoSlot)?x.lastAutoSlot:-1,lastSync?hourSlot(lastSync):-1);hasCache=true;}}catch{}}
function getState(){const defaults=adapter.fresh();const values=[...rows.values()].filter(r=>!r.deleted);const list=(type,defaultValue)=>{let r=values.find(r=>r.record_type===type&&r.record_id==='list');return Array.isArray(r?.data?.values)&&r.data.values.length?r.data.values.slice():defaultValue;};const items=values.filter(r=>r.record_type==='ingredient').map(r=>r.data);const shopping=values.filter(r=>r.record_type==='shopping').map(r=>r.data);const categories=list('category',defaults.categories),places=list('location',defaults.places);for(const i of items){if(!categories.includes(i.category))categories.push(i.category);if(!places.includes(i.place))places.push(i.place);}const corrections=values.filter(r=>r.record_type==='correction'&&typeof r.data?.name==='string').map(r=>[r.record_id,r.data.name]);return {state:{version:1,items,shopping,categories,places},corrections};}
function flatten({state,corrections}){let a=[{record_type:'category',record_id:'list',data:{values:state.categories},deleted:false},{record_type:'location',record_id:'list',data:{values:state.places},deleted:false}];for(const [type,list] of [['ingredient',state.items],['shopping',state.shopping]])for(const data of list)a.push({record_type:type,record_id:data.id,data,deleted:false});for(const [original,name] of corrections)a.push({record_type:'correction',record_id:original,data:{name},deleted:false});return mapRows(copy(a));}
function apply(){const next=getState();adapter.set(next);lastView=flatten(adapter.get());}
function changed(next){if(!active||!session)return false;const now=flatten(next),oldRows=new Map(rows),oldPending=new Map(pending),oldBases=new Map(bases);
 function stage(k,r){if(!pending.has(k)){const seen=oldRows.get(k)||((serverRows.get(k)?.deleted)?serverRows.get(k):null);bases.set(k,seen?clean(seen):null);}pending.set(k,r);}
 for(const [k,r] of now)if(!same(r,lastView.get(k))){rows.set(k,r);stage(k,r);}
 for(const [k,r] of lastView)if(!now.has(k)){const tomb={...r,data:{},deleted:true};rows.delete(k);stage(k,tomb);}
 try{persist();}catch(e){rows=oldRows;pending=oldPending;bases=oldBases;status('기기 저장 실패 · 저장 공간 확인');return false;}lastView=now;status(queuePrefix()+(prefs.auto?'저장됨':'자동 동기화 꺼짐'));return true;}
function schedule(){clearTimeout(timer);if(!active||!prefs.auto)return;const now=Date.now(),delay=3600000-(now%3600000);timer=setTimeout(()=>{schedule();void maybeAuto();},delay);}
async function maybeAuto(){
 if(autoChecking||syncTask||!active||!autoAllowed()||paused()||navigator.onLine===false||lastAutoSlot>=hourSlot())return;
 autoChecking=true;const own=session;
 try{
  if(!await networkOK()||session!==own||!active||!autoAllowed()||paused()||syncTask||lastAutoSlot>=hourSlot())return;
  lastAutoSlot=hourSlot();try{persist();}catch{} await sync();
 }finally{autoChecking=false;}
}
function paused(){return !!document.querySelector('dialog[open]')||!!document.querySelector('#items input[type=range]:active');}
async function refreshImpl(force=false){if(!force&&session.exp*1000>Date.now()+90000)return;let d;try{d=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token}});}catch(e){if([400,401,403].includes(e.status))throw new ApiError(401,'refresh session expired');throw e;}const next=sessionFrom(d,session.username);if(next.uid!==session.uid)throw new ApiError(401,'계정을 다시 확인해 주세요.');session=next;saveSession();}
async function refresh(force=false){if(refreshTask)return refreshTask;refreshTask=refreshImpl(force).finally(()=>{refreshTask=null;});return refreshTask;}
async function dataRequest(path,opts={}){await checkNetwork();try{return await request(path,{...opts,token:session.access_token});}catch(e){if(e.status!==401)throw e;await checkNetwork();await refresh(true);await checkNetwork();return request(path,{...opts,token:session.access_token});}}
async function pull(){const result=[];for(let offset=0;;offset+=500){const page=await dataRequest('/rest/v1/pantry_records?select=record_type,record_id,data,deleted,updated_at&order=record_type.asc,record_id.asc&limit=500&offset='+offset);if(!Array.isArray(page))throw Error('저장된 데이터를 읽지 못했습니다.');result.push(...page.map(r=>({...clean(r),updated_at:r.updated_at})));if(page.length<500)break;}return mapRows(result);}
function unlock(){if(releaseLock){releaseLock();releaseLock=null;}}
async function lock(){if(!navigator.locks?.request)return true;return new Promise(resolve=>{navigator.locks.request('pantry-v13-single-window',{ifAvailable:true},async l=>{if(!l){resolve(false);return;}resolve(true);await new Promise(r=>releaseLock=r);}).catch(()=>resolve(false));});}
function showApp(){const already=active;active=true;document.documentElement.classList.add('account-active');$('authScreen').hidden=true;$('cloudUser').textContent=session.username;$('cloudAccountName').textContent=session.username;if(!already&&!conflicts.size)status(pending.size?'동기화 대기 '+pending.size+'건':lastSync?'동기화 완료 · '+new Date(lastSync).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Seoul'}):'연결 확인 중');}
function hideApp(){clearTimeout(timer);active=false;document.documentElement.classList.remove('account-active');$('authScreen').hidden=false;for(const d of document.querySelectorAll('dialog[open]'))d.close();adapter?.clear();}
function clearSession(){try{localStorage.removeItem(SESSION);sessionStorage.removeItem(SESSION);}catch{}session=null;store=null;conflicts.clear();updateConflictUI();}
function requireLogin(message){clearTimeout(timer);hideApp();clearSession();unlock();setMessage(message);}
// Compare each queued change to the last server snapshot. Conditional PATCH prevents
// overwriting a concurrent edit between reading and writing. Conflicts remain queued.
function equivalent(a,b){return a===null||b===null?a===b:same(clean(a),clean(b));}
function filterEq(v){return encodeURIComponent('eq.'+v);}
async function writeOne(r,remote){const timestamp=new Date(Math.max(Date.now(),remote?.updated_at?Date.parse(remote.updated_at)+1:0)).toISOString();const body={...r,user_id:session.uid,updated_at:timestamp};
 if(!remote){try{const out=await dataRequest('/rest/v1/pantry_records',{method:'POST',headers:{Prefer:'return=representation'},body});return Array.isArray(out)&&out.length===1?out[0]:null;}catch(e){if(e.status===409)return null;throw e;}}
 if(!remote.updated_at)throw Error('서버 수정 시간 확인 실패');
 const q='?user_id='+filterEq(session.uid)+'&record_type='+filterEq(r.record_type)+'&record_id='+filterEq(r.record_id)+'&updated_at='+filterEq(remote.updated_at);
 const out=await dataRequest('/rest/v1/pantry_records'+q,{method:'PATCH',headers:{Prefer:'return=representation'},body:{data:r.data,deleted:r.deleted,updated_at:timestamp}});
 return Array.isArray(out)&&out.length===1?out[0]:null;
}
function acknowledged(k,sent,remote){serverRows.set(k,remote);if(same(pending.get(k),sent)){pending.delete(k);bases.delete(k);}else if(pending.has(k)){bases.set(k,clean(remote));}conflicts.delete(k);persist();}
function overlay(remote){const merged=new Map([...remote].filter(([,r])=>!r.deleted).map(([k,r])=>[k,clean(r)]));for(const [k,r] of pending){if(r.deleted)merged.delete(k);else merged.set(k,r);}return merged;}
async function syncImpl({initial=false,manual=false,force=false}={}){if(!session||(!initial&&!active))return false;if(!initial&&!force&&paused())return false;if(!initial&&!manual&&!force&&!autoAllowed())return false;lastAttempt=Date.now();if(!await networkOK()){if(initial&&!hasCache)setMessage('인터넷 또는 Wi-Fi 연결을 확인하세요.');return false;}lastAutoSlot=Math.max(lastAutoSlot,hourSlot());status('동기화 중…');try{await refresh();let remote=await pull();serverRows=remote;conflicts.clear();const sent=[...pending.entries()].map(([k,r])=>[k,copy(r)]);
 for(const [k,r] of sent){const actual=remote.get(k)||null,base=bases.has(k)?bases.get(k):null;
  if(actual&&equivalent(actual,r)){acknowledged(k,r,actual);continue;}
  if(!actual&&r.deleted){if(same(pending.get(k),r)){pending.delete(k);bases.delete(k);}continue;}
  if(!equivalent(base,actual)){conflicts.set(k,actual);continue;}
  const saved=await writeOne(r,actual);if(!saved){conflicts.set(k,actual);continue;}remote.set(k,saved);acknowledged(k,r,saved);
 }
 if(sent.length)remote=await pull();serverRows=remote;
 for(const k of [...conflicts.keys()])conflicts.set(k,remote.get(k)||null);
 if(active&&paused()&&!initial&&!force){persist();updateConflictUI();status(queuePrefix()+'화면을 닫으면 갱신');return false;}const prior=rows;rows=overlay(remote);try{const next=getState();adapter.validate(next.state);lastSync=Date.now();persist();hasCache=true;if(initial||!same([...prior.entries()].sort(),[...rows.entries()].sort()))apply();}catch(e){rows=prior;throw e;}
 updateConflictUI();status(conflicts.size?queuePrefix()+'동시 수정 확인 필요':pending.size?queuePrefix()+'동기화 대기':'동기화 완료 · '+new Date(lastSync).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Seoul'}));return !conflicts.size;
 }catch(e){if([400,401,403].includes(e.status)&&/refresh|session|jwt|token|계정을 다시/i.test(e.message)){requireLogin('로그인 시간이 만료되었습니다. 다시 로그인하세요.');return false;}status(queuePrefix()+(e.message==='network_policy'?'연결 대기':e instanceof ApiError?'동기화 오류 ('+e.status+')':'오프라인 또는 연결 오류'));if(initial&&!hasCache)setMessage('데이터를 불러오지 못했습니다. '+displayError(e));updateConflictUI();return false;}}
function sync(opts={}){if(syncTask)return syncTask;syncTask=syncImpl(opts).finally(()=>{syncTask=null;});return syncTask;}
async function resolveConflicts(local){if(!conflicts.size||syncTask)return;if(!confirm(local?'충돌한 항목을 이 기기의 내용으로 저장할까요? 다른 기기의 변경이 교체됩니다.':'충돌한 항목을 서버의 내용으로 바꿀까요? 이 기기의 해당 변경은 취소됩니다.'))return;const before={rows,pending:new Map(pending),bases:new Map(bases),conflicts:new Map(conflicts)};for(const [k,r] of conflicts){if(local)bases.set(k,r?clean(r):null);else{pending.delete(k);bases.delete(k);}}conflicts.clear();rows=overlay(serverRows);try{persist();}catch{({rows,pending,bases,conflicts}=before);status('기기 저장 실패. 충돌은 해결되지 않았습니다.');return;}apply();updateConflictUI();await sync({manual:true});}
async function activate(s,manualLogin=false){
 session=s;loadCache();
 if(hasCache){apply();showApp();schedule();if(!manualLogin){if(prefs.auto)void maybeAuto();else status(queuePrefix()+'자동 동기화 꺼짐');return;}}
 const ok=await sync({initial:true});
 if(!session)return;
 if(ok||hasCache){showApp();schedule();}else{hideApp();clearSession();unlock();}
}
function setMode(m){mode=m;$('authTitle').textContent=m==='login'?'로그인':'회원가입';$('authSubtitle').hidden=true;$('authSubtitle').textContent='';$('authConfirmRow').hidden=m!=='signup';$('authConfirm').required=m==='signup';$('authRememberRow').hidden=m!=='login';$('authSubmit').textContent=m==='login'?'로그인':'가입하기';$('authSwitch').textContent=m==='login'?'회원가입':'로그인';$('recoverOpen').hidden=m!=='login';$('authPassword').autocomplete=m==='login'?'current-password':'new-password';$('authPassword').value='';$('authConfirm').value='';$('authInvite').value='';$('authInviteRow').hidden=true;$('authInvite').required=false;if(m==='signup')request('/functions/v1/pantry-auth',{method:'POST',body:{action:'health'}}).then(d=>{if(mode==='signup'&&d?.inviteRequired===true){$('authInviteRow').hidden=false;$('authInvite').required=true;}}).catch(()=>{});setMessage('');}
async function submit(e){e.preventDefault();if(busy)return;const username=$('authUsername').value.trim().toLowerCase(),password=$('authPassword').value;if(!/^[a-z0-9_]{3,20}$/.test(username)){setMessage('아이디는 영문·숫자·밑줄 3~20자로 입력해 주세요.');return;}if(password.length<6||password.length>64){setMessage('비밀번호는 6~64자로 입력해 주세요.');return;}if(mode==='signup'&&password!==$('authConfirm').value){setMessage('비밀번호 확인이 일치하지 않습니다.');return;}busy=true;$('authSubmit').disabled=true;$('authSwitch').disabled=true;setMessage('서버 연결 중…');try{if(mode==='signup'){await request('/functions/v1/pantry-auth',{method:'POST',body:{action:'signup',username,password,invite:$('authInvite').value}});setMode('login');setMessage('회원가입 완료. 로그인하세요.');return;}if(!await lock())throw new ApiError(409,'다른 탭에서 앱을 사용 중입니다. 기존 탭을 닫아 주세요.');const d=await request('/functions/v1/pantry-auth',{method:'POST',body:{action:'login',username,password}});const next=sessionFrom(d,username);localStorage.removeItem(SESSION);sessionStorage.removeItem(SESSION);store=$('authRemember').checked?localStorage:sessionStorage;session=next;saveSession();$('authPassword').value='';setMessage('식재료를 불러오는 중…');await activate(next,true);}catch(e){if(!active){clearSession();unlock();}setMessage(displayError(e));}finally{busy=false;$('authSubmit').disabled=false;$('authSwitch').disabled=false;}}
async function logout(){if(!session||busy)return;busy=true;$('cloudLogout').disabled=true;try{if(prefs.auto&&pending.size)await sync({manual:true});if(!session)return;if(pending.size&&!confirm('아직 동기화하지 않은 변경이 '+pending.size+'건 있습니다. 이 기기에 보관하며 같은 계정으로 다시 로그인하면 동기화할 수 있습니다. 로그아웃할까요?'))return;if(!confirm('로그아웃할까요? 서버에 저장된 식재료는 유지됩니다.'))return;const key=cacheKey(),keepPending=pending.size>0;clearTimeout(timer);hideApp();try{await request('/auth/v1/logout?scope=local',{method:'POST',token:session.access_token});}catch{}try{if(!keepPending)localStorage.removeItem(key);}catch{}clearSession();unlock();setMode('login');$('authUsername').value='';setMessage('로그아웃했습니다.');}finally{busy=false;$('cloudLogout').disabled=false;}}
async function init(a){adapter=a;$('authForm').addEventListener('submit',submit);$('authSwitch').onclick=()=>setMode(mode==='login'?'signup':'login');$('authShow').onclick=()=>{const p=$('authPassword');p.type=p.type==='password'?'text':'password';$('authConfirm').type=p.type;$('authShow').textContent=p.type==='password'?'보기':'숨기기';};$('cloudLogout').onclick=logout;$('cloudSync').onclick=()=>sync({manual:true});controls();for(const k of ['syncAuto','syncWifi'])$(k).onchange=savePrefs;$('syncKeepLocal').onclick=()=>resolveConflicts(true);$('syncUseServer').onclick=()=>resolveConflicts(false);setMode('login');window.addEventListener('online',()=>{schedule();void maybeAuto();});window.addEventListener('offline',()=>status(queuePrefix()+'오프라인'));document.addEventListener('visibilitychange',()=>{if(!document.hidden){schedule();void maybeAuto();}});document.addEventListener('close',()=>{void maybeAuto();},true);window.addEventListener('storage',e=>{if(e.key===SESSION&&store===localStorage&&session&&!e.newValue){hideApp();session=null;unlock();setMessage('다른 창에서 로그아웃됐어요.');}});setInterval(()=>{void maybeAuto();},30000);const old=loadSession();if(old){busy=true;$('authSubmit').disabled=true;$('authSwitch').disabled=true;setMessage('저장된 로그인 확인 중…');try{if(!await lock()){setMessage('다른 탭에서 앱을 사용 중입니다. 기존 탭을 닫고 새로고침하세요.');return;}await activate(old);}catch(e){requireLogin(displayError(e));}finally{busy=false;$('authSubmit').disabled=false;$('authSwitch').disabled=false;}}}
// Account management calls only the protected server function. Never embed an admin key.
async function accountCall(action,body={},authenticated=true){
 if(authenticated){if(!session||!active)throw Error('로그인이 필요합니다.');await refresh();}
 return request('/functions/v1/pantry-account',{method:'POST',body:{action,...body},...(authenticated?{token:session.access_token}:{})});
}
async function accountExit(message){
 const key=session?cacheKey():null;clearTimeout(timer);if(syncTask)await syncTask.catch(()=>{});clearTimeout(timer);hideApp();try{if(key)localStorage.removeItem(key);}catch{}clearSession();unlock();setMode('login');$('authUsername').value='';setMessage(message);
}
async function accountFlush(){if(!session||!active)throw Error('로그인이 필요합니다.');if(syncTask)await syncTask;if(pending.size){if(!prefs.auto)throw Error('자동 동기화가 꺼져 있습니다. 내 계정에서 먼저 동기화하세요.');await sync({force:true,manual:true});if(pending.size)throw Error('동기화하지 못한 데이터가 있습니다. 먼저 동기화하세요.');}if(!session||!active)throw Error('다시 로그인하세요.');}

window.PantryCloud={init,changed,accountCall,accountExit,accountFlush};
})();

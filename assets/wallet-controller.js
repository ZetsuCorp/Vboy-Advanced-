'use strict';
const vboyWallet=(()=>{
 const root=document.getElementById('wallet');
 const $=id=>root.querySelector('#'+id);
 const put=(id,value)=>{$(id).textContent=value};
 const owner='9NNkw2LLC9Xx9vxzTxfUj3hYvopMLNnfeL3A5uXjbJtT';
 const wallet='vboy-advanced-wallet';
 let tokenTotals=new Map();
 let asset=null,balances=null,rate=0,onLock=()=>{},onChange=()=>{};
 let token='',until=0,timer,version=0;
 const unlocked=()=>!!token&&until>Date.now();
 const message=(s)=>put('walletStatus',s);
 const check=(v,s)=>{if(!v)throw Error(s)};
 const dollars=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:Math.abs(value)<0.01?6:4});
 async function call(name,body){
  const current=version;
  const auth=window.VHouseAuth;
  // The unlock request already awaited initialization for this session.
  if(!body.goal||!unlocked())await auth.ready;
  check(current===version, "Wallet locked.");
  const options={body};
  if(name!=='vboy-lock'){
   check(unlocked(),'Unlock VBoy to continue.');
   options.headers={'x-vboy-unlock':token}
  }
  let answer;
  try{answer=await auth.getClient().functions.invoke(name,options)}
  catch(e){if(body.goal)e.uncertain=true;throw e}
  const {data,error}=answer;
  check(current===version, "Wallet locked.");
  if(error){let detail;try{detail=await error.context?.json()}catch{}
   const failure=Error(detail?.error||error.message);
   if(body.goal&&detail?.submitted!==false)failure.uncertain=true;
   throw failure}
  check(data&&!data.error,data?.error||'No response from VBoy.');return data
 }

 function show(open){
  $('unlock').hidden=open;
  for(const id of ['lock','records','walletGrid'])$(id).hidden=!open
 }
 function lock(){
  balances=null;rate=0;stop();delay=1000;pricedAt=0;$('tokens').replaceChildren();
  version++;clearTimeout(timer);token='';until=0;
  $('pin').value='';$('records').open=false;
  $('unlockBtn').disabled=false;
  for(const id of ['funds','walletLog','walletSOL','walletUSD'])put(id,'');
  show(false);message('Wallet locked.');onLock()
 }
 function displayBalance(){
  if(!balances)return;
  put('funds',owner.slice(0,5)+'…'+owner.slice(-5));
  put('walletSOL',balances.SOL+' SOL');
  put('walletUSD',rate>0?'≈ '+dollars(Number(balances.SOL)*rate):'USD unavailable')
 }
 const programs=['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
 let feed=null,retry,delay=1000,pricedAt=0;
 function decimal(n,d){
  const digits=String(n).padStart(d+1,'0');
  return d?(digits.slice(0,-d)+'.'+digits.slice(-d)).replace(/0+$/,'').replace(/[.]$/,''):digits
 }
 function stop(){
  clearTimeout(retry);
  const old=feed;feed=null;
  if(old){clearTimeout(old.deadline);old.ws?.close()}
 }
 function connect(){
  stop();
  if(!unlocked())return;
  const state=feed={},accounts=new Map(),subscriptions=new Map(),pending=new Map(),buffer=[];
  const current=()=>feed===state&&unlocked();
  let ws,sol,solSlot,base,sequence=0;
  function reconnect(){
   if(!current())return;
   stop();
   retry=setTimeout(connect,delay);delay=Math.min(30000,delay*2);
   balances=null;
   put('walletSOL','—');put('walletUSD','—');$('tokens').replaceChildren();
   onChange()
  }
  function publish(){
   const totals=new Map();
   for(const row of accounts.values()){
    if(!row.amount)continue;
    const prior=totals.get(row.mint);
    totals.set(row.mint,{raw:(prior?.raw??0n)+row.amount,d:row.d})
   }
   const next=Object.create(null);
   next.SOL=decimal(sol,9);
   if(asset)next[asset]='0';
   const lines=[];
   for(const [mint,{raw,d}] of totals){
    next[mint]=decimal(raw,d);
    const line=document.createElement('div');
    line.textContent=next[mint]+' · '+mint;
    lines.push(line)
   }
   if(balances?.SOL!==next.SOL&&Date.now()-pricedAt>30000)price();
   tokenTotals=totals;
   balances=next;
   $('tokens').replaceChildren(...lines);
   displayBalance();queueMicrotask(()=>{if(current())onChange()})
  }
  function subscribe(method,key,kind,config={}){
   const id=++sequence;
   pending.set(id,kind);
   ws.send(JSON.stringify({jsonrpc:'2.0',id,method,params:[key,{commitment:'confirmed',encoding:'jsonParsed',...config}]}))
  }
  // A closed account can stop matching the token program's owner filter.
  const watched=new Set();
  function tokenUpdate(key,account,slot,program){
   const old=accounts.get(key);
   if(slot<base[program]||slot<old?.slot)return false;
   const info=account?.data?.parsed?.info;
   if(!account||!account.lamports||info?.owner!==owner){
    if(!old)return false;
    accounts.set(key,{...old,amount:0n,slot});
    return old.amount!==0n
   }
   if(account.owner!==programs[program]||!info.mint||!info.tokenAmount)return false;
   const {amount,decimals:d}=info.tokenAmount;
   if(!/^\d+$/.test(amount)||!Number.isInteger(d)||d<0||d>255)throw Error();
   const raw=BigInt(amount);
   accounts.set(key,{program,mint:info.mint,amount:raw,d,slot});
   if(raw&&!watched.has(key)){
    watched.add(key);subscribe('accountSubscribe',key,{key,program})
   }
   return old?.amount!==raw||old?.mint!==info.mint
  }
  function apply(kind,{context:{slot},value}){
   if(!Number.isSafeInteger(slot))throw Error();
   if(kind==='SOL'){
    if(slot<solSlot)return false;
    const amount=value?.lamports??0;
    if(!Number.isSafeInteger(amount))throw Error();
    const changed=amount!==sol;sol=amount;solSlot=slot;
    return changed
   }
   if(kind.key)return tokenUpdate(kind.key,value,slot,kind.program);
   return tokenUpdate(value.pubkey,value.account,slot,kind.program)
  }
  async function snapshot(){
   const data=await call('vboy-holdings',{});
   if(!current())return;
   if(data.address!==owner||data.tokens?.length!==2||!Number.isSafeInteger(data.sol?.value))throw Error();
   if(base){
    apply('SOL',{context:data.sol.context,value:{lamports:data.sol.value}});
    data.tokens.forEach(({context,value},i)=>{
     if(context.slot<base[i])return;
     const seen=new Set(value.map(row=>row.pubkey));
     for(const [key,row] of accounts){
      if(row.program===i&&!seen.has(key))tokenUpdate(key,null,context.slot,i)
     }
     for(const row of value)tokenUpdate(row.pubkey,row.account,context.slot,i);
     base[i]=context.slot
    });
    publish();
    return
   }
   sol=data.sol.value;solSlot=data.sol.context.slot;
   base=data.tokens.map(t=>t.context.slot);
   data.tokens.forEach(({value},i)=>{
    for(const row of value)tokenUpdate(row.pubkey,row.account,base[i],i)
   });
   for(const event of buffer)apply(...event);
   buffer.length=0;
   state.refresh=snapshot;
   clearTimeout(state.deadline);delay=1000;
   publish()
  }
  try{ws=state.ws=new WebSocket('wss://solana-rpc.publicnode.com')}
  catch{return reconnect()}
  state.deadline=setTimeout(reconnect,30000);
  ws.onclose=ws.onerror=reconnect;
  ws.onopen=()=>{
   if(!current())return;
   subscribe('accountSubscribe',owner,'SOL');
   programs.forEach((key,program)=>subscribe('programSubscribe',key,{program},{filters:[{memcmp:{offset:32,bytes:owner}}]}))
  };
  ws.onmessage=e=>{
   if(!current())return;
   try{
    const msg=JSON.parse(e.data);
    if(msg.error){
     if(pending.get(msg.id)?.key){pending.delete(msg.id);return}
     return reconnect()
    }
    if(pending.has(msg.id)){
     if(!Number.isSafeInteger(msg.result))return reconnect();
     subscriptions.set(msg.result,pending.get(msg.id));pending.delete(msg.id);
     // Subscribe first so an update during the initial read cannot be missed.
     if(subscriptions.size===3)snapshot().catch(reconnect);
     return
    }
    const kind=subscriptions.get(msg.params?.subscription);
    if(!kind)return;
    const event=[kind,msg.params.result];
    if(!base)buffer.push(event);
    else if(apply(...event))publish()
   }catch{reconnect()}
  };
 }
 window.addEventListener('online',()=>{if(unlocked()&&!feed)connect()});
 async function price(){
  pricedAt=Date.now();
  const session=version;
  const value=await window.VHouseMarketData.solPrice().catch(()=>0);
  if(session!==version||!unlocked())return;
  if(Number.isFinite(value)&&value>0){rate=value;displayBalance();if(balances)onChange()}
  else setTimeout(()=>{if(session===version&&unlocked())price()},30000)
 }
 async function verifyTrade(receipt,session){
  let status=receipt.status,reason;
  for(const wait of [0,2000,4000,8000,16000]){
   if(status==='confirmed'||status==='failed')break;
   if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
   if(version!==session||!unlocked())return;
   try{({status,reason}=await call(wallet,{action:'verify-token',signature:receipt.signature}))}catch{}
  }
  if(version!==session||!unlocked())return;
  void refreshAfterTrade(session);
  return {status,reason}
 }
 async function refreshAfterTrade(session){
  if(feed?.refresh){
   try{await feed.refresh()}catch{if(version===session&&unlocked())connect()}
  }else if(!feed)connect()
 }
 // Phantom's Wallet Standard interface accepts serialized legacy and v0 transactions.
 let phantom;
 const register=(...wallets)=>{
  const candidate=wallets.find(w=>w.name==='Phantom'&&w.features?.['solana:signTransaction']&&w.features?.['standard:connect']);
  if(candidate)phantom=candidate;
  return ()=>{if(candidate&&phantom===candidate)phantom=undefined};
 };
 window.addEventListener('wallet-standard:register-wallet',event=>event.detail({register}));
 window.dispatchEvent(new CustomEvent('wallet-standard:app-ready',{detail:{register}}));

 async function submit(body){
  const session=version,provider=phantom;
  check(provider,'Open V Boy Advanced in a browser with Phantom enabled.');
  const current=()=>check(session===version&&unlocked(),'Wallet locked.');
  current();
  if(!provider.accounts.length)await provider.features['standard:connect'].connect();
  current();
  const account=provider.accounts.find(a=>a.address===owner);
  check(account,'In Phantom select the V Boy wallet '+owner+'.');
  const prepared=await call(wallet,{action:'prepare-phantom',order:body});
  const ready=()=>{
   current();
   check(provider.accounts.some(a=>a.address===owner),'Phantom account changed.');
   check(Date.now()<prepared.expiresAt,'Quote expired.');
  };
  ready();
  const transaction=Uint8Array.from(atob(prepared.transaction),c=>c.charCodeAt(0));
  const [result]=await provider.features['solana:signTransaction'].signTransaction({
   account,chain:'solana:mainnet',transaction
  });
  ready();
  check(result?.signedTransaction?.length,'Phantom returned no signed transaction.');
  const response=await call(wallet,{action:'submit-phantom',goal:body.goal,expiresAt:prepared.expiresAt,
   signedTransaction:btoa(String.fromCharCode(...result.signedTransaction))});
  check(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(response?.signature||''),'Wallet returned no valid signature.');
  return {...response,tokenDecimals:prepared.tokenDecimals,tokenAccount:prepared.tokenAccount,outcome:verifyTrade(response,session)}
 }
 async function history(){
  const current=version;
  const data=await call(wallet,{action:'history'});
  if(current!==version)return;
  check(unlocked()&&data.address===owner&&Array.isArray(data.history),'History unavailable.');
  const log=$('walletLog');log.replaceChildren();
  for(const row of data.history){
   const a=document.createElement('a');
   a.href='https://solscan.io/tx/'+encodeURIComponent(row.signature);
   a.target='_blank';a.rel='noopener noreferrer';
   a.textContent=[row.blockTime?new Date(row.blockTime*1000).toLocaleString():'',row.success?row.details?.type||'Confirmed':'Failed',row.details?.tokenChanges?.map(t=>t.amount+' '+t.symbol).join(' '),row.signature.slice(0,12)+'…'].join(' · ');
   log.append(a)
  }
  if(!data.history.length)log.textContent='No transactions found.';
  return data.history;
 }

 $('unlock').onsubmit=async e=>{
  e.preventDefault();if($('unlockBtn').disabled)return;
  const current=version;
  const pin=$('pin').value.toUpperCase();$('pin').value='';
  if(!/^\d{4}[A-Z]$/.test(pin))return message('Enter four digits and one letter.');
  $('unlockBtn').disabled=true;message('Verifying PIN…');
  try{
   const d=await call('vboy-lock',{pin});
   if(current!==version)return;
   check(d.unlock&&Number.isFinite(d.expiresAt)&&d.expiresAt>Date.now(),'Unlock unavailable.');
   clearTimeout(timer);
   token=d.unlock;until=d.expiresAt;
   timer=setTimeout(lock,until-Date.now());
   show(true);message('');connect();price()
  }catch(e){if(current===version)message(e.message)}
  finally{if(current===version)$('unlockBtn').disabled=false}
 };

 $('lock').onclick=lock;
 $('records').ontoggle=()=>{
  const current=version;
  if($('records').open)history().catch(e=>{if(current===version)put('walletLog',e.message)})
 };
 window.addEventListener('pagehide',lock);
 show(false);
 return {
  owner,unlocked,message,history,
  tradeFees:(signature,mint,side)=>call('vboy-trade-fees',{signature,mint,side}),
  get historyOpen(){return $('records').open},
  holding(mint){return balances&&tokenTotals.get(mint)},
  get balances(){return balances},get rate(){return rate},get session(){return version},
  bind(mint,locked,changed){
   asset=mint;onLock=locked;onChange=changed;
   if(balances&&mint&&balances[mint]===undefined)balances[mint]='0'
  },
  submit,
 }
})();

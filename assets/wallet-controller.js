'use strict';
const vboyWallet=(()=>{
 const root=document.getElementById('wallet');
 const $=id=>root.querySelector('#'+id);
 const put=(id,value)=>{$(id).textContent=value};
 const owner='9NNkw2LLC9Xx9vxzTxfUj3hYvopMLNnfeL3A5uXjbJtT';
 const wallet='vboy-advanced-wallet';
 let asset=null,balances=null,rate=0,onLock=()=>{},onRefresh=null;
 let token='',until=0,timer,version=0;
 const unlocked=()=>!!token&&until>Date.now();
 const message=(s)=>put('walletStatus',s);
 const check=(v,s)=>{if(!v)throw Error(s)};
 const dollars=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:Math.abs(value)<0.01?6:4});
 async function call(name,body){
  const current=version;
  const auth=window.VHouseAuth;await auth.ready;
  check(current===version, "Wallet locked.");
  const options={body};
  if(name!=='vboy-lock'){
   check(unlocked(),'Unlock VBoy to continue.');
   options.headers={'x-vboy-unlock':token}
  }
  const {data,error}=await auth.getClient().functions.invoke(name,options);
  // Keep a submitted order's signature available for verification after re-unlock.
  if(current!==version&&data?.signature&&(body.action==='buy-token'||body.action==='sell-token'))return {signature:data.signature};
  check(current===version, "Wallet locked.");
  if(error){let detail;try{detail=await error.context?.json()}catch{}
   const failure=Error(detail?.error||error.message);
   // Only explicit wallet rejections can release an order without a signature.
   failure.rejected=detail?.submitted===false||!!detail?.error&&[400,401,403,409].includes(error.context?.status);
   throw failure}
  check(data&&!data.error,data?.error||'No response from VBoy.');return data
 }

 function show(open){
  $('unlock').hidden=open;
  for(const id of ['lock','records','walletGrid'])$(id).hidden=!open
 }
 function lock(){
  stopLive();balances=null;rate=0;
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
 let trading=false,revision=0,stopLive=()=>{},onUpdate=()=>{};
 async function balance(background=false){
  const start=revision;
  const data=await call(wallet,{action:'evaluate',mint:asset});
  const keys=asset?['SOL',asset]:['SOL'];
  check(unlocked()&&data.address===owner&&keys.every(k=>typeof data.balances?.[k]==='string'&&/^\d+(\.\d+)?$/.test(data.balances[k])),'Wallet verification failed.');
  if(background&&(start!==revision||trading))return;
  revision++;
  balances=data.balances;
  displayBalance();
  return balances
 }
 async function receipt(signature){
  const item=await call(wallet,{action:'order-receipt',signature,mint:asset});
  check(item.signature===signature,'Receipt mismatch.');
  if(item.status==='confirmed'){
   const d=item.details;
   check(d?.tokenDataAvailable&&d.postSOL!=null&&d.postToken!=null,'Incomplete Solana receipt.');
   revision++;balances={SOL:d.postSOL,[asset]:d.postToken};
   displayBalance();if($('records').open)history().catch(()=>{})
  }
  return item
 }
 // Notifications only trigger a read through the authorized wallet.
 function startLive(){
  stopLive();
  const session=version;
  let socket,reconnect,queued,reading=false,again=false,pricing=false,connected=false,stopped=false;
  const live=()=>!stopped&&session===version&&unlocked();
  function queue(){
   if(!live()||queued)return;
   queued=setTimeout(()=>{queued=null;read()},100)
  }
  async function read(){
   if(!live())return;
   if(trading){if(!queued)queued=setTimeout(()=>{queued=null;read()},1000);return}
   if(reading){again=true;return}
   reading=true;
   try{
    const old=balances;
    const next=await balance(true);
    if(!live())return;
    if(!next){queue();return}
    onUpdate();
    if($('records').open&&(old?.SOL!==next.SOL||old?.[asset]!==next[asset]))history().catch(()=>{})
   }catch(e){if(live()&&!balances)message(e.message)}
   finally{reading=false;if(again){again=false;queue()}}
  }
  async function price(){
   if(!live()||pricing||trading)return;
   pricing=true;
   try{
    const value=await window.VHouseMarketData.solPrice();
    if(live()&&!trading&&Number.isFinite(value)&&value>0){
     rate=value;displayBalance();onUpdate()
    }
   }catch{}finally{pricing=false}
  }
  function connect(){
   if(!live())return;
   let ws;
   try{ws=socket=new WebSocket('wss://solana-rpc.publicnode.com')}
   catch{reconnect=setTimeout(connect,5000);return}
   const subs=new Set();
   ws.onopen=()=>{
    if(!live())return ws.close();
    const subscribe=(id,method,key,extra={})=>ws.send(JSON.stringify({jsonrpc:'2.0',id,method,
     params:[key,{commitment:'confirmed',encoding:'base64',...extra}]}));
    subscribe(1,'accountSubscribe',owner);
    if(asset){
     const filters=[{memcmp:{offset:0,bytes:asset}},{memcmp:{offset:32,bytes:owner}}];
     subscribe(2,'programSubscribe','TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',{filters});
     subscribe(3,'programSubscribe','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',{filters})
    }
   };
   ws.onmessage=({data})=>{
    if(!live()||ws!==socket)return;
    let m;try{m=JSON.parse(data)}catch{return}
    if(m.id&&Number.isInteger(m.result)){
     subs.add(m.result);connected=subs.size===(asset?3:1);queue()
    }else if(subs.has(m.params?.subscription))queue()
   };
   ws.onerror=()=>ws.close();
   ws.onclose=()=>{connected=false;if(live())reconnect=setTimeout(connect,3000)}
  }
  const wake=()=>{if(!document.hidden){queue();price()}};
  const fallback=setInterval(()=>{if(!connected||!balances)queue();if(!rate)price()},5000);
  const sync=setInterval(()=>{if(connected)queue();price()},15000);
  document.addEventListener('visibilitychange',wake);
  stopLive=()=>{
   stopped=true;clearInterval(sync);clearInterval(fallback);clearTimeout(reconnect);clearTimeout(queued);
   document.removeEventListener('visibilitychange',wake);socket?.close()
  };
  connect()
 }
 async function refresh(){
  const current=version;
  try{
   message('');
   if(onRefresh)return await onRefresh();
   await reload()
  }catch(e){if(current===version)message(e.message)}
 }
 async function reload(){
  const current=version;
  await balance();
  const value=await window.VHouseMarketData.solPrice();
  check(current===version&&unlocked(),'Wallet locked.');
  check(Number.isFinite(value)&&value>0,'SOL price unavailable.');
  rate=value;displayBalance()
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
   show(true);await refresh();if(current===version&&unlocked())startLive()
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
  owner,unlocked,message,balance,history,reload,
  get historyOpen(){return $('records').open},
  get balances(){return balances},get rate(){return rate},get session(){return version},
  bind(mint,locked,refreshOrders,updated){onUpdate=updated;asset=mint;onLock=locked;onRefresh=refreshOrders},
  controls(busy,checking){
   $('lock').disabled=busy;
   trading=busy||checking;
  },
  quote:body=>call('vboy-advanced-quote',body),
  buy:body=>call(wallet,body),
  sell:body=>call('vboy-advanced-sale',body),
  receipt
 }
})();

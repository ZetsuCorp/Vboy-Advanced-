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
  for(const id of ['refresh','lock','records','walletGrid'])$(id).hidden=!open
 }
 function lock(){
  stream?.close();stream=null;accounts.clear();
  balances=null;tokenAccounts={};rate=0;
  version++;clearTimeout(timer);token='';until=0;
  $('pin').value='';$('records').open=false;
  $('unlockBtn').disabled=$('refresh').disabled=false;
  for(const id of ['funds','walletLog','walletSOL','walletUSD'])put(id,'');
  show(false);message('Wallet locked.');onLock()
 }
 function displayBalance(){
  if(!balances)return;
  put('funds',owner.slice(0,5)+'…'+owner.slice(-5));
  put('walletSOL',balances.SOL+' SOL');
  put('walletUSD',rate>0?'≈ '+dollars(Number(balances.SOL)*rate):'USD unavailable')
 }
 // Account changes refresh the same wallet strings used by manual Refresh.
 let tokenAccounts={},stream,readId=0,appliedId=0,subscriptionId=0;
 const accounts=new Set();
 function subscribe(address){
  if(!address||accounts.has(address)||stream?.readyState!==WebSocket.OPEN)return;
  accounts.add(address);
  stream.send(JSON.stringify({jsonrpc:'2.0',id:++subscriptionId,method:'accountSubscribe',
   params:[address,{commitment:'confirmed',encoding:'base64'}]}))
 }
 function watchBalances(){
  if(!asset||stream||!unlocked())return;
  const ws=stream=new WebSocket('wss://solana-rpc.publicnode.com');
  ws.onopen=()=>{if(stream===ws)subscribe(owner)};
  ws.onmessage=async event=>{
   if(stream!==ws||!unlocked())return;
   try{
    const data=JSON.parse(event.data);
    if(data.error)throw Error(data.error.message);
    if(data.method!=='accountNotification'&&data.id===undefined)return;
    await balance();
    if(stream===ws)render()
   }catch(e){if(stream===ws)message(e.message)}
  };
  ws.onclose=()=>{if(stream===ws){stream=null;accounts.clear();message('Balance feed disconnected. Refresh wallet.')}}
 }
 async function balance(account){
  const id=++readId;
  const data=await call(wallet,{action:'evaluate',mint:asset});
  const keys=asset?['SOL',asset]:['SOL'];
  check(unlocked()&&data.address===owner&&keys.every(k=>typeof data.balances?.[k]==='string'&&/^\d+(\.\d+)?$/.test(data.balances[k])),'Wallet verification failed.');
  if(id>appliedId){
   appliedId=id;
   balances=data.balances;
   tokenAccounts=data.tokenAccounts||{};
   displayBalance();
   for(const address of Object.keys(tokenAccounts))subscribe(address)
  }
  return account?{...balances,accountRaw:tokenAccounts[account]}:balances
 }
 async function submit(body){
  const response=await call(body.action==='buy-token'?wallet:'vboy-advanced-sale',body);
  check(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(response?.signature||''),'Wallet returned no valid signature.');
  subscribe(response.tokenAccount);
  return response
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
  watchBalances();
  await balance();
  const value=await window.VHouseMarketData.solPrice();
  check(current===version&&unlocked(),'Wallet locked.');
  check(Number.isFinite(value)&&value>0,'SOL price unavailable.');
  rate=value;displayBalance();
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
   show(true);await refresh()
  }catch(e){if(current===version)message(e.message)}
  finally{if(current===version)$('unlockBtn').disabled=false}
 };

 $('lock').onclick=lock;
 $('refresh').onclick=refresh;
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
  bind(mint,locked,refreshOrders){asset=mint;onLock=locked;onRefresh=refreshOrders},
  controls(checking){
   $('refresh').disabled=checking;
  },
  submit,
 }
})();

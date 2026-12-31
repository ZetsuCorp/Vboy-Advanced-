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
  balances=null;rate=0;balanceRevision++;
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
 // Only use the public read endpoint when the unlocked wallet's balance RPC failed.
 async function backupBalances(mint){
  const config={commitment:'confirmed'};
  async function read(method,params){
   const response=await fetch('https://solana-rpc.publicnode.com',{
    method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
    signal:AbortSignal.timeout(6000),body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})
   });
   check(response.ok,'Balance read failed.');
   const data=await response.json();
   check(!data.error&&data.id===1&&data.result?.context,'Invalid balance response.');
   return data.result.value
  }
  const [sol,accounts]=await Promise.all([
   read('getBalance',[owner,config]),
   mint?read('getTokenAccountsByOwner',[owner,{mint},{...config,encoding:'jsonParsed'}]):[]
  ]);
  check(Number.isSafeInteger(sol)&&sol>=0&&Array.isArray(accounts),'Invalid wallet balances.');
  const tokenAccounts=Object.create(null);
  let total=0n,decimals;
  for(const row of accounts){
   const info=row.account?.data?.parsed?.info,amount=info?.tokenAmount;
   check(info?.owner===owner&&info.mint===mint&&typeof row.pubkey==='string'&&
    !(row.pubkey in tokenAccounts)&&typeof amount?.amount==='string'&&/^\d+$/.test(amount.amount)&&
    Number.isInteger(amount.decimals)&&amount.decimals>=0&&amount.decimals<=255&&
    (decimals===undefined||decimals===amount.decimals),'Invalid token balance.');
   decimals=amount.decimals;
   tokenAccounts[row.pubkey]=amount.amount;
   total+=BigInt(amount.amount)
  }
  function decimal(n,d){
   const digits=String(n).padStart(d+1,'0');
   return d?(digits.slice(0,-d)+'.'+digits.slice(-d)).replace(/0+$/,'').replace(/\.$/,''):digits
  }
  const result={SOL:decimal(sol,9)};
  if(mint)result[mint]=decimal(total,decimals??0);
  return {address:owner,balances:result,tokenAccounts}
 }
 // Share one Supabase read. An order invalidates any read started before submission.
 let reading=null,balanceRevision=0;
 async function readBalances(previous,session,revision,mint){
  if(previous)await previous.catch(()=>{});
  check(session===version&&unlocked(),'Wallet locked.');
  if(revision!==balanceRevision)return null;
  let data;
  try{data=await call(wallet,{action:'evaluate',mint})}
  catch(e){
   if(revision!==balanceRevision)return null;
   if(e.message!=='WALLET_BALANCE_UNAVAILABLE'||session!==version||!unlocked())throw e;
   try{data=await backupBalances(mint)}
   catch{
    if(revision!==balanceRevision)return null;
    throw Error('Wallet refresh failed. Displayed balances may be outdated.')
   }
  }
  if(revision!==balanceRevision)return null;
  const keys=mint?['SOL',mint]:['SOL'];
  check(unlocked()&&data.address===owner&&keys.every(k=>typeof data.balances?.[k]==='string'&&/^\d+(\.\d+)?$/.test(data.balances[k])),'Wallet verification failed.');
  balances=data.balances;
  displayBalance();
  return data
 }
 async function balance(account){
  if(!reading||reading.revision!==balanceRevision){
   const request={revision:balanceRevision};
   request.promise=readBalances(reading?.promise,version,balanceRevision,asset)
    .finally(()=>{if(reading===request)reading=null});
   reading=request
  }
  const data=await reading.promise;
  if(!data)return balances;
  return account?{...data.balances,accountRaw:data.tokenAccounts?.[account]}:data.balances
 }
 async function submit(body){
  const response=await call(body.action==='buy-token'?wallet:'vboy-advanced-sale',body);
  check(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(response?.signature||''),'Wallet returned no valid signature.');
  balanceRevision++;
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
  tradeFees:(signature,mint,side)=>call('vboy-trade-fees',{signature,mint,side}),
  get historyOpen(){return $('records').open},
  get balances(){return balances},get rate(){return rate},get session(){return version},
  bind(mint,locked,refreshOrders){if(asset!==mint)balanceRevision++;asset=mint;onLock=locked;onRefresh=refreshOrders},
  controls(checking){
   $('refresh').disabled=checking;
  },
  submit,
 }
})();

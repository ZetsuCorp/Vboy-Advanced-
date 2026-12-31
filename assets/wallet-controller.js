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
  balances=null;rate=0;balanceRevision++;tokenKeys.clear();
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
 // Unlock/manual reads discover accounts. A confirmed order uses one snapshot.
 const tokenKeys=new Set();
 async function confirmedBalances(mint,minimumSlot){
  const keys=[owner,...tokenKeys];
  const failure='Wallet refresh failed. Balances may be outdated.';
  check(mint&&keys.length>1&&keys.length<=100,failure);
  const response=await fetch('https://solana-rpc.publicnode.com',{
   method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
   signal:AbortSignal.timeout(6000),
   body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getMultipleAccounts',
    params:[keys,{encoding:'jsonParsed',commitment:'confirmed',minContextSlot:minimumSlot()}]})
  });
  check(response.ok,failure);
  const {result}=await response.json();
  const accounts=result?.value,sol=accounts?.[0]?.lamports;
  check(Number.isSafeInteger(result?.context?.slot)&&result.context.slot>=minimumSlot()&&Array.isArray(accounts)&&accounts.length===keys.length&&
   Number.isSafeInteger(sol)&&sol>=0,failure);
  const tokenAccounts=Object.create(null);
  let total=0n,decimals;
  for(let i=1;i<keys.length;i++){
   if(accounts[i]===null)continue;
   const info=accounts[i]?.data?.parsed?.info,amount=info?.tokenAmount;
   check(info?.owner===owner&&info.mint===mint&&typeof amount?.amount==='string'&&
    /^\d+$/.test(amount.amount)&&Number.isInteger(amount.decimals)&&amount.decimals>=0&&
    amount.decimals<=255&&(decimals===undefined||decimals===amount.decimals),failure);
   tokenAccounts[keys[i]]=amount.amount;
   total+=BigInt(amount.amount);decimals=amount.decimals
  }
  function decimal(value,d){
   const digits=String(value).padStart(d+1,'0');
   return d?(digits.slice(0,-d)+'.'+digits.slice(-d)).replace(/0+$/,'').replace(/\.$/,''):digits
  }
  return {address:owner,balances:{SOL:decimal(sol,9),[mint]:decimal(total,decimals??0)},tokenAccounts}
 }
 // Share one balance read. An order invalidates any read started before submission.
 let reading=null,balanceRevision=0;
 async function readBalances(previous,session,revision,mint,minimumSlot){
  if(previous)await previous.catch(()=>{});
  check(session===version&&unlocked(),'Wallet locked.');
  if(revision!==balanceRevision)return null;
  let data;
  if(minimumSlot){
   try{data=await confirmedBalances(mint,minimumSlot)}
   catch{
    // Retry only a failed balance snapshot, never an order or a USD price lookup.
    if(revision!==balanceRevision||session!==version||!unlocked())return null;
    await new Promise(resolve=>setTimeout(resolve,1000));
    if(revision!==balanceRevision||session!==version||!unlocked())return null;
    data=await confirmedBalances(mint,minimumSlot)
   }
  }else data=await call(wallet,{action:'evaluate',mint});
  if(revision!==balanceRevision)return null;
  const keys=mint?['SOL',mint]:['SOL'];
  check(unlocked()&&data.address===owner&&keys.every(k=>typeof data.balances?.[k]==='string'&&/^\d+(\.\d+)?$/.test(data.balances[k])),'Wallet verification failed.');
  if(!minimumSlot)tokenKeys.clear();
  for(const key of Object.keys(data.tokenAccounts||{}))tokenKeys.add(key);
  balances=data.balances;
  displayBalance();
  return data
 }
 async function balance(account,slot,minimumSlot=slot===undefined?null:()=>slot){
  if(minimumSlot)balanceRevision++;
  if(!reading||reading.revision!==balanceRevision){
   const request={revision:balanceRevision};
   request.promise=readBalances(reading?.promise,version,balanceRevision,asset,minimumSlot)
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
  if(asset===body.mint&&response.tokenAccount)tokenKeys.add(response.tokenAccount);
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
 async function reload(slot,minimumSlot){
  const current=version;
  await balance(undefined,slot,minimumSlot);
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
  bind(mint,locked,refreshOrders){if(asset!==mint){balanceRevision++;tokenKeys.clear()}asset=mint;onLock=locked;onRefresh=refreshOrders},
  controls(checking){
   $('refresh').disabled=checking;
  },
  submit,
 }
})();

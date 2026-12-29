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
  // Keep a submitted order's signature available for verification after re-unlock.
  if(current!==version&&data?.signature&&(body.action==='buy-token'||body.action==='sell-token'))return {signature:data.signature,tokenDecimals:data.tokenDecimals,accountRentLamports:data.accountRentLamports};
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
  balances=null;rate=0;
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
 async function balance(){
  const data=await call(wallet,{action:'evaluate',mint:asset});
  const keys=asset?['SOL',asset]:['SOL'];
  check(unlocked()&&data.address===owner&&keys.every(k=>typeof data.balances?.[k]==='string'&&/^\d+(\.\d+)?$/.test(data.balances[k])),'Wallet verification failed.');
  balances=data.balances;
  displayBalance();
  return balances
 }
 // Track each signature independently. Publish fills in trade order.
 const orders=new Map();
 function latestOrder(){return Array.from(orders.values()).at(-1)}
 function resumeOrders(){for(const task of orders.values())if(!task.result)pollReceipt(task)}
 function raw(value,d){
  const [a,b='']=String(value).split('.');
  check(/^\d+$/.test(a)&&(!b||/^\d+$/.test(b))&&!/[1-9]/.test(b.slice(d)),'Invalid token amount.');
  return BigInt(a+b.padEnd(d,'0').slice(0,d))
 }

 async function submit(body,order,onFill,onFailure){
  const prior=latestOrder(),previous=prior?.order;
  if(previous?.buying===order.buying)return false;
  if(previous){
   const current=await balance();
   if(prior.result?.failed)return false;
   const held=raw(current[asset],previous.decimals);
   body.availableSOL=String(raw(current.SOL,9));
   if(order.buying){
    if(held>previous.remaining)return false
   }else{
    // Exclude the balance held before this purchase.
    const acquired=prior.result?.count??(held-raw(previous.before,previous.decimals));
    if(acquired<=0n||acquired>held)return false;
    order.saleQuantity=acquired;
    order.roundQuantity=previous.direct?0n:acquired;
    body.inputTokenRaw=String(acquired);
    body.decimals=previous.decimals
   }
  }
  const snapshot=balances[asset];
  const response=await call(order.buying?wallet:'vboy-advanced-sale',body);
  check(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(response?.signature||''),'Wallet returned no valid signature.');
  const rent=order.buying?Number(response.accountRentLamports)/1e9*order.sol:0;
  const remaining=order.buying?0n:raw(snapshot,response.tokenDecimals)-order.saleQuantity;
  trackOrder({...order,before:snapshot,remaining,decimals:response.tokenDecimals,rent,signature:response.signature},(p,result)=>{
   if(result.failed){message('Transaction failed.');onFailure();return}
   const {qty,flow,fee,count,fillTime,feeLamports,changeLamports}=result;
   const cost=-flow-fee-p.rent;
   const tradePrice=(p.buying?(cost>0?cost:-flow):flow)/qty;
   const fill={qty,fee,cost:-flow,proceeds:Math.abs(flow),signature:p.signature,tradePrice};
   let lamports=changeLamports+feeLamports;
   if(!p.buying&&p.roundQuantity){
    const paidFee=feeLamports*p.roundQuantity/count;
    lamports=changeLamports*p.roundQuantity/count-paidFee;
    fill.fee=Number(paidFee)/1e9*p.sol;
    fill.proceeds=Number(lamports)/1e9*p.sol
   }
   onFill({buying:p.buying,direct:p.direct,reason:p.reason,vote:p.vote,decimals:p.decimals,
    roundQuantity:p.roundQuantity,count,fillTime,lamports,fill})
  });
  return true
 }
 function trackOrder(order,done){
  if(orders.has(order.signature))return;
  const task={order,done,mint:asset,delay:0};
  orders.set(order.signature,task);
  pollReceipt(task)
 }
 async function pollReceipt(task){
  if(task.result||task.reading||!unlocked())return;
  clearTimeout(task.timer);
  task.reading=true;
  const p=task.order;
  let result,waiting=false;
  try{
   const item=await call(wallet,{action:'order-receipt',fast:true,signature:p.signature,mint:task.mint});
   check(item.signature===p.signature&&task.mint===asset,'Receipt mismatch.');
   waiting=item.status==='pending';
   if(item.status==='failed'){
    result={failed:true}
   }else if(item.status==='confirmed'){
    const d=item.details;
    check(d?.tokenDataAvailable&&d.postSOL!=null&&d.postToken!=null,'Incomplete Solana receipt.');
    const change=d.tokenChanges.find(x=>x.symbol===task.mint)?.amount;
    const qty=Math.abs(Number(change)),flow=(Number(d.solChange)-Number(d.fee))*p.sol;
    const fee=Number(d.fee)*p.sol,feeLamports=raw(d.fee,9);
    check(Number.isFinite(qty)&&qty>0&&Number.isFinite(fee)&&fee>=0&&Number.isFinite(flow)&&(p.buying?Number(change)>0&&flow<0:Number(change)<0&&flow>0),'Unexpected wallet changes. Check history.');
    const count=raw(change.replace(/^-/,'') ,p.decimals);
    check(p.buying||count===p.saleQuantity,'Sale receipt mismatch.');
    const changeLamports=raw(String(d.solChange).replace(/^[-+]/,''),9);
    const fillTime=item.blockTime?item.blockTime*1000:Date.now();
    task.balance={SOL:d.postSOL,[asset]:d.postToken};
    result={qty,flow,fee,feeLamports,count,changeLamports,fillTime}
   }
  }catch(e){
   if(unlocked())message(e.message)
  }finally{
   task.reading=false
  }
  if(orders.get(p.signature)!==task)return;
  if(!result){
   if(unlocked()){
    task.delay=waiting?400:Math.min(4000,Math.max(500,task.delay*2));
    task.timer=setTimeout(()=>pollReceipt(task),task.delay)
   }
   return
  }
  task.result=result;
  for(const [signature,next] of orders){
   if(!next.result)break;
   orders.delete(signature);
   if(next.balance&&!orders.size){balances=next.balance;displayBalance()}
   next.done(next.order,next.result)
  }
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
  if(orders.size&&rate){resumeOrders();return}
  const current=version;
  await balance();
  const value=await window.VHouseMarketData.solPrice();
  check(current===version&&unlocked(),'Wallet locked.');
  check(Number.isFinite(value)&&value>0,'SOL price unavailable.');
  rate=value;displayBalance();
  if(orders.size)resumeOrders()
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
  controls(busy,checking){
   $('lock').disabled=busy;
   $('refresh').disabled=busy||checking;
  },
  submit,
  get openSales(){return Array.from(orders.values()).filter(t=>!t.order.buying&&t.order.roundQuantity>0n).length},
 }
})();

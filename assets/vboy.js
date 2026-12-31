'use strict';
// Trading controller. The standalone wallet session is private.
const broker=(()=>{
 const {unlocked}=vboyWallet;
 const market=window.VHouseMarketData;
 let asset,purchase,sale,checking=false;
 let solEntry=false;
 let busy=false;
 const toSOL=n=>String(n/1000000000n)+('.'+String(n%1000000000n).padStart(9,'0')).replace(/0+$/,'').replace(/[.]$/,'')+' SOL';
 function entered(){
  const v=$('solAmount').value;
  if(solEntry){
   if(!/^(?:[0-9]+(?:[.][0-9]{0,9})?|[.][0-9]{1,9})$/.test(v))return 0n;
   return raw(v.startsWith('.')?'0'+v:v,9)
  }
  const n=Math.floor(Number(amountInput.value)/vboyWallet.rate*1e9);
  return Number.isSafeInteger(n)&&n>0?BigInt(n):0n
 }
 function syncInputs(){
  if(!vboyWallet.rate||position||over||rows.length)return;
  if(solEntry){
   const value=Number(entered())/1e9*vboyWallet.rate;
   amountInput.value=value>0?value.toFixed(4):'';
   editAmount()
  }else $('solAmount').value=entered()? (Number(entered())/1e9).toFixed(9).replace(/0+$/,'').replace(/[.]$/,''):''
 }
 function fromUSD(){solEntry=false;syncInputs()}
 function clearAllocation(){
  purchase=sale=previousGoal=undefined;lastGoalTrade=failedQuote=null;endRun();solEntry=false;$('solAmount').value=''
 }
 let run=null;
 function endRun(){run=null}
 function mode(){return watching()?'Live SOL · GOAL auto BUY / SELL':'Manual'}
 function extendRun(){
  if(!run)return true;
  run.limit=roundLimit+20;
  return true
 }
 const message=vboyWallet.message;
 const check=(v,s)=>{if(!v)throw Error(s)};
 const uint=x=>typeof x==='string'&&/^\d+$/.test(x);
 function raw(value,d){
  const [a,b='']=String(value).split('.');
  check(uint(a)&&(!b||uint(b))&&!/[1-9]/.test(b.slice(d)),'Invalid token amount.');
  return BigInt(a+b.padEnd(d,'0').slice(0,d))
 }
 // Confirmation and timeout share one refresh per submitted signature.
 const awaitingRefresh=new Map(),seenDuringSubmit=new Map();
 const confirmationTimeoutMs=5000;
 let walletSocket=null;
 function stopWalletFeed(){
  const ws=walletSocket;
  walletSocket=null;ws?.close();
  for(const job of awaitingRefresh.values())clearTimeout(job.timer);
  awaitingRefresh.clear();seenDuringSubmit.clear()
 }
 function trackRefresh(signature){
  if(awaitingRefresh.has(signature))return;
  const job={session:vboyWallet.session,slot:null,reading:false};
  awaitingRefresh.set(signature,job);
  if(seenDuringSubmit.has(signature)){
   walletConfirmed(signature,seenDuringSubmit.get(signature));
   return
  }
  job.timer=setTimeout(()=>{
   if(awaitingRefresh.get(signature)===job&&job.slot===null)walletConfirmed(signature,0)
  },confirmationTimeoutMs)
 }
 function walletConfirmed(signature,slot){
  const job=awaitingRefresh.get(signature);
  if(!job){
   if(busy)seenDuringSubmit.set(signature,slot);
   return
  }
  clearTimeout(job.timer);
  if(!unlocked()||job.session!==vboyWallet.session){awaitingRefresh.delete(signature);return}
  // A late confirmation can raise the minimum slot for a fallback in flight.
  job.slot=Math.max(job.slot??0,slot);
  if(!job.reading&&!checking)$('refresh').click()
 }
 function watchWallet(){
  if(walletSocket||!unlocked())return;
  const unavailable=()=>message('Wallet notifications offline. Use Refresh to update balances.');
  let ws;
  try{ws=new WebSocket('wss://solana-rpc.publicnode.com')}catch{unavailable();return}
  walletSocket=ws;
  let sub;
  ws.onopen=()=>{
   if(ws===walletSocket)ws.send(JSON.stringify({jsonrpc:'2.0',id:1,method:'logsSubscribe',
    params:[{mentions:[vboyWallet.owner]},{commitment:'confirmed'}]}))
  };
  ws.onmessage=({data})=>{
   if(ws!==walletSocket||!unlocked())return;
   const msg=JSON.parse(data);
   if(msg.error){ws.close();return}
   if(msg.id===1){sub=msg.result;return}
   if(sub===undefined||msg.method!=='logsNotification'||msg.params?.subscription!==sub)return;
   const {context,value}=msg.params.result;
   if(value?.signature&&!value.err&&Number.isSafeInteger(context?.slot)&&context.slot>0)
    walletConfirmed(value.signature,context.slot)
  };
  ws.onclose=()=>{
   if(ws!==walletSocket)return;
   walletSocket=null;
   if(unlocked())unavailable()
  }
 }
 async function refreshOrders(){
  if(checking)return;
  watchWallet();
  const batch=[...awaitingRefresh].filter(([,job])=>job.slot!==null);
  for(const [,job] of batch)job.reading=true;
  const minimumSlot=()=>Math.max(...batch.map(([,job])=>job.slot));
  checking=true;render();
  try{
   if(batch.length)await vboyWallet.reload(minimumSlot(),minimumSlot);
   else await vboyWallet.reload();
   syncInputs();
  }finally{
   for(const [signature,job] of batch){
    if(awaitingRefresh.get(signature)===job)awaitingRefresh.delete(signature)
   }
   checking=false;render();
   if(unlocked()&&[...awaitingRefresh.values()].some(job=>job.slot!==null))$('refresh').click()
  }
 }
 function pause(){
  active=recovering=false;paused=!!position;
 }
 let failedQuote=null;
 let lastGoalTrade=null,previousGoal;
 function liveBalance(){
  return unlocked()&&asset?vboyWallet.balances?.[mint]:undefined
 }
 function sellTurn(){
  return /[1-9]/.test(liveBalance())
 }
 function runGoal(){
  const rawHeld=sellTurn();
  // One continuous Watcher signal is one action, including while the chart redraws.
  let goal;
  runWatcherGoal(rawHeld,purchase?.second,run,false,false,lastGoalTrade,(buying,reason,vote)=>{
   if(busy||buying===rawHeld||lastGoalTrade===quote.id)return;
   if(!buying&&!purchase?.roundCost){
    if(!purchase||!uint(purchase.beforeRaw)){
     message('RIDE · BUY cost unavailable for automatic SELL.');
     return
    }
    // Read the existing fee record by signature. Pool fees are reflected in
    // tokens received and previewed SOL proceeds, even on a partial report.
    const [entry]=feeLedger.exportEvents([{event:'BUY',signature:purchase.signature}]);
    const fee=entry.network_fee_lamports;
    if(!Number.isSafeInteger(fee)||fee<=0){
     message('RIDE · Waiting for BUY network fee.');
     return
    }
    purchase.roundCost={buyLamports:String(purchase.lamports),buyFeeLamports:String(fee),beforeRaw:purchase.beforeRaw}
   }
   goal=buying;
   if(previousGoal!==goal)dispatchGoal(buying,reason,vote)
  },purchase?.mark);
  if(quote.id!==lastGoalTrade||goal!==undefined)previousGoal=goal
 }
 function controls(){
  const ok=unlocked()&&vboyWallet.balances;
  const balance=liveBalance();
  const blocked=!ok||!asset||busy;
  if(active||recovering)$('play').disabled=false;
  else if(blocked)$('play').disabled=true;
  const size=entered();
  $('buy').disabled=!!blocked||size<=0n||(!solEntry&&!parseAmount(amountInput.value));
  $('sell').disabled=!!blocked;
  vboyWallet.controls(checking);
  put('stake',balance===undefined?'—':balance+' '+coin);
  if(balance!==undefined){
   reflectBalance(balance);
   displayTurn();
   if(!busy&&quote&&failedQuote!==quote.id)runGoal()
  }else{
   const panel=$('activeTurn');
   panel.dataset.side='';
   panel.children[0].textContent='—';
   panel.children[1].textContent=''
  }
  $('reset').disabled=!!units;
  $('coin').disabled=!!units;
  $('solAmount').disabled=amountInput.disabled||!vboyWallet.rate;
  if(!solEntry&&!amountInput.disabled)syncInputs();
  put('cash',ok?vboyWallet.balances.SOL+' SOL':'—');
  put('nextSol',units?'After sale':over?'Complete':size>0n?toSOL(size):'—');
  if(!units&&!active&&!recovering&&(!vboyWallet.rate||size<=0n||!ok||size>raw(vboyWallet.balances.SOL,9))){
   $('play').disabled=true;
  }
  if(ok&&size>raw(vboyWallet.balances.SOL,9)&&!units)put('nextSol','Insufficient SOL');
 }
 function init(){
  $('buy').onclick=()=>buttonOrder(true);
  $('sell').onclick=()=>buttonOrder(false);
  asset=validMint(mint)&&mint!==market.assets[0].mint;
  vboyWallet.bind(asset?mint:null,()=>{stopWalletFeed();endRun();pause();render()},refreshOrders);
  if(mint)coin=mint.slice(0,6);
  if(mint)$('practice').href='window-game/?mint='+encodeURIComponent(mint);
  if(mint&&!asset)message('Use a token mint. SOL is the payment asset.');
  $('solAmount').oninput=()=>{solEntry=true;syncInputs()};
  $('watch').onchange=()=>{
   endRun();if(watching())pick=0;
   if((active&&!position)||(position&&watching())){pause();message('Resume to start the watcher.')}
   render()
  };
  window.addEventListener('beforeunload',e=>{if(units){e.preventDefault();e.returnValue=''}});
 }
 function startRun(){
  if(!asset||!unlocked()||!vboyWallet.balances||!canPlay())return false;
  if(!watching())return true;
  if(!run){run={limit:roundLimit,mint,session:vboyWallet.session}}
  return run.session===vboyWallet.session&&run.mint===mint&&run.limit===roundLimit
 }
 let mintDecimals=null;
 function setMintDecimals(n){
  if(Number.isInteger(n)&&n>=0&&n<=255)mintDecimals=n
 }
 async function sendOrder(buying,direct,signal){
  const {sol,lamports,session}=signal;
  check(Number.isFinite(sol)&&sol>0,'SOL price unavailable.');
  const b=vboyWallet.balances;
  if(!buying&&mintDecimals===null){
   const data=await request('tokens/'+mint);
   const info=data.data?.attributes;
   check(info?.address===mint,'Token mint mismatch.');
   setMintDecimals(info.decimals)
  }
  check(session===vboyWallet.session&&unlocked(),'Wallet locked.');
  if(!direct){
   check(run&&run.mint===mint&&active&&watching()&&rows.length<run.limit,'Resume to restart the watcher.');
   check(ready(),'Chart unavailable.');
  }
  const params={goal:true,fast:true,venue,pool,mint,availableSOL:String(raw(b.SOL,9))};
  if(buying){
   check(lamports>0n,'Enter a valid trade amount.');
   return vboyWallet.submit({...params,action:'buy-token',lamports:String(lamports)})
  }
  check(mintDecimals!==null,'Token decimals unavailable. Reload the token.');
  const quantity=raw(liveBalance(),mintDecimals);
  check(quantity>0n,'No tokens available to sell.');
  if(!direct)params.roundCost=signal.allocation.roundCost;
  return vboyWallet.submit({...params,action:'sell-token',inputTokenRaw:String(quantity),decimals:mintDecimals})
 }
 // Reports follow the wallet change.
 function reflectBalance(balance){
  if(!purchase)return;
  if(/[1-9]/.test(balance)){
   if(!purchase.recorded){
    const {mark,time,lamports,sol,reason,signature}=purchase;
    const cost=Number(lamports)/1e9*sol;
    purchase.recorded=true;
    confirmedBuy(reason,{signature,tradePrice:mark,cost,qty:cost/mark,solRate:sol})
   }
  }else if(purchase.recorded&&sale){
   const exit=sale;
   purchase=sale=undefined;
   if(units){
    confirmedSale(exit.reason,exit.vote,{signature:exit.signature,proceeds:units*exit.mark,solRate:exit.sol})
   }
  }
 }
 function dispatchGoal(buying,reason,vote){
  if(!active||!watching()||!run||rows.length>=run.limit)return;
  if(lastGoalTrade===quote.id)return;
  lastGoalTrade=quote.id;
  buttonOrder(buying,{reason,vote})
 }
 async function buttonOrder(buying,decision=null){
  if(busy||!asset||!unlocked()||!vboyWallet.balances)return;
  const direct=!decision,reason=decision?.reason||'Manual',vote=decision?.vote||null;
  if($('coin').value.trim()!==mint)return message('Load the selected mint before trading.');
  if(buying&&!solEntry&&!parseAmount(amountInput.value))return message('Enter a valid trade amount.');
  const signal={buying,allocation:buying?undefined:purchase,session:vboyWallet.session,
   time:quote?.time??Date.now(),mark:price,sol:vboyWallet.rate,lamports:buying?entered():0n};
  watchWallet();
  busy=true;
  try{
   displayTurn();
   const response=await sendOrder(buying,direct,signal);
   setMintDecimals(response.tokenDecimals);
   const {signature}=response;
   if(buying&&!direct){
    purchase={...signal,beforeRaw:response.beforeRaw,reason,signature,second:Math.floor(signal.time/1000)}
   }else if(!buying&&signal.allocation){
    sale={reason,vote,signature,sol:signal.sol,mark:signal.mark,time:signal.time}
   }
   trackRefresh(signature);
   markChartFill(buying,signal.mark,signal.time);
   displayTurn();
   message('Submitted '+(buying?'BUY':'SELL')+' · '+coin+'.');
  }catch(e){
   if(!direct&&!buying&&!e.uncertain&&e.message==='VBA_FEE_WAIT'){
    // Keep the current quote consumed, but let the next market update retry the same signal.
    previousGoal=undefined;
    failedQuote=lastGoalTrade;
    message('RIDE · Waiting for gains to cover BUY + SELL fees.');
    return
   }
   if(decision)failedQuote=quote?.id;
   message(e.message)
  }finally{seenDuringSubmit.clear();busy=false;render()}
 }
 return {setMintDecimals,init,clearAllocation,startRun,extendRun,endRun,mode,fromUSD,render:controls,get busy(){return busy},get sellTurn(){return sellTurn()}}
})();

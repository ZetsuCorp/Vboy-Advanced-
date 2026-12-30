'use strict';
// Trading controller. The standalone wallet session is private.
const broker=(()=>{
 const {unlocked}=vboyWallet;
 const market=window.VHouseMarketData;
 let asset,purchase,sale,checking=false;
 let solEntry=false;
 let busy=false, pendingSide=null;
 // Keep the turn reserved through submission and any lag in wallet updates.
 function orderPending(){return busy||pendingSide!==null}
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
 // Match the wallet response to the confirmed pool feed, in either arrival order.
 const awaitingRefresh=new Map(),seenDuringSubmit=new Set();
 let refreshDue=false;
 function tradeConfirmed(signature){
  if(!signature)return;
  const trade=awaitingRefresh.get(signature);
  if(!trade){
   if(busy)seenDuringSubmit.add(signature);
   return
  }
  awaitingRefresh.delete(signature);
  if(trade.session!==vboyWallet.session||!unlocked())return;
  if(trade.manualMarker)markChartFill(trade.buying,trade.mark,trade.time);
  if(checking)refreshDue=true;
  else $('refresh').click()
 }
 async function refreshOrders(){
  if(checking)return;
  checking=true;render();
  try{
   await vboyWallet.reload();
   syncInputs();
  }finally{
   checking=false;render();
   if(refreshDue){refreshDue=false;if(unlocked())$('refresh').click()}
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
 function runGoal(balance){
  const rawHeld=/[1-9]/.test(balance);
  // One continuous Watcher signal is one action, including while the chart redraws.
  let goal;
  runWatcherGoal(rawHeld,purchase?.second,run,false,false,lastGoalTrade,(buying,reason,vote)=>{
   goal=buying;
   if(previousGoal!==goal)dispatchGoal(buying,reason,vote)
  },purchase?.mark);
  if(quote.id!==lastGoalTrade||goal!==undefined)previousGoal=goal
 }
 function controls(){
  const ok=unlocked()&&vboyWallet.balances;
  const balance=liveBalance();
  if(!busy&&balance!==undefined&&pendingSide===/[1-9]/.test(balance)){
   pendingSide=null;
   previousGoal=undefined
  }
  const blocked=!ok||!asset||busy;
  if(active||recovering)$('play').disabled=false;
  else if(blocked||orderPending())$('play').disabled=true;
  const size=entered();
  $('buy').disabled=!!blocked||size<=0n||(!solEntry&&!parseAmount(amountInput.value));
  $('sell').disabled=!!blocked;
  vboyWallet.controls(checking);
  put('stake',balance===undefined?'—':balance+' '+coin);
  if(balance!==undefined){
   reflectBalance(balance);
   displayTurn();
   if(!orderPending()&&quote&&failedQuote!==quote.id)runGoal(balance)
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
  vboyWallet.bind(asset?mint:null,()=>{awaitingRefresh.clear();seenDuringSubmit.clear();refreshDue=false;endRun();pause();render()},refreshOrders);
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
    purchase.second=Math.floor((quote?.time??time)/1000);
    markChartFill(true,mark,time);
    confirmedBuy(reason,{signature,tradePrice:mark,cost,qty:cost/mark,fee:0})
   }
  }else if(purchase.recorded&&sale){
   const exit=sale;
   purchase=sale=undefined;
   if(units){
    markChartFill(false,exit.mark,exit.time);
    confirmedSale(exit.reason,exit.vote,{signature:exit.signature,proceeds:units*exit.mark,fee:0})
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
  if(busy||(decision&&orderPending())||!asset||!unlocked()||!vboyWallet.balances)return;
  const direct=!decision,reason=decision?.reason||'Manual',vote=decision?.vote||null;
  if($('coin').value.trim()!==mint)return message('Load the selected mint before trading.');
  if(buying&&!solEntry&&!parseAmount(amountInput.value))return message('Enter a valid trade amount.');
  const signal={buying,allocation:buying?undefined:purchase,session:vboyWallet.session,
   time:quote?.time??Date.now(),mark:price,sol:vboyWallet.rate,lamports:buying?entered():0n};
  const previousSide=pendingSide;
  busy=true;
  pendingSide=buying;
  let submitted=false,completed;
  try{
   displayTurn();
   const response=await sendOrder(buying,direct,signal);
   submitted=true;
   setMintDecimals(response.tokenDecimals);
   const {signature}=response;
   if(buying&&!direct){
    purchase={...signal,reason,signature}
   }else if(!buying&&signal.allocation){
    sale={reason,vote,signature,mark:signal.mark,time:signal.time}
   }
   awaitingRefresh.set(signature,{buying,session:signal.session,mark:signal.mark,time:signal.time,
    manualMarker:direct&&(buying||!signal.allocation)});
   if(seenDuringSubmit.has(signature))completed=signature;
   message('Submitted '+(buying?'BUY':'SELL')+' · '+coin+'.');
  }catch(e){
   if(!submitted&&!e.uncertain)pendingSide=previousSide;
   if(decision)failedQuote=quote?.id;
   message(e.message)
  }finally{seenDuringSubmit.clear();busy=false;render()}
  if(completed)tradeConfirmed(completed)
 }
 return {tradeConfirmed,setMintDecimals,init,clearAllocation,startRun,extendRun,endRun,mode,fromUSD,render:controls,get busy(){return orderPending()},get sellTurn(){return /[1-9]/.test(liveBalance())}}
})();

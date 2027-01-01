'use strict';
// Trading controller. The standalone wallet session is private.
const broker=(()=>{
 const {unlocked}=vboyWallet;
 const market=window.VHouseMarketData;
 let asset,purchase,sale;
 let solEntry=false;
 let inFlight=0;
 let watcherClick=null;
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
  runWatcherGoal(rawHeld,purchase?.second??0,run,false,false,lastGoalTrade,(buying,reason,vote)=>{
   if(inFlight||buying===rawHeld||lastGoalTrade===quote.id)return;
   if(!buying&&(!purchase?.recorded||!(purchase.mark>0&&price>purchase.mark)||sale))return;
   goal=buying;
   if(previousGoal!==goal)dispatchGoal(buying,reason,vote)
  },purchase?.mark);
  if(quote.id!==lastGoalTrade||goal!==undefined)previousGoal=goal
 }
 function controls(){
  const ok=unlocked()&&vboyWallet.balances;
  const balance=liveBalance();
  const size=entered();
  // A pending order must not disable the manual controls.
  $('buy').disabled=$('sell').disabled=false;
  put('stake',balance===undefined?'—':balance+' '+coin);
  if(balance!==undefined){
   reflectBalance(balance);
   displayTurn();
   if(!inFlight&&quote&&failedQuote!==quote.id)runGoal()
  }else{
   const panel=$('activeTurn');
   panel.dataset.side='';
   panel.children[0].textContent='—';
   panel.children[1].textContent=''
  }
  $('reset').disabled=!!units;
  $('coin').disabled=!!units;
  $('solAmount').disabled=amountInput.disabled;
  if(!solEntry&&!amountInput.disabled)syncInputs();
  put('cash',ok?vboyWallet.balances.SOL+' SOL':'—');
  put('nextSol',units?'After sale':over?'Complete':size>0n?toSOL(size):'—');
  if(ok&&size>raw(vboyWallet.balances.SOL,9)&&!units)put('nextSol','Insufficient SOL');
 }
 function init(){
  $('coin').addEventListener('input',()=>{delete $('coin').selectedPool});
  $('buy').onclick=()=>buttonOrder(true,watcherClick);
  $('sell').onclick=()=>buttonOrder(false,watcherClick);
  asset=validMint(mint)&&mint!==market.assets[0].mint;
  vboyWallet.bind(asset?mint:null,()=>{endRun();pause();render()},()=>{syncInputs();render()});
  if(mint)coin=mint.slice(0,6);
  if(mint)$('practice').href='window-game/?mint='+encodeURIComponent(mint);
  if(mint&&!asset)message('Use a token mint. SOL is the payment asset.');
  $('solAmount').oninput=()=>{solEntry=true;syncInputs();if(!vboyWallet.rate)render()};
  $('watch').onchange=()=>{
   endRun();if(watching())pick=0;
   if((active&&!position)||(position&&watching())){pause();message('Resume to start the watcher.')}
   render()
  };
  window.addEventListener('beforeunload',e=>{if(units){e.preventDefault();e.returnValue=''}});
 }
 function startRun(){
  if(!unlocked()){message('Unlock VBoy to play.');return false}
  const field=$('coin');
  if(!asset||!pool||field.value.trim()!==mint||(field.selectedPool&&field.selectedPool.pool!==pool)){
   message('Load the selected pool to play.');return false
  }
  if(watching())run={limit:roundLimit,mint,session:vboyWallet.session};
  // controls() evaluates Auto only after the wallet publishes the selected balance.
  return true
 }
 let mintDecimals=null;
 function setMintDecimals(n){
  if(Number.isInteger(n)&&n>=0&&n<=255)mintDecimals=n
 }
 function sendOrder({buying,token,lamports,session,source,allocation}){
  check(session===vboyWallet.session&&unlocked(),'Wallet locked.');
  check(token===mint&&pool&&venue,'Load the selected pool before trading.');
  // Both triggers use the wallet's button endpoints. Preserve the trigger for reporting.
  const params={goal:true,mint,pool,venue,manual:true,source};
  if(buying){
   check(lamports>0n,'Enter a valid trade amount.');
   return vboyWallet.submit({...params,action:'buy-token',lamports:String(lamports)})
  }
  if(source==='watcher')params.entryLamports=String(allocation.lamports);
  const holding=vboyWallet.holding(token);
  const amount=holding?.raw>0n?{inputTokenRaw:String(holding.raw),decimals:holding.d}:{sellAll:true};
  return vboyWallet.submit({...params,action:'sell-token',...amount})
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
  // A new candle can repeat BUY before the first purchase reaches the wallet.
  if(buying&&purchase&&!purchase.recorded)return;
  if(lastGoalTrade===quote.id)return;
  lastGoalTrade=quote.id;
  // click() dispatches synchronously. Only this click carries the watcher decision.
  watcherClick={reason,vote};
  try{$(buying?'buy':'sell').click()}finally{watcherClick=null}
 }
 let latestOrder=0;
 async function buttonOrder(buying,decision=null){
  if(!unlocked())return message('Unlock VBoy to continue.');
  if(decision&&inFlight)return;
  const direct=!decision,reason=decision?.reason||'Manual',vote=decision?.vote||null;
  const token=mint;
  const field=$('coin');
  if(field.value.trim()!==mint||(field.selectedPool&&field.selectedPool.pool!==pool))
   return message('Press Load to switch pools before trading.');
  if(!validMint(token)||token===market.assets[0].mint)return message('Enter a valid token mint.');
  if(buying&&!solEntry&&!parseAmount(amountInput.value))return message('Enter a valid trade amount.');
  const signal={token,buying,source:direct?'button':'watcher',allocation:buying?undefined:purchase,session:vboyWallet.session,
   time:quote?.time??Date.now(),mark:price,sol:vboyWallet.rate,lamports:buying?entered():0n};
  const order=++latestOrder,side=buying?'BUY':'SELL';
  inFlight++;
  try{
   displayTurn();
   const response=await sendOrder(signal);
   if(response.status==='ride'){
    if(signal.session===vboyWallet.session&&purchase===signal.allocation)previousGoal=undefined;
    return
   }
   const {signature,outcome}=response;
   message(side+(response.status==='submitted'?' sent · confirming':' · delivery unverified')+' · '+signature);
   outcome?.then(result=>{
    if(!result||signal.session!==vboyWallet.session||!unlocked())return;
    const {status,reason}=result;
    if(order===latestOrder){
     const label=status==='confirmed'?'confirmed':status==='failed'?'failed'+(reason?' · '+reason:''):'unconfirmed · check wallet history';
     message(side+' '+label+' · '+signature)
    }
    if(status==='failed'){
     if(purchase?.signature===signature&&!purchase.recorded)purchase=undefined;
     if(sale?.signature===signature)sale=undefined;
    }
    if(status==='confirmed'&&token===mint){
     markChartFill(buying,signal.mark,signal.time);
     render()
    }
   });
   if(token!==mint)return;
   setMintDecimals(response.tokenDecimals);
   if(buying&&(!direct||watching())){
    purchase={...signal,reason,signature,second:Math.floor(signal.time/1000)}
   }else if(!buying&&signal.allocation){
    sale={reason,vote,signature,sol:signal.sol,mark:signal.mark,time:signal.time}
   }
   displayTurn();
  }catch(e){
   if(decision)failedQuote=quote?.id;
   message(e.message)
  }finally{inFlight--;render()}
 }
 return {setMintDecimals,init,clearAllocation,startRun,extendRun,endRun,mode,fromUSD,render:controls,get busy(){return inFlight>0},get sellTurn(){return sellTurn()}}
})();

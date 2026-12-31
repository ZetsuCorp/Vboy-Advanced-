'use strict';
// Trading controller. The standalone wallet session is private.
const broker=(()=>{
 const {unlocked}=vboyWallet;
 const market=window.VHouseMarketData;
 let asset,purchase,sale;
 const buys=[];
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
  buys.length=0;purchase=sale=previousGoal=undefined;lastGoalTrade=failedQuote=null;endRun();solEntry=false;$('solAmount').value=''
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
  runWatcherGoal(rawHeld,purchase?.second,run,false,false,lastGoalTrade,(buying,reason,vote)=>{
   if(busy||buying===rawHeld||lastGoalTrade===quote.id)return;
   if(!buying&&!purchase?.roundCost){
    if(!purchase||!uint(purchase.beforeRaw)){
     message('RIDE · BUY cost unavailable for automatic SELL.');
     return
    }
    // Read the existing fee record by signature. Pool fees are reflected in
    // tokens received and previewed SOL proceeds, even on a partial report.
    const entries=feeLedger.exportEvents(buys.map(b=>({event:'BUY',signature:b.signature})));
    if(!entries.length||entries.some(e=>!Number.isSafeInteger(e.network_fee_lamports)||e.network_fee_lamports<=0)){
     message('RIDE · Waiting for BUY network fee.');
     return
    }
    const fee=entries.reduce((n,e)=>n+e.network_fee_lamports,0);
    const cost=buys.reduce((n,b)=>n+b.lamports,0n);
    purchase.roundCost={buyLamports:String(cost),buyFeeLamports:String(fee),beforeRaw:buys[0].beforeRaw}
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
  vboyWallet.bind(asset?mint:null,()=>{endRun();pause();render()},()=>{syncInputs();render()});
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
 // Use the same confirmed token amount displayed in the position panel.
 function reflectMarker(order,buying,balance){
  if(!order||order.marked||order.priorBalance==null)return;
  const prior=order.priorBalance;
  const decimals=Math.max(prior.split('.')[1]?.length||0,balance.split('.')[1]?.length||0);
  const change=raw(balance,decimals)-raw(prior,decimals);
  if(buying?change<=0n:change>=0n)return;
  order.marked=true;
  markChartFill(buying,order.mark,order.time)
 }
 // Reports follow the wallet change.
 function reflectBalance(balance){
  if(purchase&&!purchase.recorded)reflectMarker(purchase,true,balance);
  if(sale)reflectMarker(sale,false,balance);
  if(/[1-9]/.test(balance)){
   if(!purchase||purchase.recorded)return;
   const {mark,lamports,sol,reason,signature,beforeRaw}=purchase;
   if(uint(beforeRaw)&&mintDecimals!==null){
    if(raw(balance,mintDecimals)<=BigInt(beforeRaw))return
   }else if(Number(balance)<=Number(purchase.priorBalance))return;
   const cost=Number(lamports)/1e9*sol;
   purchase.recorded=true;
   buys.push(purchase);
   confirmedBuy(reason,{signature,tradePrice:mark,cost,qty:mark>0?cost/mark:0,solRate:sol})
  }else if(sale){
   const exit=sale;
   const matched=buys.length>0;
   buys.length=0;
   purchase=sale=undefined;
   if(matched)confirmedSale(exit.reason,exit.vote,{signature:exit.signature,solRate:exit.sol});
   else recordStandalone('SELL',exit.reason,exit.signature,exit.sol)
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
  const signal={buying,priorBalance:liveBalance(),allocation:buying?undefined:purchase,session:vboyWallet.session,
   time:quote?.time??Date.now(),mark:price,sol:vboyWallet.rate,lamports:buying?entered():0n};
  busy=true;
  try{
   displayTurn();
   const response=await sendOrder(buying,direct,signal);
   setMintDecimals(response.tokenDecimals);
   const {signature}=response;
   // An intervening order can arrive before the prior balance notification.
   // Preserve that signature for independent verification without replaying it.
   if(purchase&&!purchase.recorded&&(buying||direct)){
    if(purchase.direct)feeLedger.verifyStandalone('BUY',purchase);
    purchase=buys.at(-1)
   }
   if(sale){
    if(sale.direct)feeLedger.verifyStandalone('SELL',sale);
    sale=undefined
   }
   if(buying){
    purchase={...signal,direct,beforeRaw:response.beforeRaw,reason,signature,second:Math.floor(signal.time/1000)}
   }else{
    sale={direct,reason,vote,signature,priorBalance:signal.priorBalance,sol:signal.sol,mark:signal.mark,time:signal.time}
   }
   displayTurn();
   message('Submitted '+(buying?'BUY':'SELL')+' · '+coin+'.');
  }catch(e){
   if(!direct&&!buying&&!e.uncertain){
    // Keep the current quote consumed, but let the next market update retry the same signal.
    previousGoal=undefined;
    failedQuote=lastGoalTrade;
    message(e.message==='VBA_FEE_WAIT'?'RIDE · Waiting for gains to cover BUY + SELL fees.':e.message);
    return
   }
   if(decision)failedQuote=quote?.id;
   message(e.message)
  }finally{busy=false;render()}
 }
 return {setMintDecimals,init,clearAllocation,startRun,extendRun,endRun,mode,fromUSD,render:controls,get busy(){return busy},get sellTurn(){return sellTurn()}}
})();

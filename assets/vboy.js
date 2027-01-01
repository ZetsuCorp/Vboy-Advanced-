'use strict';
// Trading controller. The standalone wallet session is private.
const broker=(()=>{
 const {unlocked}=vboyWallet;
 const market=window.VHouseMarketData;
 let asset,purchase,sale;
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
  const manualBlocked=!ok||busy;
  $('buy').disabled=manualBlocked||size<=0n||(!solEntry&&!parseAmount(amountInput.value));
  $('sell').disabled=manualBlocked;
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
  $('solAmount').disabled=amountInput.disabled;
  if(!solEntry&&!amountInput.disabled)syncInputs();
  put('cash',ok?vboyWallet.balances.SOL+' SOL':'—');
  put('nextSol',units?'After sale':over?'Complete':size>0n?toSOL(size):'—');
  if(!units&&!active&&!recovering&&(!vboyWallet.rate||size<=0n||!ok||size>raw(vboyWallet.balances.SOL,9))){
   $('play').disabled=true;
  }
  if(ok&&size>raw(vboyWallet.balances.SOL,9)&&!units)put('nextSol','Insufficient SOL');
 }
 function init(){
  $('coin').addEventListener('input',()=>{delete $('coin').selectedPool});
  $('buy').onclick=()=>buttonOrder(true);
  $('sell').onclick=()=>buttonOrder(false);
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
  if(!direct)check(Number.isFinite(sol)&&sol>0,'SOL price unavailable.');
  const b=vboyWallet.balances;
  const token=signal.token;
  let route={venue,pool};
  const selected=$('coin').selectedPool;
  if(!buying&&direct&&selected?.mint===token){
   route={venue:selected.venue,pool:selected.pool};
  }else if(!buying&&direct&&(token!==mint||!pool)){
   const {x}=await lookupPool(token);
   check(x,'No matching Meteora SOL pool for this mint.');
   route={venue:x.relationships.dex.data.id,pool:x.attributes.address};
  }
  if(direct){
   check($('coin').value.trim()===token&&$('coin').selectedPool===selected,'Selected token changed.');
  }
  if(!direct&&!buying&&mintDecimals===null){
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
  if(buying){
   check(lamports>0n,'Enter a valid trade amount.');
   return vboyWallet.submit({goal:true,mint:token,action:'buy-token',lamports:String(lamports)})
  }
  const params={goal:true,fast:true,meteora:true,...route,mint:token,availableSOL:String(raw(b.SOL,9))};
  if(direct){
   const holding=vboyWallet.holding(token);
   check(holding,'No tokens available to sell.');
   return vboyWallet.submit({...params,action:'sell-token',inputTokenRaw:String(holding.raw),decimals:holding.d})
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
  // A new candle can repeat BUY before the first purchase reaches the wallet.
  if(buying&&purchase&&!purchase.recorded)return;
  if(lastGoalTrade===quote.id)return;
  lastGoalTrade=quote.id;
  buttonOrder(buying,{reason,vote})
 }
 async function buttonOrder(buying,decision=null){
  if(busy||!unlocked()||!vboyWallet.balances)return;
  const direct=!decision,reason=decision?.reason||'Manual',vote=decision?.vote||null;
  const token=$('coin').value.trim();
  if(!direct&&token!==mint)return message('Load the selected mint before trading.');
  if(!validMint(token)||token===market.assets[0].mint)return message('Enter a valid token mint.');
  if(buying&&!solEntry&&!parseAmount(amountInput.value))return message('Enter a valid trade amount.');
  const signal={token,buying,allocation:buying?undefined:purchase,session:vboyWallet.session,
   beforeRaw:buying&&!direct?String(vboyWallet.holding(token)?.raw??0n):undefined,
   time:quote?.time??Date.now(),mark:price,sol:vboyWallet.rate,lamports:buying?entered():0n};
  busy=true;
  try{
   displayTurn();
   const response=await sendOrder(buying,direct,signal);
   if(token!==mint){
    message('Submitted '+(buying?'BUY':'SELL')+' · '+token+'.');
    return
   }
   setMintDecimals(response.tokenDecimals);
   const {signature}=response;
   if(buying&&!direct){
    purchase={...signal,reason,signature,second:Math.floor(signal.time/1000)}
   }else if(!buying&&signal.allocation){
    sale={reason,vote,signature,sol:signal.sol,mark:signal.mark,time:signal.time}
   }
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
  }finally{busy=false;render()}
 }
 return {setMintDecimals,init,clearAllocation,startRun,extendRun,endRun,mode,fromUSD,render:controls,get busy(){return busy},get sellTurn(){return sellTurn()}}
})();

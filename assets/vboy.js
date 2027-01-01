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
  const manualBlocked=!unlocked()||busy;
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
 async function sendOrder({buying,token,lamports,session},direct){
  check(session===vboyWallet.session&&unlocked(),'Wallet locked.');
  const field=$('coin'),selected=field.selectedPool;
  let route=token===mint&&pool?{pool,venue}:null;
  if(direct&&selected?.mint===token)route=selected;
  if(!route&&direct){
   const {x}=await lookupPool(token);
   if(x)route={pool:x.attributes.address,venue:x.relationships.dex.data.id};
  }
  check(route?.pool&&route.venue,'No matching Meteora SOL pool for this mint.');
  check(field.value.trim()===token&&field.selectedPool===selected,'Selected token changed.');
  check(session===vboyWallet.session&&unlocked(),'Wallet locked.');
  const params={goal:true,mint:token,pool:route.pool,venue:route.venue};
  if(buying){
   check(lamports>0n,'Enter a valid trade amount.');
   return vboyWallet.submit({...params,action:'buy-token',lamports:String(lamports)})
  }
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
  buttonOrder(buying,{reason,vote})
 }
 let latestOrder=0;
 async function buttonOrder(buying,decision=null){
  if(busy||!unlocked())return;
  const direct=!decision,reason=decision?.reason||'Manual',vote=decision?.vote||null;
  const token=$('coin').value.trim();
  if(!direct&&token!==mint)return message('Load the selected mint before trading.');
  if(!validMint(token)||token===market.assets[0].mint)return message('Enter a valid token mint.');
  if(buying&&!solEntry&&!parseAmount(amountInput.value))return message('Enter a valid trade amount.');
  const signal={token,buying,allocation:buying?undefined:purchase,session:vboyWallet.session,
   time:quote?.time??Date.now(),mark:price,sol:vboyWallet.rate,lamports:buying?entered():0n};
  const order=++latestOrder,side=buying?'BUY':'SELL';
  busy=true;
  try{
   displayTurn();
   const response=await sendOrder(signal,direct);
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
   if(buying&&!direct){
    purchase={...signal,reason,signature,second:Math.floor(signal.time/1000)}
   }else if(!buying&&signal.allocation){
    sale={reason,vote,signature,sol:signal.sol,mark:signal.mark,time:signal.time}
   }
   displayTurn();
  }catch(e){
   if(decision)failedQuote=quote?.id;
   message(e.message)
  }finally{busy=false;render()}
 }
 return {setMintDecimals,init,clearAllocation,startRun,extendRun,endRun,mode,fromUSD,render:controls,get busy(){return busy},get sellTurn(){return sellTurn()}}
})();

'use strict';
// Trading controller. The standalone wallet session is private.
const broker=(()=>{
 const {unlocked}=vboyWallet;
 const market=window.VHouseMarketData;
 let asset,round=null,checking=false;
 let solEntry=false;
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
  round=null;lastGoalTrade=failedQuote=null;endRun();solEntry=false;$('solAmount').value=''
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
 async function refreshOrders(){
  if(checking)return;
  checking=true;render();
  try{
   await vboyWallet.reload();
   syncInputs();
  }finally{checking=false;render()}
 }
 function pause(){
  active=recovering=false;paused=!!position;
 }
 let failedQuote=null;
 let lastGoalTrade=null;
 function runGoal(){
  runWatcherGoal(!!round,round?.second,run,false,false,lastGoalTrade,dispatchGoal,round?.mark)
 }
 function controls(){
  const ok=unlocked()&&vboyWallet.balances;
  const blocked=!ok||!asset;
  if(blocked)$('play').disabled=true;
  const size=entered();
  $('buy').disabled=!!blocked||size<=0n||(!solEntry&&!parseAmount(amountInput.value));
  $('sell').disabled=!!blocked;
  vboyWallet.controls(checking);
  displayTurn();
  if(!quote||failedQuote!==quote.id)runGoal();
  put('stake',ok&&asset?vboyWallet.balances[mint]+' '+coin:'—');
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
  vboyWallet.bind(asset?mint:null,()=>{endRun();pause();render()},refreshOrders);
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
  if(!run){run={limit:roundLimit,mint,session:vboyWallet.session,turn:rows.length}}
  return run.session===vboyWallet.session&&run.mint===mint&&run.limit===roundLimit
 }
 // Automatic sales use the current round quantity.
 let mintDecimals=null;
 function setMintDecimals(n){
  if(Number.isInteger(n)&&n>=0&&n<=255)mintDecimals=n
 }
 async function sendOrder(buying,direct,signal){
  const {sol,lamports,allocation,session}=signal;
  check(Number.isFinite(sol)&&sol>0,'SOL price unavailable.');
  const b=buying?vboyWallet.balances:await vboyWallet.balance(allocation?.account);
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
  const held=raw(b[mint],mintDecimals);
  // Size a round from the wallet balance, never from estimated chart units.
  const quantity=!allocation?held:b.accountRaw!==undefined
   ?BigInt(b.accountRaw)-allocation.before
   :held-raw(allocation.balance,mintDecimals);
  check(quantity>0n,'No tokens available to sell.');
  return vboyWallet.submit({...params,action:'sell-token',inputTokenRaw:String(quantity),decimals:mintDecimals})
 }
 function recordSubmission(signal,response,reason,vote,direct){
  const {buying,mark,time,lamports,sol,allocation}=signal;
  const {signature,tokenDecimals}=response;
  setMintDecimals(tokenDecimals);
  markChartFill(buying,mark,time);
  if(buying&&!direct){
   const cost=Number(lamports)/1e9*sol;
   confirmedBuy(reason,{signature,tradePrice:mark,cost,qty:cost/mark,fee:0})
  }else if(!buying&&allocation&&units){
   if(direct&&round===allocation)round=null;
   confirmedSale(reason,vote,{signature,proceeds:units*mark,fee:0})
  }
  message('Submitted '+(buying?'BUY':'SELL')+' · '+coin+'.')
 }
 function dispatchGoal(buying,reason,vote){
  if(!active||!watching()||!run||Math.max(rows.length,run.turn)>=run.limit)return;
  lastGoalTrade=quote.id;
  buttonOrder(buying,{reason,vote})
 }
 async function buttonOrder(buying,decision=null){
  if(!asset||!unlocked()||!vboyWallet.balances)return;
  const direct=!decision,reason=decision?.reason||'Manual',vote=decision?.vote||null;
  if($('coin').value.trim()!==mint)return message('Load the selected mint before trading.');
  if(buying&&!solEntry&&!parseAmount(amountInput.value))return message('Enter a valid trade amount.');
  const signal={buying,allocation:round,session:vboyWallet.session,
   time:quote?.time??Date.now(),mark:price,sol:vboyWallet.rate,lamports:buying?entered():0n};
  try{
   // Advance the Watcher on the decision, independently of wallet response time.
   if(decision){
    signal.second=Math.floor(signal.time/1000);
    signal.balance=vboyWallet.balances[mint];
    round=buying?signal:null
    if(!buying)run.turn++
   }
   const request=sendOrder(buying,direct,signal);
   // Only the game history needs chronological entries. Orders start above.
   const display=response=>recordSubmission(signal,response,reason,vote,direct);
   if(decision){
    const update=Promise.all([run.history,request.catch(()=>null)]).then(([,response])=>{if(response)display(response)});
    run.history=update.catch(e=>message(e.message)).then(render)
   }
   const response=await request;
   if(direct)display(response);
   else if(buying){
    signal.account=response.tokenAccount;
    signal.before=BigInt(response.beforeRaw)
   }
   vboyWallet.balance().then(render).catch(e=>{if(unlocked())message(e.message)})
  }catch(e){
   if(decision){
    if(buying&&round===signal)round=null;
    if(!buying&&run)run.turn--;
    if(!buying&&!round)round=signal.allocation;
    if(buying)updateCapture();
    failedQuote=quote?.id;
    if(e.uncertain||(e.message!=='No tokens available to sell.'&&!quoteInterrupted(e))){pause();endRun()}
   }
   message(e.message)
  }finally{render()}
 }
 return {setMintDecimals,init,clearAllocation,startRun,extendRun,endRun,mode,fromUSD,render:controls,get sellTurn(){return watching()&&run?!!round:undefined}}
})();

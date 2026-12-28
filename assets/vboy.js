'use strict';
// Trading controller. The standalone wallet session is private.
const broker=(()=>{
 const {owner,unlocked,balance,history}=vboyWallet;
 const market=window.VHouseMarketData;
 let manualPosition=0n;
 let asset,busy=false,pending=null,rawHeld=0n,decimals=0,checking=false;
 let allocation=null,solEntry=false;
 const toSOL=n=>String(Number(n)/1e9)+' SOL';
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
 // Keep confirmed game totals independent of the wallet's rolling history.
 const emptyGame=()=>({spent:0n,received:0n,openCost:0n,closedCost:0n,spentUSD:0,receivedUSD:0,closedUSD:0});
 let game=emptyGame();
 function recordWalletFill(buying,lamports,usd,quoteRate){
  
  if(buying){
   game.spent+=lamports;game.openCost=lamports;
   game.spentUSD+=usd;
  }else{
   game.received+=lamports;
   game.receivedUSD+=usd;
   // Cost of any unsold remainder stays outside realized results.
   game.closedCost+=game.openCost;game.openCost=0n;
   game.closedUSD+=stake;
  }
 }
 function clearAllocation(){lastGoalTrade=buySecond=null;endRun();lastOverhead=0n;game=emptyGame();allocation=null;solEntry=false;$('solAmount').value=''}
 let run=null,lastOverhead=0n;
 function endRun(){run=null}
 function mode(){return watching()?'Live SOL · automatic trades':'Manual'}
 function extendRun(){
  if(!run)return true;
  run.limit=roundLimit+20;
  return true
 }
 let orderStatus='';
 const message=s=>{orderStatus=s;vboyWallet.message(s)};
 const check=(v,s)=>{if(!v)throw Error(s)};
 const uint=x=>typeof x==='string'&&/^\d+$/.test(x);
 function raw(value,d){
  const [a,b='']=String(value).split('.');
  check(uint(a)&&(!b||uint(b))&&!/[1-9]/.test(b.slice(d)),'Invalid token amount.');
  return BigInt(a+b.padEnd(d,'0').slice(0,d))
 }
 async function refreshOrders(){
  if(busy||checking)return;
  checking=true;render();
  try{
   await vboyWallet.reload();
   syncInputs();
   if(pending)await reconcile();
   else if(vboyWallet.historyOpen)await history()
  }finally{checking=false;render()}
 }
 function pause(){
  active=recovering=false;paused=!!position;
 }
 let lastGoalTrade=null,buySecond=null;
 function runGoal(){
  const holding=rawHeld>0n;
  let reason='';
  if(holding){
   const bars=chartBars().slice(-5).filter(b=>b.t>buySecond);
   const red=bars.filter(b=>b.c<b.o).length;
   const green=bars.filter(b=>b.c>b.o).length;
   put('goalCounts',red+' red · '+green+' green');
   const current=bars.at(-1),move=goalMove();
   if(move!==null&&move>1.50+1e-12)reason='Goal · LAST MOVE '+pct(move);
   else if(red>=4&&current.c<current.o)reason='Goal · four or more red';
   else if(green>=4&&current.c>current.o)reason='Goal · four or more green';
   put('goalSignal',reason?'SELL':'SELL MODE');
   $('goalVoter').className=reason?'lit':''
  }else if($('goalSignal').textContent==='BUY')reason='Goal · red majority';
  if(!reason||!active||!position||!run||!watching()||busy||checking||
     !quote||(!holding&&lastGoalTrade===quote.id)||rows.length>=run.limit)return;
  lastGoalTrade=quote.id;
  pressButton(!holding,reason)
 }
 function controls(){
  vboyWallet.controls(busy,checking,pending);
  const ok=unlocked()&&vboyWallet.balances;
  const blocked=!ok||!asset||busy||pending||checking;
  if(blocked)$('play').disabled=true;
  $('buy').disabled=!!blocked||entered()<=0n||(!solEntry&&!parseAmount(amountInput.value));
  $('sell').disabled=!!blocked||!/[1-9]/.test(vboyWallet.balances[mint]);
  put('stake',ok&&asset?vboyWallet.balances[mint]+' '+coin:'—');
  $('reset').disabled=!!(busy||pending||units);
  $('coin').disabled=!!(busy||pending||units);
  $('watch').disabled=busy||!!pending;
  if(busy||pending){
   $('extend').disabled=amountInput.disabled=roundInput.disabled=true;
  }
  const size=entered();
  $('solAmount').disabled=amountInput.disabled||!vboyWallet.rate;
  if(!solEntry&&!amountInput.disabled)syncInputs();
  put('cash',ok?vboyWallet.balances.SOL+' SOL':'—');
  put('nextSol',units?'After sale':over?'Complete':size>0n?toSOL(size):'—');
  if(!units&&!active&&!recovering&&(!vboyWallet.rate||size<=0n||!ok||size>raw(vboyWallet.balances.SOL,9))){
   $('play').disabled=true;
  }
  if(ok&&size>raw(vboyWallet.balances.SOL,9)&&!units)put('nextSol','Insufficient SOL');

  if(pending||busy&&!watching()){
   put('side',pending?'VERIFY':'QUOTE','big y');put('reason',orderStatus);
  }
  runGoal()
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
  window.addEventListener('beforeunload',e=>{if(units||busy||pending){e.preventDefault();e.returnValue=''}});
 }
 function startRun(){
  if(busy||checking||pending||!asset||!unlocked()||!vboyWallet.balances||!canPlay())return false;
  if(!position)allocation=entered();
  if(!watching())return true;
  if(!run)run={limit:roundLimit,overhead:units?lastOverhead:null,mint,session:vboyWallet.session};
  return run.session===vboyWallet.session&&run.mint===mint&&run.limit===roundLimit
 }
 // Open rounds sell their confirmed quantity.
 let mintDecimals=null;
 function setMintDecimals(n){
  if(Number.isInteger(n)&&n>=0&&n<=255)mintDecimals=n
 }
 // Keep price division exact down to the smallest token unit.
 function decimalRatio(value){
  const [digits,exp='0']=String(value).toLowerCase().split('e');
  const [whole,fraction='']=digits.split('.');
  const scale=fraction.length-Number(exp);
  return [BigInt(whole+fraction)*10n**BigInt(Math.max(0,-scale)),10n**BigInt(Math.max(0,scale))]
 }
 async function saleSize(balanceText,sol,lamports){
  if(rawHeld>0n){
   check(raw(balanceText,decimals)>=rawHeld,'Wallet balance is smaller than the open position. Refresh the wallet.');
   return {quantity:rawHeld,roundQuantity:rawHeld}
  }
  if(manualPosition>0n){
   const available=raw(balanceText,mintDecimals);
   return {quantity:manualPosition<available?manualPosition:available,roundQuantity:0n}
  }
  let mark=freshTrade()?quote.p:null;
  if(!mark||mintDecimals===null){
   const data=await request('tokens/'+mint);
   const tokenInfo=data.data?.attributes;
   check(tokenInfo?.address===mint,'Token mint mismatch.');
   setMintDecimals(tokenInfo.decimals);
   if(!mark)mark=tokenInfo.price_usd
  }
  check(mintDecimals!==null,'Token decimals unavailable. Reload the token.');
  check(Number.isFinite(Number(mark))&&Number(mark)>0,'Token price unavailable.');
  const [priceNum,priceDen]=decimalRatio(String(mark).trim());
  let [valueNum,valueDen]=decimalRatio(solEntry?sol:parseAmount(amountInput.value));
  if(solEntry){valueNum*=lamports;valueDen*=1000000000n}
  const quantity=valueNum*priceDen*10n**BigInt(mintDecimals)/(valueDen*priceNum);
  const available=raw(balanceText,mintDecimals);
  check(quantity>0n,'Trade Value is below one token unit.');
  check(quantity<=available,'Trade Value exceeds your position.');
  return {quantity,roundQuantity:0n}
 }
 // A click dispatches synchronously. Never carry a signal into a later user click.
 let signal=null;
 function pressButton(buying,reason,vote){
  const button=$(buying?'buy':'sell');
  if(button.disabled||signal||!active||!watching()||!run)return;
  signal={buying,reason,vote};
  try{button.click()}finally{signal=null}
 }
 async function quoteOrder(buying){
  const lamports=entered();
  const [b,sol]=await Promise.all([balance(),vboyWallet.rate>0?vboyWallet.rate:market.solPrice()]);
  check(Number.isFinite(sol)&&sol>0,'SOL price unavailable.');
  const {quantity,roundQuantity}=buying?{quantity:0n,roundQuantity:0n}:await saleSize(b[mint],sol,lamports);
  check(buying?lamports>0n&&raw(b.SOL,9)>=lamports:quantity>0n,'Insufficient SOL or token balance.');

  const q=await (buying?vboyWallet.quote:vboyWallet.sell)(
   buying?{action:'quote',venue,pool,mint,lamports:String(lamports)}:{action:'quote',venue,pool,mint,inputTokenRaw:String(quantity)});
  check(q.pool===pool&&q.venue===venue,'Transaction does not match the chart pool.');
  const fields=buying?['expectedTokenRaw','solLimitLamports','maxWalletDebitLamports','accountRentLamports']:['inputTokenRaw','expectedSolLamports','minSolLamports'];
  check(q.wallet===owner&&q.token===mint&&q.mint===mint&&Number.isInteger(q.tokenDecimals)&&q.tokenDecimals>=0&&q.tokenDecimals<=255&&
   [...fields,'networkFeeLamports'].every(k=>uint(q[k]))&&typeof q.transaction==='string'&&q.transaction&&Number.isSafeInteger(q.expiresAt)&&/^[0-9a-f]{64}$/.test(q.approvalProof),'Invalid quote.');
  check(q.expiresAt>Date.now(),'Quote expired.');
  check(raw(b.SOL,9)>=BigInt(buying?q.maxWalletDebitLamports:q.networkFeeLamports),'Insufficient SOL including fees and account rent.');
  if(buying)check(q.inputLamports===String(lamports)&&BigInt(q.expectedTokenRaw)>0n,'Purchase size mismatch.');
  else check(q.tokenDecimals===mintDecimals&&BigInt(q.inputTokenRaw)===quantity&&raw(b[mint],q.tokenDecimals)>=quantity&&BigInt(q.minSolLamports)>0n,'Sale size differs from the requested balance.');
  const usd=String(buying?Number(lamports)/1e9*sol:Number(q.expectedSolLamports)/1e9*sol);
  return {q,usd,sol,roundQuantity,lamports}
 }
 async function reconcile(){
  const p=pending;
  check(p?.signature,'Submission uncertain. Check wallet history before placing another order.');
  const v=await vboyWallet.verify(p.signature);
  check(v.signature===p.signature,'Verification mismatch.');
  if(v.status==='failed'){pending=null;await balance();throw Error('Transaction failed. Check wallet history for fees.')}
  check(v.status==='confirmed','Awaiting confirmation. Use Verify order to check again.');
  const item=(await history()).find(x=>x.signature===p.signature);
  const d=item?.details;
  check(item?.success&&d?.tokenDataAvailable,'Waiting for transaction details. Use Verify order to check again.');
  const change=d.tokenChanges.find(x=>x.symbol===mint)?.amount;
  const qty=Math.abs(Number(change)),flow=(Number(d.solChange)-Number(d.fee))*p.sol;
  let fee=Number(d.fee)*p.sol,feeLamports=raw(d.fee,9);
  check(Number.isFinite(qty)&&qty>0&&Number.isFinite(fee)&&fee>=0&&Number.isFinite(flow)&&(p.buying?Number(change)>0&&flow<0:Number(change)<0&&flow>0),'Unexpected wallet changes. Check history.');
  const count=raw(change.replace(/^-/,'') ,p.decimals);
  check(p.buying||count===p.saleQuantity,'Sale receipt mismatch.');
  check(p===pending&&unlocked(),'Unlock to finish verification.');
  setMintDecimals(p.decimals);
  const chartCost=-flow-fee-p.rent;
  markChartFill(p.buying,(p.buying?(chartCost>0?chartCost:-flow):flow)/qty,Number(item.blockTime)*1000);
  if(p.direct&&(p.buying||!p.roundQuantity)){
   manualPosition=p.buying?manualPosition+count:0n;
   // A wallet-only fill must never start a round or arm the Watcher.
   pending=null;
   message('Confirmed '+(p.buying?'purchase':'sale')+' · '+mint+' · See wallet history.');
   await balance();
   return
  }
  let changeLamports=raw(String(d.solChange).replace(/^[-+]/,''),9);
  let gameFlow=Math.abs(flow);
  // Close only the round's share of a Watcher sale. Remaining tokens stay in Position.
  if(!p.buying){
   const sold=p.direct?p.roundQuantity:(count<rawHeld?count:rawHeld);
   feeLamports=feeLamports*sold/count;fee=Number(feeLamports)/1e9*p.sol;
   changeLamports=changeLamports*sold/count;
   const received=changeLamports-feeLamports;
   gameFlow=Number(received)/1e9*p.sol;
   if(p.direct&&sold<rawHeld){
    // A partial fill reduces the open cost basis without closing the round.
    const fraction=Number(sold)/Number(rawHeld);
    const cost=stake*fraction,net=gameFlow-cost;
    const basis=game.openCost*sold/rawHeld;
    game.closedCost+=basis;game.openCost-=basis;
    game.closedUSD+=cost;game.received+=received;game.receivedUSD+=gameFlow;
    allocation+=received;
    rawHeld-=sold;units=Number(rawHeld)/10**decimals;
    stake-=cost;paid*=1-fraction;cap+=net;realized+=net;fees+=fee;
    pending=null;
    message('Confirmed sale · '+coin+' · See wallet history.');
    await balance();
    return
   }
   if(sold<rawHeld){
    const fraction=Number(sold)/Number(rawHeld);
    game.openCost=game.openCost*sold/rawHeld;
    stake*=fraction;paid*=fraction;units=Number(sold)/10**decimals;
   }
  }
  buySecond=p.buying?Math.floor(quote.time/1000):null;
  rawHeld=p.buying?count:0n;decimals=p.decimals;
  if(p.buying){lastOverhead=p.overhead;allocation=BigInt(p.inputLamports)}
  allocation+=(p.buying?-changeLamports:changeLamports)-feeLamports;
  recordWalletFill(p.buying,p.buying?changeLamports+feeLamports:changeLamports-feeLamports,gameFlow,p.sol);
  const fill={qty,fee,cost:-flow,proceeds:gameFlow,signature:p.signature,tradePrice:(-flow-fee-p.rent)/qty};
  if(p.buying&&!(fill.tradePrice>0))fill.tradePrice=fill.cost/qty;
  pending=null;
  if(p.buying)confirmedBuy(p.reason,fill);else confirmedSale(p.reason,p.vote,fill);
  if(!p.direct){wall=Date.now();gameId=quote.id}
  if(!over&&!units&&allocation<=0n){stopGame();note='SOL allocation exhausted.'}
  if(!p.direct&&!over){
   if(watching()&&!run)pause();
   else{active=true;paused=recovering=false}
  }
  message('Confirmed '+(p.buying?'purchase':'sale')+' · '+coin+' · See wallet history.');
  await balance()
 }
 async function buttonOrder(buying){
  if($(buying?'buy':'sell').disabled||busy||pending||checking||!asset||!unlocked()||!vboyWallet.balances)return;
  const direct=!signal;
  if(signal&&(signal.buying!==buying||!active||!watching()))return;
  const {reason,vote}=signal||{reason:'Manual',vote:null};
  if($('coin').value.trim()!==mint)return message('Load the selected mint before trading.');
  if(!solEntry&&!parseAmount(amountInput.value))return message('Enter a valid trade amount.');
  let reading=true;
  busy=true;message('Requesting '+coin+' quote…');render();
  try{
   const {q,usd,sol,roundQuantity,lamports}=await quoteOrder(buying);
   check((direct||ready()&&freshTrade())&&unlocked(),direct?'Unlock the wallet to trade.':'Feed or wallet unavailable. Resume to request a new quote.');
   if(!direct&&watching()){
    check(run&&run.session===vboyWallet.session&&run.mint===mint&&rows.length<run.limit&&roundLimit===run.limit,'Resume to restart the watcher.');
    check(q.slippagePercent===3,'Unexpected swap tolerance.');
    if(buying){
     const maximum=BigInt(q.maxWalletDebitLamports);
     const tradeLimit=BigInt(q.solLimitLamports);
     const costs=BigInt(q.networkFeeLamports)+BigInt(q.accountRentLamports);
     check(tradeLimit>0n&&tradeLimit<=(lamports*103n+99n)/100n&&maximum<=tradeLimit+costs,'Quote exceeds the trade limit plus fees and rent.');
     if(run.overhead===null)run.overhead=maximum>lamports?maximum-lamports:0n;
     check(maximum<=lamports+run.overhead,'Maximum debit exceeds the run limit. Trading paused.');
    }
    else check(BigInt(q.minSolLamports)>BigInt(q.networkFeeLamports),'Sale minimum does not cover its network fee.');
   }
   check((direct||ready()&&freshTrade())&&unlocked()&&Date.now()<q.expiresAt,direct?'Quote or PIN expired. Request a new quote.':'Quote, feed or PIN expired. Resume for a new quote.');
   reading=false;
   pending={buying,reason,vote,sol,direct,roundQuantity,inputLamports:q.inputLamports,saleQuantity:buying?0n:BigInt(q.inputTokenRaw),overhead:buying&&!direct?BigInt(q.maxWalletDebitLamports)-lamports:0n,decimals:q.tokenDecimals,rent:buying?Number(q.accountRentLamports)/1e9*sol:0};
   message('Submitting to VBoy…');
   const response=await (buying?vboyWallet.buy:vboyWallet.sell)({action:buying?'buy-token':'sell-token',quote:{...q,usd}});
   check(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(response.signature||''),'No valid signature. Check wallet history.');
   pending.signature=response.signature;
   if(!unlocked())return;
   message('Verifying transaction…');
   for(const delay of [0,2000,4000,8000,16000]){
    if(delay)await new Promise(r=>setTimeout(r,delay));
    try{await reconcile();break}catch(e){if(!pending||!unlocked()||delay===16000)throw e}
   }
  }catch(e){
   if(direct){
    message(e.message+(pending&&!pending.signature?' Check wallet history. Submission status unknown.':''))
   }else if(reading&&run&&unlocked()&&quoteInterrupted(e)){
    message(e.message.replace(/ Resume to request a new quote\.| Resume for a new quote\./,''))
   }else{
    pause();
    if(!pending)endRun();
    message(e.message+(pending&&!pending.signature?' Check wallet history. Submission status unknown.':''))
   }
  }
  finally{busy=false;render()}
 }
 return {pressButton,setMintDecimals,init,clearAllocation,startRun,extendRun,endRun,mode,fromUSD,render:controls,get busy(){return busy||!!pending}}
})();

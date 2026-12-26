'use strict';
// Local paper trading only. Public market data is the only external input.
const broker=(()=>{
 const market=window.VHouseMarketData;
 const initial=1000000000n,storageKey='vba.paper.v2';
 let asset,busy=false,checking=false,rawHeld=0n,decimals=0;
 let book={sol:String(initial),positions:{},history:[]};
 try{
  const saved=JSON.parse(sessionStorage.getItem(storageKey));
  if(saved?.positions&&Array.isArray(saved.history)&&/^\d+$/.test(saved.sol))book=saved
 }catch{}
 const account={balances:{}};
 function metadata(){return {mode:'Simulated SOL',initial_sol:1,slippage_percent:3}}
 function format(n,d){
  const digits=n.toString().padStart(d+1,'0');
  if(!d)return digits;
  const tail=digits.slice(-d).replace(/0+$/,'');
  return digits.slice(0,-d)+(tail?'.'+tail:'')
 }
 function balances(){
  account.balances.SOL=format(BigInt(book.sol),9);
  const pos=book.positions[mint];
  account.balances[mint]=pos?format(BigInt(pos.units),pos.decimals):'0'
 }
 function drawHistory(){
  const log=$('walletLog');log.replaceChildren();
  for(const line of book.history){
   const row=document.createElement('div');row.textContent=line;log.append(row)
  }
  if(!book.history.length)log.textContent='No simulated trades yet.'
 }
 let rate=0,allocation=null,solEntry=false;
 const toSOL=n=>String(Number(n)/1e9)+' SOL';
 function entered(){
  const v=$('solAmount').value;
  if(solEntry){
   if(!/^(?:[0-9]+(?:[.][0-9]{0,9})?|[.][0-9]{1,9})$/.test(v))return 0n;
   return raw(v.startsWith('.')?'0'+v:v,9)
  }
  const n=Math.floor(Number(amountInput.value)/rate*1e9);
  return Number.isSafeInteger(n)&&n>0?BigInt(n):0n
 }
 function syncInputs(){
  if(!rate||position||over||rows.length)return;
  if(solEntry){
   const value=Number(entered())/1e9*rate;
   amountInput.value=value>0?value.toFixed(4):'';
   editAmount()
  }else $('solAmount').value=entered()? (Number(entered())/1e9).toFixed(9).replace(/0+$/,'').replace(/[.]$/,''):''
 }
 function fromUSD(){solEntry=false;syncInputs()}
 // Keep confirmed game totals independent of the wallet's rolling history.
 const emptyGame=()=>({spent:0n,received:0n,openCost:0n,closedCost:0n,spentUSD:0,receivedUSD:0,closedUSD:0});
 let game=emptyGame(),displayRate=0;
 function recordWalletFill(buying,lamports,usd,quoteRate){
  displayRate=quoteRate;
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
 function displayWallet(show){
  $('walletGrid').hidden=!show;
  if(!show)return;
  const dollars=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:Math.abs(value)<0.01?6:4});
  const sol=value=>{
   const n=value<0n?-value:value;
   const fraction=String(n%1000000000n).padStart(9,'0').replace(/0+$/,'');
   return (value<0n?'−':'')+String(n/1000000000n)+(fraction?'.'+fraction:'')+' SOL'
  };
  put('walletSOL',account.balances.SOL+' SOL');
  put('walletUSD',displayRate>0?'≈ '+dollars(Number(account.balances.SOL)*displayRate):'USD unavailable');
  put('spentUSD',dollars(game.spentUSD));
  put('spentSOL',sol(game.spent));
  put('receivedUSD',dollars(game.receivedUSD));
  put('receivedSOL',sol(game.received));
  const earned=game.receivedUSD-game.closedUSD;
  put('netUSD',dollars(earned),earned?col(earned):'');
  put('netSOL',sol(game.received-game.closedCost));
 }
 function clearAllocation(){rawHeld=0n;endRun();lastOverhead=0n;game=emptyGame();allocation=null;solEntry=false;$('solAmount').value=''}
 let run=null,lastOverhead=0n;
 function endRun(){run=null}
 function mode(){return watching()?'Simulated automatic trades':'Manual'}
 function extendRun(){
  if(!run)return true;
  run.limit=roundLimit+20;
  return true
 }
 const message=(s)=>put('walletStatus',s);
 const check=(v,s)=>{if(!v)throw Error(s)};
 const uint=x=>typeof x==='string'&&/^\d+$/.test(x);
 function raw(value,d){
  const [a,b='']=String(value).split('.');
  check(uint(a)&&(!b||uint(b))&&!/[1-9]/.test(b.slice(d)),'Invalid token amount.');
  return BigInt(a+b.padEnd(d,'0').slice(0,d))
 }
 function pause(){active=recovering=false;paused=!!position}
 function controls(){
  displayWallet(true);
  $('refresh').disabled=busy||checking;
  const blocked=!asset||busy||checking;
  if(blocked)$('play').disabled=true;
  $('buy').disabled=!!blocked||entered()<=0n||(!solEntry&&!parseAmount(amountInput.value));
  $('sell').disabled=!!blocked||!/[1-9]/.test(account.balances[mint]);
  if(asset)put('stake',account.balances[mint]+' '+coin);
  $('reset').disabled=busy;
  $('coin').disabled=!!(busy||units);
  $('watch').disabled=busy;
  if(busy){
   $('extend').disabled=amountInput.disabled=roundInput.disabled=true;
  }
  const size=entered();
  $('solAmount').disabled=amountInput.disabled||!rate;
  if(!solEntry&&!amountInput.disabled)syncInputs();
  put('cash',account.balances.SOL+' SOL');
  put('nextSol',units?'After sale':over?'Complete':size>0n?toSOL(size):'—');
  put('route',asset?'SOL → '+coin+' → SOL · Simulated · 3% tolerance':'');
  if(!units&&!active&&!recovering&&(!rate||size<=0n||size>raw(account.balances.SOL,9))){
   $('play').disabled=true;
  }
  if(size>raw(account.balances.SOL,9)&&!units)put('nextSol','Insufficient SOL');

 }
 async function refresh(){
  if(busy||checking)return;
  checking=true;
  try{
   const n=await market.solPrice();
   check(Number.isFinite(n)&&n>0,'SOL price unavailable.');
   displayRate=rate=n;syncInputs();message('Practice only · 1 fake SOL starting balance · 3% tolerance.')
  }catch(e){message(e.message+' Use Refresh to retry.')}
  finally{checking=false;render()}
 }
 function init(){
  balances();drawHistory();put('funds','FAKE SOL');
  $('records').hidden=$('refresh').hidden=false;
  $('refresh').onclick=refresh;
  $('buy').onclick=()=>buttonOrder(true);
  $('sell').onclick=()=>buttonOrder(false);
  asset=validMint(mint)&&mint!==market.assets[0].mint;
  if(mint)coin=mint.slice(0,6);
  $('solAmount').oninput=()=>{solEntry=true;syncInputs()};
  $('watch').onchange=()=>{
   endRun();if(watching())pick=0;
   if((active&&!position)||(position&&watching())){pause();message('Resume to start the watcher.')}
   render()
  };
  refresh()
 }
 function startRun(){
  if(busy||checking||!asset||!canPlay())return false;
  if(!position)allocation=entered();
  if(watching()&&!run)run={limit:roundLimit,mint};
  return true
 }
 // Position is the available balance. Trade Value determines the sale size.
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
 async function marketMark(){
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
  return String(mark).trim()
 }
 function tradeSize(mark,sol,lamports){
  const [priceNum,priceDen]=decimalRatio(mark);
  let [valueNum,valueDen]=decimalRatio(solEntry?sol:parseAmount(amountInput.value));
  if(solEntry){valueNum*=lamports;valueDen*=1000000000n}
  const quantity=valueNum*priceDen*10n**BigInt(mintDecimals)/(valueDen*priceNum);
  check(quantity>0n,'Trade Value is below one token unit.');
  return quantity
 }
 function saleSize(quantity){
  const available=BigInt(book.positions[mint]?.units||0);
  check(quantity<=available,'Trade Value exceeds your position.');
  check(available>=rawHeld,'Simulated position is too small.');
  // Spend holdings outside the round first.
  const free=available-rawHeld;
  return {quantity,roundQuantity:quantity>free?quantity-free:0n}
 }
 // A click dispatches synchronously. Never carry a signal into a later user click.
 let signal=null;
 function pressButton(buying,reason,vote){
  const button=$(buying?'buy':'sell');
  if(button.disabled||signal||!active||!watching()||!run)return;
  signal={buying,reason,vote};
  try{button.click()}finally{signal=null}
 }
 // Approximate constant-product execution from the selected pool's USD liquidity.
 // Compare the modeled output to the unadjusted quote, never a fixed 3% fee.
 function estimatedOutput(quoted,usd){
  const depth=Number.isFinite(poolLiquidity)&&poolLiquidity>0?poolLiquidity/2:Infinity;
  const [n,d]=decimalRatio(1+usd/depth);
  const output=quoted*d/n;
  check(output>0n,'Trade Value is too small.');
  check(output*100n>=quoted*97n,'ExceededSlippage · Estimated price impact exceeds 3%.');
  return output
 }
 async function buttonOrder(buying){
  if($(buying?'buy':'sell').disabled||busy||checking||!asset)return;
  const decision=signal;
  if(decision&&(decision.buying!==buying||!active||!watching()))return;
  if($('coin').value.trim()!==mint)return message('Load the selected mint before trading.');
  if(!solEntry&&!parseAmount(amountInput.value))return message('Enter a valid trade amount.');
  busy=true;render();
  try{
   const lamports=entered(),sol=rate;
   check(sol>0&&lamports>0n,'Enter a valid trade amount.');
   const mark=await marketMark();
   if(decision){
    check(run&&run.mint===mint&&active&&watching()&&rows.length<run.limit,'Resume to restart the watcher.');
    check(ready()&&freshTrade(),'Feed or wallet unavailable.');
   }
   const previous=book.positions[mint];
   check(!previous||previous.decimals===mintDecimals,'Token decimals changed.');
   const held=BigInt(previous?.units||0);
   let count,delta,roundQuantity=0n;
   const [pn,pd]=decimalRatio(mark),[sn,sd]=decimalRatio(sol);
   const scale=10n**BigInt(mintDecimals);
   if(buying){
    check(BigInt(book.sol)>=lamports,'Insufficient fake SOL.');
    const quoted=lamports*sn*pd*scale/(1000000000n*sd*pn);
    count=estimatedOutput(quoted,Number(lamports)/1e9*sol);
    delta=-lamports
   }else{
    const size=saleSize(tradeSize(mark,sol,lamports));
    count=size.quantity;roundQuantity=size.roundQuantity;
    const quoted=count*pn*sd*1000000000n/(scale*pd*sn);
    delta=estimatedOutput(quoted,Number(count)/Number(scale)*Number(mark))
   }
   const next=held+(buying?count:-count);
   book.sol=String(BigInt(book.sol)+delta);
   book.positions[mint]={units:String(next),decimals:mintDecimals};
   const signature='SIM-'+(book.history.length+1);
   const line=new Date().toLocaleString()+' · '+(buying?'BUY ':'SELL ')+format(count,mintDecimals)+' '+coin+' · '+(buying?'−':'+')+toSOL(buying?-delta:delta);
   book.history.unshift(line);
   try{sessionStorage.setItem(storageKey,JSON.stringify(book))}catch{}
   balances();drawHistory();
   settle({signature,buying,roundQuantity,direct:!decision,reason:decision?.reason||'Manual',vote:decision?.vote||null},count,delta,sol);
   message('Simulated '+line)
  }catch(error){
   if(decision&&!quoteInterrupted(error)){pause();endRun()}
   message(error.message==='Feed or wallet unavailable.'?'Waiting for a fresh market price.':error.message)
  }finally{busy=false;render()}
 }
 function settle(p,count,delta,sol){
  if(p.direct&&(p.buying||!p.roundQuantity))return;
  let amount=p.buying?-delta:delta;
  if(!p.buying){
   const sold=p.direct?p.roundQuantity:(count<rawHeld?count:rawHeld);
   amount=amount*sold/count;
   const fraction=Number(sold)/Number(rawHeld);
   if(p.direct&&sold<rawHeld){
    const basis=game.openCost*sold/rawHeld,cost=stake*fraction;
    const usd=Number(amount)/1e9*sol,net=usd-cost;
    game.closedCost+=basis;game.openCost-=basis;game.closedUSD+=cost;
    game.received+=amount;game.receivedUSD+=usd;
    allocation+=amount;rawHeld-=sold;units=Number(rawHeld)/10**decimals;
    stake-=cost;paid*=1-fraction;cap+=net;realized+=net;
    return
   }
   if(sold<rawHeld){
    game.openCost=game.openCost*sold/rawHeld;
    stake*=fraction;paid*=fraction;units=Number(sold)/10**decimals
   }
  }
  rawHeld=p.buying?count:0n;decimals=mintDecimals;
  allocation=p.buying?0n:allocation+amount;
  const qty=Number(count)/10**decimals,usd=Number(amount)/1e9*sol;
  recordWalletFill(p.buying,amount,usd,sol);
  const fill={qty,fee:0,cost:usd,proceeds:usd,signature:p.signature,tradePrice:usd/qty};
  if(p.buying)confirmedBuy(p.reason,fill);else confirmedSale(p.reason,p.vote,fill);
  if(!p.direct){wall=Date.now();gameId=quote.id}
 }
 return {simulated:true,metadata,pressButton,setMintDecimals,init,clearAllocation,startRun,extendRun,endRun,mode,fromUSD,render:controls,get busy(){return busy}}
})();

'use strict';
// Mirror of VBA with a quote-only transport and in-memory SOL settlement.
const broker=(()=>{
 const market=window.VHouseMarketData;
 let seed,channel,key,waiting,locked=false,simHistory=[],funded=false;
 let asset,account,busy=false,pending=null,rawHeld=0n,decimals=0,checking=false;
 const unlocked=()=>!!account&&!locked;
 function receive(start){
  key=location.hash.slice(1);
  let carry;
  try{carry=JSON.parse(sessionStorage.getItem('vba.sim.transfer'));sessionStorage.removeItem('vba.sim.transfer')}catch{}
  if(carry?.mint===mint&&!key){key=carry.key;seed=carry}
  if(!/^[0-9a-f-]{36}$/i.test(key))return start();
  history.replaceState(null,'',location.pathname+location.search);
  channel=new BroadcastChannel('vba-snapshot-'+key);
  let opened=false;
  function open(){if(opened)return;opened=true;clearTimeout(timer);start()}
  const timer=setTimeout(open,10000);
  channel.onmessage=({data})=>{
   if(!opened&&data?.state&&data.mint===mint){seed=data;open();return}
   if(data?.records&&seed){seed.history=data.records;drawHistory();return}
   if(data?.type==='swaps'){
    const job=reads.get(data.id);
    if(job){
     clearTimeout(job.timer);
     if(data.pending){job.timer=setTimeout(job.fallback,16000);return}
     reads.delete(data.id);
     if(data.error)job.reject(Error(data.error));else job.resolve(data.rows)
    }
    return
   }
   if(waiting&&data?.id===waiting.id){
    const job=waiting;waiting=null;clearTimeout(job.timer);
    if(data.error)job.reject(Error(data.error));else job.resolve(data.quote)
   }
  };
  if(seed)open();else channel.postMessage('ready')
 }
 const reads=new Map();
 function readSwaps(pool){
  if(!channel||!seed||seed.state?.pool!==pool)return null;
  return new Promise((resolve,reject)=>{
   const id=crypto.randomUUID();
   const fallback=()=>{reads.delete(id);resolve(null)};
   reads.set(id,{resolve,reject,fallback,timer:setTimeout(fallback,1500)});
   channel.postMessage({type:'swaps',id,pool})
  })
 }
 function requestQuote(buying,amount){
  return new Promise((resolve,reject)=>{
   const id=crypto.randomUUID();
   const timer=setTimeout(()=>{waiting=null;reject(Error('Quote unavailable. Keep the original VBA tab open and unlocked.'))},45000);
   waiting={id,timer,resolve,reject};
   channel.postMessage({type:'quote',id,side:buying?'buy':'sell',mint,amount:String(amount)})
  })
 }
 function beforeLoad(code){
  if(!account||locked||busy)return false;
  sessionStorage.setItem('vba.sim.transfer',JSON.stringify({key,mint:code,watch:watching(),usd:amountInput.value,sol:$('solAmount').value,rounds:roundInput.value,
   wallet:{balance:account.balances.SOL,rate,displayRate,solEntry,address:seed.wallet.address},history:seed.history,at:seed.at}));
  return true
 }
 function metadata(){return {mode:'Simulated SOL',snapshot_utc:new Date(seed.at).toISOString(),initial_sol:seed.wallet.balance}}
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
 const emptyGame=()=>({spent:0n,received:0n,closedCost:0n,spentUSD:0,receivedUSD:0,closedUSD:0});
 let game=emptyGame(),displayRate=0;
 function recordWalletFill(buying,lamports,usd,quoteRate){
  displayRate=quoteRate;
  if(buying){
   game.spent+=lamports;
   game.spentUSD+=usd;
  }else{
   game.received+=lamports;
   game.receivedUSD+=usd;
   // A verified sale closes the entire lot, so open purchases never count as losses.
   game.closedCost=game.spent;
   game.closedUSD=game.spentUSD;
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
 function mode(){return watching()?'Simulated SOL · automatic trades':'Manual'}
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

 function drawHistory(){
  const log=$('walletLog');log.replaceChildren();
  if(!unlocked())return;
  for(const text of [...simHistory,...(seed?.history||[])]){
   const line=document.createElement('div');line.textContent=text;log.append(line)
  }
  if(!log.children.length)log.textContent='No transactions found.'
 }
 function init(){
  asset=validMint(mint)&&mint!==market.assets[0].mint;
  $('solAmount').oninput=()=>{solEntry=true;syncInputs()};
  $('watch').onchange=()=>{
   endRun();if(watching())pick=0;
   if((active&&!position)||(position&&watching())){pause();note='Resume to start the watcher.';message(note)}
   render()
  };
  $('refresh').onclick=async()=>{
   if(busy||checking)return;
   checking=true;
   try{
    const n=await market.solPrice();
    check(Number.isFinite(n)&&n>0,'SOL price unavailable.');
    rate=displayRate=n;syncInputs();message('SOL conversion refreshed.')
   }catch(e){message(e.message)}finally{checking=false;render()}
  };
  $('lock').onclick=()=>{
   locked=true;pause();endRun();drawHistory();put('funds','');message('Locked. Reopen the simulator from VBA.');render()
  };
 }
 function restore(){
  const w=seed?.wallet;
  if(!w){message('Open Round simulator from an unlocked VBA session to copy the wallet and settings.');render();return}
  account={balances:{SOL:w.balance}};
  rate=w.rate;displayRate=w.displayRate;solEntry=w.solEntry;
  put('funds',w.address);
  $('watch').checked=seed.watch;roundInput.value=seed.rounds;amountInput.value=seed.usd;$('solAmount').value=seed.sol;
  if(seed.state){
   ({coin,pool,leg,venue,feedNote,historyNote,poolLiquidity,quote,opening,dateKey,series,daily,moves,price,delta,historyStamp,queue,tail,collectionStart,seq,lastSuccess,segments,roundLimit,startingAmount,units,paid,cap,rows,over,position,elapsed,total,fees,switches,realized,first,entry,stake,dir,why,note,pick,reviewAt,waiting,peakAt,rideTrades,lastVote,journal,roundSwaps,startedAt,blockVolume,tape,synced,carry,block,decision,gameId,high,low,capturing,riding,evidence}=structuredClone(seed.state));
   for(const [id,value] of Object.entries(seed.fields))put(id,value);
   if(pool)$('tradesLink').href='https://www.geckoterminal.com/solana/pools/'+pool;
   if(/^https:\/\//i.test(seed.logo||'')){$('logo').onload=()=>$('logo').hidden=false;$('logo').src=seed.logo}

   active=seed.active;paused=seed.paused;recovering=seed.recovering;wall=Date.now();
   game=w.game;allocation=w.allocation;rawHeld=w.rawHeld;decimals=w.decimals;lastOverhead=w.lastOverhead;
   if(watching()&&(active||position)&&!over)run={limit:roundLimit,overhead:w.overhead,mint};
   if(seed.inFlight){pause();note='Pending transaction excluded. Resume from the last confirmed position.';message(note)}
  }else{
   roundLimit=Number(seed.rounds);startingAmount=cap=Number(seed.usd);
  }
  document.title='Round simulator · '+coin;
  if(!seed.inFlight)message('Session copied · Simulated SOL only.');
  drawHistory();render()
 }
 function pause(){
  active=recovering=false;paused=!!position;
 }
 function controls(){

  const ok=unlocked()&&account;
  displayWallet(!!ok);

  $('refresh').hidden=$('records').hidden=$('lock').hidden=!ok;
  $('lock').disabled=busy;
  $('refresh').disabled=busy||checking;
  $('refresh').textContent=pending?'Verify order':'Refresh';
  if(!ok||!asset||busy||pending||checking)$('play').disabled=$('buy').disabled=$('sell').disabled=true;
  if(watching())$('buy').disabled=$('sell').disabled=true;
  else if(!units)$('sell').disabled=true;else $('buy').disabled=true;
  $('reset').disabled=!!(busy||pending);
  $('coin').disabled=!!(busy||pending||units);
  $('watch').disabled=busy||!!pending;
  if(busy||pending){
   $('extend').disabled=amountInput.disabled=roundInput.disabled=true;
  }
  const size=allocation??entered();
  $('solAmount').disabled=amountInput.disabled||!rate;
  if(!solEntry&&!amountInput.disabled)syncInputs();
  put('cash',ok?account.balances.SOL+' SOL':'—');
  put('nextSol',units?'After sale':over?'Complete':size>0n?toSOL(size):'—');
  put('route',asset?'SOL → '+coin+' → SOL · Pump.fun and PumpSwap':'');
  if(!units&&!active&&!recovering&&(!rate||size<=0n||!ok||size>raw(account.balances.SOL,9))){
   $('play').disabled=$('buy').disabled=true;
  }
  if(ok&&size>raw(account.balances.SOL,9)&&!units)put('nextSol','Insufficient SOL');

  if(busy||pending){
   put('side',pending?'VERIFY':$('review').open?'REVIEW':'QUOTE','big y');put('reason',$('walletStatus').textContent);
  }
 }
 function approve(title,terms,q,label="Simulate"){
  put("approve",label);
  const dialog=$('review');
  put('orderTitle',title);put('terms',terms+'\n\nMint '+mint+'\nSimulated wallet '+seed.wallet.address+'\nExpires '+new Date(q.expiresAt).toLocaleTimeString());
  dialog.returnValue='cancel';
  $('cancelOrder').onclick=()=>dialog.close('cancel');
  $('approve').onclick=()=>dialog.close('approve');
  dialog.showModal();
  return new Promise(resolve=>{
   const timer=setTimeout(()=>dialog.close('expired'),Math.max(0,q.expiresAt-Date.now()));
   dialog.onclose=()=>{clearTimeout(timer);resolve(dialog.returnValue)}
  })
 }
 function startRun(){
  if(busy||checking||pending||!asset||!unlocked()||!account||!canPlay())return false;
  if(!position)allocation=entered();
  if(!watching())return true;
  if(!run)run={limit:roundLimit,overhead:units?lastOverhead:null,mint};
  return run.mint===mint&&run.limit===roundLimit
 }

 async function quoteOrder(buying){
  const sol=await market.solPrice();
  check(Number.isFinite(sol)&&sol>0,'SOL price unavailable.');
  const symbol=coin,lamports=allocation;
  check(buying?lamports>0n&&raw(account.balances.SOL,9)>=lamports:rawHeld>0n,'Insufficient SOL or invalid position size.');
  const q=await requestQuote(buying,buying?lamports:rawHeld);
  const fields=buying?['expectedTokenRaw','solLimitLamports','maxWalletDebitLamports','accountRentLamports']:['inputTokenRaw','expectedSolLamports','minSolLamports'];
  check(q.token===mint&&q.mint===mint&&Number.isInteger(q.tokenDecimals)&&q.tokenDecimals>=0&&q.tokenDecimals<=255&&
   [...fields,'networkFeeLamports'].every(k=>uint(q[k]))&&Number.isSafeInteger(q.expiresAt)&&q.expiresAt>Date.now(),'Invalid or expired quote.');
  if(buying){
   check(uint(q.estimatedWalletDebitLamports),'Quoted wallet debit unavailable.');
   // A simulated account already created in this game does not pay rent again.
   if(funded){
    const rent=BigInt(q.accountRentLamports);
    q.estimatedWalletDebitLamports=String(BigInt(q.estimatedWalletDebitLamports)-rent);
    q.maxWalletDebitLamports=String(BigInt(q.maxWalletDebitLamports)-rent);
    q.accountRentLamports='0';
   }
  }
  check(raw(account.balances.SOL,9)>=BigInt(buying?q.maxWalletDebitLamports:q.networkFeeLamports),'Insufficient SOL including fees and account rent.');
  if(buying)check(q.inputLamports===String(lamports)&&BigInt(q.expectedTokenRaw)>0n,'Purchase size mismatch.');
  else check(q.tokenDecimals===decimals&&BigInt(q.inputTokenRaw)===rawHeld&&BigInt(q.minSolLamports)>0n,'Sale size differs from the purchased position.');
  const terms=buying?'Spend '+toSOL(lamports)+' (about $'+(Number(lamports)/1e9*sol).toFixed(4)+')\nExpected '+Number(q.expectedTokenRaw)/10**q.tokenDecimals+' '+symbol+'\nMaximum debit '+Number(q.maxWalletDebitLamports)/1e9+' SOL including fees and rent':
   'Sell '+units+' '+symbol+'\nExpected '+Number(q.expectedSolLamports)/1e9+' SOL\nMinimum '+Number(q.minSolLamports)/1e9+' SOL before fees';
  return {q,sol,terms:terms+'\nNetwork fee '+Number(q.networkFeeLamports)/1e9+' SOL'}
 }
 function settle(q,sol,buying,reason,vote){
  const network=BigInt(q.networkFeeLamports);
  const debit=buying?BigInt(q.estimatedWalletDebitLamports):0n;
  const rent=buying?BigInt(q.accountRentLamports):0n;
  const delta=buying?-debit:BigInt(q.expectedSolLamports)-network;
  const next=raw(account.balances.SOL,9)+delta;
  const count=BigInt(buying?q.expectedTokenRaw:q.inputTokenRaw);
  const qty=Number(count)/10**q.tokenDecimals;
  check(next>=0n&&qty>0&&Number.isFinite(qty)&&
    (buying?debit>network+rent&&debit<=BigInt(q.maxWalletDebitLamports):delta>0n&&BigInt(q.expectedSolLamports)>=BigInt(q.minSolLamports)),'Invalid quoted wallet change.');
  const fee=Number(network)/1e9*sol,flow=Number(delta)/1e9*sol;
  const p={signature:'SIM-'+(simHistory.length+1),buying,reason,vote,rent:Number(rent)/1e9*sol};
  account.balances.SOL=(next/1000000000n).toString()+'.'+String(next%1000000000n).padStart(9,'0');
  if(buying){lastOverhead=BigInt(q.maxWalletDebitLamports)-allocation;funded=true}
  rawHeld=buying?count:0n;decimals=q.tokenDecimals;
  allocation+=delta;
  recordWalletFill(buying,buying?-delta:delta,Math.abs(flow),sol);
  const fill={qty,fee,cost:-flow,proceeds:flow,signature:p.signature,tradePrice:(-flow-fee-p.rent)/qty};
  if(p.buying&&!(fill.tradePrice>0))fill.tradePrice=fill.cost/qty;
  pending=null;
  if(p.buying)confirmedBuy(p.reason,fill);else confirmedSale(p.reason,p.vote,fill);
  wall=Date.now();gameId=quote.id;
  if(!over&&!units&&allocation<=0n){stopGame();note='SOL allocation exhausted.'}
  if(!over){
   if(watching()&&!run)pause();
   else{active=!!ready();paused=false;recovering=!active}
  }
  simHistory.unshift(new Date().toLocaleString()+' · Simulated '+(buying?'BUY ':'SELL ')+qty+' '+coin+' · '+(buying?'−':'+')+toSOL(buying?-delta:delta));
  drawHistory();message('Simulated '+(buying?'purchase':'sale')+' · '+coin)
 }
 async function order(buying,reason,vote){
  if(busy||pending||!active||!asset||!unlocked())return;
  let reading=true;
  busy=true;active=recovering=paused=false;message('Requesting '+coin+' quote…');render();
  try{
   const {q,sol,terms}=await quoteOrder(buying);
   check(ready()&&freshTrade()&&unlocked(),'Feed or wallet unavailable. Resume to request a new quote.');
   if(watching()){
    check(run&&run.mint===mint&&rows.length<run.limit&&roundLimit===run.limit,'Resume to restart the watcher.');
    check(q.slippagePercent===1,'Unexpected swap tolerance.');
    if(buying){
     const maximum=BigInt(q.maxWalletDebitLamports);
     const tradeLimit=BigInt(q.solLimitLamports);
     const costs=BigInt(q.networkFeeLamports)+BigInt(q.accountRentLamports);
     check(tradeLimit>0n&&tradeLimit<=(allocation*101n+99n)/100n&&maximum<=tradeLimit+costs,'Quote exceeds the trade limit plus fees and rent.');
     if(run.overhead===null)run.overhead=maximum>allocation?maximum-allocation:0n;
     check(maximum<=allocation+run.overhead,'Maximum debit exceeds the run limit. Trading paused.');
    }
    else check(BigInt(q.minSolLamports)>BigInt(q.networkFeeLamports),'Sale minimum does not cover its network fee.');
   }else{
    const result=await approve((buying?'Buy ':'Sell ')+coin,reason+'\n'+terms,q);
    check(result==='approve','Order cancelled. Resume to continue.');
   }
   check(ready()&&freshTrade()&&unlocked()&&Date.now()<q.expiresAt,'Quote, feed or PIN expired. Resume for a new quote.');
   reading=false;
   settle(q,sol,buying,reason,vote)
  }catch(e){
   if(reading&&run&&unlocked()&&quoteInterrupted(e)){
    message(e.message.split('. Resume')[0]+' · '+note)
   }else{
    pause();note=e.message;endRun();message(e.message)
   }
  }
  finally{busy=false;render()}
 }
 return {simulated:true,readSwaps,receive,restore,metadata,beforeLoad,init,clearAllocation,startRun,extendRun,endRun,mode,fromUSD,render:controls,order,get busy(){return busy}}
})();

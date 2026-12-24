'use strict';
// Standalone fake wallet. Only the shared public market feed and SOL price are used.
const broker=(()=>{
 const market=window.VHouseMarketData;
 const simulated=true;
 let seed=null,base=null,account={balances:{SOL:'0'}},rate=0,allocation=null,solEntry=false;
 let ledger=[],exists=false,initialExists=false,overhead=null,initialSOL=0n,refreshing=false,stamp=0;
 const raw=(v,d=9)=>{const [a,b='']=String(v).split('.');return BigInt((a||'0')+b.padEnd(d,'0').slice(0,d))};
 const decimal=n=>String(n/1000000000n)+'.'+String(n%1000000000n).padStart(9,'0').replace(/0+$/,'').padEnd(1,'0');
 const toSOL=n=>decimal(n)+' SOL';
 const message=s=>put('walletStatus',s);
 const settings=['swapFee','networkFee','slip','rent','tolerance'];
 function receive(start){
  const key=location.hash.slice(1);
  if(!/^[0-9a-f-]{36}$/i.test(key))return start();
  history.replaceState(null,'',location.pathname+location.search);
  const channel=new BroadcastChannel('vba-snapshot-'+key);
  function finish(data){
   clearTimeout(timer);
   if(data?.mint===mint)seed=data;
   if(seed?.waitHistory){
    const timeout=setTimeout(()=>{channel.close();seed.waitHistory=false;drawLog()},30000);
    channel.onmessage=e=>{
     clearTimeout(timeout);channel.close();seed.waitHistory=false;
     seed.history=e.data.records||[];drawLog()
    }
   }else channel.close();
   start()
  }
  const timer=setTimeout(()=>finish(null),5000);
  channel.onmessage=e=>finish(e.data);
  channel.postMessage('ready')
 }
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
 function setSOL(n){account.balances.SOL=decimal(n)}
 function drawLog(){
  const container=$('walletLog');container.replaceChildren();
  for(const text of [...ledger,...(seed?.history||[]).map(x=>'Live snapshot · '+x)]){
   const line=document.createElement('div');line.textContent=text;container.append(line)
  }
  if(!container.children.length)container.textContent=seed?.waitHistory?'Loading snapshot history…':'No simulated transactions yet.'
 }
 function clearAllocation(){
  allocation=null;overhead=null;game=emptyGame();exists=initialExists;
  setSOL(initialSOL);ledger=[];solEntry=false;$('solAmount').value='';drawLog()
 }
 function validCosts(){
  return settings.every(k=>{
   const v=$(k).value;
   if(!v||!Number.isFinite(+v)||+v<0)return false;
   if(k==='networkFee'||k==='rent')return /^([0-9]+([.][0-9]{0,9})?|[.][0-9]{1,9})$/.test(v)&&Number.isSafeInteger(Math.round(+v*1e9));
   return +v<=(k==='tolerance'?100:99)
  })
 }
 function prefs(){
  return Object.fromEntries(settings.map(k=>[k,$(k).value]))
 }
 function metadata(){
  return {mode:'Simulated SOL',snapshot_utc:seed?new Date(seed.at).toISOString():'',initial_sol:decimal(initialSOL),...prefs()}
 }
 function beforeLoad(){
  sessionStorage.setItem('sim.next',JSON.stringify({sol:account.balances.SOL,usd:amountInput.value,solValue:$('solAmount').value,solEntry,rate,watch:watching(),roundLimit,costs:prefs()}))
 }
 function init(){
  if(!seed){
   try{base=JSON.parse(sessionStorage.getItem('sim.next'));sessionStorage.removeItem('sim.next')}catch{}
  }
  $('restore').onclick=()=>{reset();restore()};
  $('refresh').onclick=()=>refresh(true);
  $('watch').onchange=()=>{if(watching())pick=0;render()};
  $('solAmount').oninput=()=>{solEntry=true;syncInputs()};
  $('newGame').onclick=()=>{
   const value=$('fakeBalance').value;
   if(!/^([0-9]+([.][0-9]{0,9})?|[.][0-9]{1,9})$/.test(value)||!Number.isSafeInteger(Math.round(Number(value)*1e9))||!validCosts()){
    put('settingsError','Check the balance and cost inputs. SOL accepts up to 9 decimal places.');return
   }
   initialSOL=raw(value);initialExists=$('hasAccount').checked;
   reset();syncInputs();put('settingsError','');$('settings').open=false;
   message('New simulation ready. Adjust the trade amount and rounds, then press Play.');render()
  }
 }
 function restore(){
  const w=seed?.wallet;
  for(const k of settings)$(k).value=base?.costs?.[k]??$(k).defaultValue;
  put('settingsError','');
  if(seed){
   ({coin,pool,leg,venue,feedNote,historyNote,poolLiquidity,quote,opening,dateKey,series,daily,moves,price,delta,historyStamp,queue,tail,coverage,seq,lastSuccess,segments,roundLimit,startingAmount,units,paid,cap,rows,over,position,elapsed,total,fees,switches,realized,first,entry,stake,dir,why,note,pick,reviewAt,waiting,peakAt,rideTrades,lastVote,journal,roundSwaps,startedAt,blockVolume,tape,synced,carry,block,decision,gameId,high,low,capturing,riding,evidence}=structuredClone(seed.state));
   active=recovering=false;paused=position&&!over;wall=Date.now();
   for(const [id,value] of Object.entries(seed.fields))put(id,value);
   if(pool)$('tradesLink').href='https://www.geckoterminal.com/solana/pools/'+pool;
   if(/^https:\/\//i.test(seed.logo||'')){$('logo').onload=()=>$('logo').hidden=false;$('logo').src=seed.logo}
   $('watch').checked=seed.watch;roundInput.value=seed.rounds;amountInput.value=seed.usd;$('solAmount').value=seed.sol;
   document.title='Round simulator · '+coin;
   if(w){
    game=structuredClone(w.game);allocation=w.allocation;solEntry=w.solEntry;overhead=units?w.lastOverhead:null
   }
  }else if(base){
   $('watch').checked=base.watch;roundInput.value=String(roundLimit=base.roundLimit);
   amountInput.value=base.usd;$('solAmount').value=base.solValue;solEntry=base.solEntry;
   cap=startingAmount=parseAmount(base.usd)??startingAmount
  }
  rate=w?.rate||base?.rate||0;displayRate=w?.displayRate||rate;stamp=Date.now();
  account.balances.SOL=w?.balance??base?.sol??'0';
  initialSOL=raw(account.balances.SOL);initialExists=exists=!!(w?.ownsToken||units);
  $('hasAccount').checked=exists;$('fakeBalance').value=account.balances.SOL;
  put('funds',w?.address||'Fake SOL');
  $('restore').hidden=!seed;
  if(!w&&!base)$('settings').open=true;
  message(w?(seed.inFlight?'Order pending at copy time. Using the last confirmed state.':'Session copied · '+new Date(seed.at).toLocaleTimeString()+' · Only fake SOL moves here.'):base?'Simulated wallet · New market.':'No wallet balance copied. Enter fake SOL in Simulation settings or reopen from unlocked VBA.');
  drawLog();render();if(!rate)refresh(false)
 }
 async function refresh(manual){
  if(refreshing)return;
  refreshing=true;stamp=Date.now();
  try{
   const n=await market.solPrice();
   if(!(n>0&&Number.isFinite(n)))throw Error();
   rate=displayRate=n;syncInputs();
   if(manual)message('SOL conversion refreshed. Simulated balance unchanged.')
  }catch{message('SOL price unavailable. '+(rate?'Keeping the last conversion.':'Refresh to retry.'))}
  finally{refreshing=false;render()}
 }
 function startRun(){
  if(!position)allocation=entered();
  return !!(validMint(mint)&&mint!==market.assets[0].mint&&rate&&validCosts()&&(units||allocation>0n&&allocation<=raw(account.balances.SOL)))
 }
 function impact(usd){return poolLiquidity>0?usd/(poolLiquidity/2+usd):0}
 function halt(reason){
  active=recovering=false;paused=true;note=reason;message(reason);observe('Pause',reason)
 }
 function order(buying,reason,vote){
  if(!active||!position||!!units===buying)return;
  if(!validCosts()||!rate||!price)return halt('Check simulated costs and SOL price.');
  const cash=raw(account.balances.SOL),network=raw($('networkFee').value);
  const rent=buying&&!exists?raw($('rent').value):0n;
  const usd=buying?Number(allocation)/1e9*rate:units*price;
  const slip=impact(usd)+Number($('slip').value)/100;
  const fee=Number($('swapFee').value)/100;
  if(slip>Number($('tolerance').value)/100||slip>=1)return halt('Estimated slippage exceeds the simulator limit.');
  const kept=(1-fee)*(1-slip),signature='SIM-'+(ledger.length+1);
  let change;
  if(buying){
   const debit=allocation+network+rent;
   const extra=network+rent+(allocation*BigInt(Math.round(+$('tolerance').value*10000))+999999n)/1000000n;
   if(cash<allocation+extra)return halt('Insufficient fake SOL for the trade, fees, rent and slippage allowance.');
   if(overhead!==null&&extra>overhead)return halt('Estimated maximum debit exceeds the run limit.');
   overhead??=extra;
   const qty=usd*kept/price;
   if(!(qty>0&&Number.isFinite(qty)))return halt('Invalid simulated quantity.');
   change=-debit;allocation+=change;setSOL(cash+change);exists=true;
   const cost=Number(debit)/1e9*rate;
   recordWalletFill(true,debit,cost,rate);
   confirmedBuy(reason,{qty,cost,tradePrice:usd/qty,fee:Number(network)/1e9*rate+usd*fee,signature})
  }else{
   const gross=BigInt(Math.floor(usd*kept/rate*1e9));
   if(cash<network||gross<=network)return halt('Insufficient fake SOL to cover the sale fee.');
   change=gross-network;allocation+=change;setSOL(cash+change);
   const proceeds=Number(change)/1e9*rate;
   recordWalletFill(false,change,proceeds,rate);
   confirmedSale(reason,vote,{proceeds,fee:Number(network)/1e9*rate+usd*fee,signature});
   if(!over&&allocation<=0n)stopGame()
  }
  ledger.unshift('Simulated · '+new Date().toLocaleTimeString()+' · '+(buying?'BUY ':'SELL ')+coin+' · '+(buying?'−':'+')+toSOL(buying?-change:change)+(rent?' · Rent '+toSOL(rent):''));
  drawLog();message(ledger[0])
 }
 function renderSim(){
  displayWallet(true);
  if(!solEntry&&!amountInput.disabled)syncInputs();
  $('solAmount').disabled=amountInput.disabled||!rate;
  const size=allocation??entered(),insufficient=!units&&size>raw(account.balances.SOL);
  if(watching())$('buy').disabled=$('sell').disabled=true;
  else if(!units)$('sell').disabled=true;else $('buy').disabled=true;
  if(!active&&!recovering&&(!rate||!validCosts()||!units&&(size<=0n||insufficient)||mint===market.assets[0].mint)){
   $('play').disabled=$('buy').disabled=$('sell').disabled=true
  }
  $('coin').disabled=!!units;
  put('cash',account.balances.SOL+' SOL');
  put('nextSol',units?'After sale':over?'Complete':insufficient?'Insufficient SOL':size>0n?toSOL(size):'—');
  put('route',mint?'SOL → '+coin+' → SOL · Simulated fills · '+(venue||'Loading pool'):'Enter a mint to simulate.');
  put('estimate','Estimated price impact '+(impact(units?units*price:Number(size)/1e9*rate)*100).toFixed(4)+'% · '+(exists?'Token account present':'Rent on first buy'));
  if(stamp&&Date.now()-stamp>60000)refresh(false)
 }
 return {simulated,receive,init,restore,metadata,beforeLoad,clearAllocation,fromUSD,render:renderSim,startRun,order,mode:()=>'Fake SOL · simulation',endRun(){},extendRun:()=>true,busy:false}
})();

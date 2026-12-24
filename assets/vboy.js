'use strict';
// VBoy's existing PIN, wallet and DEX controllers. No credential is stored.
const broker=(()=>{
 const owner='9NNkw2LLC9Xx9vxzTxfUj3hYvopMLNnfeL3A5uXjbJtT';
 const wallet='vboy-wallet-controller',sale='vboy-sale-controller';
 const market=window.VHouseMarketData;
 let token='',until=0,asset,account,busy=false,pending=null,rawHeld=0n,decimals=0,checking=false;
 const unlocked=()=>!!token&&until>Date.now();
 const message=(s)=>put('walletStatus',s);
 const check=(v,s)=>{if(!v)throw Error(s)};
 const uint=x=>typeof x==='string'&&/^\d+$/.test(x);
 function raw(value,d){
  const [a,b='']=String(value).split('.');
  check(uint(a)&&(!b||uint(b))&&!/[1-9]/.test(b.slice(d)),'Invalid token amount.');
  return BigInt(a+b.padEnd(d,'0').slice(0,d))
 }
 async function call(name,body){
  const auth=window.VHouseAuth;await auth.ready;
  const options={body};
  if(name!=='vboy-lock'){
   check(unlocked(),'Unlock VBoy to continue.');
   options.headers={'x-vboy-unlock':token}
  }
  const {data,error}=await auth.getClient().functions.invoke(name,options);
  if(error){let detail;try{detail=await error.context?.json()}catch{}
   throw Error(detail?.error||error.message)}
  check(data&&!data.error,data?.error||'No response from VBoy.');return data
 }
 async function balance(){
  const data=await call(wallet,{action:'evaluate'});
  check(unlocked()&&data.address===owner&&['SOL','AWT','SCRAPS','AMALIE'].every(k=>typeof data.balances?.[k]==='string'&&/^\d+(\.\d+)?$/.test(data.balances[k])),'Wallet verification failed.');
  account=data;
  put('funds',Object.entries(data.balances).filter(([k])=>['SOL','AWT','SCRAPS','AMALIE'].includes(k)).map(([k,v])=>v+' '+k).join(' · '));
  return data.balances
 }
 async function history(){
  const data=await call(wallet,{action:'history'});
  check(unlocked()&&data.address===owner&&Array.isArray(data.history),'History unavailable.');
  const log=$('walletLog');log.replaceChildren();
  for(const row of data.history){
   const a=document.createElement('a');
   a.href='https://solscan.io/tx/'+encodeURIComponent(row.signature);
   a.target='_blank';a.rel='noopener noreferrer';
   a.textContent=[row.blockTime?new Date(row.blockTime*1000).toLocaleString():'',row.success?row.details?.type||'Confirmed':'Failed',row.details?.tokenChanges?.map(t=>t.amount+' '+t.symbol).join(' '),row.signature.slice(0,12)+'…'].join(' · ');
   log.append(a)
  }
  if(!data.history.length)log.textContent='No transactions found.';
  return data.history
 }
 function pause(){
  active=recovering=false;paused=!!position;
 }
 function lock(){
  if($('review').open)$('review').close('cancel');
  pause();token='';until=0;account=null;put('funds','');$('walletLog').replaceChildren();
  message('Wallet locked.'+(pending?' Unlock to verify the last order.':''))
 }
 function controls(){
  if(token&&!unlocked())lock();
  const ok=unlocked()&&account;
  $('unlock').hidden=!!ok;
  $('refresh').hidden=$('records').hidden=$('lock').hidden=!ok;
  $('lock').disabled=busy;
  $('refresh').disabled=busy||checking;
  $('refresh').textContent=pending?'Verify order':'Refresh';
  if(!ok||!asset||busy||pending)$('play').disabled=$('buy').disabled=$('sell').disabled=true;
  if(!units)$('sell').disabled=true;else $('buy').disabled=true;
  $('reset').disabled=!!(busy||pending||units);
  $('coin').disabled=!!(busy||pending||units);
  $('watch').disabled=busy||!!pending;
  $('choices').hidden=!!(position||busy||pending);
  if(busy||pending){
   put('side',pending?'VERIFY':'REVIEW','big y');put('reason',$('walletStatus').textContent);
  }
 }
 async function refresh(){
  if(checking||busy)return;
  checking=true;
  try{
   await balance();
   if(pending)await reconcile();
   else message(asset?'Ready · '+asset.symbol+' · Approve each wallet trade.':'Choose AWT, SCRAPS or AMALIE for wallet trades. Other mints are available in paper mode.')
  }catch(e){message(e.message)}
  finally{checking=false;render()}
 }
 function init(){
  asset=market.assets.find(a=>!a.native&&a.mint===mint);
  if(mint)$('practice').href='window-game/?mint='+encodeURIComponent(mint);
  if(mint&&!asset)message('This mint is available in paper mode. Wallet trading supports AWT, SCRAPS and AMALIE.');
  for(const a of market.assets.filter(a=>!a.native)){
   const b=document.createElement('button');b.textContent=a.symbol;b.disabled=a===asset;
   b.onclick=()=>{$('coin').value=a.mint;$('selectCoin').requestSubmit()};$('choices').append(b)
  }
  $('unlock').onsubmit=async e=>{
   e.preventDefault();if($('unlockBtn').disabled)return;
   const pin=$('pin').value.toUpperCase();$('pin').value='';
   if(!/^\d{4}[A-Z]$/.test(pin))return message('Enter four digits and one letter.');
   $('unlockBtn').disabled=true;message('Verifying PIN…');
   try{
    const d=await call('vboy-lock',{pin});
    check(d.unlock&&Number.isFinite(d.expiresAt)&&d.expiresAt>Date.now(),'Unlock unavailable.');
    token=d.unlock;until=d.expiresAt;await refresh()
   }catch(e){message(e.message)}
   finally{$('unlockBtn').disabled=false}
  };
  $('lock').onclick=()=>{lock();render()};
  $('refresh').onclick=refresh;
  $('records').ontoggle=()=>{if($('records').open)history().catch(e=>put('walletLog',e.message))};
  window.addEventListener('beforeunload',e=>{if(units||busy||pending){e.preventDefault();e.returnValue=''}});
  window.addEventListener('pagehide',lock);
 }
 function approve(title,terms,q){
  const dialog=$('review');
  put('orderTitle',title);put('terms',terms+'\n\nMint '+mint+'\nWallet '+owner+'\nExpires '+new Date(q.expiresAt).toLocaleTimeString());
  dialog.returnValue='cancel';
  $('cancelOrder').onclick=()=>dialog.close('cancel');
  $('approve').onclick=()=>dialog.close('approve');
  dialog.showModal();
  return new Promise(resolve=>{
   const timer=setTimeout(()=>dialog.close('expired'),Math.max(0,q.expiresAt-Date.now()));
   dialog.onclose=()=>{clearTimeout(timer);resolve(dialog.returnValue)}
  })
 }
 async function quoteOrder(buying){
  const [b,sol]=await Promise.all([balance(),market.solPrice()]);
  check(Number.isFinite(sol)&&sol>0,'SOL price unavailable.');
  const symbol=asset.symbol,lamports=Math.floor(cap/sol*1e9);
  const usd=buying?String(cap):Math.max(.01,units*price).toFixed(2);
  check(buying?Number.isSafeInteger(lamports)&&lamports>0:rawHeld>0n,'Invalid order size.');
  // The sale controller floors USD / unit price. Convert to the exact held lot
  // and independently reject any quote for a different raw token count.
  let priceUsd=buying?0:Number(usd)/units;
  if(!buying){
   check(rawHeld<=BigInt(Number.MAX_SAFE_INTEGER),'Position exceeds controller precision.');
   for(let i=0;i<4;i++){
    const n=Math.floor(Number(usd)/priceUsd*10**decimals);
    if(n===Number(rawHeld))break;
    priceUsd*=1+(n>Number(rawHeld)?1:-1)*Number.EPSILON;
   }
  }
  const q=await call(buying?(symbol==='SCRAPS'?'vboy-dex-scraps':'vboy-dex-controller'):sale,
   buying?{action:'quote',token:symbol,lamports:String(lamports)}:{action:'quote',token:symbol,usd,priceUsd});
  const fields=buying?['expectedTokenRaw','solLimitLamports','maxWalletDebitLamports','accountRentLamports']:['inputTokenRaw','expectedSolLamports','minSolLamports'];
  check(q.wallet===owner&&q.token===symbol&&q.mint===mint&&Number.isInteger(q.tokenDecimals)&&q.tokenDecimals>=0&&q.tokenDecimals<=255&&
   [...fields,'networkFeeLamports'].every(k=>uint(q[k]))&&typeof q.transaction==='string'&&q.transaction&&Number.isSafeInteger(q.expiresAt)&&q.expiresAt>Date.now()&&/^[0-9a-f]{64}$/.test(q.approvalProof),'Invalid or expired quote.');
  check(raw(b.SOL,9)>=BigInt(buying?q.maxWalletDebitLamports:q.networkFeeLamports),'Insufficient SOL including fees and account rent.');
  if(buying)check(q.inputLamports===String(lamports)&&BigInt(q.expectedTokenRaw)>0n,'Purchase size mismatch.');
  else check(q.tokenDecimals===decimals&&BigInt(q.inputTokenRaw)===rawHeld&&raw(b[symbol],decimals)>=rawHeld&&BigInt(q.minSolLamports)>0n,'Sale size differs from the purchased position.');
  const terms=buying?'Spend '+lamports/1e9+' SOL (about $'+cap.toFixed(4)+')\nExpected '+Number(q.expectedTokenRaw)/10**q.tokenDecimals+' '+symbol+'\nMaximum debit '+Number(q.maxWalletDebitLamports)/1e9+' SOL including fees and rent':
   'Sell '+units+' '+symbol+'\nExpected '+Number(q.expectedSolLamports)/1e9+' SOL\nMinimum '+Number(q.minSolLamports)/1e9+' SOL before fees';
  return {q,usd,sol,terms:terms+'\nNetwork fee '+Number(q.networkFeeLamports)/1e9+' SOL'}
 }
 async function reconcile(){
  const p=pending;
  check(p?.signature,'Submission uncertain. Check wallet history before placing another order.');
  const v=await call(wallet,{action:'verify-token',signature:p.signature});
  check(v.signature===p.signature,'Verification mismatch.');
  if(v.status==='failed'){pending=null;throw Error('Transaction failed. Check wallet history for fees.')}
  check(v.status==='confirmed','Awaiting confirmation. Use Verify order to check again.');
  const item=(await history()).find(x=>x.signature===p.signature);
  const d=item?.details;
  check(item?.success&&d?.tokenDataAvailable,'Waiting for transaction details. Use Verify order to check again.');
  const change=d.tokenChanges.find(x=>x.symbol===asset.symbol)?.amount;
  const qty=Math.abs(Number(change)),fee=Number(d.fee)*p.sol,flow=(Number(d.solChange)-Number(d.fee))*p.sol;
  check(Number.isFinite(qty)&&qty>0&&Number.isFinite(fee)&&fee>=0&&Number.isFinite(flow)&&(p.buying?Number(change)>0&&flow<0:Number(change)<0&&flow>0),'Unexpected wallet changes. Check history.');
  const count=raw(change.replace(/^-/,'') ,p.decimals);
  check(p.buying||count===rawHeld,'Sale receipt mismatch.');
  check(p===pending&&unlocked(),'Unlock to finish verification.');
  rawHeld=p.buying?count:0n;decimals=p.decimals;
  const fill={qty,fee,cost:-flow,proceeds:flow,signature:p.signature};
  pending=null;
  if(p.buying)confirmedBuy(p.reason,fill);else confirmedSale(p.reason,p.vote,fill);
  wall=Date.now();gameId=quote.id;
  if(!over){active=!!ready();paused=false;recovering=!active}
  message('Confirmed '+(p.buying?'purchase':'sale')+' · '+asset.symbol+' · See wallet history.');
  await balance()
 }
 async function order(buying,reason,vote){
  if(busy||pending||!active||!asset||!unlocked())return;
  busy=true;pause();message('Requesting '+asset.symbol+' quote…');render();
  try{
   const {q,usd,sol,terms}=await quoteOrder(buying);
   check(ready()&&unlocked(),'Feed or wallet unavailable. Resume to request a new quote.');
   message('Review the wallet quote.');
   const result=await approve((buying?'Buy ':'Sell ')+asset.symbol,reason+'\n'+terms,q);
   check(result==='approve',result==='expired'?'Quote expired. Resume to continue.':'Cancelled. Resume to continue.');
   check(ready()&&unlocked()&&Date.now()<q.expiresAt,'Quote, feed or PIN expired. Resume for a new quote.');
   pending={buying,reason,vote,sol,decimals:q.tokenDecimals};
   message('Submitting to VBoy…');
   const response=await call(buying?wallet:sale,{action:buying?'buy-token':'sell-token',quote:{...q,usd}});
   check(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(response.signature||''),'No valid signature. Check wallet history.');
   pending.signature=response.signature;message('Verifying transaction…');
   for(const delay of [0,2000,4000,8000,16000]){
    if(delay)await new Promise(r=>setTimeout(r,delay));
    try{await reconcile();break}catch(e){if(!pending||!unlocked()||delay===16000)throw e}
   }
  }catch(e){message(e.message+(pending&&!pending.signature?' Check wallet history. Submission status unknown.':''))}
  finally{busy=false;render()}
 }
 return {init,render:controls,order,get busy(){return busy||!!pending}}
})();

'use strict';
(()=>{
 const root=document.getElementById('wallet');
 const $=id=>root.querySelector('#'+id);
 const put=(id,value)=>{$(id).textContent=value};
 const owner='9NNkw2LLC9Xx9vxzTxfUj3hYvopMLNnfeL3A5uXjbJtT';
 const wallet='vboy-advanced-wallet';
 let token='',until=0,timer,version=0;
 const unlocked=()=>!!token&&until>Date.now();
 const message=(s)=>put('walletStatus',s);
 const check=(v,s)=>{if(!v)throw Error(s)};
 const dollars=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:Math.abs(value)<0.01?6:4});
 async function call(name,body){
  const current=version;
  const auth=window.VHouseAuth;await auth.ready;
  check(current===version, "Wallet locked.");
  const options={body};
  if(name!=='vboy-lock'){
   check(unlocked(),'Unlock VBoy to continue.');
   options.headers={'x-vboy-unlock':token}
  }
  const {data,error}=await auth.getClient().functions.invoke(name,options);
  check(current===version, "Wallet locked.");
  if(error){let detail;try{detail=await error.context?.json()}catch{}
   throw Error(detail?.error||error.message)}
  check(data&&!data.error,data?.error||'No response from VBoy.');return data
 }

 function show(open){
  $('unlock').hidden=open;
  for(const id of ['refresh','lock','records','walletGrid'])$(id).hidden=!open
 }
 function lock(){
  version++;clearTimeout(timer);token='';until=0;
  $('pin').value='';$('records').open=false;
  $('unlockBtn').disabled=$('refresh').disabled=false;
  for(const id of ['funds','walletLog','walletSOL','walletUSD'])put(id,'');
  show(false);message('Wallet locked.')
 }
 async function refresh(){
  const current=version;
  $('refresh').disabled=true;
  try{
   const data=await call(wallet,{action:'evaluate',mint:null});
   if(current!==version)return;
   const sol=data.balances?.SOL;
   check(unlocked()&&data.address===owner&&typeof sol==='string'&&/^\d+(\.\d+)?$/.test(sol),'Wallet verification failed.');
   put('funds',owner.slice(0,5)+'…'+owner.slice(-5));
   put('walletSOL',sol+' SOL');put('walletUSD','USD unavailable');
   show(true);message('');
   const rate=await window.VHouseMarketData.solPrice().catch(()=>null);
   if(current===version&&unlocked()&&rate>0)put('walletUSD','≈ '+dollars(Number(sol)*rate))
  }catch(e){if(current===version)message(e.message)}
  finally{if(current===version)$('refresh').disabled=false}
 }
 async function history(){
  const current=version;
  const data=await call(wallet,{action:'history'});
  if(current!==version)return;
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
 }

 $('unlock').onsubmit=async e=>{
  e.preventDefault();if($('unlockBtn').disabled)return;
  const current=version;
  const pin=$('pin').value.toUpperCase();$('pin').value='';
  if(!/^\d{4}[A-Z]$/.test(pin))return message('Enter four digits and one letter.');
  $('unlockBtn').disabled=true;message('Verifying PIN…');
  try{
   const d=await call('vboy-lock',{pin});
   if(current!==version)return;
   check(d.unlock&&Number.isFinite(d.expiresAt)&&d.expiresAt>Date.now(),'Unlock unavailable.');
   clearTimeout(timer);
   token=d.unlock;until=d.expiresAt;
   timer=setTimeout(lock,until-Date.now());
   show(true);await refresh()
  }catch(e){if(current===version)message(e.message)}
  finally{if(current===version)$('unlockBtn').disabled=false}
 };

 $('lock').onclick=lock;
 $('refresh').onclick=refresh;
 $('records').ontoggle=()=>{
  const current=version;
  if($('records').open)history().catch(e=>{if(current===version)put('walletLog',e.message)})
 };
 window.addEventListener('pagehide',lock);
 show(false)
})();

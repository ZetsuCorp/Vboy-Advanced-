'use strict';
(()=>{
 const root=document.getElementById('wallet');
 const $=id=>root.querySelector('#'+id);
 const put=(id,value)=>{$(id).textContent=value};
 const sol=1;
 const history=['Practice credit +'+sol+' SOL'];
 const dollars=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:4});
 let unlocked=false,version=0,timer;

 function show(open){
  unlocked=open;
  $('unlock').hidden=open;
  for(const id of ['refresh','lock','records','walletGrid'])$(id).hidden=!open
 }
 function lock(){
  version++;clearTimeout(timer);
  $('unlockBtn').disabled=false;
  show(false);
  $('pin').value='';
  $('records').open=false;
  $('refresh').disabled=false;
  for(const id of ['funds','walletSOL','walletUSD','walletLog'])put(id,'');
  put('walletStatus','Unlock with your VBoy PIN.')
 }
 async function refresh(){
  if(!unlocked)return;
  const current=++version;
  $('refresh').disabled=true;
  put('walletSOL',sol+' SOL');
  put('walletUSD','USD unavailable');
  try{
   const rate=await window.VHouseMarketData.solPrice();
   if(current===version&&Number.isFinite(rate)&&rate>0)put('walletUSD','≈ '+dollars(sol*rate))
  }catch{
   // The practice balance remains available without a USD price.
  }finally{if(current===version)$('refresh').disabled=false}
 }
 $('unlock').onsubmit=async e=>{
  e.preventDefault();
  if($('unlockBtn').disabled)return;
  const current=version;
  const pin=$('pin').value.toUpperCase();
  $('pin').value='';
  if(!/^\d{4}[A-Z]$/.test(pin))return put('walletStatus','Enter four digits and one letter.');
  $('unlockBtn').disabled=true;
  put('walletStatus','Verifying PIN…');
  try{
   const auth=window.VHouseAuth;
   await auth.ready;
   if(current!==version)return;
   const {data,error}=await auth.getClient().functions.invoke('vboy-lock',{body:{pin}});
   if(current!==version)return;
   if(error){
    let detail;
    try{detail=await error.context?.json()}catch{}
    throw Error(detail?.error||error.message)
   }
   if(data?.error||!data?.unlock||!Number.isFinite(data.expiresAt)||data.expiresAt<=Date.now())
    throw Error(data?.error||'Unlock unavailable.');
   timer=setTimeout(lock,data.expiresAt-Date.now());
   show(true);
   put('funds','FAKE SOL');
   put('walletStatus','');
   put('walletLog',history.join('\n'));
   refresh()
  }catch(e){if(current===version)put('walletStatus',e.message)}
  finally{if(current===version)$('unlockBtn').disabled=false}
 };
 $('refresh').onclick=refresh;
 $('lock').onclick=lock;
 window.addEventListener('pagehide',lock);
 lock()
})();

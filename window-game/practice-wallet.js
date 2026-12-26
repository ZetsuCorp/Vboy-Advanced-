'use strict';
(()=>{
 const root=document.getElementById('wallet');
 const $=id=>root.querySelector('#'+id);
 const put=(id,value)=>{$(id).textContent=value};
 const sol=1;
 const history=['Practice credit +'+sol+' SOL'];
 const dollars=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:4});
 let unlocked=false,version=0;

 function show(open){
  unlocked=open;
  $('unlock').hidden=open;
  for(const id of ['refresh','lock','records','walletGrid'])$(id).hidden=!open
 }
 function lock(){
  version++;
  show(false);
  $('pin').value='';
  $('records').open=false;
  $('refresh').disabled=false;
  for(const id of ['funds','walletSOL','walletUSD','walletLog'])put(id,'');
  put('walletStatus','Practice PIN: 1234A')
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
 $('unlock').onsubmit=e=>{
  e.preventDefault();
  const pin=$('pin').value.toUpperCase();
  $('pin').value='';
  if(pin!=='1234A')return put('walletStatus','Use practice PIN 1234A.');
  show(true);
  put('funds','FAKE SOL');
  put('walletStatus','');
  put('walletLog',history.join('\n'));
  return refresh()
 };
 $('refresh').onclick=refresh;
 $('lock').onclick=lock;
 window.addEventListener('pagehide',lock);
 lock()
})();

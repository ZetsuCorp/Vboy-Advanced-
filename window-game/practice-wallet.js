'use strict';
(()=>{
 const wallet=document.getElementById('wallet');
 const field=id=>wallet.querySelector('#'+id);
 const sol=1;
 const dollars=value=>value.toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:Math.abs(value)<0.01?6:4});
 async function refresh(){
  let rate;
  try{rate=await window.VHouseMarketData.solPrice()}catch{rate=null}
  field('walletUSD').textContent=Number.isFinite(rate)&&rate>0?'≈ '+dollars(sol*rate):'USD unavailable'
 }
 field('funds').textContent='FAKE SOL';
 field('walletSOL').textContent=sol+' SOL';
 field('refresh').hidden=false;
 field('refresh').onclick=refresh;
 refresh()
})();

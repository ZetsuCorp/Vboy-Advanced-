import { Buffer } from "node:buffer";
import {PublicKey,TransactionInstruction} from "npm:@solana/web3.js@1.98.4";


export const PUMP_AMM="pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";

export async function manualInstructions(ctx:any){
  const {DLMM_ID,DAMM_ID,connection,program,poolKey,owner,token,sol,buying,size,decimals,clock,token2022,bps}=ctx;
  const inputMint=buying?sol:token, outputMint=buying?token:sol;
  function match(a:string,b:string){
    if(!((a===inputMint&&b===outputMint)||(a===outputMint&&b===inputMint)))
      throw Error("Loaded pool does not match the selected mint and SOL.");
  }
  if(program===PUMP_AMM){
    const {OnlinePumpAmmSdk,PUMP_AMM_SDK:sdk,buyQuoteInput,supportsTradeV2}=await import("npm:@pump-fun/pump-swap-sdk@2.1.0");
    const {default:BN}=await import("npm:bn.js@5.2.2");
    const state=await new OnlinePumpAmmSdk(connection).swapSolanaState(poolKey,owner);
    const {pool,baseMint,baseMintAccount,feeConfig,globalConfig,poolBaseAmount,poolQuoteAmount}=state;
    const base=pool.baseMint.toBase58(),quote=pool.quoteMint.toBase58();
    match(base,quote);
    const amount=new BN(size.toString());
    // PumpSwap uses percent. A base-input sale spends exactly the supplied base amount.
    const percent=1;
    if(inputMint===base)return sdk.sellBaseInput(state,amount,percent,{v2:true});
    const result=buyQuoteInput({quote:amount,slippage:0,baseReserve:poolBaseAmount,
      quoteReserve:poolQuoteAmount,virtualQuoteReserves:pool.virtualQuoteReserves,
      baseMint,baseMintAccount,feeConfig,globalConfig,coinCreator:pool.coinCreator,
      creator:pool.creator,quoteMint:pool.quoteMint,isMayhemMode:pool.isMayhemMode,
      creatorFeeBps:pool.creatorFeeBps});
    const minimum=result.base.muln(100-percent).divn(100);
    if(minimum.isZero())throw Error("Quote too small for this swap.");
    if(supportsTradeV2(pool))return sdk.buyExactQuoteInV2Instructions(state,amount,minimum);
    // Legacy exact-output buys cap the quote spend at the amount entered.
    return sdk.buyInstructions(state,result.base,amount);
  }
  const {address,createNoopSigner,createSolanaRpc}=await import("npm:@solana/kit@8.6.0");
  const rpc=createSolanaRpc(connection.rpcEndpoint);
  const user=createNoopSigner(address(owner.toBase58())),pool=address(poolKey.toBase58());
  const input=address(inputMint),output=address(outputMint);
  let built;
  if(program===DLMM_ID){
    const {default:DLMM}=await import("npm:@meteora-ag/dlmm@2.0.2");
    const pair=await DLMM.create(rpc,pool);
    match(pair.lbPair.tokenXMint,pair.lbPair.tokenYMint);
    const forY=input===pair.lbPair.tokenXMint;
    const bins=await pair.getBinArrayForSwap(forY);
    const quote=pair.swapQuote(size,forY,bps,bins,false);
    if(!(quote.minOutAmount>0n))throw Error("Quote too small for this swap.");
    built=await pair.swap({inToken:input,outToken:output,inAmount:quote.consumedInAmount,
      minOutAmount:quote.minOutAmount,lbPair:pool,user,binArraysPubkey:quote.binArraysPubkey});
  }else if(program===DAMM_ID){
    const {CpAmm,getTokenProgram,SwapMode}=await import("npm:@meteora-ag/cp-amm-sdk@2.0.2");
    const amm=new CpAmm(rpc),state=await amm.fetchPoolState(pool);
    const {tokenAMint,tokenBMint,tokenAVault,tokenBVault}=state;
    match(tokenAMint,tokenBMint);
    if(!clock||clock.data.length<40)throw Error("Solana clock unavailable.");
    const data=new DataView(clock.data.buffer,clock.data.byteOffset,clock.data.byteLength);
    const currentPoint=state.activationType?data.getBigInt64(32,true):data.getBigUint64(0,true);
    let info;
    if(token2022){
      const {fetchMint}=await import("npm:@solana-program/token-2022@0.20.2");
      info={mint:await fetchMint(rpc,address(token)),currentEpoch:data.getBigUint64(16,true)};
    }
    const quote=amm.getQuote2({inputTokenMint:input,slippage:bps,poolState:state,currentPoint,
      amountIn:size,swapMode:SwapMode.ExactIn,hasReferral:false,
      tokenADecimal:tokenAMint===sol?9:decimals,tokenBDecimal:tokenBMint===sol?9:decimals,
      inputTokenInfo:buying?undefined:info,outputTokenInfo:buying?info:undefined});
    if(!quote.minimumAmountOut||quote.minimumAmountOut<=0n)throw Error("Quote too small for this swap.");
    built=await amm.swap2({payer:user,pool,inputTokenMint:input,outputTokenMint:output,amountIn:size,
      swapMode:SwapMode.ExactIn,minimumAmountOut:quote.minimumAmountOut,tokenAVault,tokenBVault,tokenAMint,tokenBMint,
      tokenAProgram:getTokenProgram(state.tokenAFlag),tokenBProgram:getTokenProgram(state.tokenBFlag),referralTokenAccount:null});
  }else throw Error("Unsupported swap program.");
  return built.instructions.map(ix=>new TransactionInstruction({
    programId:new PublicKey(ix.programAddress),data:Buffer.from(ix.data??[]),
    keys:(ix.accounts??[]).map(a=>({pubkey:new PublicKey(a.address),isSigner:!!(a.role&2),isWritable:!!(a.role&1)}))
  }));
}

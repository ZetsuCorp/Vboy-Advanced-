# V Boy Advanced

**Zetsu R&D · The Window Game**

V Boy Advanced tracks swaps in a Solana liquidity pool and runs a series of BUY → SELL rounds. Use the **Round simulator** to practice with fake SOL or the **VBoy wallet** to submit live orders. Both use the same chart and Goal rules.

[Open V Boy Advanced](https://zetsucorp.github.io/Vboy-Advanced-/) · [Open the simulator](https://zetsucorp.github.io/Vboy-Advanced-/window-game/) · [Simulator guide](window-game/README.md)

> **Live SELL uses the wallet’s entire available balance of the selected token**, including tokens held before the round. Pausing the Watcher leaves your holdings in place.

## Start a session

1. Paste a Solana token mint into **Search Bar** and select **Load**. Check the token and pool shown above the chart.
2. For live orders, unlock the VBoy wallet with your PIN. For practice, open **Round simulator** from the header.
3. Set the trade value in USD or SOL and choose the total number of rounds. The initial defaults are $10 and 20 rounds.
4. Leave **Watcher** checked for automatic orders and press **Play**. Uncheck it for manual control with **BUY** and **SELL**.
5. Use **Pause** and **Resume** to stop and restart observation. Use **View / print report** or **Export CSV** to save the session results.

## How the Watcher decides

**Goal** is the active voter. The chart groups swaps by second, skips seconds without trades and uses the previous close as the next open. A flat candle counts toward the five-candle window but adds neither red nor green.

| Turn | Automatic signal |
| --- | --- |
| BUY | Five candles are available, at least three are red and the current candle is red. |
| SELL by color | At least four of the last five candles are red or at least four are green, and the current candle matches that color. Only candles after the automatic BUY second qualify. |
| SELL by price | The gain from entry exceeds 1.50%, regardless of candle color. |

The current candle can change color as swaps arrive within the same second. A four-red signal can sell below entry.

**CAPTURE** displays the high and low of the latest 25 swaps. The range locks at BUY and resumes tracking after SELL. The five candles used by Goal and the 25 swaps used by CAPTURE measure different things. Crossing the displayed range alone does not trigger an order.

## Reading a live trade

The chart marker shows the price and time captured when the order was requested. It appears when the wallet returns a transaction signature. The turn can change before the wallet balance catches up.

The controller waits for the token balance to reflect the order before allowing another automatic trade. When the market feed sees the transaction signature, it triggers a wallet refresh. If the turn changes but the position looks stale, use **Refresh** and check **Wallet history** before placing another order.

Live reports estimate results from signal prices and exclude network fees. Check the wallet transaction for actual execution amounts. Simulator fills use a local practice balance and can differ from live results.

## Run locally

From the repository root, run `python3 -m http.server 8080`. Open [the simulator](http://localhost:8080/window-game/) or [the live interface](http://localhost:8080/). Both pages need network access for market data. Live orders also require the configured wallet services.

| Source | Responsibility |
| --- | --- |
| [Shared chart and Watcher](assets/window.js) | Market feed, candles, CAPTURE, Goal, rounds and reports |
| [Live controller](assets/vboy.js) | Turn selection, order dispatch and balance updates |
| [Wallet controller](assets/wallet-controller.js) | PIN session, balances, history and submission |
| [Simulator](window-game/simulator.js) | Paper orders and round accounting |
| [Optional Yellowstone relay](relay/README.md) | Server setup for an additional market feed |

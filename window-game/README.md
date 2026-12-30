# V Boy Advanced · Round simulator

[Open the simulator](https://zetsucorp.github.io/Vboy-Advanced-/window-game/) · [Shared Watcher rules](../README.md#how-the-watcher-decides)

Practice BUY → SELL rounds with live Solana pool data and fake SOL. The [practice wallet](practice-wallet.js) runs in the browser. It requires no PIN and submits no blockchain transactions.

## Run a session

1. Open the simulator directly or select **Round simulator** in V Boy Advanced to carry over the selected mint.
2. Paste a token mint and select **Load** if the chart is empty.
3. Set the trade value and total rounds. Leave **Watcher** checked and press **Play** for automatic trading. For manual practice, turn Watcher off and use **BUY** and **SELL**.
4. Follow **Goal** for the red and green candle counts. **CAPTURE** shows the range of the latest 25 swaps. One automatic BUY followed by a SELL completes a round.
5. Select **View / print report** or **Export CSV** before reloading the page. The practice wallet lives in memory.

## What the simulator measures

The [simulator](simulator.js) uses the shared [market feed and Watcher](../assets/window.js). It calculates token quantities from the market price, SOL/USD rate and token decimals. It rounds down to whole base units and records the fill locally.

If a practice BUY exceeds the available fake SOL, the wallet covers the shortfall and excludes that credit from trading profit. A manual BUY changes the practice wallet without opening a Watcher round.

Live orders can fill at a different price or fail. The simulator skips the wait for a live wallet balance update, so it can act on a later signal sooner than the live controller.

## Run locally

From the **repository root**, run `python3 -m http.server 8080` and open [localhost:8080/window-game/](http://localhost:8080/window-game/). Serve the parent directory so the page can load its shared scripts from `assets/`. Market data requires an internet connection.

# V Boy Advanced optional Yellowstone relay

Use Node 22 or newer and run npm install in this directory. Supply YELLOWSTONE_ENDPOINT (HTTPS), YELLOWSTONE_TOKEN and POOLS (comma-separated PumpSwap pool addresses) in the server environment. Start with npm start under a restart supervisor. Proxy WebSocket connections to 127.0.0.1:8080 over TLS, preserving the pool query parameter. Set PORT to change the local port.

Set window.VBoyYellowstoneRelay to the public wss:// relay URL without a query before assets/window.js loads on both pages. Keep credentials on the server. Without the relay, both pages use the public sockets. Processed swaps can be rolled back. A submitted wallet order cannot be undone by reverting a chart update.

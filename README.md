# No Return Address

An inspector finds a cracked valve on a Tuesday. She writes a memo and tells nobody, because three people had access and it would take a minute to work out which one she is. In spring the valve fails. Now she wants to show that somebody knew on that Tuesday.

She could have put a fingerprint of the memo on a blockchain that night. Two things would have given her away. Gas has to come from a wallet, and the wallet has a history. The transaction has to come from an internet address, and the first node writes it down.

No Return Address is a post office for that night. It posts a sealed letter to BNB Chain with the return address left blank in both places.

(The inspector is an example. No real case is described here.)

![An envelope with a red stamp marked 0 BNB, postmarked by block 150192514](docs/posted.png)

## Post a letter

1. Choose a file. The page mixes it with 32 random bytes and hashes the result on your device. That is the seal. The file is never uploaded.
2. Press **Post this letter**. The page makes a new key, opens a Nym tunnel, and asks a gas sponsor to pay.
3. The seal is written into a new ERC-8004 identity on BNB Smart Chain testnet. The block time is the postmark.
4. Save two papers. The **opening slip** proves the date when you hand it over with the file. The **sender's stub** lets you post again under the same sender number. The stub holds the key, so it is locked with a passphrase.

To check a letter, bring the file and the slip. The page hashes the file again, reads the original receipt, and compares the block with a second node.

## The two traces

| What gives a new wallet away | What this app does | What is left |
| --- | --- | --- |
| Someone had to send it gas | MegaFuel sponsors the transaction, so the gas price is 0 and the key never holds BNB | The sponsor sees the same public transaction as everyone else |
| Its first transaction came from your address | Every request the app makes to a node or the sponsor goes through the Nym mixnet | Nym's entry gateway knows that you use Nym, but not for what |

Neither half is enough alone. A sponsored transaction still arrives from your address. A mixnet transaction still needs gas from somewhere.

## Proof that the road works

[docs/ROUTING_REPORT.md](docs/ROUTING_REPORT.md) is written by `npm run report`. It posts three real letters over the mixnet and three throwaway letters directly, then prints:

- every flow, its host, and whether it used the mixnet or the open internet, with the reason for each exception;
- the address an echo service saw on each road (the two differed; the report replaces both with documentation addresses);
- whether any socket opened outside the tunnel while the app worked (none did), and proof that the same detector does notice a direct run;
- the time each flow takes on both roads.

Two things in the browser enforce the same rule. The page policy allows connections only to the page itself, the Nym directory, and secure sockets. After the Nym client starts in its worker, the page's own WebSocket, WebRTC, WebTransport and EventSource are switched off. Open **The road** and press **Try to go around the mixnet**: the page tries six ways out and lists what stopped each one.

If the tunnel closes, the app stops. There is no direct fallback in the code.

## Run it

Node 22.17 or later.

```sh
npm install
npm run dev                         # the app
npm test                            # 24 unit tests, no network
npm run build && npm run test:browser   # shuts six exits, then posts a real testnet letter
npm run send -- memo.txt            # the same thing from a terminal
npm run report                      # rewrites docs/ROUTING_REPORT.md, a few minutes
```

You need no wallet, faucet or key. `npm run test:browser` uses Playwright's Chromium, or any Chromium named in `CHROME`.

`npm run build` also writes `SHA256SUMS`, so a downloaded copy can be compared with a published one. Opening a downloaded copy matters for some people: see the first limit below.

## Where things are

| Path | Job |
| --- | --- |
| `src/core/seal.js` | Salted hash of a file |
| `src/core/road.js` | The only function that reaches the network, and it only knows the mixnet |
| `src/core/chain.js` | Asks the sponsor, signs, sends, waits, compares a postmark with a second node |
| `src/core/slip.js` | Opening slip and locked stub (PBKDF2, 600,000 rounds, AES-GCM) |
| `src/web/guard.js`, `escape.js` | Switches off other exits; tries them all |
| `proof.html` | Address test. A separate page, since it needs the direct connection the app forbids |

BNB Chain pieces in use: BSC testnet (chain 97), the ERC-8004 identity registry at `0x8004A818BFB912233c491871b3d84c89A494BD9e`, and MegaFuel gas sponsorship. There is no contract of ours to trust.

## What it cannot hide

- **Loading the page.** The host sees your address when the page loads, before any tunnel can exist. Run a downloaded copy to avoid this.
- **Using Nym at all.** Your network and the entry gateway can see that.
- **Timing.** If you leave a meeting and post one minute later, the block time says so. You can choose a random moment within ten minutes or an hour. That widens the guess; it does not remove it.
- **The file itself.** Names, metadata and writing style are inside it. Whoever opens the letter reads all of it.
- **Letters under one number.** They are linked on purpose. Use a new sender when you do not want that.
- **Truth.** A postmark shows the file existed by that time. It does not show who wrote it, or that it is right.
- **A lost slip.** Nobody can rebuild the 32 random bytes.

Testnet blocks can be reset, so a letter that matters needs mainnet. That requires a sponsor policy there, which this version does not have. Nobody outside the project has audited the code. A tunnel can start only once per page load; if the gateway disappears, the app asks you to reload. That happened in one of nine browser runs on 24 December 2026.

## What came before

Timestamping a hash is an old idea, and [OpenTimestamps](https://opentimestamps.org/) does it well and cheaply on Bitcoin. If you only need a date, use that. SecureDrop and similar systems solve a different problem: getting a document to a newsroom.

What is added here is the sender's side: a sponsored key with no funding history, network traffic that cannot leave except through the mixnet, a number that several letters can share, and a report anyone can rerun.

## Next

A mainnet sponsor policy with a daily cap, a signed offline build, and a check page that reads several letters from one sender in order.

## License

MIT. Built with [@nymproject/mix-fetch](https://www.npmjs.com/package/@nymproject/mix-fetch), [viem](https://viem.sh), Archivo and Courier Prime.

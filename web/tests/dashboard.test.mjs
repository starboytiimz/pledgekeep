import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { spawn } from "node:child_process";
import { cp, mkdtemp, rm, symlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { Networks } from "@stellar/stellar-sdk";
import { verifyReceipts } from "../scripts/verify-receipts.mjs";
import { contractId, endpoint, fixture, wasmHash } from "./stellar-fixture.mjs";

let browser, server, directory, url;
const web = path.resolve(import.meta.dirname, "..");

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "pledgekeep-browser-"));
  for (const file of ["src", "package.json", "tsconfig.json", "next.config.mjs"]) {
    await cp(path.join(web, file), path.join(directory, file), { recursive: true });
  }
  await symlink(path.join(web, "node_modules"), path.join(directory, "node_modules"));
  server = spawn(process.execPath, [path.join(web, "node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", "0"], {
    cwd: directory, detached: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID: contractId, NEXT_PUBLIC_STELLAR_RPC_URL: endpoint, NEXT_PUBLIC_PLEDGEKEEP_WASM_HASH: wasmHash },
  });
  url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Next.js did not start")), 60000);
    server.stdout.on("data", data => {
      const match = String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.stderr.on("data", data => process.stderr.write(data));
    server.once("exit", code => { clearTimeout(timer); reject(Error("Next.js exited " + code)); });
  });
  const executablePath = process.env.PLEDGEKEEP_CHROME || (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined);
  browser = await chromium.launch({ executablePath });
});

after(async () => {
  await browser?.close();
  if (server?.pid && server.exitCode === null) {
    const stopped = new Promise(resolve => server.once("exit", resolve));
    process.kill(-server.pid, "SIGTERM");
    await stopped;
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function dashboard(t) {
  const context = await browser.newContext();
  t.after(() => context.close());
  const { state, attach } = fixture();
  await attach(context);
  return { state, ...await dashboardTab(t, context, state), context };
}

async function dashboardTab(t, context, state) {
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
  const button = name => page.getByRole("button", { name, exact: true });
  const visible = async text => {
    try {
      await page.getByText(text, { exact: false }).first().waitFor({ timeout: 15000 });
    } catch (cause) {
      throw new Error("Expected " + text + ". Dashboard displayed: " + await page.locator("main").innerText(), { cause });
    }
  };
  const connect = async () => { await button("Connect Freighter").click(); };
  async function review() {
    await page.getByLabel("Goal", { exact: true }).fill("Study with a peer");
    await page.getByLabel("Referee account").fill(state.parties[1].publicKey());
    await page.getByLabel("Forfeit recipient account").fill(state.parties[2].publicKey());
    await page.getByLabel("Stake (Testnet USDC)").fill("1.125");
    await page.getByLabel("Required check-ins").fill("1");
    await page.getByLabel("Duration in minutes").fill("5");
    await button("Review pledge").click();
    await page.getByRole("article", { name: "Review pledge terms" }).waitFor();
  }
  return { page, button, visible, connect, review };
}

test("dashboard handles missing wallet, declined access, network mismatch and unavailable RPC", async t => {
  const { state, page, connect, visible, button } = await dashboard(t);
  state.installed = false;
  await connect(); await visible("Install or unlock Freighter");
  state.installed = true;
  state.decline = "REQUEST_ACCESS";
  await connect(); await visible("Wallet connection canceled");
  state.decline = "";
  state.network = Networks.PUBLIC;
  await connect(); await visible("Switch Freighter to Stellar Testnet");
  state.network = Networks.TESTNET;
  state.offline = true;
  await connect(); await button("Connect Freighter").waitFor();
  await page.getByRole("alert").waitFor();
  assert.equal(await button("Review pledge").count(), 0);
});

test("review, wallet cancellation and failed execution leave the dashboard empty", async t => {
  const { state, page, connect, visible, button, review } = await dashboard(t);
  await connect(); await visible("This account has no pledges");
  await review();
  assert.equal(state.signatures, 0);
  state.decline = "SUBMIT_TRANSACTION";
  await button("Sign and lock stake").click(); await visible("Signature canceled");
  assert.equal(state.sends, 0);
  state.decline = "";
  state.fail = true;
  await button("Sign and lock stake").click(); await visible("Execution failed");
  assert.equal(await page.getByRole("heading", { name: /Study with a peer/ }).count(), 0);
  assert.equal(state.sends, 1);
});

test("two tabs sharing browser storage can submit only one in-flight pledge", async t => {
  const first = await dashboard(t);
  const second = await dashboardTab(t, first.context, first.state);
  await first.connect(); await first.review();
  await second.connect(); await second.review();
  let release;
  first.state.waitForSignature = new Promise(resolve => { release = resolve; });
  try {
    await first.button("Sign and lock stake").click();
    await first.visible("Transaction · awaiting signature");
    await second.button("Sign and lock stake").click();
    await second.visible("Another PledgeKeep tab is handling a transaction.");
    assert.equal(first.state.sends, 0);
  } finally {
    release();
  }
  await first.visible("Stake locked. Verified pledge #1");
  assert.equal(first.state.signatures, 1);
  assert.equal(first.state.sends, 1);
});

test("real dashboard resumes a pending hash and renders both settlement outcomes from RPC", async t => {
  const { state, page, connect, visible, button, review } = await dashboard(t);
  const [owner, referee, , caller] = state.parties;
  async function open(id) {
    await page.getByLabel("Pledge ID", { exact: true }).fill(String(id));
    await button("Read pledge").click();
    await visible("Read pledge #" + id);
  }
  async function switchWallet(account) {
    state.wallet = account;
    await visible("Freighter account or network changed");
    assert.equal(await page.getByRole("heading", { name: /Study with a peer/ }).count(), 0);
    await connect();
  }
  await connect(); await review();
  state.pending = true;
  await button("Sign and lock stake").click();
  await visible("Transaction · pending");
  assert.equal(await button("Sign and lock stake").isDisabled(), true);
  await page.reload();
  await connect(); await visible("This account has no pledges");
  state.pending = false;
  await button("Check transaction again").click(); await visible("Stake locked. Verified pledge #1");
  assert.equal(state.sends, 1);
  assert.equal(await button("Sign check-in").count(), 0);
  await switchWallet(referee); await open(1);
  await button("Sign check-in").click(); await visible("Check-in recorded. Verified pledge #1");
  await switchWallet(owner); await open(1);
  await button("Claim refund").click(); await visible("Stake refunded. Verified pledge #1");
  await review(); await button("Sign and lock stake").click(); await visible("Stake locked. Verified pledge #2");
  state.now += 301n;
  await switchWallet(caller); await open(2);
  await button("Settle forfeiture").click(); await visible("Stake transferred to the forfeit recipient. Verified pledge #2");
  assert.equal(await button("Claim refund").count(), 0);
  assert.equal(await button("Settle forfeiture").count(), 0);
  assert.equal(state.sends, 5);
  const terms = { owner: owner.publicKey(), referee: referee.publicKey(), recipient: state.parties[2].publicKey(),
    caller: caller.publicKey(), contract: contractId, stake: 11250000n };
  verifyReceipts({ ...terms, scenario: "refund", id: 1n }, state.receipts.slice(0, 3));
  verifyReceipts({ ...terms, scenario: "forfeit", id: 2n }, state.receipts.slice(3));
  assert.throws(() => verifyReceipts({ ...terms, scenario: "forfeit", id: 1n }, state.receipts.slice(3)));
  assert.throws(() => verifyReceipts({ ...terms, scenario: "refund", id: 1n }, state.receipts.slice(0, 2)));
});

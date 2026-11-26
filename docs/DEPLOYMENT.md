# PledgeKeep Deployment Guide

## 1. Build Optimized Contract WASM

```bash
./scripts/build-wasm.sh
```

## 2. Deploy to Stellar Testnet

```bash
stellar contract deploy \
  --wasm target/wasm32v1-none/release/pledgekeep.wasm \
  --source <DEPLOYER_KEY> \
  --network testnet
```

## 3. Create an Accountability Pledge

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --source <OWNER_KEY> \
  --network testnet \
  -- create_pledge \
  --owner <OWNER_ADDR> \
  --referee <REFEREE_ADDR> \
  --forfeit_recipient <CHARITY_ADDR> \
  --token <USDC_SAC_ADDR> \
  --stake 500000000 \
  --title "Ship weekly" \
  --required_checkins 4 \
  --deadline <UNIX_TIMESTAMP>
```

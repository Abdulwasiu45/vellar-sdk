# Three-Layer Payment Enforcement Architecture (#1058)

This document explains the three distinct enforcement layers for Vellar agent payments: **SignerLimits scope**, **on-chain spending-limit policy**, and **client-side maxAmount guard**.

## Overview

Vellar agent payments pass through three independent security layers, each enforcing different constraints:

| Layer | What It Bounds | Where Enforced | Trustworthy Against Compromised Client |
|-------|----------------|----------------|---------------------------------------|
| **1. SignerLimits Token Scoping** | Which tokens the agent key may sign for | Client SDK | ❌ No — client can bypass |
| **2. On-Chain Spending-Limit Policy** | Maximum spend within tumbling window | Blockchain (policy contract) | ✅ Yes — cryptographically enforced |
| **3. Client maxAmount Guard** | Per-transaction ceiling | Client SDK | ❌ No — client can bypass |

## Layer 1: SignerLimits Token Scoping

**Purpose:** Restricts which token contracts an agent key is authorized to interact with.

**Implementation:** Set via `MintAgentInput.grants[].limits` when minting the agent key.

```typescript
const input: MintAgentInput = {
  grants: [{
    token: 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR.usda-token',
    policies: ['SP...spending-limit-policy'],
    limits: {
      // Only allow this specific token
      allowedTokens: ['SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR.usda-token']
    }
  }]
};
```

**When It Rejects:** If the payment attempts to use a token not listed in `allowedTokens`.

**Trust Level:** This is a client-side check only. A compromised client process can skip this validation entirely.

## Layer 2: On-Chain Spending-Limit Policy

**Purpose:** Enforces a maximum spending cap within a rolling time window (tumbling window).

**Implementation:** Specified in the policy contract and tracked on-chain. The policy contract co-signs agent transactions and maintains state about how much has been spent in the current window.

```typescript
const input: MintAgentInput = {
  grants: [{
    token: 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR.usda-token',
    policies: ['SP...spending-limit-policy'], // On-chain enforcement
    limits: { /* ... */ }
  }]
};
```

**Policy Configuration Example:**
- Window: 24 hours
- Maximum spend: 100 USDA
- Current spend this window: 75 USDA
- Next payment attempt: 30 USDA → **REJECTED** (would exceed 100 USDA cap)

**When It Rejects:** If the cumulative spend (including the current payment) would exceed the policy's configured limit for the current tumbling window.

**Trust Level:** ✅ **Fully trustworthy.** This check happens on-chain in the policy contract's co-signing logic. Even if the client is fully compromised, it cannot bypass this enforcement.

## Layer 3: Client-Side maxAmount Guard

**Purpose:** Provides an additional ceiling on individual transaction amounts as a usability safeguard.

**Implementation:** Checked in the SDK before constructing the transaction.

```typescript
const signer = await createSessionKeySigner(agentKey, {
  maxAmount: 50n * 1_000_000n // 50 USDA maximum per payment
});

await signer.pay({
  to: recipient,
  amount: 60n * 1_000_000n // Will throw MaxAmountExceededError
});
```

**When It Rejects:** If a single payment's `amount` exceeds the `maxAmount` configured on the signer.

**Trust Level:** This is a client-side check only. A compromised client can bypass this guard entirely.

## Worked Example: Three Violations

Consider an agent key with the following configuration:

```typescript
SignerLimits: {
  allowedTokens: ['SP...usda-token']
}

On-Chain Policy: {
  window: '24h',
  limit: 100 USDA,
  currentSpend: 75 USDA
}

Client maxAmount: 50 USDA
```

### Scenario A: Violates Only SignerLimits

```typescript
await signer.pay({
  to: recipient,
  token: 'SP...bitcoin-token', // ❌ Not in allowedTokens
  amount: 10n * 1_000_000n     // ✅ Under maxAmount (50)
});                             // ✅ Would keep total under policy limit (75 + 10 = 85 < 100)
```

**Result:** Rejected at **Layer 1** with token-scoping error before reaching the blockchain.

### Scenario B: Violates Only On-Chain Policy

```typescript
await signer.pay({
  to: recipient,
  token: 'SP...usda-token',    // ✅ In allowedTokens
  amount: 30n * 1_000_000n     // ✅ Under maxAmount (50)
});                             // ❌ Exceeds policy limit (75 + 30 = 105 > 100)
```

**Result:** Passes Layer 1 and Layer 3, but rejected at **Layer 2** by the on-chain policy contract with a spending-limit error.

### Scenario C: Violates Only maxAmount Guard

```typescript
await signer.pay({
  to: recipient,
  token: 'SP...usda-token',    // ✅ In allowedTokens
  amount: 60n * 1_000_000n     // ❌ Exceeds maxAmount (50)
});                             // ✅ Would keep total under policy limit (75 + 60 = 135, but checked after)
```

**Result:** Rejected at **Layer 3** with `MaxAmountExceededError` before constructing the transaction.

## Security Implications

**Against Honest Mistakes:**  
All three layers protect against developer errors — accidentally using the wrong token, overspending, or setting amounts too high.

**Against Compromised Client:**  
Only **Layer 2 (on-chain policy)** provides real protection. If an attacker gains code execution in the client process:
- They can bypass Layer 1 (SignerLimits) and use any token they want
- They can bypass Layer 3 (maxAmount) and attempt transactions of any size
- They **cannot** bypass Layer 2 — the blockchain enforces the spending limit cryptographically

**Defense in Depth:**  
The architecture deliberately uses multiple layers:
1. Layer 1 and 3 catch mistakes early and cheaply (no transaction fees)
2. Layer 2 provides the final, trustworthy enforcement boundary

## Cross-References

- For agent key configuration details, see `agent-keys.md`
- For spending control policy setup, see `buyers/spend-controls.md`
- For tumbling window mechanics, see the tumbling-window documentation
- For test proving independence of these layers, see `contrib/wave-1062-1058-1059-1054/three-layer-independence.test.ts`

## Summary

| Question | Answer |
|----------|--------|
| Can I trust SignerLimits against an attacker? | No — client-side only |
| Can I trust maxAmount against an attacker? | No — client-side only |
| Can I trust the on-chain policy limit against an attacker? | Yes — blockchain-enforced |
| Do I need all three layers? | Layer 2 is mandatory for security; Layers 1 and 3 improve UX and catch bugs early |

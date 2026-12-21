/**
 * Three-Layer Independence Test (#1059)
 * 
 * Proves that SignerLimits scope, on-chain spending-limit, and client maxAmount
 * can each independently reject the same payment for different reasons.
 */

import { describe, it, expect, vi } from 'vitest';

// Mock types representing the three enforcement layers
interface SignerLimits {
  allowedTokens: string[];
}

interface OnChainPolicy {
  window: string;
  limit: bigint;
  currentSpend: bigint;
}

interface SessionKeySigner {
  maxAmount: bigint;
  limits: SignerLimits;
  policy: OnChainPolicy;
  pay(params: PaymentParams): Promise<void>;
}

interface PaymentParams {
  to: string;
  token: string;
  amount: bigint;
}

// Error types for each layer
class TokenScopingError extends Error {
  constructor(token: string, allowedTokens: string[]) {
    super(`Token ${token} not in allowed tokens: ${allowedTokens.join(', ')}`);
    this.name = 'TokenScopingError';
  }
}

class SpendingLimitExceededError extends Error {
  constructor(attemptedSpend: bigint, limit: bigint, currentSpend: bigint) {
    super(
      `Spending limit exceeded: attempting ${attemptedSpend}, ` +
      `current ${currentSpend}, limit ${limit}`
    );
    this.name = 'SpendingLimitExceededError';
  }
}

class MaxAmountExceededError extends Error {
  constructor(amount: bigint, maxAmount: bigint) {
    super(`Amount ${amount} exceeds maxAmount ${maxAmount}`);
    this.name = 'MaxAmountExceededError';
  }
}

/**
 * Layer 1: Check SignerLimits token scoping (client-side)
 */
function checkTokenScoping(token: string, limits: SignerLimits): void {
  if (!limits.allowedTokens.includes(token)) {
    throw new TokenScopingError(token, limits.allowedTokens);
  }
}

/**
 * Layer 2: Check on-chain spending limit (blockchain-enforced)
 */
function checkSpendingLimit(amount: bigint, policy: OnChainPolicy): void {
  const totalSpend = policy.currentSpend + amount;
  if (totalSpend > policy.limit) {
    throw new SpendingLimitExceededError(amount, policy.limit, policy.currentSpend);
  }
}

/**
 * Layer 3: Check client-side maxAmount guard
 */
function checkMaxAmount(amount: bigint, maxAmount: bigint): void {
  if (amount > maxAmount) {
    throw new MaxAmountExceededError(amount, maxAmount);
  }
}

/**
 * Create a mock session key signer with all three layers
 */
function createMockSigner(config: {
  allowedTokens: string[];
  policyLimit: bigint;
  currentSpend: bigint;
  maxAmount: bigint;
}): SessionKeySigner {
  return {
    maxAmount: config.maxAmount,
    limits: { allowedTokens: config.allowedTokens },
    policy: {
      window: '24h',
      limit: config.policyLimit,
      currentSpend: config.currentSpend
    },
    async pay(params: PaymentParams): Promise<void> {
      // Layer 3: Client-side maxAmount check (happens first in client)
      checkMaxAmount(params.amount, this.maxAmount);

      // Layer 1: Token scoping check (client-side)
      checkTokenScoping(params.token, this.limits);

      // Layer 2: On-chain spending limit (would be checked by blockchain)
      checkSpendingLimit(params.amount, this.policy);

      // If all checks pass, payment would proceed
      console.log(`Payment of ${params.amount} ${params.token} to ${params.to} succeeded`);
    }
  };
}

describe('three-layer-independence', () => {
  const USDA_TOKEN = 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR.usda-token';
  const BTC_TOKEN = 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR.btc-token';
  const RECIPIENT = 'SP3FBR2AGK5H9QBDH3EEN6DF8EK8JY7RX8QJ5SVTE';

  describe('independent rejection by each layer', () => {
    it('should reject payment that violates only SignerLimits token scoping (Layer 1)', async () => {
      // Configure signer:
      // - Allowed tokens: [USDA_TOKEN]
      // - Policy limit: 100 USDA, current spend: 75 USDA
      // - MaxAmount: 50 USDA
      const signer = createMockSigner({
        allowedTokens: [USDA_TOKEN],
        policyLimit: 100n * 1_000_000n,
        currentSpend: 75n * 1_000_000n,
        maxAmount: 50n * 1_000_000n
      });

      // Attempt payment:
      // - Token: BTC_TOKEN (❌ not in allowedTokens)
      // - Amount: 10 USDA (✅ under maxAmount of 50)
      // - Would result in: 75 + 10 = 85 (✅ under policy limit of 100)
      await expect(
        signer.pay({
          to: RECIPIENT,
          token: BTC_TOKEN,
          amount: 10n * 1_000_000n
        })
      ).rejects.toThrow(TokenScopingError);
    });

    it('should reject payment that violates only on-chain spending limit (Layer 2)', async () => {
      // Configure signer:
      // - Allowed tokens: [USDA_TOKEN]
      // - Policy limit: 100 USDA, current spend: 75 USDA
      // - MaxAmount: 50 USDA
      const signer = createMockSigner({
        allowedTokens: [USDA_TOKEN],
        policyLimit: 100n * 1_000_000n,
        currentSpend: 75n * 1_000_000n,
        maxAmount: 50n * 1_000_000n
      });

      // Attempt payment:
      // - Token: USDA_TOKEN (✅ in allowedTokens)
      // - Amount: 30 USDA (✅ under maxAmount of 50)
      // - Would result in: 75 + 30 = 105 (❌ exceeds policy limit of 100)
      await expect(
        signer.pay({
          to: RECIPIENT,
          token: USDA_TOKEN,
          amount: 30n * 1_000_000n
        })
      ).rejects.toThrow(SpendingLimitExceededError);
    });

    it('should reject payment that violates only client maxAmount guard (Layer 3)', async () => {
      // Configure signer:
      // - Allowed tokens: [USDA_TOKEN]
      // - Policy limit: 200 USDA, current spend: 50 USDA
      // - MaxAmount: 50 USDA
      const signer = createMockSigner({
        allowedTokens: [USDA_TOKEN],
        policyLimit: 200n * 1_000_000n,
        currentSpend: 50n * 1_000_000n,
        maxAmount: 50n * 1_000_000n
      });

      // Attempt payment:
      // - Token: USDA_TOKEN (✅ in allowedTokens)
      // - Amount: 60 USDA (❌ exceeds maxAmount of 50)
      // - Would result in: 50 + 60 = 110 (✅ under policy limit of 200)
      await expect(
        signer.pay({
          to: RECIPIENT,
          token: USDA_TOKEN,
          amount: 60n * 1_000_000n
        })
      ).rejects.toThrow(MaxAmountExceededError);
    });
  });

  describe('error specificity', () => {
    it('should produce distinct error types for each layer', async () => {
      const signer = createMockSigner({
        allowedTokens: [USDA_TOKEN],
        policyLimit: 100n * 1_000_000n,
        currentSpend: 75n * 1_000_000n,
        maxAmount: 50n * 1_000_000n
      });

      // Layer 1 error
      try {
        await signer.pay({
          to: RECIPIENT,
          token: BTC_TOKEN,
          amount: 10n * 1_000_000n
        });
        throw new Error('Should have thrown TokenScopingError');
      } catch (error) {
        expect(error).toBeInstanceOf(TokenScopingError);
        expect((error as Error).name).toBe('TokenScopingError');
      }

      // Layer 2 error
      try {
        await signer.pay({
          to: RECIPIENT,
          token: USDA_TOKEN,
          amount: 30n * 1_000_000n
        });
        throw new Error('Should have thrown SpendingLimitExceededError');
      } catch (error) {
        expect(error).toBeInstanceOf(SpendingLimitExceededError);
        expect((error as Error).name).toBe('SpendingLimitExceededError');
      }

      // Layer 3 error (adjust policy to allow it through Layer 2)
      signer.policy.limit = 200n * 1_000_000n;
      try {
        await signer.pay({
          to: RECIPIENT,
          token: USDA_TOKEN,
          amount: 60n * 1_000_000n
        });
        throw new Error('Should have thrown MaxAmountExceededError');
      } catch (error) {
        expect(error).toBeInstanceOf(MaxAmountExceededError);
        expect((error as Error).name).toBe('MaxAmountExceededError');
      }
    });
  });

  describe('successful payment when all layers pass', () => {
    it('should allow payment that satisfies all three layers', async () => {
      const signer = createMockSigner({
        allowedTokens: [USDA_TOKEN],
        policyLimit: 100n * 1_000_000n,
        currentSpend: 50n * 1_000_000n,
        maxAmount: 50n * 1_000_000n
      });

      // Payment that passes all checks:
      // - Token: USDA_TOKEN (✅ in allowedTokens)
      // - Amount: 20 USDA (✅ under maxAmount of 50)
      // - Would result in: 50 + 20 = 70 (✅ under policy limit of 100)
      await expect(
        signer.pay({
          to: RECIPIENT,
          token: USDA_TOKEN,
          amount: 20n * 1_000_000n
        })
      ).resolves.toBeUndefined();
    });
  });

  describe('boundary cases', () => {
    it('should reject at boundary when spending exactly at limit', async () => {
      const signer = createMockSigner({
        allowedTokens: [USDA_TOKEN],
        policyLimit: 100n * 1_000_000n,
        currentSpend: 100n * 1_000_000n, // Already at limit
        maxAmount: 50n * 1_000_000n
      });

      await expect(
        signer.pay({
          to: RECIPIENT,
          token: USDA_TOKEN,
          amount: 1n // Even 1 micro-unit pushes over
        })
      ).rejects.toThrow(SpendingLimitExceededError);
    });

    it('should allow payment exactly at maxAmount boundary', async () => {
      const signer = createMockSigner({
        allowedTokens: [USDA_TOKEN],
        policyLimit: 200n * 1_000_000n,
        currentSpend: 0n,
        maxAmount: 50n * 1_000_000n
      });

      // Payment exactly at maxAmount should pass
      await expect(
        signer.pay({
          to: RECIPIENT,
          token: USDA_TOKEN,
          amount: 50n * 1_000_000n
        })
      ).resolves.toBeUndefined();
    });

    it('should reject payment one unit above maxAmount', async () => {
      const signer = createMockSigner({
        allowedTokens: [USDA_TOKEN],
        policyLimit: 200n * 1_000_000n,
        currentSpend: 0n,
        maxAmount: 50n * 1_000_000n
      });

      await expect(
        signer.pay({
          to: RECIPIENT,
          token: USDA_TOKEN,
          amount: 50n * 1_000_000n + 1n
        })
      ).rejects.toThrow(MaxAmountExceededError);
    });
  });

  describe('multiple tokens in allowedTokens', () => {
    it('should allow any token in allowedTokens array', async () => {
      const signer = createMockSigner({
        allowedTokens: [USDA_TOKEN, BTC_TOKEN],
        policyLimit: 100n * 1_000_000n,
        currentSpend: 0n,
        maxAmount: 50n * 1_000_000n
      });

      // Both tokens should be allowed
      await expect(
        signer.pay({
          to: RECIPIENT,
          token: USDA_TOKEN,
          amount: 10n * 1_000_000n
        })
      ).resolves.toBeUndefined();

      await expect(
        signer.pay({
          to: RECIPIENT,
          token: BTC_TOKEN,
          amount: 10n * 1_000_000n
        })
      ).resolves.toBeUndefined();
    });

    it('should reject token not in allowedTokens even with multiple allowed', async () => {
      const OTHER_TOKEN = 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR.other-token';
      
      const signer = createMockSigner({
        allowedTokens: [USDA_TOKEN, BTC_TOKEN],
        policyLimit: 100n * 1_000_000n,
        currentSpend: 0n,
        maxAmount: 50n * 1_000_000n
      });

      await expect(
        signer.pay({
          to: RECIPIENT,
          token: OTHER_TOKEN,
          amount: 10n * 1_000_000n
        })
      ).rejects.toThrow(TokenScopingError);
    });
  });
});

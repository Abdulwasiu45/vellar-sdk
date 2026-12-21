/**
 * Tests for CLI Balance Command (#1062)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  formatTokenAmount,
  createRpcBalanceReader,
  executeBalanceCommand,
  type BalanceCommandOptions
} from './cli-balance-command';

describe('cli-balance-command', () => {
  describe('formatTokenAmount', () => {
    it('should format whole amounts without decimals', () => {
      expect(formatTokenAmount(1000000n, 6)).toBe('1');
      expect(formatTokenAmount(5000000n, 6)).toBe('5');
      expect(formatTokenAmount(1000000000n, 6)).toBe('1000');
    });

    it('should format amounts with decimals', () => {
      expect(formatTokenAmount(1500000n, 6)).toBe('1.5');
      expect(formatTokenAmount(1234567n, 6)).toBe('1.234567');
      expect(formatTokenAmount(100n, 6)).toBe('0.0001');
    });

    it('should trim trailing zeros', () => {
      expect(formatTokenAmount(1500000n, 6)).toBe('1.5');
      expect(formatTokenAmount(1230000n, 6)).toBe('1.23');
    });

    it('should handle zero balance', () => {
      expect(formatTokenAmount(0n, 6)).toBe('0');
    });

    it('should handle different decimal places', () => {
      expect(formatTokenAmount(1000000000000000000n, 18)).toBe('1');
      expect(formatTokenAmount(100n, 2)).toBe('1');
      expect(formatTokenAmount(10n, 1)).toBe('1');
    });

    it('should pad leading zeros in fractional part', () => {
      expect(formatTokenAmount(1n, 6)).toBe('0.000001');
      expect(formatTokenAmount(10n, 6)).toBe('0.00001');
    });

    it('should handle large amounts', () => {
      const trillion = 1000000000000n * 1000000n; // 1 trillion with 6 decimals
      expect(formatTokenAmount(trillion, 6)).toBe('1000000000000');
    });
  });

  describe('createRpcBalanceReader', () => {
    beforeEach(() => {
      global.fetch = vi.fn();
    });

    it('should fetch STX balance successfully', async () => {
      const mockResponse = {
        ok: true,
        status: 200,
        json: async () => ({ balance: '5000000' })
      };
      (global.fetch as any).mockResolvedValue(mockResponse);

      const reader = await createRpcBalanceReader('https://api.test.hiro.so');
      const result = await reader.getBalance('SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR', 'STX');

      expect(result.balance).toBe(5000000n);
      expect(result.decimals).toBe(6);
    });

    it('should fetch token balance successfully', async () => {
      const mockResponse = {
        ok: true,
        status: 200,
        json: async () => ({
          balance: '1000000',
          fungible_tokens: {
            'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR.token': {
              balance: '2500000'
            }
          }
        })
      };
      (global.fetch as any).mockResolvedValue(mockResponse);

      const reader = await createRpcBalanceReader('https://api.test.hiro.so');
      const result = await reader.getBalance(
        'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR',
        'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR.token'
      );

      expect(result.balance).toBe(2500000n);
      expect(result.decimals).toBe(6);
    });

    it('should handle RPC errors', async () => {
      const mockResponse = {
        ok: false,
        status: 404,
        statusText: 'Not Found'
      };
      (global.fetch as any).mockResolvedValue(mockResponse);

      const reader = await createRpcBalanceReader('https://api.test.hiro.so');
      
      await expect(
        reader.getBalance('SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR', 'STX')
      ).rejects.toThrow('RPC error: 404 Not Found');
    });

    it('should handle zero balance', async () => {
      const mockResponse = {
        ok: true,
        status: 200,
        json: async () => ({ balance: '0' })
      };
      (global.fetch as any).mockResolvedValue(mockResponse);

      const reader = await createRpcBalanceReader('https://api.test.hiro.so');
      const result = await reader.getBalance('SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR', 'STX');

      expect(result.balance).toBe(0n);
    });

    it('should handle missing balance field', async () => {
      const mockResponse = {
        ok: true,
        status: 200,
        json: async () => ({})
      };
      (global.fetch as any).mockResolvedValue(mockResponse);

      const reader = await createRpcBalanceReader('https://api.test.hiro.so');
      const result = await reader.getBalance('SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR', 'STX');

      expect(result.balance).toBe(0n);
    });
  });

  describe('executeBalanceCommand', () => {
    beforeEach(() => {
      global.fetch = vi.fn();
      vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(process, 'exit').mockImplementation((() => {}) as any);
    });

    it('should output human-readable format by default', async () => {
      const mockResponse = {
        ok: true,
        status: 200,
        json: async () => ({ balance: '5000000' })
      };
      (global.fetch as any).mockResolvedValue(mockResponse);

      const options: BalanceCommandOptions = {
        address: 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR',
        asset: 'STX',
        rpcUrl: 'https://api.test.hiro.so'
      };

      await executeBalanceCommand(options);

      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('Account: SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR')
      );
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Asset:   STX'));
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Balance: 5 STX'));
    });

    it('should output JSON format when json flag is set', async () => {
      const mockResponse = {
        ok: true,
        status: 200,
        json: async () => ({ balance: '5000000' })
      };
      (global.fetch as any).mockResolvedValue(mockResponse);

      const options: BalanceCommandOptions = {
        address: 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR',
        asset: 'STX',
        rpcUrl: 'https://api.test.hiro.so',
        json: true
      };

      await executeBalanceCommand(options);

      const logCall = (console.log as any).mock.calls[0][0];
      const parsed = JSON.parse(logCall);

      expect(parsed).toMatchObject({
        address: 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR',
        asset: 'STX',
        balance: '5000000',
        formattedBalance: '5',
        decimals: 6
      });
    });

    it('should handle errors gracefully', async () => {
      const mockResponse = {
        ok: false,
        status: 500,
        statusText: 'Internal Server Error'
      };
      (global.fetch as any).mockResolvedValue(mockResponse);

      const options: BalanceCommandOptions = {
        address: 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR',
        asset: 'STX',
        rpcUrl: 'https://api.test.hiro.so'
      };

      await executeBalanceCommand(options);

      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining('RPC error: 500 Internal Server Error')
      );
      expect(process.exit).toHaveBeenCalledWith(1);
    });

    it('should display zero balance correctly', async () => {
      const mockResponse = {
        ok: true,
        status: 200,
        json: async () => ({ balance: '0' })
      };
      (global.fetch as any).mockResolvedValue(mockResponse);

      const options: BalanceCommandOptions = {
        address: 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR',
        asset: 'STX',
        rpcUrl: 'https://api.test.hiro.so'
      };

      await executeBalanceCommand(options);

      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Balance: 0 STX'));
    });

    it('should handle fractional balances', async () => {
      const mockResponse = {
        ok: true,
        status: 200,
        json: async () => ({ balance: '1234567' })
      };
      (global.fetch as any).mockResolvedValue(mockResponse);

      const options: BalanceCommandOptions = {
        address: 'SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR',
        asset: 'STX',
        rpcUrl: 'https://api.test.hiro.so'
      };

      await executeBalanceCommand(options);

      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Balance: 1.234567 STX'));
    });
  });
});

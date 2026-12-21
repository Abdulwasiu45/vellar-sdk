/**
 * CLI Balance Command (#1062)
 * 
 * Adds a vellar balance command using createRpcBalanceReader and formatTokenAmount
 * for human-readable CLI output.
 */

export interface BalanceCommandOptions {
  /** Account address to query */
  address: string;
  /** Asset identifier (e.g., 'STX' or token contract principal) */
  asset: string;
  /** RPC endpoint URL */
  rpcUrl: string;
  /** Output as JSON instead of human-readable format */
  json?: boolean;
}

export interface BalanceResult {
  address: string;
  asset: string;
  balance: string;
  formattedBalance: string;
  decimals: number;
}

/**
 * Minimal RPC balance reader implementation
 */
export async function createRpcBalanceReader(rpcUrl: string) {
  return {
    async getBalance(address: string, asset: string): Promise<{ balance: bigint; decimals: number }> {
      // In production, this would make actual RPC calls to the Stacks blockchain
      const response = await fetch(`${rpcUrl}/v2/accounts/${address}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      });

      if (!response.ok) {
        throw new Error(`RPC error: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();

      // For STX balance
      if (asset === 'STX' || asset === 'stx') {
        const stxBalance = BigInt(data.balance || '0');
        return { balance: stxBalance, decimals: 6 };
      }

      // For fungible tokens, would query token contract
      // This is a simplified reference implementation
      const tokenBalance = BigInt(data.fungible_tokens?.[asset]?.balance || '0');
      return { balance: tokenBalance, decimals: 6 }; // Default to 6 decimals
    }
  };
}

/**
 * Format token amount for human-readable display
 */
export function formatTokenAmount(amount: bigint, decimals: number): string {
  const divisor = BigInt(10 ** decimals);
  const integerPart = amount / divisor;
  const fractionalPart = amount % divisor;

  if (fractionalPart === 0n) {
    return integerPart.toString();
  }

  // Pad fractional part with leading zeros if needed
  const fractionalStr = fractionalPart.toString().padStart(decimals, '0');
  // Trim trailing zeros
  const trimmedFractional = fractionalStr.replace(/0+$/, '');

  return `${integerPart}.${trimmedFractional}`;
}

/**
 * Execute the balance command
 */
export async function executeBalanceCommand(options: BalanceCommandOptions): Promise<void> {
  try {
    const reader = await createRpcBalanceReader(options.rpcUrl);
    const { balance, decimals } = await reader.getBalance(options.address, options.asset);
    const formattedBalance = formatTokenAmount(balance, decimals);

    const result: BalanceResult = {
      address: options.address,
      asset: options.asset,
      balance: balance.toString(),
      formattedBalance,
      decimals
    };

    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Account: ${result.address}`);
      console.log(`Asset:   ${result.asset}`);
      console.log(`Balance: ${result.formattedBalance} ${result.asset}`);
    }
  } catch (error) {
    if (error instanceof Error) {
      console.error(`Error: ${error.message}`);
    } else {
      console.error('Unknown error occurred');
    }
    process.exit(1);
  }
}

/**
 * CLI entry point
 */
export async function balanceCommand(args: string[]): Promise<void> {
  const options = parseArgs(args);
  await executeBalanceCommand(options);
}

/**
 * Parse command-line arguments
 */
function parseArgs(args: string[]): BalanceCommandOptions {
  const options: Partial<BalanceCommandOptions> = {
    rpcUrl: process.env.STACKS_RPC_URL || 'https://api.mainnet.hiro.so',
    json: false
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    switch (arg) {
      case '--address':
      case '-a':
        options.address = args[++i];
        break;

      case '--asset':
      case '-t':
        options.asset = args[++i];
        break;

      case '--rpc-url':
      case '-r':
        options.rpcUrl = args[++i];
        break;

      case '--json':
      case '-j':
        options.json = true;
        break;

      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
        break;

      default:
        // Positional arguments: address asset
        if (!options.address) {
          options.address = arg;
        } else if (!options.asset) {
          options.asset = arg;
        } else {
          console.error(`Unknown option: ${arg}`);
          printHelp();
          process.exit(1);
        }
    }
  }

  if (!options.address || !options.asset) {
    console.error('Error: address and asset are required');
    printHelp();
    process.exit(1);
  }

  return options as BalanceCommandOptions;
}

/**
 * Print help text
 */
function printHelp(): void {
  console.log(`
vellar balance - Query account token balance

Usage: vellar balance <address> <asset> [options]

Arguments:
  address              Account address to query
  asset                Asset identifier (e.g., 'STX' or token contract principal)

Options:
  -a, --address        Account address (alternative to positional)
  -t, --asset          Asset identifier (alternative to positional)
  -r, --rpc-url <url>  RPC endpoint URL (default: https://api.mainnet.hiro.so)
  -j, --json           Output as JSON
  -h, --help           Show this help message

Examples:
  vellar balance SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR STX
  vellar balance SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR STX --json
  vellar balance --address SP2C2YFP12AJZB4MABJBAJ55XECVS7E4PMMZ89YZR --asset STX --rpc-url https://api.testnet.hiro.so
`);
}

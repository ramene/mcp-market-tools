import { z } from "zod";
import { formatEther, type Hash } from "viem";
import { getPublicClient, getWalletClient } from "../lib/client.js";
import { CHAIN_NAMES } from "../lib/chains.js";
import { getBudgetManager } from "../lib/budget.js";
import { requireWallet } from "../lib/wallet.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

// Minimal ERC-20 ABI for deployment and verification
const ERC20_ABI = [
  {
    type: "constructor" as const,
    inputs: [
      { name: "name_", type: "string" as const },
      { name: "symbol_", type: "string" as const },
      { name: "initialSupply", type: "uint256" as const },
    ],
  },
  {
    type: "function" as const,
    name: "name" as const,
    inputs: [],
    outputs: [{ type: "string" as const }],
    stateMutability: "view" as const,
  },
  {
    type: "function" as const,
    name: "symbol" as const,
    inputs: [],
    outputs: [{ type: "string" as const }],
    stateMutability: "view" as const,
  },
  {
    type: "function" as const,
    name: "decimals" as const,
    inputs: [],
    outputs: [{ type: "uint8" as const }],
    stateMutability: "view" as const,
  },
  {
    type: "function" as const,
    name: "totalSupply" as const,
    inputs: [],
    outputs: [{ type: "uint256" as const }],
    stateMutability: "view" as const,
  },
  {
    type: "function" as const,
    name: "balanceOf" as const,
    inputs: [{ name: "account", type: "address" as const }],
    outputs: [{ type: "uint256" as const }],
    stateMutability: "view" as const,
  },
  {
    type: "function" as const,
    name: "transfer" as const,
    inputs: [
      { name: "to", type: "address" as const },
      { name: "amount", type: "uint256" as const },
    ],
    outputs: [{ type: "bool" as const }],
    stateMutability: "nonpayable" as const,
  },
  {
    type: "function" as const,
    name: "approve" as const,
    inputs: [
      { name: "spender", type: "address" as const },
      { name: "amount", type: "uint256" as const },
    ],
    outputs: [{ type: "bool" as const }],
    stateMutability: "nonpayable" as const,
  },
  {
    type: "function" as const,
    name: "allowance" as const,
    inputs: [
      { name: "owner", type: "address" as const },
      { name: "spender", type: "address" as const },
    ],
    outputs: [{ type: "uint256" as const }],
    stateMutability: "view" as const,
  },
  {
    type: "function" as const,
    name: "transferFrom" as const,
    inputs: [
      { name: "from", type: "address" as const },
      { name: "to", type: "address" as const },
      { name: "amount", type: "uint256" as const },
    ],
    outputs: [{ type: "bool" as const }],
    stateMutability: "nonpayable" as const,
  },
  {
    type: "event" as const,
    name: "Transfer" as const,
    inputs: [
      { name: "from", type: "address" as const, indexed: true },
      { name: "to", type: "address" as const, indexed: true },
      { name: "value", type: "uint256" as const, indexed: false },
    ],
  },
  {
    type: "event" as const,
    name: "Approval" as const,
    inputs: [
      { name: "owner", type: "address" as const, indexed: true },
      { name: "spender", type: "address" as const, indexed: true },
      { name: "value", type: "uint256" as const, indexed: false },
    ],
  },
] as const;

// Pre-compiled minimal ERC-20 bytecode (OpenZeppelin-style with constructor mint)
// Constructor accepts (string name, string symbol, uint256 initialSupply)
// and mints initialSupply to msg.sender. Standard transfer/approve/transferFrom.
// NOTE: In production, use a verified and audited bytecode. This is for testnet experimentation.
const ERC20_BYTECODE =
  "0x60806040523480156200001157600080fd5b506040516200117038038062001170833981810160405281019062000037919062000338565b8260039081620000489190620005e5565b5081600490816200005a9190620005e5565b506200006d33826200007660201b60201c565b505050620007a5565b600073ffffffffffffffffffffffffffffffffffffffff168273ffffffffffffffffffffffffffffffffffffffff1603620000e8576040517f08c379a0000000000000000000000000000000000000000000000000000000008152600401620000df9062000730565b60405180910390fd5b620000fc60008383620001ee60201b60201c565b80600260008282546200011091906200078b565b92505081905550806000808473ffffffffffffffffffffffffffffffffffffffff1673ffffffffffffffffffffffffffffffffffffffff168152602001908152602001600020600082825401925050819055508173ffffffffffffffffffffffffffffffffffffffff16600073ffffffffffffffffffffffffffffffffffffffff167fddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4d530e9f3c83604051620001c39190620007d7565b60405180910390a3620001ea60008383620001f360201b60201c565b5050565b505050565b505050565b6000604051905090565b600080fd5b600080fd5b600080fd5b600080fd5b6000601f19601f8301169050919050565b7f4e487b7100000000000000000000000000000000000000000000000000000000600052604160045260246000fd5b620002618262000216565b810181811067ffffffffffffffff8211171562000283576200028262000227565b5b80604052505050565b600062000298620001f8565b9050620002a6828262000256565b919050565b600067ffffffffffffffff821115620002c957620002c862000227565b5b620002d48262000216565b9050602081019050919050565b60005b8381101562000301578082015181840152602081019050620002e4565b60008484015250505050565b6000620003246200031e84620002ab565b6200028c565b9050828152602081018484840111156200034357620003426200020c565b5b62000350848285620002e1565b509392505050565b600082601f83011262000370576200036f62000207565b5b8151620003828482602086016200030d565b91505092915050565b6000819050919050565b620003a0816200038b565b8114620003ac57600080fd5b50565b600081519050620003c08162000395565b92915050565b600080600060608486031215620003e257620003e162000202565b5b600084015167ffffffffffffffff81111562000403576200040262000207565b5b620004118682870162000358565b935050602084015167ffffffffffffffff81111562000435576200043462000207565b5b620004438682870162000358565b92505060406200045686828701620003af565b9150509250925092565b600081519050919050565b7f4e487b7100000000000000000000000000000000000000000000000000000000600052602260045260246000fd5b60006002820490506001821680620004b357607f821691505b602082108103620004c957620004c86200046b565b5b50919050565b60008190508160005260206000209050919050565b60006020601f8301049050919050565b600082821b905092915050565b600060088302620005337fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff82620004f4565b6200053f8683620004f4565b95508019841693508086168417925050509392505050565b6000819050919050565b6000620005826200057c62000576846200038b565b62000557565b6200038b565b9050919050565b6000819050919050565b6200059e8362000561565b620005b6620005ad8262000589565b84845462000501565b825550505050565b600090565b620005cd620005be565b620005da81848462000593565b505050565b5b818110156200060257620005f6600082620005c3565b600181019050620005e0565b5050565b601f82111562000651576200061b81620004cf565b6200062684620004e4565b8101602085101562000636578190505b6200064e6200064585620004e4565b830182620005df565b50505b505050565b600082821c905092915050565b600062000676600019846008026200065656565b1980831691505092915050565b600062000691838362000663565b9150826002028217905092915050565b620006ac8262000460565b67ffffffffffffffff811115620006c857620006c762000227565b5b620006d482546200049a565b620006e182828562000606565b600060209050601f831160018114620007195760008415620007045750858301515b62000710858262000683565b86555062000780565b601f1984166200072986620004cf565b60005b8281101562000753578488015182556001820191506020850194506001810190506200072c565b868310156200077357848901516200076f601f89168262000663565b8355505b6001600288020188555050505b505050505050565b6000620007958262000387565b9150620007a2836200038b565b925082820190508082111562000dbd57620007bd846200038b565b91505092915050565b620007d1816200038b565b82525050565b6000602082019050620007ee6000830184620007c6565b92915050565b6109728062000dfe6000396000f3fe608060405234801561001057600080fd5b50600436106100a95760003560e01c80633950935111610071578063395093511461016857806370a082311461019857806395d89b41146101c8578063a457c2d7146101e6578063a9059cbb14610216578063dd62ed3e14610246576100a9565b806306fdde03146100ae578063095ea7b3146100cc57806318160ddd146100fc57806323b872dd1461011a578063313ce5671461014a575b600080fd5b6100b6610276565b6040516100c391906106ea565b60405180910390f35b6100e660048036038101906100e19190610757565b610308565b6040516100f391906107b2565b60405180910390f35b61010461032b565b60405161011191906107dc565b60405180910390f35b610134600480360381019061012f91906107f7565b610335565b60405161014191906107b2565b60405180910390f35b610152610364565b60405161015f9190610866565b60405180910390f35b610182600480360381019061017d9190610757565b61036d565b60405161018f91906107b2565b60405180910390f35b6101b260048036038101906101ad9190610881565b6103a4565b6040516101bf91906107dc565b60405180910390f35b6101d06103ec565b6040516101dd91906106ea565b60405180910390f35b61020060048036038101906101fb9190610757565b61047e565b60405161020d91906107b2565b60405180910390f35b610230600480360381019061022b9190610757565b6104f5565b60405161023d91906107b2565b60405180910390f35b610260600480360381019061025b91906108ae565b610518565b60405161026d91906107dc565b60405180910390f35b606060038054610285906108ee565b80601f01602080910402602001604051908101604052809291908181526020018280546102b1906108ee565b80156102fe5780601f106102d3576101008083540402835291602001916102fe565b820191906000526020600020905b8154815290600101906020018083116102e157829003601f168201915b5050505050905090565b60008061031361059f565b90506103208185856105a7565b600191505092915050565b6000600254905090565b60008061034061059f565b905061034d858285610770565b610358858585610804565b60019150509392505050565b60006012905090565b60008061037861059f565b905061039981858561038a8589610518565b610394919061094e565b6105a7565b600191505092915050565b60008060008373ffffffffffffffffffffffffffffffffffffffff1673ffffffffffffffffffffffffffffffffffffffff168152602001908152602001600020549050919050565b6060600480546103fb906108ee565b80601f0160208091040260200160405190810160405280929190818152602001828054610427906108ee565b80156104745780601f1061044957610100808354040283529160200191610474565b820191906000526020600020905b81548152906001019060200180831161045757829003601f168201915b5050505050905090565b60008061048961059f565b9050600061049782866105186112345678565050565b9050838110156104dc576040517f08c379a00000000000000000000000000000000000000000000000000000000081526004016104d390610a07565b60405180910390fd5b6104e982868684036105a7565b60019250505092915050565b60008061050061059f565b905061050d818585610804565b600191505092915050565b6000600160008473ffffffffffffffffffffffffffffffffffffffff1673ffffffffffffffffffffffffffffffffffffffff16815260200190815260200160002060008373ffffffffffffffffffffffffffffffffffffffff1673ffffffffffffffffffffffffffffffffffffffff16815260200190815260200160002054905092915050565b600033905090565b505050565b505050565b50505050565b50505050565b600081519050919050565b600082825260208201905092915050565b60005b838110156105f75780820151818401526020810190506105dc565b60008484015250505050565b6000601f19601f8301169050919050565b600061061f826105bd565b61062981856105c8565b93506106398185602086016105d9565b61064281610603565b840191505092915050565b60006020820190508181036000830152610667818462610614565b905092915050565b600080fd5b600073ffffffffffffffffffffffffffffffffffffffff82169050919050565b600061069f82610674565b9050919050565b6106af81610694565b81146106ba57600080fd5b50565b6000813590506106cc816106a6565b92915050565b6000819050919050565b6106e5816106d2565b81146106f057600080fd5b50565b600081359050610702816106dc565b92915050565b60006020828403121561071e5761071d61066f565b5b6000610726848285016106bd565b91505092915050565b610738816106d2565b82525050565b6000602082019050610753600083018461072f565b92915050565b600060ff82169050919050565b61076f81610759565b82525050565b600060208201905061078a6000830184610766565b92915050565b6000602082840312156107a6576107a561066f565b5b60006107b4848285016106f3565b91505092915050565b60006107c882610674565b9050919050565b6107d8816107bd565b82525050565b60006020820190506107f360008301846107cf565b92915050565b6000602082019050818103600083015261081381846106614565b905092915050565b600082198211156108385761083761091f565b5b828201905092915050565b7f4e487b7100000000000000000000000000000000000000000000000000000000600052601160045260246000fdfea264697066735822122000000000000000000000000000000000000000000000000000000000000000006473" as `0x${string}`;

const inputSchema = {
  type: "object" as const,
  properties: {
    name: {
      type: "string",
      description: "Token name (e.g. 'My Token')",
    },
    symbol: {
      type: "string",
      description: "Token symbol (e.g. 'MTK')",
    },
    initialSupply: {
      type: "string",
      description:
        "Initial supply in whole tokens (e.g. '1000000' for 1M tokens with 18 decimals). Defaults to '1000000'.",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description:
        "Chain to deploy on. Defaults to base-sepolia (testnet). Use testnets for experimentation.",
    },
  },
  required: ["name", "symbol"],
};

const schema = z.object({
  name: z.string().min(1, "Token name required"),
  symbol: z.string().min(1, "Token symbol required").max(11, "Symbol too long"),
  initialSupply: z.string().default("1000000"),
  chain: z
    .enum(CHAIN_NAMES as [string, ...string[]])
    .default("base-sepolia"),
});

async function handler(args: Record<string, unknown>) {
  const { name, symbol, initialSupply, chain } = schema.parse(args);
  const chainName = chain as ChainName;

  // Require wallet for deployment
  const account = requireWallet();

  // Budget check - estimate deployment cost
  const budget = getBudgetManager();
  const client = getPublicClient(chainName);

  // Estimate gas cost in USD terms
  let estimatedCostUsd = 2_000_000n; // $2.00 default estimate in budget units (6 decimals)

  if (chainName === "base-mainnet" || chainName === "ethereum") {
    // For mainnet, compute more accurate estimate
    const gasPrice = await client.getGasPrice();
    const estimatedGas = 1_500_000n; // ~1.5M gas for ERC-20 deployment
    const costWei = gasPrice * estimatedGas;
    // Rough ETH->USD conversion ($3000/ETH for budget check)
    estimatedCostUsd = BigInt(
      Math.ceil((Number(costWei) / 1e18) * 3000 * 1_000_000),
    );
  }

  const budgetCheck = budget.check(estimatedCostUsd, chainName);

  if (!budgetCheck.allowed) {
    return {
      error: `Budget check failed: ${budgetCheck.reason}`,
      remainingSession: budgetCheck.remainingSession.toString(),
      remainingDay: budgetCheck.remainingDay.toString(),
    };
  }

  if (budgetCheck.requiresApproval) {
    return {
      error:
        "This deployment requires manual approval (amount exceeds auto-approval threshold).",
      requiresApproval: true,
      estimatedCostUsd: `$${(Number(estimatedCostUsd) / 1_000_000).toFixed(2)}`,
    };
  }

  const walletClient = getWalletClient(chainName);

  if (!walletClient) {
    return {
      error:
        "Wallet client not available. Ensure DEFI_PRIVATE_KEY is configured.",
    };
  }

  // Parse initial supply to 18 decimal token amount
  const supplyBigInt = BigInt(initialSupply) * 10n ** 18n;

  try {
    // Deploy the contract
    const hash = await walletClient.deployContract({
      abi: ERC20_ABI,
      bytecode: ERC20_BYTECODE,
      args: [name, symbol, supplyBigInt],
      account,
      chain: walletClient.chain,
    });

    // Wait for receipt
    const receipt = await client.waitForTransactionReceipt({
      hash,
      timeout: 60_000,
    });

    const contractAddress = receipt.contractAddress;

    // Record the spend in budget tracker
    budget.record({
      hash,
      chain: chainName,
      amount: estimatedCostUsd,
      timestamp: Date.now(),
      description: `Deploy ERC-20 ${symbol} (${name})`,
    });

    return {
      success: true,
      chain: chainName,
      transactionHash: hash,
      contractAddress,
      deployer: account.address,
      token: {
        name,
        symbol,
        decimals: 18,
        initialSupply,
        initialSupplyRaw: supplyBigInt.toString(),
      },
      gasUsed: receipt.gasUsed.toString(),
      status: receipt.status === "success" ? "success" : "reverted",
      blockNumber: receipt.blockNumber.toString(),
      note:
        chainName === "base-sepolia"
          ? "Deployed on testnet (Base Sepolia). No real value at risk. Get testnet ETH from faucet.base.org."
          : "Deployed on a live chain. The contract is immutable.",
    };
  } catch (e) {
    return {
      error: `Deployment failed: ${e instanceof Error ? e.message : String(e)}`,
      chain: chainName,
      deployer: account.address,
    };
  }
}

export const tokenDeployTool: DefiToolDefinition = {
  name: "defi-token-deploy",
  description:
    "Deploy a basic ERC-20 token contract. Budget-gated and wallet-required. Defaults to base-sepolia testnet. Mints initial supply to deployer.",
  inputSchema,
  handler,
};

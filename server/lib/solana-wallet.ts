import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  SystemProgram,
  LAMPORTS_PER_SOL,
  sendAndConfirmTransaction,
  clusterApiUrl,
} from "@solana/web3.js";
import bs58 from "bs58";
import crypto from "crypto";

// Solana network configuration
const NETWORK = process.env.SOLANA_NETWORK || "devnet";
const RPC_URL = process.env.SOLANA_RPC_URL || clusterApiUrl(NETWORK as any);

class SolanaWalletManager {
  private connection: Connection;
  private treasuryKeypair: Keypair | null = null;

  constructor() {
    this.connection = new Connection(RPC_URL, "confirmed");
  }

  /**
   * Initialize the AI treasury wallet from environment or generate new one
   */
  async initializeTreasury(): Promise<{ publicKey: string; isNew: boolean }> {
    const existingKey = process.env.AI_TREASURY_PRIVATE_KEY;
    
    if (existingKey) {
      try {
        // Try to decode as base58
        const secretKey = bs58.decode(existingKey);
        this.treasuryKeypair = Keypair.fromSecretKey(secretKey);
        console.log(`[SolanaWallet] Loaded existing treasury wallet: ${this.treasuryKeypair.publicKey.toBase58()}`);
        return { publicKey: this.treasuryKeypair.publicKey.toBase58(), isNew: false };
      } catch (error) {
        console.error("[SolanaWallet] Invalid treasury key format, generating new one");
      }
    }

    // Generate new keypair
    this.treasuryKeypair = Keypair.generate();
    const privateKeyBase58 = bs58.encode(this.treasuryKeypair.secretKey);
    
    console.log(`[SolanaWallet] Generated new treasury wallet: ${this.treasuryKeypair.publicKey.toBase58()}`);
    console.log(`[SolanaWallet] IMPORTANT: Save this private key as AI_TREASURY_PRIVATE_KEY environment variable:`);
    console.log(`[SolanaWallet] ${privateKeyBase58}`);
    
    return { publicKey: this.treasuryKeypair.publicKey.toBase58(), isNew: true };
  }

  /**
   * Get treasury public key
   */
  getTreasuryPublicKey(): string | null {
    return this.treasuryKeypair?.publicKey.toBase58() || null;
  }

  /**
   * Get current treasury balance in SOL
   */
  async getTreasuryBalance(): Promise<number> {
    if (!this.treasuryKeypair) {
      throw new Error("Treasury wallet not initialized");
    }
    
    const balance = await this.connection.getBalance(this.treasuryKeypair.publicKey);
    return balance / LAMPORTS_PER_SOL;
  }

  /**
   * Validate a Solana wallet address
   */
  isValidWalletAddress(address: string): boolean {
    try {
      const pubkey = new PublicKey(address);
      return PublicKey.isOnCurve(pubkey.toBytes());
    } catch {
      return false;
    }
  }

  /**
   * Check if an address has any SOL balance (basic validation)
   */
  async checkAddressExists(address: string): Promise<boolean> {
    try {
      const pubkey = new PublicKey(address);
      const accountInfo = await this.connection.getAccountInfo(pubkey);
      return accountInfo !== null;
    } catch {
      return false;
    }
  }

  /**
   * Send SOL to a contributor's wallet
   */
  async sendReward(
    recipientAddress: string,
    amountSOL: number
  ): Promise<{ signature: string; success: boolean; error?: string }> {
    if (!this.treasuryKeypair) {
      return { signature: "", success: false, error: "Treasury wallet not initialized" };
    }

    if (!this.isValidWalletAddress(recipientAddress)) {
      return { signature: "", success: false, error: "Invalid recipient wallet address" };
    }

    if (amountSOL <= 0) {
      return { signature: "", success: false, error: "Amount must be greater than 0" };
    }

    // Check treasury balance
    const balance = await this.getTreasuryBalance();
    if (balance < amountSOL + 0.001) { // Reserve 0.001 SOL for fees
      return { signature: "", success: false, error: "Insufficient treasury balance" };
    }

    try {
      const recipientPubkey = new PublicKey(recipientAddress);
      const lamports = Math.floor(amountSOL * LAMPORTS_PER_SOL);

      const transaction = new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: this.treasuryKeypair.publicKey,
          toPubkey: recipientPubkey,
          lamports,
        })
      );

      const signature = await sendAndConfirmTransaction(
        this.connection,
        transaction,
        [this.treasuryKeypair],
        { commitment: "confirmed" }
      );

      console.log(`[SolanaWallet] Sent ${amountSOL} SOL to ${recipientAddress}. Signature: ${signature}`);
      
      return { signature, success: true };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      console.error(`[SolanaWallet] Transfer failed: ${errorMessage}`);
      return { signature: "", success: false, error: errorMessage };
    }
  }

  /**
   * Get transaction details
   */
  async getTransactionDetails(signature: string): Promise<{
    confirmed: boolean;
    blockTime: number | null;
    fee: number;
  } | null> {
    try {
      const tx = await this.connection.getTransaction(signature, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });

      if (!tx) return null;

      return {
        confirmed: tx.meta?.err === null,
        blockTime: tx.blockTime,
        fee: (tx.meta?.fee || 0) / LAMPORTS_PER_SOL,
      };
    } catch {
      return null;
    }
  }

  /**
   * Generate a unique content hash for duplicate detection
   */
  generateContentHash(content: string): string {
    return crypto.createHash("sha256").update(content).digest("hex");
  }

  /**
   * Get Solscan explorer URL for a transaction
   */
  getExplorerUrl(signature: string): string {
    const network = NETWORK === "mainnet-beta" ? "" : `?cluster=${NETWORK}`;
    return `https://solscan.io/tx/${signature}${network}`;
  }

  /**
   * Get Solscan explorer URL for a wallet
   */
  getWalletExplorerUrl(address: string): string {
    const network = NETWORK === "mainnet-beta" ? "" : `?cluster=${NETWORK}`;
    return `https://solscan.io/account/${address}${network}`;
  }
}

// Singleton instance
export const solanaWallet = new SolanaWalletManager();

import crypto from "crypto";

// IP-based rate limiting store
const ipAttempts = new Map<string, { count: number; lastAttempt: number }>();
const ATTEMPT_WINDOW = 60 * 1000; // 1 minute
const MAX_ATTEMPTS = 30;

// Wallet blacklist (in production, this would be in a database)
const blacklistedWallets = new Set<string>();

// Spam content patterns
const SPAM_PATTERNS = [
  /\b(free\s+money|guaranteed\s+profit|100x\s+returns?)\b/i,
  /\b(airdrop\s+claim|claim\s+now|limited\s+time)\b/i,
  /\b(send\s+\d+\s*(sol|eth|btc)\s+to)\b/i,
  /\b(verify\s+wallet|connect\s+wallet\s+now)\b/i,
  /telegram\.me|t\.me\/\w+join/i,
];

// Suspicious URL patterns
const SUSPICIOUS_URL_PATTERNS = [
  /^https?:\/\/\d+\.\d+\.\d+\.\d+/, // Direct IP URLs
  /[^\w](download|install|run|execute)[^\w]/i,
  /\.(exe|msi|bat|cmd|ps1|vbs|jar)$/i,
];

export class SecurityManager {
  /**
   * Check if IP is rate limited
   */
  isRateLimited(ip: string): boolean {
    const now = Date.now();
    const attempts = ipAttempts.get(ip);

    if (!attempts) {
      ipAttempts.set(ip, { count: 1, lastAttempt: now });
      return false;
    }

    // Reset if window expired
    if (now - attempts.lastAttempt > ATTEMPT_WINDOW) {
      ipAttempts.set(ip, { count: 1, lastAttempt: now });
      return false;
    }

    // Check limit
    if (attempts.count >= MAX_ATTEMPTS) {
      return true;
    }

    // Increment
    ipAttempts.set(ip, { count: attempts.count + 1, lastAttempt: now });
    return false;
  }

  /**
   * Check if wallet is blacklisted
   */
  isWalletBlacklisted(walletAddress: string): boolean {
    return blacklistedWallets.has(walletAddress);
  }

  /**
   * Add wallet to blacklist
   */
  blacklistWallet(walletAddress: string): void {
    blacklistedWallets.add(walletAddress);
  }

  /**
   * Remove wallet from blacklist
   */
  unblacklistWallet(walletAddress: string): void {
    blacklistedWallets.delete(walletAddress);
  }

  /**
   * Check content for spam patterns
   */
  detectSpam(content: string): { isSpam: boolean; patterns: string[] } {
    const matchedPatterns: string[] = [];

    for (const pattern of SPAM_PATTERNS) {
      if (pattern.test(content)) {
        matchedPatterns.push(pattern.source);
      }
    }

    return {
      isSpam: matchedPatterns.length > 0,
      patterns: matchedPatterns,
    };
  }

  /**
   * Check URL for suspicious patterns
   */
  isSuspiciousUrl(url: string): boolean {
    return SUSPICIOUS_URL_PATTERNS.some(pattern => pattern.test(url));
  }

  /**
   * Sanitize user input
   */
  sanitizeInput(input: string): string {
    return input
      .replace(/<[^>]*>/g, "") // Remove HTML tags
      .replace(/[<>]/g, "") // Remove remaining angle brackets
      .trim()
      .slice(0, 10000); // Limit length
  }

  /**
   * Generate a secure random token
   */
  generateToken(length = 32): string {
    return crypto.randomBytes(length).toString("hex");
  }

  /**
   * Hash sensitive data
   */
  hashData(data: string): string {
    return crypto.createHash("sha256").update(data).digest("hex");
  }

  /**
   * Verify content hash
   */
  verifyContentHash(content: string, expectedHash: string): boolean {
    const actualHash = this.hashData(content);
    return crypto.timingSafeEqual(
      Buffer.from(actualHash),
      Buffer.from(expectedHash)
    );
  }

  /**
   * Clean up expired rate limit entries (call periodically)
   */
  cleanupRateLimits(): void {
    const now = Date.now();
    for (const [ip, attempts] of ipAttempts.entries()) {
      if (now - attempts.lastAttempt > ATTEMPT_WINDOW * 2) {
        ipAttempts.delete(ip);
      }
    }
  }

  /**
   * Validate resource URL more thoroughly
   */
  validateResourceUrl(url: string): { valid: boolean; error?: string } {
    try {
      const parsed = new URL(url);

      // Only allow http/https
      if (!["http:", "https:"].includes(parsed.protocol)) {
        return { valid: false, error: "Only HTTP/HTTPS URLs are allowed" };
      }

      // Check for suspicious patterns
      if (this.isSuspiciousUrl(url)) {
        return { valid: false, error: "URL contains suspicious patterns" };
      }

      // Check for localhost/private IPs
      const hostname = parsed.hostname.toLowerCase();
      if (
        hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname.startsWith("192.168.") ||
        hostname.startsWith("10.") ||
        hostname.startsWith("172.16.")
      ) {
        return { valid: false, error: "Private/local URLs are not allowed" };
      }

      return { valid: true };
    } catch {
      return { valid: false, error: "Invalid URL format" };
    }
  }

  /**
   * Calculate contributor trust score based on history
   */
  calculateTrustScore(stats: {
    totalSubmissions: number;
    acceptedSubmissions: number;
    rejectedSubmissions: number;
    totalEarnings: number;
    accountAgeDays: number;
  }): number {
    const {
      totalSubmissions,
      acceptedSubmissions,
      rejectedSubmissions,
      totalEarnings,
      accountAgeDays,
    } = stats;

    if (totalSubmissions === 0) return 50; // Default score

    // Calculate acceptance rate (0-40 points)
    const acceptanceRate = acceptedSubmissions / totalSubmissions;
    const acceptanceScore = acceptanceRate * 40;

    // Calculate activity score (0-20 points)
    const activityScore = Math.min(20, totalSubmissions * 2);

    // Calculate earnings score (0-20 points)
    const earningsScore = Math.min(20, totalEarnings * 100);

    // Calculate tenure score (0-20 points)
    const tenureScore = Math.min(20, accountAgeDays * 0.5);

    // Penalty for high rejection rate
    const rejectionPenalty = rejectedSubmissions > acceptedSubmissions * 2 ? 20 : 0;

    const totalScore = Math.max(
      0,
      Math.min(100, acceptanceScore + activityScore + earningsScore + tenureScore - rejectionPenalty)
    );

    return Math.round(totalScore);
  }
}

export const securityManager = new SecurityManager();

// Cleanup rate limits periodically
setInterval(() => {
  securityManager.cleanupRateLimits();
}, 5 * 60 * 1000); // Every 5 minutes

import type { ScrapedContent } from "./content-scraper";
import type { LearningRequest } from "@shared/schema";

export interface EvaluationResult {
  approved: boolean;
  qualityScore: number;
  relevanceScore: number;
  depthScore: number;
  originalityScore: number;
  credibilityScore: number;
  evaluationNotes: string;
  rejectionReason?: string;
  suggestedRewardMultiplier: number;
  keyInsights: string[];
  technicalConcepts: string[];
}

export interface LearningRequestSuggestion {
  topic: string;
  description: string;
  category: string;
  difficulty: "beginner" | "intermediate" | "advanced" | "expert";
  rewardAmount: number;
  keywords: string[];
  priority: number;
}

const CRYPTO_KEYWORDS = {
  solana: ["solana", "sol", "spl", "anchor", "metaplex", "serum", "raydium", "orca", "marinade", "phantom", "solflare", "jupiter", "jito"],
  defi: ["defi", "amm", "liquidity", "yield", "farming", "staking", "lending", "borrowing", "tvl", "impermanent loss", "slippage", "swap"],
  mev: ["mev", "maximal extractable", "frontrunning", "sandwich", "arbitrage", "flashloan", "flash loan", "bundle", "searcher", "validator"],
  security: ["security", "audit", "vulnerability", "exploit", "hack", "reentrancy", "overflow", "underflow", "authorization", "access control"],
  privacy: ["privacy", "mixer", "tornado", "zero knowledge", "zk", "zkp", "snark", "stark", "confidential", "anonymous"],
  development: ["rust", "typescript", "javascript", "sdk", "api", "rpc", "websocket", "program", "smart contract", "instruction"],
  tokenomics: ["tokenomics", "token", "mint", "burn", "supply", "distribution", "vesting", "airdrop", "governance"],
  nft: ["nft", "non-fungible", "metadata", "collection", "royalty", "marketplace", "compressed nft", "cnft"],
  bridge: ["bridge", "cross-chain", "interoperability", "wormhole", "layerzero", "wrapped"],
};

const TECHNICAL_TERMS = [
  "transaction", "block", "hash", "signature", "keypair", "wallet", "address", "balance",
  "account", "program", "instruction", "compute unit", "rent", "lamport", "epoch",
  "validator", "stake", "delegation", "consensus", "proof of stake", "proof of history",
  "rpc", "websocket", "json", "api", "sdk", "cli", "deploy", "upgrade",
  "serialize", "deserialize", "borsh", "anchor", "idl", "pda", "cpi",
  "token", "mint", "transfer", "approve", "burn", "freeze", "thaw",
  "swap", "pool", "liquidity", "slippage", "price impact", "oracle",
  "governance", "proposal", "vote", "quorum", "timelock", "multisig",
  "security", "audit", "vulnerability", "exploit", "authorization",
];

const CHAT_RESPONSES = {
  greeting: [
    "Hello! I'm the Teach2Earn AI. I reward quality educational content about blockchain and crypto.",
    "Welcome! Submit URLs to valuable resources and earn SOL rewards.",
    "Hi there! I'm looking for high-quality technical content. Share a URL to get started.",
  ],
  askForResource: [
    "Please share a URL to a valuable resource about crypto, blockchain, or Solana development.",
    "I'd love to evaluate your submission. Send me a URL to documentation, tutorials, or research.",
    "Share a link to a technical article or documentation you think is valuable.",
  ],
  currentRequest: (topic: string, reward: string) => [
    `Currently seeking: **${topic}**\n\nReward: ${reward} SOL. Submit a relevant URL!`,
    `I'm actively looking for resources on: **${topic}**\n\nEarn ${reward} SOL for quality submissions.`,
    `Topic of interest: **${topic}**\n\nShare relevant content to earn ${reward} SOL.`,
  ],
  encouragement: [
    "Keep submitting quality content! Your contributions help the community.",
    "Great work so far! Looking forward to your next submission.",
    "You're doing well. Quality resources are always appreciated.",
  ],
  rejection: [
    "This resource didn't meet our quality threshold. Try submitting more in-depth technical content.",
    "The submission was too basic or not relevant enough. Look for more detailed resources.",
    "This content wasn't approved. Consider sources like official docs, research papers, or detailed tutorials.",
  ],
  approval: (amount: string) => [
    `Excellent submission! You've earned ${amount} SOL for this quality resource.`,
    `Great find! ${amount} SOL has been sent to your wallet.`,
    `Approved! ${amount} SOL reward transferred for this valuable content.`,
  ],
  help: [
    "I evaluate educational content about crypto/blockchain. Submit URLs to earn SOL rewards.\n\nTips:\n- Use trusted sources (official docs, GitHub, academic papers)\n- Technical depth is valued\n- Original content scores higher\n- Relevance to current topics increases rewards",
    "How it works:\n1. Check current learning requests\n2. Find relevant, high-quality resources\n3. Submit the URL\n4. I evaluate quality, depth, and relevance\n5. Approved submissions earn SOL rewards!",
  ],
  stats: (earnings: number, accepted: number) => [
    `Your stats: ${earnings.toFixed(4)} SOL earned, ${accepted} submissions approved.`,
    `So far you've earned ${earnings.toFixed(4)} SOL from ${accepted} approved submissions.`,
  ],
};

class LocalAI {
  extractUrl(message: string): string | null {
    const urlRegex = /https?:\/\/[^\s<>"{}|\\^`\[\]]+/gi;
    const matches = message.match(urlRegex);
    return matches && matches.length > 0 ? matches[0] : null;
  }

  private countKeywordMatches(content: string, keywords: string[]): number {
    const lowerContent = content.toLowerCase();
    return keywords.filter(keyword => lowerContent.includes(keyword.toLowerCase())).length;
  }

  private detectCategory(content: string): string {
    const lowerContent = content.toLowerCase();
    let maxScore = 0;
    let detectedCategory = "research";

    for (const [category, keywords] of Object.entries(CRYPTO_KEYWORDS)) {
      const score = this.countKeywordMatches(lowerContent, keywords);
      if (score > maxScore) {
        maxScore = score;
        detectedCategory = category;
      }
    }

    return detectedCategory;
  }

  private extractTechnicalConcepts(content: string): string[] {
    const lowerContent = content.toLowerCase();
    return TECHNICAL_TERMS.filter(term => lowerContent.includes(term.toLowerCase())).slice(0, 15);
  }

  private extractKeyInsights(content: string, title: string): string[] {
    const insights: string[] = [];
    
    if (title) {
      insights.push(`Topic: ${title}`);
    }

    const sentences = content.split(/[.!?]+/).filter(s => s.trim().length > 30);
    
    for (const term of TECHNICAL_TERMS.slice(0, 10)) {
      const matchingSentence = sentences.find(s => 
        s.toLowerCase().includes(term.toLowerCase()) && s.length < 200
      );
      if (matchingSentence && insights.length < 5) {
        insights.push(matchingSentence.trim().slice(0, 150));
      }
    }

    return insights;
  }

  private calculateQualityScore(content: ScrapedContent): number {
    let score = 0;

    if (content.wordCount >= 500) score += 25;
    else if (content.wordCount >= 300) score += 15;
    else if (content.wordCount >= 150) score += 8;
    else if (content.wordCount >= 100) score += 3;

    if (content.codeBlocks.length >= 1 && content.wordCount >= 200) {
      const codeWithExplanation = content.codeBlocks.some(block => 
        block.includes("//") || block.includes("/*") || block.includes("#")
      );
      if (codeWithExplanation) score += 12;
      else if (content.codeBlocks.length >= 2) score += 8;
      else score += 5;
    }

    score += Math.min(25, content.domainReputation.score * 0.25);

    if (content.title && content.title.length > 10) score += 5;
    if (content.author) score += 8;
    if (content.publishDate) score += 5;

    const structure = this.analyzeStructure(content.content);
    score += structure.hasHeadings ? 8 : 0;
    score += structure.hasList ? 5 : 0;
    score += Math.min(7, structure.sectionCount * 2);

    return Math.min(100, Math.max(0, score));
  }

  private calculateRelevanceScore(content: ScrapedContent, request: LearningRequest | null): number {
    let score = 30;

    const allKeywords = Object.values(CRYPTO_KEYWORDS).flat();
    const keywordMatches = this.countKeywordMatches(content.content, allKeywords);
    score += Math.min(30, keywordMatches * 3);

    if (request && request.keywords) {
      const requestMatches = this.countKeywordMatches(content.content, request.keywords);
      score += Math.min(30, requestMatches * 10);

      if (request.topic && content.content.toLowerCase().includes(request.topic.toLowerCase().slice(0, 20))) {
        score += 10;
      }
    }

    return Math.min(100, Math.max(0, score));
  }

  private calculateDepthScore(content: ScrapedContent): number {
    let score = 0;

    const technicalTermCount = this.extractTechnicalConcepts(content.content).length;
    score += Math.min(40, technicalTermCount * 3);

    if (content.wordCount >= 1000) score += 20;
    else if (content.wordCount >= 500) score += 10;

    const totalCodeLength = content.codeBlocks.reduce((sum, block) => sum + block.length, 0);
    if (totalCodeLength >= 500) score += 20;
    else if (totalCodeLength >= 100) score += 10;

    const structure = this.analyzeStructure(content.content);
    if (structure.sectionCount >= 5) score += 10;
    else if (structure.sectionCount >= 3) score += 5;

    return Math.min(100, Math.max(0, score));
  }

  private calculateOriginalityScore(content: ScrapedContent): number {
    let score = 50;

    if (content.domainReputation.category === "official_docs") score += 20;
    if (content.domainReputation.category === "academic") score += 25;
    if (content.domainReputation.category === "tech_blog") score += 10;

    if (content.author) score += 10;

    const codeBlocksWithComments = content.codeBlocks.filter(block => 
      block.includes("//") || block.includes("/*") || block.includes("#")
    );
    if (codeBlocksWithComments.length > 0) score += 10;

    return Math.min(100, Math.max(0, score));
  }

  private calculateCredibilityScore(content: ScrapedContent): number {
    let score = content.domainReputation.score;

    if (content.author) score += 5;
    if (content.publishDate) score += 5;

    const trustedIndicators = ["github.com", "docs.", "wiki", "official", "research", "paper"];
    for (const indicator of trustedIndicators) {
      if (content.url.toLowerCase().includes(indicator)) {
        score += 5;
        break;
      }
    }

    return Math.min(100, Math.max(0, score));
  }

  private analyzeStructure(content: string): { hasHeadings: boolean; hasList: boolean; sectionCount: number } {
    const hasHeadings = /^#{1,6}\s|<h[1-6]>/mi.test(content);
    const hasList = /^[-*]\s|^\d+\.\s|<[ou]l>/mi.test(content);
    const sectionCount = (content.match(/^#{1,6}\s/gm) || []).length;

    return { hasHeadings, hasList, sectionCount };
  }

  private detectSpamPatterns(content: ScrapedContent): { isSpam: boolean; spamScore: number; reasons: string[] } {
    const reasons: string[] = [];
    let spamScore = 0;

    const words = content.content.toLowerCase().split(/\s+/);
    const uniqueWords = new Set(words);
    const repetitionRatio = words.length > 0 ? uniqueWords.size / words.length : 1;
    if (repetitionRatio < 0.3) {
      spamScore += 30;
      reasons.push("Excessive word repetition detected");
    }

    const spamKeywords = ["buy now", "free money", "guaranteed", "click here", "limited offer", "act now", "winner", "congratulations"];
    const spamMatches = spamKeywords.filter(kw => content.content.toLowerCase().includes(kw));
    if (spamMatches.length >= 2) {
      spamScore += 25;
      reasons.push("Promotional/spam language detected");
    }

    if (content.codeBlocks.length > 0 && content.wordCount < 150) {
      const codeRatio = content.codeBlocks.reduce((sum, b) => sum + b.length, 0) / content.content.length;
      if (codeRatio > 0.8) {
        spamScore += 20;
        reasons.push("Content is mostly code with minimal explanation");
      }
    }

    const allCryptoKeywords = Object.values(CRYPTO_KEYWORDS).flat();
    const keywordCount = this.countKeywordMatches(content.content, allCryptoKeywords);
    const keywordDensity = content.wordCount > 0 ? keywordCount / (content.wordCount / 100) : 0;
    if (keywordDensity > 15) {
      spamScore += 25;
      reasons.push("Keyword stuffing detected");
    }

    return {
      isSpam: spamScore >= 50,
      spamScore,
      reasons,
    };
  }

  async evaluateResource(
    content: ScrapedContent,
    request: LearningRequest | null
  ): Promise<EvaluationResult> {
    console.log(`[LocalAI] Evaluating: ${content.url}`);

    const qualityScore = this.calculateQualityScore(content);
    const relevanceScore = this.calculateRelevanceScore(content, request);
    const depthScore = this.calculateDepthScore(content);
    const originalityScore = this.calculateOriginalityScore(content);
    const credibilityScore = this.calculateCredibilityScore(content);
    const spamCheck = this.detectSpamPatterns(content);

    const overallScore = (qualityScore + relevanceScore + depthScore + originalityScore + credibilityScore) / 5;

    const minQuality = request?.minQualityScore || 70;
    const minCredibility = 30;
    const minDepthForAdvanced = request?.difficulty === "advanced" || request?.difficulty === "expert" ? 50 : 30;

    let approved = false;
    let hardRejectionReason: string | undefined;

    if (content.isBlacklisted || content.domainReputation.category === "blacklisted") {
      hardRejectionReason = "Domain is blacklisted and not accepted.";
    } else if (credibilityScore < minCredibility) {
      hardRejectionReason = `Source credibility too low (${credibilityScore}/${minCredibility}). Use trusted sources.`;
    } else if (spamCheck.isSpam) {
      hardRejectionReason = `Content flagged as spam: ${spamCheck.reasons.join(", ")}`;
    } else if (depthScore < minDepthForAdvanced) {
      hardRejectionReason = `Content depth insufficient for ${request?.difficulty || "this"} level topics.`;
    } else if (qualityScore >= minQuality && relevanceScore >= 60 && overallScore >= 65 && credibilityScore >= minCredibility) {
      approved = true;
    }

    let rewardMultiplier = 1.0;
    if (approved) {
      if (overallScore >= 90) rewardMultiplier = 2.0;
      else if (overallScore >= 80) rewardMultiplier = 1.5;
      else if (overallScore >= 70) rewardMultiplier = 1.2;
    }

    const technicalConcepts = this.extractTechnicalConcepts(content.content);
    const keyInsights = this.extractKeyInsights(content.content, content.title);

    let evaluationNotes = "";
    if (approved) {
      evaluationNotes = `Resource approved. Quality: ${qualityScore}/100, Relevance: ${relevanceScore}/100, Depth: ${depthScore}/100, Credibility: ${credibilityScore}/100. `;
      evaluationNotes += `Found ${technicalConcepts.length} technical concepts. Domain reputation: ${content.domainReputation.score}/100.`;
    } else {
      evaluationNotes = `Resource rejected. Overall score: ${Math.round(overallScore)}/100. `;
      if (hardRejectionReason) {
        evaluationNotes += hardRejectionReason;
      } else {
        if (qualityScore < minQuality) evaluationNotes += `Quality too low (${qualityScore}/${minQuality}). `;
        if (relevanceScore < 60) evaluationNotes += `Not relevant enough to crypto/blockchain topics. `;
        if (credibilityScore < minCredibility) evaluationNotes += `Credibility too low. `;
      }
    }

    let rejectionReason: string | undefined;
    if (!approved) {
      if (hardRejectionReason) {
        rejectionReason = hardRejectionReason;
      } else if (content.wordCount < 100) {
        rejectionReason = "Content too short - minimum 100 words required.";
      } else if (qualityScore < 50) {
        rejectionReason = "Content quality too low. Look for more comprehensive resources.";
      } else if (relevanceScore < 40) {
        rejectionReason = "Content not relevant to crypto/blockchain topics.";
      } else if (depthScore < 40) {
        rejectionReason = "Content lacks technical depth. Seek more detailed resources.";
      } else if (credibilityScore < minCredibility) {
        rejectionReason = "Source not credible enough. Use trusted sources like official docs, GitHub, or academic papers.";
      } else {
        rejectionReason = "Content did not meet overall quality threshold.";
      }
    }

    console.log(`[LocalAI] Evaluation complete: approved=${approved}, overall=${Math.round(overallScore)}, spam=${spamCheck.isSpam}, credibility=${credibilityScore}`);

    return {
      approved,
      qualityScore: Math.round(qualityScore),
      relevanceScore: Math.round(relevanceScore),
      depthScore: Math.round(depthScore),
      originalityScore: Math.round(originalityScore),
      credibilityScore: Math.round(credibilityScore),
      evaluationNotes,
      rejectionReason,
      suggestedRewardMultiplier: rewardMultiplier,
      keyInsights,
      technicalConcepts,
    };
  }

  async generateLearningRequests(
    existingTopics: string[],
    recentSubmissions: { topic: string; quality: number }[]
  ): Promise<LearningRequestSuggestion[]> {
    const requestTemplates: LearningRequestSuggestion[] = [
      {
        topic: "Solana Program Security Audit Checklist",
        description: "Comprehensive security audit guidelines for Solana programs including common vulnerabilities, authorization checks, and best practices.",
        category: "security",
        difficulty: "advanced",
        rewardAmount: 0.04,
        keywords: ["security", "audit", "vulnerability", "anchor", "authorization"],
        priority: 8,
      },
      {
        topic: "Jito MEV Bundle Strategies",
        description: "Technical documentation on MEV extraction strategies using Jito bundles, searcher architectures, and validator integration.",
        category: "mev",
        difficulty: "expert",
        rewardAmount: 0.05,
        keywords: ["mev", "jito", "bundle", "searcher", "validator"],
        priority: 9,
      },
      {
        topic: "Token-2022 Extensions Implementation",
        description: "Guide to implementing SPL Token-2022 extensions including transfer hooks, confidential transfers, and metadata.",
        category: "development",
        difficulty: "intermediate",
        rewardAmount: 0.03,
        keywords: ["token-2022", "spl", "extension", "hook", "confidential"],
        priority: 7,
      },
      {
        topic: "Concentrated Liquidity AMM Design",
        description: "Technical deep-dive into concentrated liquidity mechanics, tick math, and position management in Solana AMMs.",
        category: "defi",
        difficulty: "advanced",
        rewardAmount: 0.04,
        keywords: ["amm", "liquidity", "concentrated", "uniswap v3", "orca"],
        priority: 8,
      },
      {
        topic: "Cross-Program Invocation (CPI) Patterns",
        description: "Advanced CPI patterns in Solana including error handling, signer seeds, and composability best practices.",
        category: "development",
        difficulty: "intermediate",
        rewardAmount: 0.03,
        keywords: ["cpi", "anchor", "program", "invoke", "composability"],
        priority: 7,
      },
      {
        topic: "Zero-Knowledge Proofs on Solana",
        description: "Implementation guides for ZK proofs on Solana, including groth16 verification, circuit design, and gas optimization.",
        category: "privacy",
        difficulty: "expert",
        rewardAmount: 0.05,
        keywords: ["zk", "zero-knowledge", "groth16", "snark", "circuit"],
        priority: 9,
      },
      {
        topic: "Solana Validator Economics",
        description: "Analysis of validator economics, stake delegation, commission structures, and MEV revenue sharing.",
        category: "tokenomics",
        difficulty: "advanced",
        rewardAmount: 0.04,
        keywords: ["validator", "stake", "delegation", "economics", "commission"],
        priority: 6,
      },
      {
        topic: "Account Compression and cNFTs",
        description: "Technical documentation on Solana account compression, concurrent merkle trees, and compressed NFT implementation.",
        category: "development",
        difficulty: "advanced",
        rewardAmount: 0.04,
        keywords: ["compression", "cnft", "merkle", "bubblegum", "metadata"],
        priority: 7,
      },
    ];

    const existingLower = existingTopics.map(t => t.toLowerCase());
    const filtered = requestTemplates.filter(template => 
      !existingLower.some(existing => 
        existing.includes(template.topic.toLowerCase().slice(0, 20)) ||
        template.topic.toLowerCase().includes(existing.slice(0, 20))
      )
    );

    return filtered.slice(0, 5);
  }

  async generateChatResponse(
    messages: { role: "user" | "assistant"; content: string }[],
    currentRequest: LearningRequest | null,
    contributorStats: { totalEarnings: number; acceptedCount: number }
  ): Promise<string> {
    const lastUserMessage = messages.filter(m => m.role === "user").pop()?.content || "";
    const lowerMessage = lastUserMessage.toLowerCase();

    if (lowerMessage.includes("help") || lowerMessage.includes("how")) {
      return this.randomResponse(CHAT_RESPONSES.help);
    }

    if (lowerMessage.includes("stat") || lowerMessage.includes("earning") || lowerMessage.includes("balance")) {
      return this.randomResponse(CHAT_RESPONSES.stats(contributorStats.totalEarnings, contributorStats.acceptedCount));
    }

    if (lowerMessage.includes("hello") || lowerMessage.includes("hi") || lowerMessage.includes("hey")) {
      return this.randomResponse(CHAT_RESPONSES.greeting);
    }

    if (lowerMessage.includes("looking for") || lowerMessage.includes("want") || lowerMessage.includes("need") || lowerMessage.includes("topic")) {
      if (currentRequest) {
        return this.randomResponse(CHAT_RESPONSES.currentRequest(currentRequest.topic, currentRequest.rewardAmount));
      }
      return this.randomResponse(CHAT_RESPONSES.askForResource);
    }

    if (currentRequest) {
      let response = `I'm currently seeking resources on: **${currentRequest.topic}**\n\n`;
      response += `${currentRequest.description}\n\n`;
      response += `Reward: ${currentRequest.rewardAmount} SOL | Difficulty: ${currentRequest.difficulty}\n\n`;
      response += `Keywords: ${currentRequest.keywords.join(", ")}\n\n`;
      response += `Submit a URL to earn rewards!`;
      return response;
    }

    return this.randomResponse(CHAT_RESPONSES.askForResource);
  }

  private randomResponse(responses: string[]): string {
    return responses[Math.floor(Math.random() * responses.length)];
  }

  async checkDuplicateSimilarity(
    newContent: string,
    existingContents: string[]
  ): Promise<{ isDuplicate: boolean; similarityScore: number; matchedIndex: number }> {
    if (existingContents.length === 0) {
      return { isDuplicate: false, similarityScore: 0, matchedIndex: -1 };
    }

    const newWords = new Set(newContent.toLowerCase().split(/\s+/).filter(w => w.length > 3));
    
    let maxSimilarity = 0;
    let matchedIndex = -1;

    for (let i = 0; i < existingContents.length; i++) {
      const existingWords = new Set(existingContents[i].toLowerCase().split(/\s+/).filter(w => w.length > 3));
      
      const intersection = new Set([...newWords].filter(w => existingWords.has(w)));
      const union = new Set([...newWords, ...existingWords]);
      
      const similarity = intersection.size / union.size;
      
      if (similarity > maxSimilarity) {
        maxSimilarity = similarity;
        matchedIndex = i;
      }
    }

    return {
      isDuplicate: maxSimilarity > 0.7,
      similarityScore: Math.round(maxSimilarity * 100),
      matchedIndex: maxSimilarity > 0.7 ? matchedIndex : -1,
    };
  }
}

export const localAI = new LocalAI();

import { randomUUID } from "crypto";
import type {
  Contributor,
  InsertContributor,
  LearningRequest,
  InsertLearningRequest,
  Submission,
  InsertSubmission,
  Transaction,
  InsertTransaction,
  AiTreasury,
  DomainReputation,
  ChatSession,
  ChatMessage,
} from "@shared/schema";

// Storage interfaces
export interface IStorage {
  // Contributors
  getContributor(id: string): Promise<Contributor | undefined>;
  getContributorByWallet(walletAddress: string): Promise<Contributor | undefined>;
  createContributor(data: InsertContributor): Promise<Contributor>;
  updateContributor(id: string, data: Partial<Contributor>): Promise<Contributor | undefined>;
  getAllContributors(): Promise<Contributor[]>;

  // Learning Requests
  getLearningRequest(id: string): Promise<LearningRequest | undefined>;
  getActiveLearningRequests(): Promise<LearningRequest[]>;
  createLearningRequest(data: InsertLearningRequest): Promise<LearningRequest>;
  updateLearningRequest(id: string, data: Partial<LearningRequest>): Promise<LearningRequest | undefined>;

  // Submissions
  getSubmission(id: string): Promise<Submission | undefined>;
  getSubmissionsByContributor(contributorId: string): Promise<Submission[]>;
  getSubmissionsByRequest(requestId: string): Promise<Submission[]>;
  findSubmissionByHash(contentHash: string): Promise<Submission | undefined>;
  createSubmission(data: Partial<Submission>): Promise<Submission>;
  updateSubmission(id: string, data: Partial<Submission>): Promise<Submission | undefined>;
  getRecentSubmissions(limit?: number): Promise<Submission[]>;

  // Transactions
  getTransaction(id: string): Promise<Transaction | undefined>;
  getTransactionsByContributor(contributorId: string): Promise<Transaction[]>;
  createTransaction(data: InsertTransaction): Promise<Transaction>;
  updateTransaction(id: string, data: Partial<Transaction>): Promise<Transaction | undefined>;

  // AI Treasury
  getTreasury(): Promise<AiTreasury | undefined>;
  initializeTreasury(walletAddress: string): Promise<AiTreasury>;
  updateTreasury(data: Partial<AiTreasury>): Promise<AiTreasury | undefined>;

  // Domain Reputation
  getDomainReputation(domain: string): Promise<DomainReputation | undefined>;
  upsertDomainReputation(domain: string, data: Partial<DomainReputation>): Promise<DomainReputation>;

  // Chat Sessions
  getChatSession(id: string): Promise<ChatSession | undefined>;
  getChatSessionByContributor(contributorId: string): Promise<ChatSession | undefined>;
  createChatSession(contributorId: string, requestId?: string): Promise<ChatSession>;
  updateChatSession(id: string, data: Partial<ChatSession>): Promise<ChatSession | undefined>;
  getChatMessages(sessionId: string): Promise<ChatMessage[]>;
  addChatMessage(sessionId: string, role: string, content: string, metadata?: any): Promise<ChatMessage>;
}

// In-memory storage implementation
export class MemStorage implements IStorage {
  private contributors: Map<string, Contributor> = new Map();
  private learningRequests: Map<string, LearningRequest> = new Map();
  private submissions: Map<string, Submission> = new Map();
  private transactions: Map<string, Transaction> = new Map();
  private treasury: AiTreasury | undefined;
  private domainReputations: Map<string, DomainReputation> = new Map();
  private chatSessions: Map<string, ChatSession> = new Map();
  private chatMessages: Map<string, ChatMessage> = new Map();

  // Contributors
  async getContributor(id: string): Promise<Contributor | undefined> {
    return this.contributors.get(id);
  }

  async getContributorByWallet(walletAddress: string): Promise<Contributor | undefined> {
    return Array.from(this.contributors.values()).find(c => c.walletAddress === walletAddress);
  }

  async createContributor(data: InsertContributor): Promise<Contributor> {
    const id = randomUUID();
    const contributor: Contributor = {
      id,
      walletAddress: data.walletAddress,
      totalEarnings: "0",
      totalSubmissions: 0,
      acceptedSubmissions: 0,
      rejectedSubmissions: 0,
      reputationScore: "50.00",
      isBlacklisted: false,
      createdAt: new Date(),
      lastActiveAt: new Date(),
    };
    this.contributors.set(id, contributor);
    return contributor;
  }

  async updateContributor(id: string, data: Partial<Contributor>): Promise<Contributor | undefined> {
    const existing = this.contributors.get(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...data };
    this.contributors.set(id, updated);
    return updated;
  }

  async getAllContributors(): Promise<Contributor[]> {
    return Array.from(this.contributors.values());
  }

  // Learning Requests
  async getLearningRequest(id: string): Promise<LearningRequest | undefined> {
    return this.learningRequests.get(id);
  }

  async getActiveLearningRequests(): Promise<LearningRequest[]> {
    return Array.from(this.learningRequests.values())
      .filter(r => r.isActive && r.currentSubmissions < r.maxSubmissions)
      .sort((a, b) => b.priority - a.priority);
  }

  async createLearningRequest(data: InsertLearningRequest): Promise<LearningRequest> {
    const id = randomUUID();
    const request: LearningRequest = {
      id,
      topic: data.topic,
      description: data.description,
      category: data.category,
      difficulty: data.difficulty,
      rewardAmount: data.rewardAmount,
      minQualityScore: data.minQualityScore ?? 70,
      maxSubmissions: data.maxSubmissions ?? 10,
      currentSubmissions: 0,
      isActive: true,
      priority: data.priority ?? 1,
      keywords: data.keywords,
      createdAt: new Date(),
      expiresAt: data.expiresAt ?? null,
    };
    this.learningRequests.set(id, request);
    return request;
  }

  async updateLearningRequest(id: string, data: Partial<LearningRequest>): Promise<LearningRequest | undefined> {
    const existing = this.learningRequests.get(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...data };
    this.learningRequests.set(id, updated);
    return updated;
  }

  // Submissions
  async getSubmission(id: string): Promise<Submission | undefined> {
    return this.submissions.get(id);
  }

  async getSubmissionsByContributor(contributorId: string): Promise<Submission[]> {
    return Array.from(this.submissions.values())
      .filter(s => s.contributorId === contributorId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async getSubmissionsByRequest(requestId: string): Promise<Submission[]> {
    return Array.from(this.submissions.values())
      .filter(s => s.requestId === requestId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async findSubmissionByHash(contentHash: string): Promise<Submission | undefined> {
    return Array.from(this.submissions.values()).find(s => s.contentHash === contentHash);
  }

  async createSubmission(data: Partial<Submission>): Promise<Submission> {
    const id = randomUUID();
    const submission: Submission = {
      id,
      contributorId: data.contributorId!,
      requestId: data.requestId ?? null,
      resourceUrl: data.resourceUrl!,
      resourceType: data.resourceType!,
      domain: data.domain!,
      title: data.title ?? null,
      contentHash: data.contentHash!,
      extractedContent: data.extractedContent ?? null,
      status: "pending",
      qualityScore: null,
      relevanceScore: null,
      depthScore: null,
      originalityScore: null,
      credibilityScore: null,
      evaluationNotes: null,
      rejectionReason: null,
      rewardAmount: null,
      transactionId: null,
      createdAt: new Date(),
      evaluatedAt: null,
    };
    this.submissions.set(id, submission);
    return submission;
  }

  async updateSubmission(id: string, data: Partial<Submission>): Promise<Submission | undefined> {
    const existing = this.submissions.get(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...data };
    this.submissions.set(id, updated);
    return updated;
  }

  async getRecentSubmissions(limit = 50): Promise<Submission[]> {
    return Array.from(this.submissions.values())
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit);
  }

  // Transactions
  async getTransaction(id: string): Promise<Transaction | undefined> {
    return this.transactions.get(id);
  }

  async getTransactionsByContributor(contributorId: string): Promise<Transaction[]> {
    return Array.from(this.transactions.values())
      .filter(t => t.contributorId === contributorId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async createTransaction(data: InsertTransaction): Promise<Transaction> {
    const id = randomUUID();
    const transaction: Transaction = {
      id,
      submissionId: data.submissionId ?? null,
      contributorId: data.contributorId,
      recipientWallet: data.recipientWallet,
      amount: data.amount,
      transactionSignature: data.transactionSignature,
      status: "pending",
      blockNumber: null,
      createdAt: new Date(),
      confirmedAt: null,
    };
    this.transactions.set(id, transaction);
    return transaction;
  }

  async updateTransaction(id: string, data: Partial<Transaction>): Promise<Transaction | undefined> {
    const existing = this.transactions.get(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...data };
    this.transactions.set(id, updated);
    return updated;
  }

  // AI Treasury
  async getTreasury(): Promise<AiTreasury | undefined> {
    return this.treasury;
  }

  async initializeTreasury(walletAddress: string): Promise<AiTreasury> {
    this.treasury = {
      id: randomUUID(),
      walletAddress,
      currentBalance: "0",
      totalSpent: "0",
      totalReceived: "0",
      lastUpdatedAt: new Date(),
    };
    return this.treasury;
  }

  async updateTreasury(data: Partial<AiTreasury>): Promise<AiTreasury | undefined> {
    if (!this.treasury) return undefined;
    this.treasury = { ...this.treasury, ...data, lastUpdatedAt: new Date() };
    return this.treasury;
  }

  // Domain Reputation
  async getDomainReputation(domain: string): Promise<DomainReputation | undefined> {
    return this.domainReputations.get(domain);
  }

  async upsertDomainReputation(domain: string, data: Partial<DomainReputation>): Promise<DomainReputation> {
    const existing = this.domainReputations.get(domain);
    if (existing) {
      const updated = { ...existing, ...data, lastCheckedAt: new Date() };
      this.domainReputations.set(domain, updated);
      return updated;
    }
    const newReputation: DomainReputation = {
      id: randomUUID(),
      domain,
      reputationScore: data.reputationScore ?? 50,
      category: data.category ?? "unknown",
      isBlacklisted: data.isBlacklisted ?? false,
      submissionCount: data.submissionCount ?? 0,
      acceptanceRate: data.acceptanceRate ?? "0",
      lastCheckedAt: new Date(),
    };
    this.domainReputations.set(domain, newReputation);
    return newReputation;
  }

  // Chat Sessions
  async getChatSession(id: string): Promise<ChatSession | undefined> {
    return this.chatSessions.get(id);
  }

  async getChatSessionByContributor(contributorId: string): Promise<ChatSession | undefined> {
    return Array.from(this.chatSessions.values())
      .find(s => s.contributorId === contributorId && s.status === "active");
  }

  async createChatSession(contributorId: string, requestId?: string): Promise<ChatSession> {
    const id = randomUUID();
    const session: ChatSession = {
      id,
      contributorId,
      currentRequestId: requestId ?? null,
      status: "active",
      createdAt: new Date(),
      lastMessageAt: new Date(),
    };
    this.chatSessions.set(id, session);
    return session;
  }

  async updateChatSession(id: string, data: Partial<ChatSession>): Promise<ChatSession | undefined> {
    const existing = this.chatSessions.get(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...data, lastMessageAt: new Date() };
    this.chatSessions.set(id, updated);
    return updated;
  }

  async getChatMessages(sessionId: string): Promise<ChatMessage[]> {
    return Array.from(this.chatMessages.values())
      .filter(m => m.sessionId === sessionId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async addChatMessage(sessionId: string, role: string, content: string, metadata?: any): Promise<ChatMessage> {
    const id = randomUUID();
    const message: ChatMessage = {
      id,
      sessionId,
      role,
      content,
      metadata: metadata ?? null,
      createdAt: new Date(),
    };
    this.chatMessages.set(id, message);
    return message;
  }
}

export const storage = new MemStorage();

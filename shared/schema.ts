import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, decimal, timestamp, boolean, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Contributors - users who submit resources to the AI
export const contributors = pgTable("contributors", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  walletAddress: text("wallet_address").notNull().unique(),
  totalEarnings: decimal("total_earnings", { precision: 18, scale: 9 }).default("0").notNull(),
  totalSubmissions: integer("total_submissions").default(0).notNull(),
  acceptedSubmissions: integer("accepted_submissions").default(0).notNull(),
  rejectedSubmissions: integer("rejected_submissions").default(0).notNull(),
  reputationScore: decimal("reputation_score", { precision: 5, scale: 2 }).default("50.00").notNull(),
  isBlacklisted: boolean("is_blacklisted").default(false).notNull(),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  lastActiveAt: timestamp("last_active_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// Learning Requests - topics the AI wants to learn about
export const learningRequests = pgTable("learning_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  topic: text("topic").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(), // e.g., "solana", "defi", "security", "mev"
  difficulty: text("difficulty").notNull(), // "beginner", "intermediate", "advanced", "expert"
  rewardAmount: decimal("reward_amount", { precision: 18, scale: 9 }).notNull(), // SOL amount
  minQualityScore: integer("min_quality_score").default(70).notNull(), // 0-100
  maxSubmissions: integer("max_submissions").default(10).notNull(),
  currentSubmissions: integer("current_submissions").default(0).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  priority: integer("priority").default(1).notNull(), // 1-10, higher = more urgent
  keywords: text("keywords").array().notNull(), // keywords for matching
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  expiresAt: timestamp("expires_at"),
});

// Resource Submissions - resources submitted by contributors
export const submissions = pgTable("submissions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  contributorId: varchar("contributor_id").notNull().references(() => contributors.id),
  requestId: varchar("request_id").references(() => learningRequests.id),
  resourceUrl: text("resource_url").notNull(),
  resourceType: text("resource_type").notNull(), // "website", "github", "whitepaper", "blog", "academic", "forum"
  domain: text("domain").notNull(),
  title: text("title"),
  contentHash: text("content_hash").notNull(), // SHA-256 hash of content for duplicate detection
  extractedContent: text("extracted_content"), // scraped/extracted text
  status: text("status").default("pending").notNull(), // "pending", "evaluating", "approved", "rejected"
  qualityScore: integer("quality_score"), // 0-100
  relevanceScore: integer("relevance_score"), // 0-100 how relevant to the request
  depthScore: integer("depth_score"), // 0-100 technical depth
  originalityScore: integer("originality_score"), // 0-100 uniqueness
  credibilityScore: integer("credibility_score"), // 0-100 source credibility
  evaluationNotes: text("evaluation_notes"), // AI's evaluation notes
  rejectionReason: text("rejection_reason"),
  rewardAmount: decimal("reward_amount", { precision: 18, scale: 9 }),
  transactionId: varchar("transaction_id"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  evaluatedAt: timestamp("evaluated_at"),
});

// Transactions - SOL payment records
export const transactions = pgTable("transactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  submissionId: varchar("submission_id").references(() => submissions.id),
  contributorId: varchar("contributor_id").notNull().references(() => contributors.id),
  recipientWallet: text("recipient_wallet").notNull(),
  amount: decimal("amount", { precision: 18, scale: 9 }).notNull(),
  transactionSignature: text("transaction_signature").notNull().unique(),
  status: text("status").default("pending").notNull(), // "pending", "confirmed", "failed"
  blockNumber: integer("block_number"),
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  confirmedAt: timestamp("confirmed_at"),
});

// AI Treasury - tracks AI's wallet balance and spending
export const aiTreasury = pgTable("ai_treasury", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  walletAddress: text("wallet_address").notNull(),
  currentBalance: decimal("current_balance", { precision: 18, scale: 9 }).default("0").notNull(),
  totalSpent: decimal("total_spent", { precision: 18, scale: 9 }).default("0").notNull(),
  totalReceived: decimal("total_received", { precision: 18, scale: 9 }).default("0").notNull(),
  lastUpdatedAt: timestamp("last_updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// Domain Reputation - cached domain reputation scores
export const domainReputation = pgTable("domain_reputation", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  domain: text("domain").notNull().unique(),
  reputationScore: integer("reputation_score").notNull(), // 0-100
  category: text("category"), // "official", "community", "academic", "blog", "unknown"
  isBlacklisted: boolean("is_blacklisted").default(false).notNull(),
  submissionCount: integer("submission_count").default(0).notNull(),
  acceptanceRate: decimal("acceptance_rate", { precision: 5, scale: 2 }).default("0").notNull(),
  lastCheckedAt: timestamp("last_checked_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// Chat Sessions - for AI conversation with contributors
export const chatSessions = pgTable("chat_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  contributorId: varchar("contributor_id").references(() => contributors.id),
  currentRequestId: varchar("current_request_id").references(() => learningRequests.id),
  status: text("status").default("active").notNull(), // "active", "waiting_submission", "completed"
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  lastMessageAt: timestamp("last_message_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// Chat Messages - conversation history
export const chatMessages = pgTable("chat_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sessionId: varchar("session_id").notNull().references(() => chatSessions.id),
  role: text("role").notNull(), // "ai", "user"
  content: text("content").notNull(),
  metadata: jsonb("metadata"), // additional data like submission refs
  createdAt: timestamp("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
});

// Zod schemas for validation
export const insertContributorSchema = createInsertSchema(contributors).pick({
  walletAddress: true,
});

export const insertLearningRequestSchema = createInsertSchema(learningRequests).pick({
  topic: true,
  description: true,
  category: true,
  difficulty: true,
  rewardAmount: true,
  minQualityScore: true,
  maxSubmissions: true,
  priority: true,
  keywords: true,
  expiresAt: true,
});

export const insertSubmissionSchema = createInsertSchema(submissions).pick({
  contributorId: true,
  requestId: true,
  resourceUrl: true,
  resourceType: true,
  domain: true,
});

export const insertTransactionSchema = createInsertSchema(transactions).pick({
  submissionId: true,
  contributorId: true,
  recipientWallet: true,
  amount: true,
  transactionSignature: true,
});

// Custom validation schemas
export const walletAddressSchema = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Invalid Solana wallet address");

export const resourceUrlSchema = z.string().url("Invalid URL format").refine(
  (url) => {
    try {
      const parsed = new URL(url);
      return ["http:", "https:"].includes(parsed.protocol);
    } catch {
      return false;
    }
  },
  "URL must use HTTP or HTTPS protocol"
);

export const submitResourceSchema = z.object({
  walletAddress: walletAddressSchema,
  resourceUrl: resourceUrlSchema,
  requestId: z.string().uuid().optional(),
});

// Types
export type Contributor = typeof contributors.$inferSelect;
export type InsertContributor = z.infer<typeof insertContributorSchema>;
export type LearningRequest = typeof learningRequests.$inferSelect;
export type InsertLearningRequest = z.infer<typeof insertLearningRequestSchema>;
export type Submission = typeof submissions.$inferSelect;
export type InsertSubmission = z.infer<typeof insertSubmissionSchema>;
export type Transaction = typeof transactions.$inferSelect;
export type InsertTransaction = z.infer<typeof insertTransactionSchema>;
export type AiTreasury = typeof aiTreasury.$inferSelect;
export type DomainReputation = typeof domainReputation.$inferSelect;
export type ChatSession = typeof chatSessions.$inferSelect;
export type ChatMessage = typeof chatMessages.$inferSelect;

// Legacy exports for compatibility
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

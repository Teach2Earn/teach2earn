import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { z } from "zod";
import { storage } from "./storage";
import { solanaWallet } from "./lib/solana-wallet";
import { contentScraper } from "./lib/content-scraper";
import { localAI } from "./lib/local-ai";
import {
  walletAddressSchema,
  resourceUrlSchema,
  submitResourceSchema,
} from "@shared/schema";
import { securityManager } from "./lib/security";

// Rate limiters
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: { error: "Too many requests, please try again later" },
  standardHeaders: true,
  legacyHeaders: false,
});

const submissionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20, // 20 submissions per hour
  message: { error: "Submission limit reached. Please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});

const chatLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30,
  message: { error: "Too many messages, please slow down" },
  standardHeaders: true,
  legacyHeaders: false,
});

// Validation middleware
function validateBody<T>(schema: z.ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          error: "Validation failed",
          details: error.errors.map(e => ({
            field: e.path.join("."),
            message: e.message,
          })),
        });
      }
      next(error);
    }
  };
}

// Error handler
function asyncHandler(fn: (req: Request, res: Response) => Promise<any>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Security middleware
  app.use(helmet({
    contentSecurityPolicy: false, // Allow for frontend
    crossOriginEmbedderPolicy: false,
  }));

  // Initialize AI treasury wallet
  const { publicKey: treasuryAddress, isNew } = await solanaWallet.initializeTreasury();
  
  // Initialize treasury in storage
  let treasury = await storage.getTreasury();
  if (!treasury) {
    treasury = await storage.initializeTreasury(treasuryAddress);
  }

  console.log(`[Routes] AI Treasury initialized: ${treasuryAddress}`);
  if (isNew) {
    console.log("[Routes] WARNING: New wallet generated. Fund it with SOL to enable payments.");
  }

  // Seed initial learning requests if none exist
  const existingRequests = await storage.getActiveLearningRequests();
  if (existingRequests.length === 0) {
    await seedLearningRequests();
  }

  // ===================
  // HEALTH & STATUS
  // ===================
  
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  app.get("/api/status", generalLimiter, asyncHandler(async (req, res) => {
    const treasury = await storage.getTreasury();
    const balance = await solanaWallet.getTreasuryBalance().catch(() => 0);
    const activeRequests = await storage.getActiveLearningRequests();
    
    res.json({
      ai: {
        treasuryAddress: treasury?.walletAddress,
        balance: balance,
        balanceFormatted: `${balance.toFixed(4)} SOL`,
        explorerUrl: treasury ? solanaWallet.getWalletExplorerUrl(treasury.walletAddress) : null,
        totalSpent: treasury?.totalSpent || "0",
        totalReceived: treasury?.totalReceived || "0",
      },
      activeRequests: activeRequests.length,
      topRequest: activeRequests[0] || null,
    });
  }));

  // ===================
  // CONTRIBUTOR MANAGEMENT
  // ===================

  // Connect wallet / register contributor
  app.post("/api/contributors/connect",
    generalLimiter,
    validateBody(z.object({ walletAddress: walletAddressSchema })),
    asyncHandler(async (req, res) => {
      const { walletAddress } = req.body;

      // Validate wallet address format
      if (!solanaWallet.isValidWalletAddress(walletAddress)) {
        return res.status(400).json({ error: "Invalid Solana wallet address" });
      }

      // Check if contributor exists
      let contributor = await storage.getContributorByWallet(walletAddress);
      
      if (!contributor) {
        contributor = await storage.createContributor({ walletAddress });
      }

      if (contributor.isBlacklisted) {
        return res.status(403).json({ error: "This wallet has been suspended" });
      }

      // Update last active
      await storage.updateContributor(contributor.id, { lastActiveAt: new Date() });

      // Get or create chat session
      let session = await storage.getChatSessionByContributor(contributor.id);
      if (!session) {
        const activeRequests = await storage.getActiveLearningRequests();
        session = await storage.createChatSession(
          contributor.id,
          activeRequests[0]?.id
        );
        
        // Add welcome message
        const currentRequest = activeRequests[0];
        const welcomeMessage = currentRequest
          ? `Welcome to Teach2Earn! I'm looking for resources on: **${currentRequest.topic}**\n\n${currentRequest.description}\n\nReward: ${currentRequest.rewardAmount} SOL | Difficulty: ${currentRequest.difficulty}\n\nSend me a URL to a relevant resource and I'll evaluate it!`
          : `Welcome to Teach2Earn! I'm an AI that pays for valuable crypto/blockchain educational resources.\n\nSend me URLs to documentation, tutorials, research papers, or technical articles about Solana, DeFi, MEV, security, or related topics.\n\nI'll evaluate each submission and pay you in SOL for approved resources!`;
        
        await storage.addChatMessage(session.id, "ai", welcomeMessage);
      }

      const messages = await storage.getChatMessages(session.id);
      const submissions = await storage.getSubmissionsByContributor(contributor.id);
      const transactions = await storage.getTransactionsByContributor(contributor.id);

      res.json({
        contributor: {
          id: contributor.id,
          walletAddress: contributor.walletAddress,
          totalEarnings: contributor.totalEarnings,
          totalSubmissions: contributor.totalSubmissions,
          acceptedSubmissions: contributor.acceptedSubmissions,
          rejectedSubmissions: contributor.rejectedSubmissions,
          reputationScore: contributor.reputationScore,
        },
        session: {
          id: session.id,
          status: session.status,
          messages: messages.map(m => ({
            id: m.id,
            role: m.role,
            content: m.content,
            createdAt: m.createdAt,
          })),
        },
        recentSubmissions: submissions.slice(0, 10),
        transactions: transactions.slice(0, 10),
      });
    })
  );

  // Get contributor stats
  app.get("/api/contributors/:walletAddress",
    generalLimiter,
    asyncHandler(async (req, res) => {
      const { walletAddress } = req.params;
      
      const contributor = await storage.getContributorByWallet(walletAddress);
      if (!contributor) {
        return res.status(404).json({ error: "Contributor not found" });
      }

      const submissions = await storage.getSubmissionsByContributor(contributor.id);
      const transactions = await storage.getTransactionsByContributor(contributor.id);

      res.json({
        contributor,
        submissions,
        transactions,
      });
    })
  );

  // ===================
  // LEARNING REQUESTS
  // ===================

  // Get active learning requests
  app.get("/api/requests", generalLimiter, asyncHandler(async (req, res) => {
    const requests = await storage.getActiveLearningRequests();
    res.json({ requests });
  }));

  // Get specific request
  app.get("/api/requests/:id", generalLimiter, asyncHandler(async (req, res) => {
    const request = await storage.getLearningRequest(req.params.id);
    if (!request) {
      return res.status(404).json({ error: "Request not found" });
    }
    const submissions = await storage.getSubmissionsByRequest(req.params.id);
    res.json({ request, submissions });
  }));

  // ===================
  // RESOURCE SUBMISSION
  // ===================

  // Submit a resource
  app.post("/api/submit",
    submissionLimiter,
    validateBody(submitResourceSchema),
    asyncHandler(async (req, res) => {
      const { walletAddress, resourceUrl, requestId } = req.body;

      // Validate wallet
      if (!solanaWallet.isValidWalletAddress(walletAddress)) {
        return res.status(400).json({ error: "Invalid Solana wallet address" });
      }

      // Security: Validate URL
      const urlValidation = securityManager.validateResourceUrl(resourceUrl);
      if (!urlValidation.valid) {
        return res.status(400).json({ error: urlValidation.error });
      }

      // Security: Check for spam content in URL
      if (securityManager.isSuspiciousUrl(resourceUrl)) {
        return res.status(400).json({ error: "Suspicious URL pattern detected" });
      }

      // Get or create contributor
      let contributor = await storage.getContributorByWallet(walletAddress);
      if (!contributor) {
        contributor = await storage.createContributor({ walletAddress });
      }

      if (contributor.isBlacklisted) {
        return res.status(403).json({ error: "This wallet has been suspended" });
      }

      // Get learning request if specified
      let request = null;
      if (requestId) {
        request = await storage.getLearningRequest(requestId);
        if (!request || !request.isActive) {
          return res.status(400).json({ error: "Invalid or inactive learning request" });
        }
      } else {
        // Get highest priority active request
        const activeRequests = await storage.getActiveLearningRequests();
        request = activeRequests[0] || null;
      }

      // Scrape and analyze content
      console.log(`[Submit] Scraping: ${resourceUrl}`);
      const scrapedContent = await contentScraper.scrapeUrl(resourceUrl);

      if (scrapedContent.error) {
        return res.status(400).json({
          error: "Failed to fetch resource",
          details: scrapedContent.error,
        });
      }

      if (scrapedContent.isBlacklisted) {
        return res.status(400).json({ error: "This domain is not allowed" });
      }

      if (scrapedContent.wordCount < 100) {
        return res.status(400).json({
          error: "Content too short. Minimum 100 words required.",
        });
      }

      // Check for duplicates
      const existingSubmission = await storage.findSubmissionByHash(scrapedContent.contentHash);
      if (existingSubmission) {
        return res.status(400).json({
          error: "This resource has already been submitted",
          originalSubmission: existingSubmission.id,
        });
      }

      // Create submission
      const submission = await storage.createSubmission({
        contributorId: contributor.id,
        requestId: request?.id,
        resourceUrl,
        resourceType: scrapedContent.resourceType,
        domain: scrapedContent.domain,
        title: scrapedContent.title,
        contentHash: scrapedContent.contentHash,
        extractedContent: scrapedContent.content.slice(0, 50000),
      });

      // Update contributor stats
      await storage.updateContributor(contributor.id, {
        totalSubmissions: contributor.totalSubmissions + 1,
        lastActiveAt: new Date(),
      });

      // Evaluate content
      console.log(`[Submit] Evaluating: ${submission.id}`);
      await storage.updateSubmission(submission.id, { status: "evaluating" });

      const evaluation = await localAI.evaluateResource(scrapedContent, request);

      // Update submission with evaluation results
      const updatedSubmission = await storage.updateSubmission(submission.id, {
        status: evaluation.approved ? "approved" : "rejected",
        qualityScore: evaluation.qualityScore,
        relevanceScore: evaluation.relevanceScore,
        depthScore: evaluation.depthScore,
        originalityScore: evaluation.originalityScore,
        credibilityScore: evaluation.credibilityScore,
        evaluationNotes: evaluation.evaluationNotes,
        rejectionReason: evaluation.rejectionReason,
        evaluatedAt: new Date(),
      });

      // Update domain reputation
      const domainRep = await storage.getDomainReputation(scrapedContent.domain);
      await storage.upsertDomainReputation(scrapedContent.domain, {
        reputationScore: scrapedContent.domainReputation.score,
        category: scrapedContent.domainReputation.category,
        submissionCount: (domainRep?.submissionCount || 0) + 1,
      });

      // Handle approved submission - send payment
      if (evaluation.approved && request) {
        const baseReward = parseFloat(request.rewardAmount);
        const rewardAmount = baseReward * evaluation.suggestedRewardMultiplier;

        console.log(`[Submit] Sending reward: ${rewardAmount} SOL to ${walletAddress}`);
        
        const paymentResult = await solanaWallet.sendReward(walletAddress, rewardAmount);

        if (paymentResult.success) {
          // Create transaction record
          const transaction = await storage.createTransaction({
            submissionId: submission.id,
            contributorId: contributor.id,
            recipientWallet: walletAddress,
            amount: rewardAmount.toString(),
            transactionSignature: paymentResult.signature,
          });

          // Update submission with transaction
          await storage.updateSubmission(submission.id, {
            rewardAmount: rewardAmount.toString(),
            transactionId: transaction.id,
          });

          // Update contributor earnings
          const newEarnings = parseFloat(contributor.totalEarnings) + rewardAmount;
          await storage.updateContributor(contributor.id, {
            totalEarnings: newEarnings.toString(),
            acceptedSubmissions: contributor.acceptedSubmissions + 1,
          });

          // Update treasury
          const treasury = await storage.getTreasury();
          if (treasury) {
            const newSpent = parseFloat(treasury.totalSpent) + rewardAmount;
            await storage.updateTreasury({ totalSpent: newSpent.toString() });
          }

          // Update request submission count
          await storage.updateLearningRequest(request.id, {
            currentSubmissions: request.currentSubmissions + 1,
          });

          // Update transaction status
          await storage.updateTransaction(transaction.id, {
            status: "confirmed",
            confirmedAt: new Date(),
          });

          return res.json({
            success: true,
            status: "approved",
            submission: updatedSubmission,
            evaluation: {
              qualityScore: evaluation.qualityScore,
              relevanceScore: evaluation.relevanceScore,
              depthScore: evaluation.depthScore,
              notes: evaluation.evaluationNotes,
              keyInsights: evaluation.keyInsights,
            },
            payment: {
              amount: rewardAmount,
              amountFormatted: `${rewardAmount.toFixed(4)} SOL`,
              signature: paymentResult.signature,
              explorerUrl: solanaWallet.getExplorerUrl(paymentResult.signature),
            },
          });
        } else {
          // Payment failed but submission approved
          console.error(`[Submit] Payment failed: ${paymentResult.error}`);
          return res.json({
            success: true,
            status: "approved",
            submission: updatedSubmission,
            evaluation: {
              qualityScore: evaluation.qualityScore,
              notes: evaluation.evaluationNotes,
            },
            payment: {
              error: paymentResult.error,
              message: "Submission approved but payment failed. Please contact support.",
            },
          });
        }
      }

      // Handle rejected submission
      await storage.updateContributor(contributor.id, {
        rejectedSubmissions: contributor.rejectedSubmissions + 1,
      });

      return res.json({
        success: false,
        status: "rejected",
        submission: updatedSubmission,
        evaluation: {
          qualityScore: evaluation.qualityScore,
          relevanceScore: evaluation.relevanceScore,
          depthScore: evaluation.depthScore,
          notes: evaluation.evaluationNotes,
          reason: evaluation.rejectionReason,
        },
      });
    })
  );

  // ===================
  // CHAT INTERFACE
  // ===================

  // Send chat message
  app.post("/api/chat",
    chatLimiter,
    validateBody(z.object({
      walletAddress: walletAddressSchema,
      message: z.string().min(1).max(2000),
    })),
    asyncHandler(async (req, res) => {
      const { walletAddress, message } = req.body;

      // Get contributor
      const contributor = await storage.getContributorByWallet(walletAddress);
      if (!contributor) {
        return res.status(404).json({ error: "Please connect your wallet first" });
      }

      // Get chat session
      let session = await storage.getChatSessionByContributor(contributor.id);
      if (!session) {
        const activeRequests = await storage.getActiveLearningRequests();
        session = await storage.createChatSession(contributor.id, activeRequests[0]?.id);
      }

      // Save user message
      await storage.addChatMessage(session.id, "user", message);

      // Check if message contains a URL
      const url = localAI.extractUrl(message);
      
      if (url) {
        // Handle as resource submission
        try {
          const submitRes = await handleResourceSubmission(
            contributor,
            url,
            session.currentRequestId
          );
          
          // Add AI response
          await storage.addChatMessage(session.id, "ai", submitRes.message, {
            submission: submitRes.submission,
            payment: submitRes.payment,
          });

          const messages = await storage.getChatMessages(session.id);
          return res.json({
            messages: messages.map(m => ({
              id: m.id,
              role: m.role,
              content: m.content,
              metadata: m.metadata,
              createdAt: m.createdAt,
            })),
          });
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : "Failed to process resource";
          await storage.addChatMessage(session.id, "ai", `Error: ${errorMessage}`);
        }
      }

      // Get current request
      let currentRequest = null;
      if (session.currentRequestId) {
        currentRequest = await storage.getLearningRequest(session.currentRequestId);
      }
      if (!currentRequest) {
        const activeRequests = await storage.getActiveLearningRequests();
        currentRequest = activeRequests[0] || null;
      }

      // Get chat history
      const chatHistory = await storage.getChatMessages(session.id);
      const formattedHistory = chatHistory.slice(-10).map(m => ({
        role: (m.role === "ai" ? "assistant" : m.role) as "user" | "assistant",
        content: m.content,
      }));

      // Generate AI response
      const aiResponse = await localAI.generateChatResponse(
        formattedHistory,
        currentRequest,
        {
          totalEarnings: parseFloat(contributor.totalEarnings),
          acceptedCount: contributor.acceptedSubmissions,
        }
      );

      // Save AI response
      await storage.addChatMessage(session.id, "ai", aiResponse);

      const messages = await storage.getChatMessages(session.id);
      res.json({
        messages: messages.map(m => ({
          id: m.id,
          role: m.role,
          content: m.content,
          metadata: m.metadata,
          createdAt: m.createdAt,
        })),
      });
    })
  );

  // Get chat history
  app.get("/api/chat/:walletAddress",
    generalLimiter,
    asyncHandler(async (req, res) => {
      const { walletAddress } = req.params;

      const contributor = await storage.getContributorByWallet(walletAddress);
      if (!contributor) {
        return res.status(404).json({ error: "Contributor not found" });
      }

      const session = await storage.getChatSessionByContributor(contributor.id);
      if (!session) {
        return res.json({ messages: [] });
      }

      const messages = await storage.getChatMessages(session.id);
      res.json({
        messages: messages.map(m => ({
          id: m.id,
          role: m.role,
          content: m.content,
          metadata: m.metadata,
          createdAt: m.createdAt,
        })),
      });
    })
  );

  // ===================
  // TRANSACTIONS
  // ===================

  // Get transaction history
  app.get("/api/transactions/:walletAddress",
    generalLimiter,
    asyncHandler(async (req, res) => {
      const { walletAddress } = req.params;

      const contributor = await storage.getContributorByWallet(walletAddress);
      if (!contributor) {
        return res.status(404).json({ error: "Contributor not found" });
      }

      const transactions = await storage.getTransactionsByContributor(contributor.id);
      res.json({
        transactions: transactions.map(t => ({
          ...t,
          explorerUrl: solanaWallet.getExplorerUrl(t.transactionSignature),
        })),
      });
    })
  );

  // ===================
  // ADMIN ENDPOINTS
  // ===================

  // Generate new learning requests (admin)
  app.post("/api/admin/generate-requests",
    generalLimiter,
    asyncHandler(async (req, res) => {
      const existingRequests = await storage.getActiveLearningRequests();
      const existingTopics = existingRequests.map(r => r.topic);

      const recentSubmissions = await storage.getRecentSubmissions(20);
      const recentTopics = recentSubmissions
        .filter(s => s.status === "approved")
        .map(s => ({
          topic: s.title || s.domain,
          quality: s.qualityScore || 0,
        }));

      const suggestions = await localAI.generateLearningRequests(
        existingTopics,
        recentTopics
      );

      const created = [];
      for (const suggestion of suggestions) {
        const request = await storage.createLearningRequest({
          topic: suggestion.topic,
          description: suggestion.description,
          category: suggestion.category,
          difficulty: suggestion.difficulty,
          rewardAmount: suggestion.rewardAmount.toString(),
          minQualityScore: 70,
          maxSubmissions: 10,
          priority: suggestion.priority,
          keywords: suggestion.keywords,
          expiresAt: null,
        });
        created.push(request);
      }

      res.json({ created });
    })
  );

  // Get all submissions (admin)
  app.get("/api/admin/submissions", generalLimiter, asyncHandler(async (req, res) => {
    const submissions = await storage.getRecentSubmissions(100);
    res.json({ submissions });
  }));

  // Error handling middleware
  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    console.error("[Error]", err);
    res.status(500).json({
      error: "Internal server error",
      message: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  });

  return httpServer;
}

// Helper function to handle resource submission from chat
async function handleResourceSubmission(
  contributor: any,
  url: string,
  requestId: string | null
): Promise<{ message: string; submission?: any; payment?: any }> {
  // Scrape content
  const scrapedContent = await contentScraper.scrapeUrl(url);

  if (scrapedContent.error) {
    return { message: `I couldn't access that URL: ${scrapedContent.error}. Please try a different link.` };
  }

  if (scrapedContent.isBlacklisted) {
    return { message: "Sorry, that domain is not allowed. Please submit resources from trusted sources." };
  }

  if (scrapedContent.wordCount < 100) {
    return { message: "The content seems too short. I need resources with at least 100 words of substantive content." };
  }

  // Check for duplicates
  const existingSubmission = await storage.findSubmissionByHash(scrapedContent.contentHash);
  if (existingSubmission) {
    return { message: "This resource has already been submitted by someone else. Try finding a different source!" };
  }

  // Get request
  let request = null;
  if (requestId) {
    request = await storage.getLearningRequest(requestId);
  }
  if (!request) {
    const activeRequests = await storage.getActiveLearningRequests();
    request = activeRequests[0] || null;
  }

  // Create submission
  const submission = await storage.createSubmission({
    contributorId: contributor.id,
    requestId: request?.id,
    resourceUrl: url,
    resourceType: scrapedContent.resourceType,
    domain: scrapedContent.domain,
    title: scrapedContent.title,
    contentHash: scrapedContent.contentHash,
    extractedContent: scrapedContent.content.slice(0, 50000),
  });

  // Update contributor
  await storage.updateContributor(contributor.id, {
    totalSubmissions: contributor.totalSubmissions + 1,
    lastActiveAt: new Date(),
  });

  // Evaluate
  await storage.updateSubmission(submission.id, { status: "evaluating" });
  const evaluation = await localAI.evaluateResource(scrapedContent, request);

  // Update submission
  await storage.updateSubmission(submission.id, {
    status: evaluation.approved ? "approved" : "rejected",
    qualityScore: evaluation.qualityScore,
    relevanceScore: evaluation.relevanceScore,
    depthScore: evaluation.depthScore,
    originalityScore: evaluation.originalityScore,
    credibilityScore: evaluation.credibilityScore,
    evaluationNotes: evaluation.evaluationNotes,
    rejectionReason: evaluation.rejectionReason,
    evaluatedAt: new Date(),
  });

  if (!evaluation.approved) {
    await storage.updateContributor(contributor.id, {
      rejectedSubmissions: contributor.rejectedSubmissions + 1,
    });
    return {
      message: `**Submission Rejected**\n\nQuality Score: ${evaluation.qualityScore}/100\nRelevance: ${evaluation.relevanceScore}/100\n\n${evaluation.rejectionReason || "The content didn't meet our quality standards."}\n\nTry submitting a more technical or in-depth resource!`,
      submission,
    };
  }

  // Handle payment
  if (request) {
    const baseReward = parseFloat(request.rewardAmount);
    const rewardAmount = baseReward * evaluation.suggestedRewardMultiplier;

    const paymentResult = await solanaWallet.sendReward(contributor.walletAddress, rewardAmount);

    if (paymentResult.success) {
      const transaction = await storage.createTransaction({
        submissionId: submission.id,
        contributorId: contributor.id,
        recipientWallet: contributor.walletAddress,
        amount: rewardAmount.toString(),
        transactionSignature: paymentResult.signature,
      });

      await storage.updateSubmission(submission.id, {
        rewardAmount: rewardAmount.toString(),
        transactionId: transaction.id,
      });

      const newEarnings = parseFloat(contributor.totalEarnings) + rewardAmount;
      await storage.updateContributor(contributor.id, {
        totalEarnings: newEarnings.toString(),
        acceptedSubmissions: contributor.acceptedSubmissions + 1,
      });

      await storage.updateLearningRequest(request.id, {
        currentSubmissions: request.currentSubmissions + 1,
      });

      await storage.updateTransaction(transaction.id, {
        status: "confirmed",
        confirmedAt: new Date(),
      });

      return {
        message: `**Submission Approved!** 🎉\n\n**Quality Score:** ${evaluation.qualityScore}/100\n**Relevance:** ${evaluation.relevanceScore}/100\n**Depth:** ${evaluation.depthScore}/100\n\n**Payment Sent:** ${rewardAmount.toFixed(4)} SOL\n**Transaction:** [View on Solscan](${solanaWallet.getExplorerUrl(paymentResult.signature)})\n\n${evaluation.evaluationNotes}`,
        submission,
        payment: {
          amount: rewardAmount,
          signature: paymentResult.signature,
          explorerUrl: solanaWallet.getExplorerUrl(paymentResult.signature),
        },
      };
    }
  }

  return {
    message: `**Submission Approved!**\n\nQuality Score: ${evaluation.qualityScore}/100\n\n${evaluation.evaluationNotes}\n\nNote: Payment processing encountered an issue. The team has been notified.`,
    submission,
  };
}

// Seed initial learning requests
async function seedLearningRequests() {
  const initialRequests = [
    {
      topic: "Solana MEV V3 Technical Documentation",
      description: "Looking for detailed technical documentation about Solana's MEV (Maximal Extractable Value) infrastructure, specifically V3 implementations. Interested in Jito, bundle strategies, and searcher architectures.",
      category: "mev",
      difficulty: "expert" as const,
      rewardAmount: "0.05",
      keywords: ["mev", "jito", "solana", "bundle", "searcher", "validator"],
      priority: 9,
    },
    {
      topic: "Privacy Mixer Failure Case Studies",
      description: "Research on failed privacy mixers, tornado cash vulnerabilities, regulatory compliance issues, and lessons learned from privacy protocol failures on any blockchain.",
      category: "privacy",
      difficulty: "advanced" as const,
      rewardAmount: "0.03",
      keywords: ["privacy", "mixer", "tornado", "zero-knowledge", "compliance"],
      priority: 8,
    },
    {
      topic: "Solana Program Security Best Practices",
      description: "Comprehensive guides on writing secure Solana programs, common vulnerabilities, audit checklists, and real-world exploit case studies.",
      category: "security",
      difficulty: "advanced" as const,
      rewardAmount: "0.04",
      keywords: ["security", "audit", "vulnerability", "exploit", "anchor"],
      priority: 8,
    },
    {
      topic: "DeFi Liquidity Pool Mechanics",
      description: "Deep technical explanations of AMM designs, concentrated liquidity, impermanent loss calculations, and LP optimization strategies.",
      category: "defi",
      difficulty: "intermediate" as const,
      rewardAmount: "0.02",
      keywords: ["amm", "liquidity", "defi", "uniswap", "raydium", "orca"],
      priority: 7,
    },
    {
      topic: "Solana Token Extensions (Token-2022)",
      description: "Documentation and tutorials on Solana's Token-2022 program, including transfer hooks, confidential transfers, and custom extensions.",
      category: "development",
      difficulty: "intermediate" as const,
      rewardAmount: "0.02",
      keywords: ["token-2022", "spl", "token", "extension", "hook"],
      priority: 7,
    },
  ];

  for (const req of initialRequests) {
    await storage.createLearningRequest({
      ...req,
      minQualityScore: 70,
      maxSubmissions: 10,
      expiresAt: null,
    });
  }

  console.log(`[Seed] Created ${initialRequests.length} initial learning requests`);
}

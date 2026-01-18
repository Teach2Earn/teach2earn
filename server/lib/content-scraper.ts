import * as cheerio from "cheerio";
import crypto from "crypto";

// Rate limiting for scraping
const requestCache = new Map<string, { content: string; timestamp: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// Trusted domains with high reputation scores
const TRUSTED_DOMAINS: Record<string, { score: number; category: string }> = {
  "docs.solana.com": { score: 95, category: "official" },
  "solana.com": { score: 95, category: "official" },
  "github.com": { score: 90, category: "official" },
  "arxiv.org": { score: 92, category: "academic" },
  "research.google": { score: 90, category: "academic" },
  "ethereum.org": { score: 90, category: "official" },
  "uniswap.org": { score: 85, category: "official" },
  "docs.uniswap.org": { score: 88, category: "official" },
  "medium.com": { score: 60, category: "blog" },
  "mirror.xyz": { score: 65, category: "blog" },
  "hackmd.io": { score: 70, category: "community" },
  "notion.site": { score: 65, category: "community" },
  "twitter.com": { score: 40, category: "social" },
  "x.com": { score: 40, category: "social" },
  "reddit.com": { score: 50, category: "forum" },
  "stackoverflow.com": { score: 80, category: "community" },
  "wikipedia.org": { score: 85, category: "encyclopedia" },
  "anchor-lang.com": { score: 88, category: "official" },
  "jito-labs.gitbook.io": { score: 85, category: "official" },
  "docs.phantom.app": { score: 85, category: "official" },
  "metaplex.com": { score: 88, category: "official" },
  "docs.metaplex.com": { score: 88, category: "official" },
  "pump.fun": { score: 70, category: "community" },
};

// Blacklisted domains
const BLACKLISTED_DOMAINS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "shorturl.at",
  "goo.gl",
  "rebrand.ly",
  "is.gd",
  "cutt.ly",
  "ow.ly",
]);

export interface ScrapedContent {
  url: string;
  domain: string;
  title: string;
  description: string;
  content: string;
  contentHash: string;
  wordCount: number;
  codeBlocks: string[];
  links: string[];
  images: string[];
  publishDate: string | null;
  author: string | null;
  resourceType: "website" | "github" | "whitepaper" | "blog" | "academic" | "forum";
  domainReputation: { score: number; category: string };
  isBlacklisted: boolean;
  error?: string;
}

export class ContentScraper {
  private userAgent = "Teach2Earn-AI/1.0 (Educational Content Analyzer)";

  /**
   * Extract domain from URL
   */
  extractDomain(url: string): string {
    try {
      const parsed = new URL(url);
      return parsed.hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  }

  /**
   * Check if domain is blacklisted
   */
  isBlacklisted(domain: string): boolean {
    return BLACKLISTED_DOMAINS.has(domain) || 
           domain.includes("spam") ||
           domain.includes("phishing");
  }

  /**
   * Get domain reputation
   */
  getDomainReputation(domain: string): { score: number; category: string } {
    // Check exact match
    if (TRUSTED_DOMAINS[domain]) {
      return TRUSTED_DOMAINS[domain];
    }

    // Check if subdomain of trusted domain
    for (const [trustedDomain, info] of Object.entries(TRUSTED_DOMAINS)) {
      if (domain.endsWith(`.${trustedDomain}`)) {
        return { score: info.score - 5, category: info.category };
      }
    }

    // Default reputation based on TLD
    if (domain.endsWith(".edu")) return { score: 85, category: "academic" };
    if (domain.endsWith(".gov")) return { score: 90, category: "official" };
    if (domain.endsWith(".org")) return { score: 60, category: "community" };

    return { score: 50, category: "unknown" };
  }

  /**
   * Determine resource type from URL and content
   */
  detectResourceType(url: string, domain: string): ScrapedContent["resourceType"] {
    if (domain === "github.com" || domain === "gitlab.com" || domain === "bitbucket.org") {
      return "github";
    }
    if (domain === "arxiv.org" || url.includes(".pdf") || domain.includes("research")) {
      return "academic";
    }
    if (domain === "medium.com" || domain === "mirror.xyz" || domain.includes("blog")) {
      return "blog";
    }
    if (domain === "reddit.com" || domain === "stackoverflow.com" || domain.includes("forum")) {
      return "forum";
    }
    if (url.includes("whitepaper") || url.includes("paper")) {
      return "whitepaper";
    }
    return "website";
  }

  /**
   * Scrape and analyze content from URL
   */
  async scrapeUrl(url: string): Promise<ScrapedContent> {
    const domain = this.extractDomain(url);
    const resourceType = this.detectResourceType(url, domain);
    const domainReputation = this.getDomainReputation(domain);
    const isBlacklisted = this.isBlacklisted(domain);

    if (isBlacklisted) {
      return {
        url,
        domain,
        title: "",
        description: "",
        content: "",
        contentHash: "",
        wordCount: 0,
        codeBlocks: [],
        links: [],
        images: [],
        publishDate: null,
        author: null,
        resourceType,
        domainReputation: { score: 0, category: "blacklisted" },
        isBlacklisted: true,
        error: "Domain is blacklisted",
      };
    }

    // Check cache
    const cached = requestCache.get(url);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      const $ = cheerio.load(cached.content);
      return this.parseContent($, url, domain, resourceType, domainReputation);
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);

      const response = await fetch(url, {
        headers: {
          "User-Agent": this.userAgent,
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.5",
        },
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
        // Handle non-HTML content (like GitHub raw files)
        if (resourceType === "github" || contentType.includes("text/plain")) {
          const text = await response.text();
          return {
            url,
            domain,
            title: url.split("/").pop() || "Untitled",
            description: "",
            content: text.slice(0, 50000), // Limit content size
            contentHash: crypto.createHash("sha256").update(text).digest("hex"),
            wordCount: text.split(/\s+/).length,
            codeBlocks: [text],
            links: [],
            images: [],
            publishDate: null,
            author: null,
            resourceType,
            domainReputation,
            isBlacklisted: false,
          };
        }
      }

      const html = await response.text();
      requestCache.set(url, { content: html, timestamp: Date.now() });

      const $ = cheerio.load(html);
      return this.parseContent($, url, domain, resourceType, domainReputation);

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      console.error(`[ContentScraper] Failed to scrape ${url}: ${errorMessage}`);
      
      return {
        url,
        domain,
        title: "",
        description: "",
        content: "",
        contentHash: "",
        wordCount: 0,
        codeBlocks: [],
        links: [],
        images: [],
        publishDate: null,
        author: null,
        resourceType,
        domainReputation,
        isBlacklisted: false,
        error: errorMessage,
      };
    }
  }

  /**
   * Parse HTML content using cheerio
   */
  private parseContent(
    $: cheerio.CheerioAPI,
    url: string,
    domain: string,
    resourceType: ScrapedContent["resourceType"],
    domainReputation: { score: number; category: string }
  ): ScrapedContent {
    // Remove unwanted elements
    $("script, style, nav, footer, header, aside, iframe, noscript, .sidebar, .navigation, .advertisement, .ads, .cookie-banner").remove();

    // Extract metadata
    const title = $("title").text().trim() ||
                  $('meta[property="og:title"]').attr("content") ||
                  $("h1").first().text().trim() ||
                  "Untitled";

    const description = $('meta[name="description"]').attr("content") ||
                        $('meta[property="og:description"]').attr("content") ||
                        $("p").first().text().trim().slice(0, 300) ||
                        "";

    const author = $('meta[name="author"]').attr("content") ||
                   $('[rel="author"]').text().trim() ||
                   $(".author").text().trim() ||
                   null;

    const publishDate = $('meta[property="article:published_time"]').attr("content") ||
                        $('time[datetime]').attr("datetime") ||
                        $('[class*="date"]').first().text().trim() ||
                        null;

    // Extract main content
    const mainSelectors = [
      "article", "main", ".content", ".post-content", ".article-content",
      ".markdown-body", ".readme", "#readme", ".entry-content"
    ];

    let mainContent = "";
    for (const selector of mainSelectors) {
      const element = $(selector);
      if (element.length > 0) {
        mainContent = element.text();
        break;
      }
    }

    if (!mainContent) {
      mainContent = $("body").text();
    }

    // Clean up content
    const content = mainContent
      .replace(/\s+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, 100000); // Limit content size

    const wordCount = content.split(/\s+/).filter(w => w.length > 0).length;

    // Extract code blocks
    const codeBlocks: string[] = [];
    $("pre, code, .highlight").each((_, el) => {
      const code = $(el).text().trim();
      if (code.length > 20 && code.length < 10000) {
        codeBlocks.push(code);
      }
    });

    // Extract links
    const links: string[] = [];
    $("a[href]").each((_, el) => {
      const href = $(el).attr("href");
      if (href && href.startsWith("http")) {
        links.push(href);
      }
    });

    // Extract images
    const images: string[] = [];
    $("img[src]").each((_, el) => {
      const src = $(el).attr("src");
      if (src) {
        images.push(src);
      }
    });

    // Generate content hash
    const contentHash = crypto.createHash("sha256").update(content).digest("hex");

    return {
      url,
      domain,
      title: title.slice(0, 500),
      description: description.slice(0, 1000),
      content,
      contentHash,
      wordCount,
      codeBlocks: codeBlocks.slice(0, 20),
      links: links.slice(0, 100),
      images: images.slice(0, 50),
      publishDate,
      author,
      resourceType,
      domainReputation,
      isBlacklisted: false,
    };
  }

  /**
   * Clear request cache
   */
  clearCache(): void {
    requestCache.clear();
  }
}

export const contentScraper = new ContentScraper();

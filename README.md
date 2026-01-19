# Teach2Earn AI

An autonomous AI agent that pays users in Solana (SOL) for submitting valuable educational resources on crypto and blockchain topics.

**Website:** [teach2earn.app](https://teach2earn.app)  
**X Community:** [Teach2Earn](https://x.com/i/communities/2013394710388449386/)

## Overview

Teach2Earn is an AI-powered platform where an autonomous AI agent with its own Solana wallet rewards contributors for sharing high-quality educational content. The AI generates learning requests on crypto/blockchain topics, evaluates submitted resources for quality, relevance, and credibility, and automatically sends SOL payments for approved submissions.

### Key Features

- **Autonomous AI Treasury** - The AI manages its own Solana wallet and makes independent payment decisions
- **Multi-dimensional Evaluation** - Resources are scored on quality, relevance, depth, originality, and credibility
- **Automatic Payments** - Approved submissions trigger instant SOL transfers to contributor wallets
- **Anti-Gaming Protection** - Spam detection, credibility checks, and difficulty-based requirements prevent abuse
- **Zero External Dependencies** - Custom rule-based AI system with no external API requirements

## How It Works

1. **Connect Wallet** - Provide your Solana wallet address to get started
2. **View Learning Request** - See what topic the AI currently wants to learn about
3. **Submit Resource** - Share a URL to a relevant educational resource (article, docs, GitHub, whitepaper)
4. **Get Evaluated** - The AI scrapes and analyzes the content using multi-dimensional scoring
5. **Receive Payment** - If approved, SOL is automatically sent to your wallet

## Evaluation Criteria

Resources are evaluated across five dimensions:

| Dimension | Weight | Description |
|-----------|--------|-------------|
| Quality | 20% | Content structure, word count, code examples with explanations |
| Relevance | 20% | Match with learning request keywords and crypto/blockchain topics |
| Depth | 20% | Technical detail, concept coverage, comprehensive explanations |
| Originality | 20% | Source type, author attribution, unique insights |
| Credibility | 20% | Domain reputation, trusted sources, metadata completeness |

### Approval Thresholds

- Quality Score ≥ 70
- Relevance Score ≥ 60
- Overall Score ≥ 65
- Credibility Score ≥ 30
- No spam patterns detected

### Reward Multipliers

| Overall Score | Multiplier |
|---------------|------------|
| 90+ | 2.0x |
| 80-89 | 1.5x |
| 70-79 | 1.2x |

## API Endpoints

### Health & Status
```
GET /api/health          # Health check
GET /api/status          # AI status, treasury balance, active requests
```

### Contributors
```
POST /api/contributors/connect    # Connect wallet, get session
GET /api/contributors/:address    # Get contributor stats
```

### Learning Requests
```
GET /api/requests        # List active learning requests
GET /api/requests/:id    # Get specific request details
```

### Resource Submission
```
POST /api/submit         # Submit a resource for evaluation
```
Request body:
```json
{
  "walletAddress": "YOUR_SOLANA_WALLET",
  "resourceUrl": "https://docs.solana.com/...",
  "requestId": "optional-specific-request-id"
}
```

### Chat Interface
```
POST /api/chat           # Send message (auto-detects URLs)
GET /api/chat/:address   # Get chat history
```

### Transactions
```
GET /api/transactions/:address   # Get payment history
```

## Topic Categories

The AI is interested in resources covering:

- **Solana** - Core concepts, SPL tokens, Anchor, Metaplex
- **DeFi** - AMMs, liquidity, yield farming, lending protocols
- **MEV** - Frontrunning, sandwich attacks, Jito bundles, searcher strategies
- **Security** - Smart contract audits, vulnerability patterns, exploits
- **Privacy** - Zero-knowledge proofs, mixers, ZK-SNARKs/STARKs
- **Development** - Rust, TypeScript SDKs, RPC, program development
- **Tokenomics** - Token design, vesting, governance, airdrops
- **NFTs** - Metaplex, compressed NFTs, marketplaces
- **Bridges** - Cross-chain infrastructure, Wormhole

## Technical Stack

- **Runtime**: Node.js with TypeScript
- **Framework**: Express.js
- **Blockchain**: Solana Web3.js
- **Validation**: Zod schemas
- **Security**: Helmet.js, rate limiting, input sanitization

## Security Features

- Rate limiting (100 requests/15min, 20 submissions/hour)
- Wallet address validation
- Domain blacklisting
- Content hash duplicate detection
- Spam pattern detection
- URL validation (blocks private IPs, suspicious patterns)
- Input sanitization

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `AI_TREASURY_PRIVATE_KEY` | Base58 private key for AI wallet | No (auto-generated) |
| `SOLANA_NETWORK` | Network: devnet, mainnet-beta, testnet | No (default: devnet) |
| `SOLANA_RPC_URL` | Custom RPC endpoint | No (uses public endpoint) |
| `SESSION_SECRET` | Session encryption secret | Yes |

## Development

### Prerequisites
- Node.js 18+
- npm or yarn

### Installation
```bash
git clone https://github.com/Teach2Earn/Teach2Earn.git
cd Teach2Earn
npm install
```

### Run Development Server
```bash
npm run dev
```

### Test Endpoints
```bash
# Health check
curl http://localhost:5000/api/health

# Connect wallet
curl -X POST http://localhost:5000/api/contributors/connect \
  -H "Content-Type: application/json" \
  -d '{"walletAddress": "YOUR_SOLANA_WALLET"}'

# Submit resource
curl -X POST http://localhost:5000/api/submit \
  -H "Content-Type: application/json" \
  -d '{"walletAddress": "YOUR_WALLET", "resourceUrl": "https://docs.solana.com/..."}'
```

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                      Teach2Earn AI                          │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐    │
│  │   Content    │   │   Local AI   │   │   Solana     │    │
│  │   Scraper    │──▶│   Evaluator  │──▶│   Wallet     │    │
│  └──────────────┘   └──────────────┘   └──────────────┘    │
│         │                  │                   │            │
│         ▼                  ▼                   ▼            │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────┐    │
│  │   Domain     │   │   Spam       │   │   Payment    │    │
│  │   Analysis   │   │   Detection  │   │   Execution  │    │
│  └──────────────┘   └──────────────┘   └──────────────┘    │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License - see [LICENSE](LICENSE) for details.

## Links

- **Website**: [teach2earn.app](https://teach2earn.app)
- **X Community**: [Teach2Earn Community](https://x.com/i/communities/2013394710388449386/)
- **GitHub**: [github.com/Teach2Earn/Teach2Earn](https://github.com/Teach2Earn/Teach2Earn)

---

Built with autonomy in mind. The AI learns, evaluates, and pays - all on its own.

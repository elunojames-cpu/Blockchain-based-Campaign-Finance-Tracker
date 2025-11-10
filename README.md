# 📊 Blockchain-based Campaign Finance Tracker

Welcome to a transparent and compliant way to manage political campaign donations on the blockchain! This project uses the Stacks blockchain and Clarity smart contracts to automate campaign finance tracking, enforce donation limits, and ensure full transparency. It solves real-world problems like opaque funding sources, violation of legal donation caps, and lack of accountability in political financing by making all transactions immutable, verifiable, and automatically compliant.

## ✨ Features
🔒 Automated enforcement of per-donor and per-campaign donation limits  
📈 Real-time tracking of total donations and expenditures  
🕵️‍♂️ Anonymous but verifiable donor identities (using zero-knowledge proofs if integrated)  
📝 Immutable audit trails for all transactions  
✅ Compliance verification tools for regulators and the public  
🚫 Automatic refunds for over-limit donations  
📊 Reporting dashboards for campaign insights  
🔄 Integration with fiat gateways for real-world usability  

## 🛠 How It Works
**For Campaign Organizers**  
- Register a new campaign with details like name, duration, and legal limits.  
- Set up donation rules (e.g., max per donor: $2,900 USD equivalent).  
- Receive donations that are automatically checked against limits and logged.  
- Track expenditures transparently to ensure funds are used appropriately.  

**For Donors**  
- Register as a donor with optional KYC for verified contributions.  
- Make a donation to a specific campaign.  
- The system checks your total contributions against limits—if exceeded, it's refunded instantly.  
- View your donation history and compliance status.  

**For Regulators and the Public**  
- Query any campaign's donation logs and totals.  
- Verify compliance with built-in tools that flag violations.  
- Access immutable reports for audits or investigations.  

That's it! All interactions are handled via smart contracts, ensuring no manual intervention and reducing fraud risks.

## 🔗 Smart Contracts Overview
This project is built with 8 interconnected Clarity smart contracts for modularity, security, and scalability. Each contract handles a specific aspect of the system:

1. **UserRegistry.clar**: Manages donor and organizer registrations, storing hashed identities and verification status to ensure only eligible participants interact with the system.  

2. **CampaignFactory.clar**: Allows creation of new campaigns, defining parameters like start/end dates, donation limits, and total fundraising caps. It deploys child contracts for each campaign.  

3. **DonationHandler.clar**: Processes incoming donations, converting STX or tokens to fiat equivalents (via oracles) and routing them to the campaign vault.  

4. **LimitsEnforcer.clar**: Enforces rules like per-donor limits (e.g., no more than X per election cycle) and aggregate caps, rejecting or refunding invalid transactions.  

5. **TransparencyLogger.clar**: Logs all donations, expenditures, and events in an immutable ledger, emitting events for off-chain indexing.  

6. **ComplianceVerifier.clar**: Provides read-only functions to check if a campaign or donor is compliant, querying logs for violations like exceeded limits.  

7. **RefundManager.clar**: Handles automatic refunds for rejected donations, ensuring funds are returned promptly without organizer intervention.  

8. **ReportingOracle.clar**: Integrates with external oracles for fiat conversion rates and generates on-chain reports, such as total raised vs. spent.  

These contracts interact securely (e.g., via traits and cross-contract calls in Clarity) to create a robust, decentralized system. Deploy them on the Stacks testnet for prototyping!
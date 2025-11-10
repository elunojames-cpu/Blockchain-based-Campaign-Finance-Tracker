import { describe, it, expect, beforeEach } from "vitest";

const ERR_UNAUTHORIZED = 100;
const ERR_CAMPAIGN_NOT_FOUND = 101;
const ERR_DONOR_NOT_REGISTERED = 102;
const ERR_DONATION_ZERO = 103;
const ERR_PER_DONOR_limit_EXCEEDED = 104;
const ERR_CYCLE_limit_EXCEEDED = 105;
const ERR_CAMPAIGN_CAP_EXCEEDED = 106;
const ERR_CAMPAIGN_EXPIRED = 107;
const ERR_CAMPAIGN_NOT_ACTIVE = 108;
const ERR_INVALID_AMOUNT = 109;
const ERR_REFUND_FAILED = 110;
const ERR_INVALID_CYCLE = 111;
const ERR_ALREADY_INITIALIZED = 112;
const ERR_NOT_INITIALIZED = 113;
const ERR_INVALID_LIMIT = 114;
const ERR_ORACLE_NOT_SET = 115;

interface Campaign {
  active: boolean;
  startHeight: number;
  endHeight: number;
  perDonorLimit: number;
  totalCap: number;
  totalRaised: number;
  creator: string;
}

interface Result<T> {
  ok: boolean;
  value: T | number;
}

class LimitsEnforcerMock {
  state: {
    contractOwner: string;
    initialized: boolean;
    oraclePrincipal: string | null;
    cycleDuration: number;
    currentCycleId: number;
    campaigns: Map<number, Campaign>;
    donorCycleTotals: Map<string, number>;
    campaignDonorTotals: Map<string, number>;
    cycleStartHeights: Map<number, number>;
    stxTransfers: Array<{ amount: number; from: string; to: string }>;
  } = {
    contractOwner: "ST1OWNER",
    initialized: false,
    oraclePrincipal: null,
    cycleDuration: 525600,
    currentCycleId: 0,
    campaigns: new Map(),
    donorCycleTotals: new Map(),
    campaignDonorTotals: new Map(),
    cycleStartHeights: new Map(),
    stxTransfers: [],
  };

  blockHeight: number = 100;
  caller: string = "ST1DONOR";

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      contractOwner: "ST1OWNER",
      initialized: false,
      oraclePrincipal: null,
      cycleDuration: 525600,
      currentCycleId: 0,
      campaigns: new Map(),
      donorCycleTotals: new Map(),
      campaignDonorTotals: new Map(),
      cycleStartHeights: new Map(),
      stxTransfers: [],
    };
    this.blockHeight = 100;
    this.caller = "ST1DONOR";
  }

  setCaller(principal: string) {
    this.caller = principal;
  }

  advanceBlocks(blocks: number) {
    this.blockHeight += blocks;
  }

  initializeContract(oracle: string, cycleDuration: number): Result<boolean> {
    if (this.caller !== this.state.contractOwner)
      return { ok: false, value: ERR_UNAUTHORIZED };
    if (this.state.initialized)
      return { ok: false, value: ERR_ALREADY_INITIALIZED };
    if (cycleDuration <= 100) return { ok: false, value: ERR_INVALID_CYCLE };
    this.state.oraclePrincipal = oracle;
    this.state.cycleDuration = cycleDuration;
    this.state.initialized = true;
    this.state.cycleStartHeights.set(0, 1);
    this.state.currentCycleId = 0;
    return { ok: true, value: true };
  }

  createCampaign(
    perDonorLimit: number,
    totalCap: number,
    duration: number
  ): Result<number> {
    if (!this.state.initialized)
      return { ok: false, value: ERR_NOT_INITIALIZED };
    if (perDonorLimit <= 0) return { ok: false, value: ERR_INVALID_LIMIT };
    if (totalCap < perDonorLimit)
      return { ok: false, value: ERR_INVALID_LIMIT };
    if (duration <= 100) return { ok: false, value: ERR_INVALID_CYCLE };
    const id = this.state.campaigns.size;
    const start = this.blockHeight;
    this.state.campaigns.set(id, {
      active: true,
      startHeight: start,
      endHeight: start + duration,
      perDonorLimit,
      totalCap,
      totalRaised: 0,
      creator: this.caller,
    });
    return { ok: true, value: id };
  }

  donate(campaignId: number, amount: number): Result<boolean> {
    const campaign = this.state.campaigns.get(campaignId);
    if (!campaign) return { ok: false, value: ERR_CAMPAIGN_NOT_FOUND };
    if (!this.state.initialized)
      return { ok: false, value: ERR_NOT_INITIALIZED };
    if (!campaign.active) return { ok: false, value: ERR_CAMPAIGN_NOT_ACTIVE };
    if (
      this.blockHeight < campaign.startHeight ||
      this.blockHeight > campaign.endHeight
    )
      return { ok: false, value: ERR_CAMPAIGN_EXPIRED };
    if (amount <= 0) return { ok: false, value: ERR_DONATION_ZERO };

    const donorKey = `${campaignId}-${this.caller}`;
    const currentDonorTotal = this.state.campaignDonorTotals.get(donorKey) || 0;
    if (currentDonorTotal + amount > campaign.perDonorLimit)
      return { ok: false, value: ERR_PER_DONOR_limit_EXCEEDED };

    const cycleId = this.getCurrentCycleId();
    const cycleKey = `${this.caller}-${cycleId}`;
    const currentCycleTotal = this.state.donorCycleTotals.get(cycleKey) || 0;
    if (currentCycleTotal + amount > 2900000000)
      return { ok: false, value: ERR_CYCLE_limit_EXCEEDED };

    if (campaign.totalRaised + amount > campaign.totalCap)
      return { ok: false, value: ERR_CAMPAIGN_CAP_EXCEEDED };

    this.state.stxTransfers.push({ amount, from: this.caller, to: "contract" });
    this.state.campaignDonorTotals.set(donorKey, currentDonorTotal + amount);
    this.state.donorCycleTotals.set(cycleKey, currentCycleTotal + amount);
    campaign.totalRaised += amount;
    this.updateCurrentCycle();
    return { ok: true, value: true };
  }

  private getCurrentCycleId(): number {
    const cycleStart =
      this.state.cycleStartHeights.get(this.state.currentCycleId) || 0;
    if (
      cycleStart > 0 &&
      this.blockHeight <= cycleStart + this.state.cycleDuration
    )
      return this.state.currentCycleId;
    const newCycle = this.state.currentCycleId + 1;
    this.state.cycleStartHeights.set(newCycle, this.blockHeight);
    this.state.currentCycleId = newCycle;
    return newCycle;
  }

  private updateCurrentCycle() {
    this.getCurrentCycleId();
  }

  getCampaign(id: number): Campaign | null {
    return this.state.campaigns.get(id) || null;
  }

  deactivateCampaign(id: number): Result<boolean> {
    const campaign = this.state.campaigns.get(id);
    if (!campaign) return { ok: false, value: ERR_CAMPAIGN_NOT_FOUND };
    if (campaign.creator !== this.caller)
      return { ok: false, value: ERR_UNAUTHORIZED };
    campaign.active = false;
    return { ok: true, value: true };
  }
}

describe("LimitsEnforcer", () => {
  let contract: LimitsEnforcerMock;

  beforeEach(() => {
    contract = new LimitsEnforcerMock();
    contract.reset();
    contract.setCaller("ST1OWNER");
    contract.initializeContract("ST1ORACLE", 1000);
    contract.setCaller("ST1DONOR");
  });

  it("initializes contract successfully", () => {
    contract.reset();
    contract.setCaller("ST1OWNER");
    const result = contract.initializeContract("ST1ORACLE", 2000);
    expect(result.ok).toBe(true);
    expect(contract.state.initialized).toBe(true);
    expect(contract.state.cycleDuration).toBe(2000);
  });

  it("rejects initialization by non-owner", () => {
    contract.setCaller("ST1HACKER");
    const result = contract.initializeContract("ST1ORACLE", 1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("rejects double initialization", () => {
    contract.setCaller("ST1OWNER");
    contract.initializeContract("ST1ORACLE", 1000);
    const result = contract.initializeContract("ST1ORACLE2", 1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_INITIALIZED);
  });

  it("creates campaign successfully", () => {
    const result = contract.createCampaign(1000, 5000, 500);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const campaign = contract.getCampaign(0);
    expect(campaign?.perDonorLimit).toBe(1000);
    expect(campaign?.totalCap).toBe(5000);
  });

  it("rejects campaign with invalid per-donor limit", () => {
    const result = contract.createCampaign(0, 5000, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LIMIT);
  });

  it("rejects campaign with total cap below per-donor limit", () => {
    const result = contract.createCampaign(1000, 500, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LIMIT);
  });

  it("donates successfully within limits", () => {
    contract.createCampaign(1000, 5000, 500);
    const result = contract.donate(0, 800);
    expect(result.ok).toBe(true);
    const campaign = contract.getCampaign(0);
    expect(campaign?.totalRaised).toBe(800);
    expect(contract.state.stxTransfers.length).toBe(1);
  });

  it("enforces per-donor limit per campaign", () => {
    contract.createCampaign(1000, 5000, 500);
    contract.donate(0, 600);
    const result = contract.donate(0, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PER_DONOR_limit_EXCEEDED);
  });

  it("enforces global cycle limit per donor", () => {
    contract.createCampaign(2000000000, 10000000000, 500);
    contract.createCampaign(2000000000, 10000000000, 500);
    contract.donate(0, 2000000000);
    const result = contract.donate(1, 1000000000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_CYCLE_limit_EXCEEDED);
  });

  it("rejects donation to inactive campaign", () => {
    contract.createCampaign(1000, 5000, 500);
    contract.setCaller("ST1DONOR");
    contract.deactivateCampaign(0);
    const result = contract.donate(0, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_CAMPAIGN_NOT_ACTIVE);
  });

  it("rejects donation after campaign end", () => {
    contract.createCampaign(1000, 5000, 200);
    contract.advanceBlocks(250);
    const result = contract.donate(0, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_CAMPAIGN_EXPIRED);
  });

  it("allows multiple donors under limits", () => {
    contract.createCampaign(1000, 5000, 500);
    contract.donate(0, 900);
    contract.setCaller("ST2DONOR");
    const result = contract.donate(0, 900);
    expect(result.ok).toBe(true);
    const campaign = contract.getCampaign(0);
    expect(campaign?.totalRaised).toBe(1800);
  });

  it("tracks multiple campaigns per donor correctly", () => {
    contract.createCampaign(1000, 5000, 500);
    contract.createCampaign(1500, 6000, 500);
    contract.donate(0, 800);
    const result = contract.donate(1, 1200);
    expect(result.ok).toBe(true);
    expect(contract.state.campaignDonorTotals.get("0-ST1DONOR")).toBe(800);
    expect(contract.state.campaignDonorTotals.get("1-ST1DONOR")).toBe(1200);
  });

  it("deactivates campaign by creator only", () => {
    contract.createCampaign(1000, 5000, 500);
    contract.setCaller("ST1HACKER");
    const result = contract.deactivateCampaign(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("rejects zero donation", () => {
    contract.createCampaign(1000, 5000, 500);
    const result = contract.donate(0, 0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_DONATION_ZERO);
  });

  it("handles maximum campaign count safely", () => {
    for (let i = 0; i < 100; i++) {
      contract.createCampaign(1000, 5000, 500);
    }
    const result = contract.createCampaign(1000, 5000, 500);
    expect(result.ok).toBe(true);
  });
});

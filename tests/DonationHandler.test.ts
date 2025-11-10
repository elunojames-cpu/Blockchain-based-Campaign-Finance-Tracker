// DonationHandler.test.ts
import { describe, it, expect, beforeEach, vi } from "vitest";

const ERR_UNAUTHORIZED = 100;
const ERR_CAMPAIGN_NOT_FOUND = 101;
const ERR_INVALID_AMOUNT = 102;
const ERR_TRANSFER_FAILED = 103;
const ERR_NOT_INITIALIZED = 104;
const ERR_ORACLE_PRICE_ERROR = 105;
const ERR_CURRENCY_NOT_SUPPORTED = 106;
const ERR_INVALID_CAMPAIGN_STATE = 107;
const ERR_INSUFFICIENT_BALANCE = 108;

interface DonationLog {
  campaignId: number;
  donor: string;
  amountStx: number;
  amountFiat: number;
  currency: string;
  timestamp: number;
  txId: string;
}

interface Result<T> {
  ok: boolean;
  value: T | number;
}

class LimitsEnforcerMock {
  donate(campaignId: number, amount: number): Result<boolean> {
    return { ok: true, value: true };
  }
}

class OracleMock {
  getPrice(currency: string): Result<number> {
    if (currency === "USD") return { ok: true, value: 25000000 }; // 1 USD = 0.00004 STX → 25M microSTX
    return { ok: false, value: ERR_ORACLE_PRICE_ERROR };
  }
}

class DonationHandlerMock {
  state: {
    contractOwner: string;
    initialized: boolean;
    limitsEnforcer: string;
    oraclePrincipal: string | null;
    supportedCurrencies: Map<string, boolean>;
    donationLogs: Map<number, DonationLog>;
    nextDonationId: number;
    stxBalance: Map<string, number>;
  } = {
    contractOwner: "ST1OWNER",
    initialized: false,
    limitsEnforcer: "",
    oraclePrincipal: null,
    supportedCurrencies: new Map(),
    donationLogs: new Map(),
    nextDonationId: 0,
    stxBalance: new Map(),
  };

  blockHeight: number = 100;
  caller: string = "ST1DONOR";
  limitsEnforcer = new LimitsEnforcerMock();
  oracle = new OracleMock();

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      contractOwner: "ST1OWNER",
      initialized: false,
      limitsEnforcer: "",
      oraclePrincipal: null,
      supportedCurrencies: new Map(),
      donationLogs: new Map(),
      nextDonationId: 0,
      stxBalance: new Map(),
    };
    this.blockHeight = 100;
    this.caller = "ST1DONOR";
    this.state.stxBalance.set(this.caller, 1000000000); // 1000 STX
  }

  setCaller(principal: string) {
    this.caller = principal;
  }

  initialize(limitsContract: string, oracle: string): Result<boolean> {
    if (this.caller !== this.state.contractOwner)
      return { ok: false, value: ERR_UNAUTHORIZED };
    if (this.state.initialized) return { ok: false, value: ERR_UNAUTHORIZED };
    this.state.limitsEnforcer = limitsContract;
    this.state.oraclePrincipal = oracle;
    this.state.initialized = true;
    this.state.supportedCurrencies.set("STX", true);
    this.state.supportedCurrencies.set("USD", true);
    return { ok: true, value: true };
  }

  donateStx(campaignId: number, txId: string): Result<number> {
    if (!this.state.initialized)
      return { ok: false, value: ERR_NOT_INITIALIZED };
    const balance = this.state.stxBalance.get(this.caller) || 0;
    if (balance <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };

    const donateResult = this.limitsEnforcer.donate(campaignId, balance);
    if (!donateResult.ok) return donateResult;

    const id = this.state.nextDonationId;
    this.state.donationLogs.set(id, {
      campaignId,
      donor: this.caller,
      amountStx: balance,
      amountFiat: 0,
      currency: "STX",
      timestamp: this.blockHeight,
      txId,
    });
    this.state.stxBalance.set(this.caller, 0);
    this.state.nextDonationId += 1;
    return { ok: true, value: id };
  }

  donateFiat(
    campaignId: number,
    amountFiat: number,
    currency: string,
    txProof: string
  ): Result<number> {
    if (!this.state.initialized)
      return { ok: false, value: ERR_NOT_INITIALIZED };
    if (!this.state.supportedCurrencies.get(currency))
      return { ok: false, value: ERR_CURRENCY_NOT_SUPPORTED };
    if (amountFiat <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (!this.state.oraclePrincipal)
      return { ok: false, value: ERR_ORACLE_PRICE_ERROR };

    const priceResult = this.oracle.getPrice(currency);
    if (!priceResult.ok) return { ok: false, value: priceResult.value };
    const amountStx = Math.floor(amountFiat / priceResult.value);

    const donateResult = this.limitsEnforcer.donate(campaignId, amountStx);
    if (!donateResult.ok) return donateResult;

    const id = this.state.nextDonationId;
    this.state.donationLogs.set(id, {
      campaignId,
      donor: this.caller,
      amountStx,
      amountFiat,
      currency,
      timestamp: this.blockHeight,
      txId: txProof,
    });
    this.state.nextDonationId += 1;
    return { ok: true, value: id };
  }

  addCurrency(currency: string): Result<boolean> {
    if (this.caller !== this.state.contractOwner)
      return { ok: false, value: ERR_UNAUTHORIZED };
    this.state.supportedCurrencies.set(currency, true);
    return { ok: true, value: true };
  }

  getDonation(id: number): DonationLog | null {
    return this.state.donationLogs.get(id) || null;
  }

  getTotalDonations(): Result<number> {
    return { ok: true, value: this.state.nextDonationId };
  }
}

describe("DonationHandler", () => {
  let contract: DonationHandlerMock;

  beforeEach(() => {
    contract = new DonationHandlerMock();
    contract.reset();
    contract.setCaller("ST1OWNER");
    contract.initialize("ST1LIMITS", "ST1ORACLE");
    contract.setCaller("ST1DONOR");
  });

  it("initializes successfully", () => {
    contract.reset();
    contract.setCaller("ST1OWNER");
    const result = contract.initialize("ST1LIMITS", "ST1ORACLE");
    expect(result.ok).toBe(true);
    expect(contract.state.initialized).toBe(true);
    expect(contract.state.supportedCurrencies.get("STX")).toBe(true);
  });

  it("rejects initialization by non-owner", () => {
    contract.setCaller("ST1HACKER");
    const result = contract.initialize("ST1LIMITS", "ST1ORACLE");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("donates STX successfully", () => {
    const result = contract.donateStx(0, "txid123");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const log = contract.getDonation(0);
    expect(log?.amountStx).toBe(1000000000);
    expect(log?.currency).toBe("STX");
  });

  it("rejects STX donation when uninitialized", () => {
    contract.reset();
    const result = contract.donateStx(0, "txid");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_INITIALIZED);
  });

  it("rejects STX donation with zero balance", () => {
    contract.state.stxBalance.set("ST1DONOR", 0);
    const result = contract.donateStx(0, "txid");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_AMOUNT);
  });

  it("rejects unsupported currency", () => {
    const result = contract.donateFiat(0, 100, "BTC", "proof");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_CURRENCY_NOT_SUPPORTED);
  });

  it("rejects zero fiat amount", () => {
    const result = contract.donateFiat(0, 0, "USD", "proof");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_AMOUNT);
  });

  it("adds new currency as owner", () => {
    contract.setCaller("ST1OWNER");
    const result = contract.addCurrency("EUR");
    expect(result.ok).toBe(true);
    expect(contract.state.supportedCurrencies.get("EUR")).toBe(true);
  });

  it("rejects currency add by non-owner", () => {
    const result = contract.addCurrency("EUR");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("tracks multiple donations correctly", () => {
    contract.donateStx(0, "tx1");
    contract.donateFiat(1, 50000, "USD", "proof2");
    const total = contract.getTotalDonations();
    expect(total.ok).toBe(true);
    expect(total.value).toBe(2);
  });

  it("preserves donation metadata", () => {
    contract.donateStx(5, "abc123");
    const log = contract.getDonation(0);
    expect(log?.campaignId).toBe(5);
    expect(log?.donor).toBe("ST1DONOR");
    expect(log?.timestamp).toBe(100);
    expect(log?.txId).toBe("abc123");
  });

  it("handles concurrent donors", () => {
    contract.donateStx(0, "tx1");
    contract.setCaller("ST2DONOR");
    contract.state.stxBalance.set("ST2DONOR", 500000000);
    contract.donateStx(0, "tx2");
    expect(contract.state.donationLogs.size).toBe(2);
  });

  it("enforces oracle dependency", () => {
    contract.state.oraclePrincipal = null;
    const result = contract.donateFiat(0, 100, "USD", "proof");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ORACLE_PRICE_ERROR);
  });
});

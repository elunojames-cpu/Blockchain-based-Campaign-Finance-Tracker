// RefundManager.test.ts
import { describe, it, expect, beforeEach } from "vitest";

const ERR_UNAUTHORIZED = 100;
const ERR_DONATION_NOT_FOUND = 101;
const ERR_REFUND_ALREADY_PROCESSED = 102;
const ERR_TRANSFER_FAILED = 103;
const ERR_NOT_INITIALIZED = 104;
const ERR_INVALID_AMOUNT = 105;
const ERR_CAMPAIGN_NOT_ACTIVE = 106;
const ERR_INVALID_STATE = 107;

interface RefundRequest {
  donationId: number;
  donor: string;
  amountStx: number;
  reason: string;
  status: string;
  requestedAt: number;
  processedAt: number | null;
}

interface Donation {
  donor: string;
  amountStx: number;
}

interface Result<T> {
  ok: boolean;
  value: T | number;
}

class DonationHandlerMock {
  getDonation(id: number): Donation | null {
    if (id === 0) return { donor: "ST1DONOR", amountStx: 1000000 };
    if (id === 1) return { donor: "ST2DONOR", amountStx: 500000 };
    return null;
  }
}

class RefundManagerMock {
  state: {
    contractOwner: string;
    initialized: boolean;
    donationHandler: string;
    limitsEnforcer: string;
    refundRequests: Map<number, RefundRequest>;
    processedRefunds: Map<number, boolean>;
    nextRequestId: number;
    stxTransfers: Array<{ amount: number; from: string; to: string }>;
  } = {
    contractOwner: "ST1OWNER",
    initialized: false,
    donationHandler: "",
    limitsEnforcer: "",
    refundRequests: new Map(),
    processedRefunds: new Map(),
    nextRequestId: 0,
    stxTransfers: [],
  };

  blockHeight: number = 200;
  caller: string = "ST1DONOR";
  donationHandler = new DonationHandlerMock();

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      contractOwner: "ST1OWNER",
      initialized: false,
      donationHandler: "",
      limitsEnforcer: "",
      refundRequests: new Map(),
      processedRefunds: new Map(),
      nextRequestId: 0,
      stxTransfers: [],
    };
    this.blockHeight = 200;
    this.caller = "ST1DONOR";
  }

  setCaller(principal: string) {
    this.caller = principal;
  }

  initialize(donationContract: string, limitsContract: string): Result<boolean> {
    if (this.caller !== this.state.contractOwner) return { ok: false, value: ERR_UNAUTHORIZED };
    if (this.state.initialized) return { ok: false, value: ERR_UNAUTHORIZED };
    this.state.donationHandler = donationContract;
    this.state.limitsEnforcer = limitsContract;
    this.state.initialized = true;
    return { ok: true, value: true };
  }

  requestRefund(donationId: number, reason: string): Result<number> {
    if (!this.state.initialized) return { ok: false, value: ERR_NOT_INITIALIZED };
    const donation = this.donationHandler.getDonation(donationId);
    if (!donation) return { ok: false, value: ERR_DONATION_NOT_FOUND };
    if (donation.donor !== this.caller) return { ok: false, value: ERR_UNAUTHORIZED };
    if (this.state.processedRefunds.get(donationId)) return { ok: false, value: ERR_REFUND_ALREADY_PROCESSED };
    if (donation.amountStx <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };

    const id = this.state.nextRequestId;
    this.state.refundRequests.set(id, {
      donationId,
      donor: this.caller,
      amountStx: donation.amountStx,
      reason,
      status: "pending",
      requestedAt: this.blockHeight,
      processedAt: null,
    });
    this.state.nextRequestId += 1;
    return { ok: true, value: id };
  }

  processRefund(requestId: number): Result<boolean> {
    const request = this.state.refundRequests.get(requestId);
    if (!request) return { ok: false, value: ERR_DONATION_NOT_FOUND };
    if (!this.state.initialized) return { ok: false, value: ERR_NOT_INITIALIZED };
    if (this.caller !== this.state.contractOwner) return { ok: false, value: ERR_UNAUTHORIZED };
    if (request.status !== "pending") return { ok: false, value: ERR_INVALID_STATE };
    if (this.state.processedRefunds.get(request.donationId)) return { ok: false, value: ERR_REFUND_ALREADY_PROCESSED };

    this.state.stxTransfers.push({ amount: request.amountStx, from: "contract", to: request.donor });
    this.state.refundRequests.set(requestId, {
      ...request,
      status: "processed",
      processedAt: this.blockHeight,
    });
    this.state.processedRefunds.set(request.donationId, true);
    return { ok: true, value: true };
  }

  rejectRefund(requestId: number): Result<boolean> {
    const request = this.state.refundRequests.get(requestId);
    if (!request) return { ok: false, value: ERR_DONATION_NOT_FOUND };
    if (!this.state.initialized) return { ok: false, value: ERR_NOT_INITIALIZED };
    if (this.caller !== this.state.contractOwner) return { ok: false, value: ERR_UNAUTHORIZED };
    if (request.status !== "pending") return { ok: false, value: ERR_INVALID_STATE };

    this.state.refundRequests.set(requestId, {
      ...request,
      status: "rejected",
      processedAt: this.blockHeight,
    });
    return { ok: true, value: true };
  }

  getRefundRequest(id: number): RefundRequest | null {
    return this.state.refundRequests.get(id) || null;
  }

  isRefundProcessed(donationId: number): boolean {
    return this.state.processedRefunds.get(donationId) || false;
  }

  getPendingRefundCount(): Result<number> {
    let count = 0;
    for (const request of this.state.refundRequests.values()) {
      if (request.status === "pending") count++;
    }
    return { ok: true, value: count };
  }
}

describe("RefundManager", () => {
  let contract: RefundManagerMock;

  beforeEach(() => {
    contract = new RefundManagerMock();
    contract.reset();
    contract.setCaller("ST1OWNER");
    contract.initialize("ST1HANDLER", "ST1LIMITS");
    contract.setCaller("ST1DONOR");
  });

  it("initializes successfully", () => {
    contract.reset();
    contract.setCaller("ST1OWNER");
    const result = contract.initialize("ST1HANDLER", "ST1LIMITS");
    expect(result.ok).toBe(true);
    expect(contract.state.initialized).toBe(true);
  });

  it("rejects initialization by non-owner", () => {
    contract.setCaller("ST1HACKER");
    const result = contract.initialize("ST1HANDLER", "ST1LIMITS");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("requests refund successfully", () => {
    const result = contract.requestRefund(0, "over-limit");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const req = contract.getRefundRequest(0);
    expect(req?.donationId).toBe(0);
    expect(req?.status).toBe("pending");
    expect(req?.amountStx).toBe(1000000);
  });

  it("rejects refund request for non-existent donation", () => {
    const result = contract.requestRefund(99, "error");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_DONATION_NOT_FOUND);
  });

  it("rejects refund by non-donor", () => {
    contract.setCaller("ST2DONOR");
    const result = contract.requestRefund(0, "wrong donor");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("processes refund successfully", () => {
    contract.requestRefund(0, "over-limit");
    contract.setCaller("ST1OWNER");
    const result = contract.processRefund(0);
    expect(result.ok).toBe(true);
    const req = contract.getRefundRequest(0);
    expect(req?.status).toBe("processed");
    expect(contract.state.stxTransfers[0].to).toBe("ST1DONOR");
  });

  it("rejects processing by non-owner", () => {
    contract.requestRefund(0, "test");
    const result = contract.processRefund(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("rejects refund after processing", () => {
    contract.requestRefund(0, "test");
    contract.setCaller("ST1OWNER");
    contract.processRefund(0);
    const result = contract.processRefund(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATE);
  });

  it("rejects refund request when uninitialized", () => {
    contract.reset();
    const result = contract.requestRefund(0, "test");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_INITIALIZED);
  });

  it("tracks pending refund count", () => {
    contract.requestRefund(0, "one");
    contract.setCaller("ST2DONOR");
    contract.requestRefund(1, "two");
    const result = contract.getPendingRefundCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("updates status on reject", () => {
    contract.requestRefund(0, "test");
    contract.setCaller("ST1OWNER");
    const result = contract.rejectRefund(0);
    expect(result.ok).toBe(true);
    const req = contract.getRefundRequest(0);
    expect(req?.status).toBe("rejected");
  });

  it("preserves metadata on refund", () => {
    contract.requestRefund(0, "compliance issue");
    const req = contract.getRefundRequest(0);
    expect(req?.reason).toBe("compliance issue");
    expect(req?.requestedAt).toBe(200);
  });

  it("handles multiple refund requests", () => {
    contract.requestRefund(0, "one");
    contract.setCaller("ST2DONOR");
    contract.requestRefund(1, "two");
    expect(contract.state.nextRequestId).toBe(2);
  });

  it("prevents refund after rejection", () => {
    contract.requestRefund(0, "test");
    contract.setCaller("ST1OWNER");
    contract.rejectRefund(0);
    const result = contract.processRefund(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATE);
  });

  it("returns zero pending count when none", () => {
    const result = contract.getPendingRefundCount();
    expect(result.value).toBe(0);
  });
});
;; RefundManager.clar

(define-constant ERR-UNAUTHORIZED u100)
(define-constant ERR-DONATION-NOT-FOUND u101)
(define-constant ERR-REFUND-ALREADY-PROCESSED u102)
(define-constant ERR-TRANSFER-FAILED u103)
(define-constant ERR-NOT-INITIALIZED u104)
(define-constant ERR-INVALID-AMOUNT u105)
(define-constant ERR-CAMPAIGN-NOT-ACTIVE u106)
(define-constant ERR-INVALID-STATE u107)

(define-data-var contract-owner principal tx-sender)
(define-data-var initialized bool false)
(define-data-var donation-handler principal 'ST000000000000000000002AMW42H)
(define-data-var limits-enforcer principal 'ST000000000000000000002AMW42H)

(define-map refund-requests
  uint
  {
    donation-id: uint,
    donor: principal,
    amount-stx: uint,
    reason: (string-ascii 50),
    status: (string-ascii 20),
    requested-at: uint,
    processed-at: (optional uint)
  }
)

(define-map processed-refunds uint bool)

(define-data-var next-request-id uint u0)

(define-read-only (get-refund-request (request-id uint))
  (map-get? refund-requests request-id)
)

(define-read-only (is-refund-processed (donation-id uint))
  (default-to false (map-get? processed-refunds donation-id))
)

(define-public (initialize (donation-contract principal) (limits-contract principal))
  (begin
    (asserts! (is-eq tx-sender (var-get contract-owner)) (err ERR-UNAUTHORIZED))
    (asserts! (not (var-get initialized)) (err ERR-UNAUTHORIZED))
    (var-set donation-handler donation-contract)
    (var-set limits-enforcer limits-contract)
    (var-set initialized true)
    (ok true)
  )
)

(define-public (request-refund (donation-id uint) (reason (string-ascii 50)))
  (let (
    (request-id (var-get next-request-id))
    (donation (unwrap! (contract-call? (var-get donation-handler) get-donation donation-id) (err ERR-DONATION-NOT-FOUND)))
    (amount (get amount-stx donation))
  )
    (asserts! (var-get initialized) (err ERR-NOT-INITIALIZED))
    (asserts! (is-eq (get donor donation) tx-sender) (err ERR-UNAUTHORIZED))
    (asserts! (not (is-refund-processed donation-id)) (err ERR-REFUND-ALREADY-PROCESSED))
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (map-set refund-requests request-id
      {
        donation-id: donation-id,
        donor: tx-sender,
        amount-stx: amount,
        reason: reason,
        status: "pending",
        requested-at: block-height,
        processed-at: none
      }
    )
    (var-set next-request-id (+ request-id u1))
    (ok request-id)
  )
)

(define-public (process-refund (request-id uint))
  (let (
    (request (unwrap! (get-refund-request request-id) (err ERR-DONATION-NOT-FOUND)))
    (donation-id (get donation-id request))
    (donor (get donor request))
    (amount (get amount-stx request))
  )
    (asserts! (var-get initialized) (err ERR-NOT-INITIALIZED))
    (asserts! (is-eq tx-sender (var-get contract-owner)) (err ERR-UNAUTHORIZED))
    (asserts! (is-eq (get status request) "pending") (err ERR-INVALID-STATE))
    (asserts! (not (is-refund-processed donation-id)) (err ERR-REFUND-ALREADY-PROCESSED))
    (try! (as-contract (stx-transfer? amount tx-sender donor)))
    (map-set refund-requests request-id
      (merge request
        {
          status: "processed",
          processed-at: (some block-height)
        }
      )
    )
    (map-set processed-refunds donation-id true)
    (ok true)
  )
)

(define-public (reject-refund (request-id uint) (reason (string-ascii 50)))
  (let (
    (request (unwrap! (get-refund-request request-id) (err ERR-DONATION-NOT-FOUND)))
  )
    (asserts! (var-get initialized) (err ERR-NOT-INITIALIZED))
    (asserts! (is-eq tx-sender (var-get contract-owner)) (errar ERR-UNAUTHORIZED))
    (asserts! (is-eq (get status request) "pending") (err ERR-INVALID-STATE))
    (map-set refund-requests request-id
      (merge request
        {
          status: "rejected",
          processed-at: (some block-height)
        }
      )
    )
    (ok true)
  )
)

(define-public (get-pending-refund-count)
  (ok (fold count-pending u0 (map-keys refund-requests)))
)

(define-private (count-pending (request-id uint) (acc uint))
  (let ((request (map-get? refund-requests request-id)))
    (match request
      r (if (is-eq (get status r) "pending")
          (+ acc u1)
          acc)
      acc
    )
  )
)
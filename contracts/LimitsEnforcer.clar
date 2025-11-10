(define-constant ERR-UNAUTHORIZED u100)
(define-constant ERR-CAMPAIGN-NOT-FOUND u101)
(define-constant ERR-DONOR-NOT-REGISTERED u102)
(define-constant ERR-DONATION-ZERO u103)
(define-constant ERR-PER-DONOR-limit-EXCEEDED u104)
(define-constant ERR-CYCLE-limit-EXCEEDED u105)
(define-constant ERR-CAMPAIGN-CAP-EXCEEDED u106)
(define-constant ERR-CAMPAIGN-EXPIRED u107)
(define-constant ERR-CAMPAIGN-NOT-ACTIVE u108)
(define-constant ERR-INVALID-AMOUNT u109)
(define-constant ERR-REFUND-FAILED u110)
(define-constant ERR-INVALID-CYCLE u111)
(define-constant ERR-ALREADY-INITIALIZED u112)
(define-constant ERR-NOT-INITIALIZED u113)
(define-constant ERR-INVALID-LIMIT u114)
(define-constant ERR-ORACLE-NOT-SET u115)

(define-data-var contract-owner principal tx-sender)
(define-data-var initialized bool false)
(define-data-var oracle-principal (optional principal) none)
(define-data-var cycle-duration uint u525600)
(define-data-var current-cycle-id uint u0)

(define-map campaigns
  uint
  {
    active: bool,
    start-height: uint,
    end-height: uint,
    per-donor-limit: uint,
    total-cap: uint,
    total-raised: uint,
    creator: principal
  }
)

(define-map donor-cycle-totals
  { donor: principal, cycle-id: uint }
  uint
)

(define-map campaign-donor-totals
  { campaign-id: uint, donor: principal }
  uint
)

(define-map cycle-start-heights
  uint
  uint
)

(define-read-only (get-campaign (campaign-id uint))
  (map-get? campaigns campaign-id)
)

(define-read-only (get-donor-cycle-total (donor principal) (cycle-id uint))
  (default-to u0 (map-get? donor-cycle-totals { donor: donor, cycle-id: cycle-id }))
)

(define-read-only (get-campaign-donor-total (campaign-id uint) (donor principal))
  (default-to u0 (map-get? campaign-donor-totals { campaign-id: campaign-id, donor: donor }))
)

(define-read-only (get-current-cycle-id)
  (let (
    (current-height block-height)
    (cycle-start (default-to u0 (map-get? cycle-start-heights (var-get current-cycle-id))))
  )
    (if (and (> cycle-start u0) (<= current-height (+ cycle-start (var-get cycle-duration))))
      (ok (var-get current-cycle-id))
      (let ((new-cycle (+ (var-get current-cycle-id) u1)))
        (ok new-cycle)
      )
    )
  )
)

(define-private (update-current-cycle)
  (let (
    (current-height block-height)
    (cycle-start (default-to u0 (map-get? cycle-start-heights (var-get current-cycle-id))))
  )
    (if (and (> cycle-start u0) (<= current-height (+ cycle-start (var-get cycle-duration))))
      true
      (begin
        (map-set cycle-start-heights (+ (var-get current-cycle-id) u1) current-height)
        (var-set current-cycle-id (+ (var-get current-cycle-id) u1))
        true
      )
    )
  )
)

(define-public (initialize-contract (oracle principal) (cycle-duration-blocks uint))
  (begin
    (asserts! (is-eq tx-sender (var-get contract-owner)) (err ERR-UNAUTHORIZED))
    (asserts! (not (var-get initialized)) (err ERR-ALREADY-INITIALIZED))
    (asserts! (> cycle-duration-blocks u100) (err ERR-INVALID-CYCLE))
    (var-set oracle-principal (some oracle))
    (var-set cycle-duration cycle-duration-blocks)
    (var-set initialized true)
    (map-set cycle-start-heights u0 u1)
    (var-set current-cycle-id u0)
    (ok true)
  )
)

(define-public (create-campaign (per-donor-limit uint) (total-cap uint) (duration-blocks uint))
  (let (
    (campaign-id (len (unwrap-panic (as-max-len? (map-keys campaigns) u1000))))
    (start-height block-height)
    (end-height (+ block-height duration-blocks))
  )
    (asserts! (var-get initialized) (err ERR-NOT-INITIALIZED))
    (asserts! (> per-donor-limit u0) (err ERR-INVALID-LIMIT))
    (asserts! (>= total-cap per-donor-limit) (err ERR-INVALID-LIMIT))
    (asserts! (> duration-blocks u100) (err ERR-INVALID-CYCLE))
    (map-set campaigns campaign-id
      {
        active: true,
        start-height: start-height,
        end-height: end-height,
        per-donor-limit: per-donor-limit,
        total-cap: total-cap,
        total-raised: u0,
        creator: tx-sender
      }
    )
    (ok campaign-id)
  )
)

(define-public (donate (campaign-id uint) (amount uint))
  (let (
    (campaign (unwrap! (map-get? campaigns campaign-id) (err ERR-CAMPAIGN-NOT-FOUND)))
    (current-height block-height)
    (cycle-id (unwrap-panic (get-current-cycle-id)))
  )
    (asserts! (var-get initialized) (err ERR-NOT-INITIALIZED))
    (asserts! (get active campaign) (err ERR-CAMPAIGN-NOT-ACTIVE))
    (asserts! (and (>= current-height (get start-height campaign)) (<= current-height (get end-height campaign))) (err ERR-CAMPAIGN-EXPIRED))
    (asserts! (> amount u0) (donate-zero-err))
    (try! (check-per-donor-limit campaign-id tx-sender amount))
    (try! (check-cycle-limit tx-sender amount cycle-id))
    (try! (check-campaign-cap campaign-id amount))
    (try! (stx-transfer? amount tx-sender (as-contract tx-sender)))
    (map-set campaign-donor-totals
      { campaign-id: campaign-id, donor: tx-sender }
      (+ (get-campaign-donor-total campaign-id tx-sender) amount)
    )
    (map-set donor-cycle-totals
      { donor: tx-sender, cycle-id: cycle-id }
      (+ (get-donor-cycle-total tx-sender cycle-id) amount)
    )
    (map-set campaigns campaign-id
      (merge campaign { total-raised: (+ (get total-raised campaign) amount) })
    )
    (update-current-cycle)
    (ok true)
  )
)

(define-private (check-per-donor-limit (campaign-id uint) (donor principal) (amount uint))
  (let (
    (current-total (get-campaign-donor-total campaign-id donor))
    (campaign (unwrap! (get-campaign campaign-id) (err ERR-CAMPAIGN-NOT-FOUND)))
    (new-total (+ current-total amount))
  )
    (if (<= new-total (get per-donor-limit campaign))
      (ok true)
      (err ERR-PER-DONOR-limit-EXCEEDED)
    )
  )
)

(define-private (check-cycle-limit (donor principal) (amount uint) (cycle-id uint))
  (let (
    (current-total (get-donor-cycle-total donor cycle-id))
    (new-total (+ current-total amount))
    (global-cycle-limit u2900000000)
  )
    (if (<= new-total global-cycle-limit)
      (ok true)
      (err ERR-CYCLE-limit-EXCEEDED)
    )
  )
)

(define-private (check-campaign-cap (campaign-id uint) (amount uint))
  (let (
    (campaign (unwrap! (get-campaign campaign-id) (err ERR-CAMPAIGN-NOT-FOUND)))
    (new-total (+ (get total-raised campaign) amount))
  )
    (if (<= new-total (get total-cap campaign))
      (ok true)
      (err ERR-CAMPAIGN-CAP-EXCEEDED)
    )
  )
)

(define-public (set-oracle (new-oracle principal))
  (begin
    (asserts! (is-eq tx-sender (var-get contract-owner)) (err ERR-UNAUTHORIZED))
    (var-set oracle-principal (some new-oracle))
    (ok true)
  )
)

(define-public (deactivate-campaign (campaign-id uint))
  (let ((campaign (unwrap! (get-campaign campaign-id) (err ERR-CAMPAIGN-NOT-FOUND))))
    (asserts! (is-eq (get creator campaign) tx-sender) (err ERR-UNAUTHORIZED))
    (map-set campaigns campaign-id (merge campaign { active: false }))
    (ok true)
  )
)

(define-private (donate-zero-err) (err ERR-DONATION-ZERO))
;; DonationHandler.clar

(define-constant ERR-UNAUTHORIZED u100)
(define-constant ERR-CAMPAIGN-NOT-FOUND u101)
(define-constant ERR-INVALID-AMOUNT u102)
(define-constant ERR-TRANSFER-FAILED u103)
(define-constant ERR-NOT-INITIALIZED u104)
(define-constant ERR-ORACLE-PRICE-ERROR u105)
(define-constant ERR-CURRENCY-NOT-SUPPORTED u106)
(define-constant ERR-INVALID-CAMPAIGN-STATE u107)
(define-constant ERR-INSUFFICIENT-BALANCE u108)

(define-data-var contract-owner principal tx-sender)
(define-data-var initialized bool false)
(define-data-var limits-enforcer principal 'ST000000000000000000002AMW42H)
(define-data-var oracle-principal (optional principal) none)

(define-map supported-currencies
  (string-ascii 10)
  bool
)

(define-map donation-logs
  uint
  {
    campaign-id: uint,
    donor: principal,
    amount-stx: uint,
    amount-fiat: uint,
    currency: (string-ascii 10),
    timestamp: uint,
    tx-id: (buff 32)
  }
)

(define-data-var next-donation-id uint u0)

(define-read-only (get-donation (donation-id uint))
  (map-get? donation-logs donation-id)
)

(define-read-only (is-currency-supported (currency (string-ascii 10)))
  (default-to false (map-get? supported-currencies currency))
)

(define-public (initialize (limits-contract principal) (oracle principal))
  (begin
    (asserts! (is-eq tx-sender (var-get contract-owner)) (err ERR-UNAUTHORIZED))
    (asserts! (not (var-get initialized)) (err ERR-UNAUTHORIZED))
    (var-set limits-enforcer limits-contract)
    (var-set oracle-principal (some oracle))
    (var-set initialized true)
    (map-set supported-currencies "STX" true)
    (map-set supported-currencies "USD" true)
    (ok true)
  )
)

(define-public (donate-stx (campaign-id uint) (tx-id (buff 32)))
  (let (
    (amount (stx-get-balance tx-sender))
    (donation-id (var-get next-donation-id))
  )
    (asserts! (var-get initialized) (err ERR-NOT-INITIALIZED))
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (try! (contract-call? (var-get limits-enforcer) donate campaign-id amount))
    (map-set donation-logs donation-id
      {
        campaign-id: campaign-id,
        donor: tx-sender,
        amount-stx: amount,
        amount-fiat: u0,
        currency: "STX",
        timestamp: block-height,
        tx-id: tx-id
      }
    )
    (var-set next-donation-id (+ donation-id u1))
    (ok donation-id)
  )
)

(define-public (donate-fiat (campaign-id uint) (amount-fiat uint) (currency (string-ascii 10)) (tx-proof (buff 128)))
  (let (
    (donation-id (var-get next-donation-id))
    (price (unwrap! (contract-call? (unwrap! (var-get oracle-principal) (err ERR-ORACLE-PRICE-ERROR)) get-price currency) (err ERR-ORACLE-PRICE-ERROR)))
    (amount-stx (unwrap! (div amount-fiat price) (err ERR-ORACLE-PRICE-ERROR)))
  )
    (asserts! (var-get initialized) (err ERR-NOT-INITIALIZED))
    (asserts! (is-currency-supported currency) (err ERR-CURRENCY-NOT-SUPPORTED))
    (asserts! (> amount-fiat u0) (err ERR-INVALID-AMOUNT))
    (try! (contract-call? (var-get limits-enforcer) donate campaign-id amount-stx))
    (map-set donation-logs donation-id
      {
        campaign-id: campaign-id,
        donor: tx-sender,
        amount-stx: amount-stx,
        amount-fiat: amount-fiat,
        currency: currency,
        timestamp: block-height,
        tx-id: tx-proof
      }
    )
    (var-set next-donation-id (+ donation-id u1))
    (ok donation-id)
  )
)

(define-public (add-currency (currency (string-ascii 10)))
  (begin
    (asserts! (is-eq tx-sender (var-get contract-owner)) (err ERR-UNAUTHORIZED))
    (map-set supported-currencies currency true)
    (ok true)
  )
)

(define-public (remove-currency (currency (string-ascii 10)))
  (begin
    (asserts! (is-eq tx-sender (var-get contract-owner)) (err ERR-UNAUTHORIZED))
    (map-delete supported-currencies currency)
    (ok true)
  )
)

(define-public (get-total-donations)
  (ok (var-get next-donation-id))
)
// RA-497: a tonnage band upgrade's charges card (admin fee, tonnage band and
// total rows, then the admin fee notice) is shown on both its review page and
// the pay page, so their page objects need the same locators. Mixed into both
// classes rather than duplicated so the two can't drift out of sync.
const withTonnageCharges = (Base) =>
  class extends Base {
    // A charge row's amount, by its key: admin-fee or tonnage-band.
    charge(key) {
      return $(`[data-testid="charge-${key}"]`)
    }

    // A charge row's details, by its key (empty for the admin fee).
    chargeDetails(key) {
      return $(`[data-testid="charge-details-${key}"]`)
    }

    get total() {
      return $('[data-testid="total"]')
    }

    get adminFeeNotice() {
      return $('[data-testid="admin-fee-notice"]')
    }
  }

export { withTonnageCharges }

import { browser } from '@wdio/globals'
import { Page } from 'page-objects/page'

// A single site/material registration page on the Re-Ex frontend. Its
// "Registration and accreditation" task is the hand-off into
// epr-register-enrol-frontend (a different origin).
//
// Before Re-Ex's REG_ACCRED_MANAGE_LINK_SHOW_FROM date the task offers an
// "apply for <year> accreditation" link, rendered only for a material that is
// accredited and whose reapplication window for that year is open. From that
// date (2026-01-01 on test, 2027-01-01 on prod: DEFRA/epr-frontend#1501) it
// offers a "Manage registration and accreditation" link instead, to
// /manage/{organisation number}/{registration number}/{material}, for any
// approved registration, whatever its accreditation.
//
// Neither link is the signal to try another material rather than a failure.
class ReexRegistrationPage extends Page {
  applyForAccreditationLink(year) {
    return $(`a*=apply for ${year} accreditation`)
  }

  get manageLink() {
    return $('main a[href*="/manage/"]')
  }

  /** The "apply for <year> accreditation" link, before the switch-over. */
  async hasApplyForAccreditationLink(year) {
    return this.applyForAccreditationLink(year).isExisting()
  }

  /**
   * Whether the page hands off to the accreditation for `year` at all: the
   * "apply for" link before the switch-over, the manage link after it.
   */
  async hasAccreditationHandOff(year) {
    return (
      (await this.hasApplyForAccreditationLink(year)) ||
      this.manageLink.isExisting()
    )
  }

  /** The register-enrol frontend's origin, from the manage link. */
  async manageLinkOrigin() {
    return new URL(await this.manageLink.getAttribute('href')).origin
  }

  /**
   * The accreditation landing page for `year` by organisation and registration
   * number (RA-765), from the manage link. Only for reopening an application
   * the register-enrol backend already holds: its by-number lookup 404s a
   * registration with none.
   *
   * @param {string | number} year
   * @returns {Promise<string>}
   */
  async landingUrlByNumber(year) {
    const manage = new URL(await this.manageLink.getAttribute('href'))
    const [, organisationNumber, registrationNumber, material] =
      manage.pathname.match(/\/manage\/([^/]+)\/([^/]+)\/([^/]+)/) ?? []
    if (!material) {
      throw new Error(`The manage link ${manage.href} names no registration`)
    }
    return `${manage.origin}/operator-accreditation/${organisationNumber}/${registrationNumber}/${material}/${year}`
  }

  /**
   * Hands off to the accreditation for `year` without the seeded
   * organisation's ids: follows the "apply for" link, or after the
   * switch-over opens the landing page by number from the manage link, which
   * opens an application the register-enrol backend already holds (an
   * accredited material's, or a queried one) but 404s for one it doesn't.
   * Fails with a message that says which, rather than a timeout.
   *
   * @param {string | number} year
   */
  async applyForAccreditation(year) {
    await browser.waitUntil(() => this.hasAccreditationHandOff(year), {
      timeout: 30000,
      timeoutMsg: `${await browser.getUrl()} offers neither an "apply for ${year} accreditation" link nor, after Re-Ex's REG_ACCRED_MANAGE_LINK_SHOW_FROM switch-over, a "Manage registration and accreditation" link: the registration is not approved, or its accreditation is not open for ${year}`
    })

    if (await this.hasApplyForAccreditationLink(year)) {
      await this.clickReliably(this.applyForAccreditationLink(year))
      return
    }

    const target = await this.landingUrlByNumber(year)
    await browser.url(target)
    if ((await browser.getTitle()).startsWith('Page not found')) {
      throw new Error(
        `${target} is a 404: after Re-Ex's switch-over the landing page by organisation and registration number only opens an application the register-enrol backend already holds, so a new one needs Re-Ex's ids (handOffToRegisterEnrol with a seeded organisation)`
      )
    }
  }
}

export default new ReexRegistrationPage()

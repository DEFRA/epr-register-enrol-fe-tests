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
// approved registration. The accreditation landing page then takes the same
// three values (RA-765), so the hand-off is built from that link.
//
// No link at all is the signal to try another material rather than a failure.
class ReexRegistrationPage extends Page {
  applyForAccreditationLink(year) {
    return $(`a*=apply for ${year} accreditation`)
  }

  get manageLink() {
    return $('main a[href*="/manage/"]')
  }

  async hasApplyForAccreditationLink(year) {
    return (await this.accreditationHandOffUrl(year)) !== null
  }

  /**
   * Where the hand-off for `year` goes: the "apply for" link's target or,
   * from Re-Ex's switch-over, the accreditation landing page by organisation
   * and registration number built from the manage link. Null when the page
   * offers neither.
   *
   * @param {string | number} year
   * @returns {Promise<string | null>}
   */
  async accreditationHandOffUrl(year) {
    const apply = this.applyForAccreditationLink(year)
    if (await apply.isExisting()) {
      return apply.getAttribute('href')
    }
    if (!(await this.manageLink.isExisting())) {
      return null
    }
    const manage = new URL(await this.manageLink.getAttribute('href'))
    const [, organisationNumber, registrationNumber, material] =
      manage.pathname.match(/\/manage\/([^/]+)\/([^/]+)\/([^/]+)/) ?? []
    if (!material) {
      return null
    }
    return `${manage.origin}/operator-accreditation/${organisationNumber}/${registrationNumber}/${material}/${year}`
  }

  async applyForAccreditation(year) {
    const link = this.applyForAccreditationLink(year)
    if (await link.isExisting()) {
      await link.waitForDisplayed({ timeout: 30000 })
      await this.clickReliably(link)
      return
    }
    const target = await this.accreditationHandOffUrl(year)
    if (!target) {
      throw new Error(
        `The Re-Ex registration page offers neither an "apply for ${year} accreditation" nor a manage link`
      )
    }
    await browser.url(target)
  }
}

export default new ReexRegistrationPage()

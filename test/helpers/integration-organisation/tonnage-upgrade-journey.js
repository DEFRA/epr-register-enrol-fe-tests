import { browser, $ } from '@wdio/globals'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import PayPage from 'page-objects/pay.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import UpgradeTonnageBandPage from 'page-objects/upgrade-tonnage-band.page'
import UpgradeTonnageReviewPage from 'page-objects/upgrade-tonnage-review.page'

import {
  tonnageBandCharge,
  tonnageUpgradeCharge
} from '../../fixtures/tonnage-upgrade-charges.js'
import { waitForUrl } from '../wait-for-url.js'
import { registerEnrolFrontendUrl } from './accreditation-links.js'
import { openRegisterEnrolPage } from './register-enrol-sign-in.js'
import { manageUrl } from './seeded-accreditation-journey.js'

// RA-497 in year, on the run's seeded organisation (tonnage-upgrade.
// integration.js): the operator's Upgrade tonnage pages for one granted
// accreditation, exporter or reprocessor: the band page, which offers only
// the bands above the current one, the review, the declaration and the pay
// page.

// The bands by the backend's names, lowest first, with the labels the pages
// and the PRN tonnage task give them.
export const BANDS = ['UpTo500', 'UpTo5000', 'UpTo10000', 'Over10000']
export const BAND_LABELS = {
  UpTo500: 'Up to 500 tonnes',
  UpTo5000: 'Up to 5,000 tonnes',
  UpTo10000: 'Up to 10,000 tonnes',
  Over10000: 'More than 10,000 tonnes'
}

export const ADMIN_FEE = '£100.00'

// The bands above `band`, lowest first.
export const bandsAbove = (band) => BANDS.slice(BANDS.indexOf(band) + 1)

// The bands at or below `band`, which an upgrade must never be to.
export const bandsAtOrBelow = (band) => BANDS.slice(0, BANDS.indexOf(band) + 1)

export { tonnageBandCharge, tonnageUpgradeCharge }

const mainText = async () =>
  (
    await $('main')
      .getText()
      .catch(() => '(no main)')
  )
    .replace(/\s+/g, ' ')
    .slice(0, 1500)

/**
 * @param {import('./seeded-organisation.js').SeededOrganisation} organisation
 * @param {import('./seeded-organisation.js').SeededRegistration} registration
 */
export function tonnageUpgrade(organisation, registration) {
  const manage = () =>
    manageUrl(registerEnrolFrontendUrl(), registration, organisation)
  const changeRequestsUrl = (submissionReference) =>
    `${manage()}/change-requests?reference=${encodeURIComponent(submissionReference)}`

  /**
   * Follows the manage page's Upgrade tonnage link, as an operator would, and
   * returns where it went: band, review, top-band, a change application or
   * the change requests.
   */
  async function followUpgradeTonnageLink() {
    await openRegisterEnrolPage(manage(), organisation.email)
    await ManageRegistrationAccreditationPage.upgradeTonnageLink.waitForDisplayed(
      {
        timeout: 30000,
        timeoutMsg: `${registration.registrationNumber}'s manage page has no Upgrade tonnage link: ${await mainText()}`
      }
    )
    await ManageRegistrationAccreditationPage.openUpgradeTonnage()
    return new URL(await browser.getUrl()).pathname
  }

  /** The band page: its "Your current tonnage is ..." and the bands offered. */
  async function readBandPage() {
    await UpgradeTonnageBandPage.pageHeading.waitForDisplayed({
      timeout: 30000,
      timeoutMsg: `The Upgrade tonnage band page did not show: ${await mainText()}`
    })
    return {
      currentBand: (await UpgradeTonnageBandPage.currentBand.getText()).trim(),
      offered: await UpgradeTonnageBandPage.bandValues()
    }
  }

  /**
   * Asks for `band` on the band page as a tampered form would: the first
   * radio's value is changed to `band` before it is posted, since the page
   * offers no such radio. Returns the error the page shows, or null when it
   * went on.
   */
  async function askForBandNotOffered(band) {
    const [radio] = [...(await UpgradeTonnageBandPage.bandRadios)]
    await browser.execute(
      (el, value) => {
        el.value = value
        el.checked = true
      },
      radio,
      band
    )
    await UpgradeTonnageBandPage.saveAndContinue()
    const path = new URL(await browser.getUrl()).pathname
    if (!path.endsWith('/upgrade-tonnage/band')) {
      return null
    }
    return (await UpgradeTonnageBandPage.errorSummary.isExisting())
      ? (await UpgradeTonnageBandPage.errorSummary.getText()).trim()
      : ''
  }

  /** Chooses `band` on the band page and reads the review it goes on to. */
  async function chooseBand(band) {
    await UpgradeTonnageBandPage.chooseBand(band)
    await waitForUrl(
      (url) => new URL(url).pathname.endsWith('/upgrade-tonnage/review'),
      `Choosing ${band} did not reach the review`
    )
    return {
      newBand: (await UpgradeTonnageReviewPage.newBand.getText()).trim(),
      row: (await UpgradeTonnageReviewPage.bandRow.getText())
        .replace(/\s+/g, ' ')
        .trim(),
      requestType: (
        await UpgradeTonnageReviewPage.requestType.getText()
      ).trim(),
      charge: (await UpgradeTonnageReviewPage.charge.getText()).trim(),
      total: (await UpgradeTonnageReviewPage.total.getText()).trim()
    }
  }

  /**
   * From the review, through the declaration, to the pay page.
   *
   * @returns {Promise<{submissionReference: string, charges: {adminFee: string, tonnageBand: string, total: string}}>}
   */
  async function submit() {
    await UpgradeTonnageReviewPage.continueToDeclaration()
    await waitForUrl(
      (url) => new URL(url).pathname.endsWith('/upgrade-tonnage/declaration'),
      'Did not reach the declaration'
    )
    await SubmitApplicationPage.submitApplication()
    await waitForUrl(
      (url) => /\/change-applications\/[^/]+\/pay$/.test(new URL(url).pathname),
      'Submitting did not reach the pay page',
      { timeout: 60000 }
    )
    const text = async (element) => (await element.getText()).trim()
    return {
      submissionReference: await text((await PayPage.references)[0]),
      charges: {
        adminFee: await text(PayPage.charge('admin-fee')),
        tonnageBand: await text(PayPage.charge('tonnage-band')),
        total: await text(PayPage.total)
      }
    }
  }

  /** The submission's rows on the operator's change requests page. */
  async function changeRequests(submissionReference) {
    await openRegisterEnrolPage(
      changeRequestsUrl(submissionReference),
      organisation.email
    )
    await ChangeRequestsPage.table.waitForDisplayed({ timeout: 30000 })
    const rows = []
    for (const id of await ChangeRequestsPage.rowItemIds()) {
      rows.push({
        id,
        type: (await ChangeRequestsPage.type(id).getText()).trim(),
        status: (await ChangeRequestsPage.status(id).getText()).trim()
      })
    }
    return rows
  }

  return {
    manage,
    followUpgradeTonnageLink,
    readBandPage,
    askForBandNotOffered,
    chooseBand,
    submit,
    changeRequests
  }
}

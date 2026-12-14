import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import UpgradeTonnageBandPage from 'page-objects/upgrade-tonnage-band.page'
import UpgradeTonnageTopBandPage from 'page-objects/upgrade-tonnage-top-band.page'
import UpgradeTonnageReviewPage from 'page-objects/upgrade-tonnage-review.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage from 'page-objects/pay.page'
import InYearChangeApplicationPage from 'page-objects/in-year-change-application.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import {
  DOCKER_ONLY_TAG,
  skipDockerOnlyOnDeployedEnvironment
} from '../helpers/docker-only.js'
import { SUBMISSION_REFERENCE } from '../helpers/monorepo.js'
import {
  TONNAGE_UPGRADE_TYPE_ID,
  clearTonnageBandUpgrades,
  markTonnageBandUpgradeDulyMade,
  setAccreditationTonnageBand
} from '../helpers/sandbox-mongo.js'
import { waitForPath, waitForUrl } from '../helpers/wait-for-url.js'
import { TOP_BAND_ORG, UPGRADE_ORG } from '../fixtures/tonnage-upgrade-orgs.js'

// RA-497: an operator with an Approved current-year accreditation asks, in
// year, to move it to a higher tonnage band. The Manage accreditation card's
// "Upgrade tonnage" link leads to a page offering only the bands above the
// current one, then a review of the charge (the bands' fee difference plus a
// £100.00 admin fee), the declaration and submit, which goes to the in-year
// change pay page. The band itself is unchanged until the regulator grants
// the request (mgmt-tests' ra-499-838 spec covers that). Afterwards the link
// follows the request: an unsubmitted draft resumes its review page, an
// unpaid one opens its submitted application page (as the manage page's View
// and pay does), and one waiting for the regulator's decision opens
// the In-year change applications list filtered to tonnage band upgrades. An
// accreditation on the highest band is told there is none higher, and its
// Return to home goes back to the manage page.
//
// No dev seed gives an accreditation a tonnage band, so `before` puts org
// 50045 on the lowest band and org 50046 on the highest
// (test/fixtures/tonnage-upgrade-orgs.js), and `after` takes both bands away
// again (the seed gives them none, so a killed run can't leave its band behind
// as the one to restore) and deletes the tonnage band upgrade requests made
// here. The its run in file
// order: each starts from where the one before left the request.
//
// Charges (the backend's annual accreditation fee table): up to 500 tonnes
// £546, up to 5,000 £2,184, up to 10,000 £3,276, more than 10,000 £3,965.
describe(`RA-497: upgrade tonnage band ${DOCKER_ONLY_TAG}`, () => {
  const BAND_LABELS = {
    UpTo500: 'Up to 500 tonnes',
    UpTo5000: 'Up to 5,000 tonnes',
    UpTo10000: 'Up to 10,000 tonnes',
    Over10000: 'More than 10,000 tonnes'
  }
  const ADMIN_FEE = '£100.00'
  const ADMIN_FEE_NOTICE = `There is a ${ADMIN_FEE} admin fee on tonnage band upgrade.`
  const TONNAGE_CHANGE_REQUESTS_QUERY = `?type=${TONNAGE_UPGRADE_TYPE_ID}`

  const { managePath, upgradeTonnagePath } = UPGRADE_ORG
  const stepPath = (step) => `${upgradeTonnagePath}/${step}`

  // The orgs `before` has started to give a band, for `after` to clean up
  // (none when the suite is skipped).
  const bandedOrgs = []
  // The request this run submits, read from its pay page's URL.
  let requestId

  before(async function () {
    skipDockerOnlyOnDeployedEnvironment(this)
    for (const [org, band] of [
      [UPGRADE_ORG, 'UpTo500'],
      [TOP_BAND_ORG, 'Over10000']
    ]) {
      bandedOrgs.push(org)
      await clearTonnageBandUpgrades(org.organisationId)
      await setAccreditationTonnageBand(org.applicationId, band)
    }
  })

  after(async () => {
    for (const org of bandedOrgs) {
      await clearTonnageBandUpgrades(org.organisationId)
      await setAccreditationTonnageBand(org.applicationId, null)
    }
  })

  beforeEach(async () => {
    await browser.deleteCookies()
    await LoginPage.open()
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  async function followUpgradeTonnageLink(org = UPGRADE_ORG) {
    await ManageRegistrationAccreditationPage.open(org.managePath)
    await expect(
      ManageRegistrationAccreditationPage.upgradeTonnageLink
    ).toHaveAttribute('href', org.upgradeTonnagePath)
    await ManageRegistrationAccreditationPage.openUpgradeTonnage()
  }

  // The review and pay pages share the charges card: the admin fee row has no
  // details.
  async function expectCharges(page, { tonnageBand, total }) {
    await expect(page.charge('admin-fee')).toHaveText(ADMIN_FEE)
    await expect(page.chargeDetails('admin-fee')).toHaveText('')
    await expect(page.charge('tonnage-band')).toHaveText(tonnageBand)
    await expect(page.chargeDetails('tonnage-band')).toHaveText(
      'Tonnage band upgrade'
    )
    await expect(page.total).toHaveText(total)
    await expect(page.adminFeeNotice).toHaveText(ADMIN_FEE_NOTICE)
  }

  it('offers only the bands above the current one, and asks for one', async () => {
    await followUpgradeTonnageLink()
    await waitForPath(stepPath('band'))

    await expect(UpgradeTonnageBandPage.pageHeading).toHaveText(
      'Tonnage band upgrade'
    )
    await expect(UpgradeTonnageBandPage.currentBand).toHaveText(
      `Your current tonnage band is ${BAND_LABELS.UpTo500}`
    )
    expect(await UpgradeTonnageBandPage.bandValues()).toEqual([
      'UpTo5000',
      'UpTo10000',
      'Over10000'
    ])
    for (const band of ['UpTo5000', 'UpTo10000', 'Over10000']) {
      await expect(UpgradeTonnageBandPage.bandLabel(band)).toHaveText(
        BAND_LABELS[band]
      )
    }

    await UpgradeTonnageBandPage.saveAndContinue()
    await waitForPath(stepPath('band'))
    await expect(UpgradeTonnageBandPage.errorSummary).toHaveText(
      expect.stringContaining('Select a higher tonnage band')
    )
    await expect(UpgradeTonnageBandPage.fieldError).toHaveText(
      expect.stringContaining('Select a higher tonnage band')
    )
  })

  it('reviews the new band and its charge, and Change goes back to the bands', async () => {
    await followUpgradeTonnageLink()
    await waitForPath(stepPath('band'))
    await UpgradeTonnageBandPage.chooseBand('UpTo5000')

    await waitForPath(stepPath('review'))
    await expect(UpgradeTonnageReviewPage.pageHeading).toHaveText(
      'In-year change application'
    )
    await expect(UpgradeTonnageReviewPage.requestStatus).toHaveText('Draft')
    await expect(UpgradeTonnageReviewPage.currentBand).toHaveText(
      BAND_LABELS.UpTo500
    )
    await expect(UpgradeTonnageReviewPage.newBand).toHaveText(
      BAND_LABELS.UpTo5000
    )
    // £2,184 - £546 = £1,638, plus the admin fee.
    await expectCharges(UpgradeTonnageReviewPage, {
      tonnageBand: '£1,638.00',
      total: '£1,738.00'
    })

    await UpgradeTonnageReviewPage.changeNewBand()
    await waitForPath(stepPath('band'))
    await expect(UpgradeTonnageBandPage.band('UpTo5000')).toBeSelected()
    await UpgradeTonnageBandPage.chooseBand('UpTo10000')

    await waitForPath(stepPath('review'))
    await expect(UpgradeTonnageReviewPage.newBand).toHaveText(
      BAND_LABELS.UpTo10000
    )
    // £3,276 - £546 = £2,730, plus the admin fee.
    await expectCharges(UpgradeTonnageReviewPage, {
      tonnageBand: '£2,730.00',
      total: '£2,830.00'
    })

    // The draft waits on the manage page, and the link resumes its review.
    await ManageRegistrationAccreditationPage.open(managePath)
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsType('tonnage-draft')
    ).toHaveText('Tonnage band upgrade')
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsAction('tonnage-draft')
    ).toHaveAttribute('href', stepPath('review'))
    await ManageRegistrationAccreditationPage.openUpgradeTonnage()
    await waitForPath(stepPath('review'))
    await expect(UpgradeTonnageReviewPage.newBand).toHaveText(
      BAND_LABELS.UpTo10000
    )
  })

  it('cancels the draft from the review page, back to the manage page', async () => {
    await followUpgradeTonnageLink()
    await waitForPath(stepPath('review'))
    await UpgradeTonnageReviewPage.cancel()

    await waitForPath(managePath)
    expect(
      await ManageRegistrationAccreditationPage.changeRequestsRowKeys()
    ).not.toContain('tonnage-draft')
    await ManageRegistrationAccreditationPage.openUpgradeTonnage()
    await waitForPath(stepPath('band'))
    await expect(UpgradeTonnageBandPage.band('UpTo5000')).not.toBeSelected()
  })

  it('asks for the declaration, then submits and asks how to pay', async () => {
    await followUpgradeTonnageLink()
    await waitForPath(stepPath('band'))
    await UpgradeTonnageBandPage.chooseBand('UpTo5000')
    await waitForPath(stepPath('review'))
    await UpgradeTonnageReviewPage.continueToDeclaration()

    await waitForPath(stepPath('declaration'))
    await SubmitApplicationPage.confirmAndSubmit()
    await waitForPath(stepPath('declaration'))
    await expect(SubmitApplicationPage.errorSummary).toBeDisplayed()
    for (const message of ['Enter your full name', 'Enter your job title']) {
      await expect(SubmitApplicationPage.errorSummary).toHaveText(
        expect.stringContaining(message)
      )
    }
    await expect(SubmitApplicationPage.fullNameError).toHaveText(
      expect.stringContaining('Enter your full name')
    )
    await expect(SubmitApplicationPage.jobTitleError).toHaveText(
      expect.stringContaining('Enter your job title')
    )

    await SubmitApplicationPage.submitApplication()
    const payUrl = await waitForUrl(
      (url) => /\/change-applications\/[^/]+\/pay$/.test(new URL(url).pathname),
      'Did not reach the pay page'
    )
    requestId = new URL(payUrl).pathname.split('/').at(-2)

    await expect(PayPage.submittedPanel).toBeDisplayed()
    // With case management (or its stub) the request has a submission
    // reference.
    const references = await PayPage.references.map((el) => el.getText())
    if (references.length > 0) {
      expect(references).toEqual([expect.stringMatching(SUBMISSION_REFERENCE)])
    }
    await expectCharges(PayPage, {
      tonnageBand: '£1,638.00',
      total: '£1,738.00'
    })

    // Save and come back later: back to the manage page.
    await PayPage.payLater()
    await waitForPath(managePath)
  })

  it('takes an unpaid request to its submitted application page', async function () {
    if (!requestId) {
      this.skip()
    }
    await ManageRegistrationAccreditationPage.open(managePath)
    const row = `submission-${requestId}`
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsType(row)
    ).toHaveText('Tonnage band upgrade')
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsAction(row)
    ).toHaveText(expect.stringContaining('View and pay'))

    await ManageRegistrationAccreditationPage.openUpgradeTonnage()
    const applicationPath = `${managePath}/change-applications/${requestId}`
    await waitForPath(applicationPath)
    await expect(InYearChangeApplicationPage.pageHeading).toHaveText(
      'In-year change application'
    )
    // One row: the band asked for, with the band it is on now.
    await expect(InYearChangeApplicationPage.sitesHeading).toHaveText('Tonnage')
    await expect(InYearChangeApplicationPage.sites).toBeElementsArrayOfSize(1)
    await expect(InYearChangeApplicationPage.sites[0]).toHaveText(
      expect.stringContaining(BAND_LABELS.UpTo5000)
    )
    await expect(InYearChangeApplicationPage.sites[0]).toHaveText(
      expect.stringContaining(`Current tonnage band: ${BAND_LABELS.UpTo500}`)
    )
    await expect(InYearChangeApplicationPage.requestTypes[0]).toHaveText(
      'Tonnage band upgrade'
    )
    // £2,184 - £546 = £1,638, plus the admin fee.
    await expect(InYearChangeApplicationPage.siteCharges[0]).toHaveText(
      '£1,738.00'
    )
    await expect(InYearChangeApplicationPage.adminFeeNotice).toHaveText(
      ADMIN_FEE_NOTICE
    )
    await expect(InYearChangeApplicationPage.outstandingTotal).toHaveText(
      '£1,738.00'
    )
    await expect(
      InYearChangeApplicationPage.payApplicationChargeButton
    ).toHaveText('Pay application charge')
    await expect(
      InYearChangeApplicationPage.payApplicationChargeButton
    ).toHaveAttribute('href', `${applicationPath}/pay?resume=1`)
  })

  it('takes a paid request awaiting a decision to the tonnage change applications', async function () {
    if (!requestId) {
      this.skip()
    }
    // The regulator has the bank transfer and duly makes the request.
    await markTonnageBandUpgradeDulyMade(requestId)

    await followUpgradeTonnageLink()
    await waitForUrl((url) => {
      const { pathname, search } = new URL(url)
      return (
        pathname === `${managePath}/change-requests` &&
        search === TONNAGE_CHANGE_REQUESTS_QUERY
      )
    }, 'Did not reach the tonnage band upgrade change applications')
    expect(
      await ChangeRequestsPage.selectedFilterText(ChangeRequestsPage.typeFilter)
    ).toBe('Tonnage band upgrade')
    await expect(ChangeRequestsPage.rows).toBeElementsArrayOfSize(1)
    await expect(ChangeRequestsPage.typeCells).toBeElementsArrayOfSize(1)
    await expect(ChangeRequestsPage.typeCells[0]).toHaveText(
      'Tonnage band upgrade'
    )

    // Its page shows the in-year change reference case management gave it
    // (new references have a 4-digit sequence).
    const [itemId] = await ChangeRequestsPage.rowItemIds()
    await ChangeRequestsPage.openItem(itemId)
    await expect(ChangeRequestDetailPage.requestReference).toHaveText(
      /^IYC-TON-\d{4}-\d{4}$/
    )
  })

  it('tells an accreditation on the highest band there is none higher', async () => {
    await followUpgradeTonnageLink(TOP_BAND_ORG)
    await waitForPath(`${TOP_BAND_ORG.upgradeTonnagePath}/top-band`)

    await expect(UpgradeTonnageTopBandPage.pageHeading).toHaveText(
      "You're already on the highest tonnage band"
    )
    await expect(UpgradeTonnageTopBandPage.bandLabel).toHaveText(
      'Your tonnage band'
    )
    await expect(UpgradeTonnageTopBandPage.bandValue).toHaveText(
      BAND_LABELS.Over10000
    )
    await expect(UpgradeTonnageTopBandPage.noHigherBand).toHaveText(
      "You cannot upgrade your tonnage band because there's no higher band for this accreditation."
    )
    await expect(UpgradeTonnageTopBandPage.contactRegulator).toHaveText(
      'If you think your band is wrong, contact your regulator.'
    )
    await expect(UpgradeTonnageTopBandPage.returnHomeLink).toHaveText(
      'Return to home'
    )
    await expect(UpgradeTonnageTopBandPage.returnHomeLink).toHaveAttribute(
      'href',
      TOP_BAND_ORG.managePath
    )
  })
})

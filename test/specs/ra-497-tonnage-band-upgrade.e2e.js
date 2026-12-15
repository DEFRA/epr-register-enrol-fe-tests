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
import {
  ASSUMED_BAND_ORG,
  TOP_BAND_ORG,
  UPGRADE_ORG
} from '../fixtures/tonnage-upgrade-orgs.js'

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
// Return to home goes back to the manage page. An accreditation with no band
// (AC17: only seed data or hand edits) is shown as on the lowest band, with
// a banner saying so.
//
// The dev seed gives every Approved current-year accreditation a band: org
// 50045 is on the lowest and org 50048 on the highest
// (test/fixtures/tonnage-upgrade-orgs.js). The assumed band test takes org
// 50047's band away and puts back the band it had. `before` and `after`
// delete the tonnage band upgrade requests on all three. The its run in file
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
  const ADMIN_FEE_NOTICE =
    'There’s a £100 admin charge for tonnage band upgrades.'
  const ASSUMED_BAND_NOTICE =
    'We do not have a tonnage band recorded for this accreditation, so we have shown it as Up to 500 tonnes. If this is wrong, contact your regulator before you continue.'
  const TONNAGE_CHANGE_REQUESTS_QUERY = `?type=${TONNAGE_UPGRADE_TYPE_ID}`

  const { managePath } = UPGRADE_ORG
  const stepPath = (step, org = UPGRADE_ORG) =>
    `${org.upgradeTonnagePath}/${step}`
  const ORGS = [UPGRADE_ORG, TOP_BAND_ORG, ASSUMED_BAND_ORG]

  // The orgs `before` has started to clear, for `after` to clear again (none
  // when the suite is skipped).
  const clearedOrgs = []
  // The request this run submits, read from its pay page's URL.
  let requestId

  before(async function () {
    skipDockerOnlyOnDeployedEnvironment(this)
    for (const org of ORGS) {
      clearedOrgs.push(org)
      await clearTonnageBandUpgrades(org.organisationId)
    }
  })

  after(async () => {
    for (const org of clearedOrgs) {
      await clearTonnageBandUpgrades(org.organisationId)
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

  // The review and pay pages share the charges card; the notice quotes the
  // admin fee in whole pounds.
  async function expectCharges(page, { tonnageBand, total }) {
    await expect(page.charge('admin-fee')).toHaveText(ADMIN_FEE)
    await expect(page.chargeDetails('admin-fee')).toHaveText('Admin fee')
    await expect(page.charge('tonnage-band')).toHaveText(tonnageBand)
    await expect(page.chargeDetails('tonnage-band')).toHaveText(
      'Upgrade tonnage'
    )
    await expect(page.total).toHaveText(total)
    await expect(page.adminFeeNotice).toHaveText(ADMIN_FEE_NOTICE)
  }

  // Figma 1:6235: the review page's row, as the submitted application's, then
  // the admin fee notice and the total.
  async function expectReview({ newBand, currentBand, total }) {
    const page = UpgradeTonnageReviewPage
    await expect(page.sitesHeading).toHaveText('Tonnage band')
    await expect(page.newBand).toHaveText(newBand)
    await expect(page.bandRow).toHaveText(
      expect.stringContaining(`Current tonnage band: ${currentBand}`)
    )
    await expect(page.requestType).toHaveText('Upgrade tonnage')
    await expect(page.charge).toHaveText(total)
    await expect(page.adminFeeNotice).toHaveText(ADMIN_FEE_NOTICE)
    await expect(page.total).toHaveText(total)
  }

  it('offers only the bands above the current one, and asks for one', async () => {
    await followUpgradeTonnageLink()
    await waitForPath(stepPath('band'))

    await expect(UpgradeTonnageBandPage.pageHeading).toHaveText(
      'Upgrade tonnage'
    )
    // Its band is the seeded one, not assumed.
    await expect(UpgradeTonnageBandPage.assumedBandBanner).not.toBeExisting()
    await expect(UpgradeTonnageBandPage.currentBand).toHaveText(
      `Your current tonnage is ${BAND_LABELS.UpTo500}`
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
    // £2,184 - £546 = £1,638, plus the admin fee.
    await expectReview({
      newBand: BAND_LABELS.UpTo5000,
      currentBand: BAND_LABELS.UpTo500,
      total: '£1,738.00'
    })

    await UpgradeTonnageReviewPage.changeNewBand()
    await waitForPath(stepPath('band'))
    await expect(UpgradeTonnageBandPage.band('UpTo5000')).toBeSelected()
    await UpgradeTonnageBandPage.chooseBand('UpTo10000')

    await waitForPath(stepPath('review'))
    // £3,276 - £546 = £2,730, plus the admin fee.
    await expectReview({
      newBand: BAND_LABELS.UpTo10000,
      currentBand: BAND_LABELS.UpTo500,
      total: '£2,830.00'
    })

    // The draft waits on the manage page, and the link resumes its review.
    await ManageRegistrationAccreditationPage.open(managePath)
    await expect(
      ManageRegistrationAccreditationPage.changeRequestsType('tonnage-draft')
    ).toHaveText('Upgrade tonnage')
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
    ).toHaveText('Upgrade tonnage')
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
    await expect(InYearChangeApplicationPage.sitesHeading).toHaveText(
      'Tonnage band'
    )
    await expect(InYearChangeApplicationPage.sites).toBeElementsArrayOfSize(1)
    await expect(InYearChangeApplicationPage.sites[0]).toHaveText(
      expect.stringContaining(BAND_LABELS.UpTo5000)
    )
    await expect(InYearChangeApplicationPage.sites[0]).toHaveText(
      expect.stringContaining(`Current tonnage band: ${BAND_LABELS.UpTo500}`)
    )
    await expect(InYearChangeApplicationPage.requestTypes[0]).toHaveText(
      'Upgrade tonnage'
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
    ).toBe('Upgrade tonnage')
    await expect(ChangeRequestsPage.rows).toBeElementsArrayOfSize(1)
    await expect(ChangeRequestsPage.typeCells).toBeElementsArrayOfSize(1)
    await expect(ChangeRequestsPage.typeCells[0]).toHaveText('Upgrade tonnage')
    const [itemId] = await ChangeRequestsPage.rowItemIds()
    // Its Requested change is the band asked for.
    await expect(ChangeRequestsPage.requestedBand(itemId)).toHaveText(
      BAND_LABELS.UpTo5000
    )

    // Its page shows the in-year change reference case management gave it
    // (new references have a 4-digit sequence).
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
      BAND_LABELS[TOP_BAND_ORG.band]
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

  // AC17: an accreditation with no band recorded (only seed data or hand
  // edits: a real application cannot be submitted without one) is upgraded as
  // if on the lowest band, with a banner saying so.
  describe('with no tonnage band recorded', () => {
    // The band org 50047 had before the test took it away (undefined until
    // then), for `after` to put back.
    let bandBefore

    before(async () => {
      bandBefore = await setAccreditationTonnageBand(
        ASSUMED_BAND_ORG.applicationId,
        null
      )
    })

    after(async () => {
      if (bandBefore !== undefined) {
        await setAccreditationTonnageBand(
          ASSUMED_BAND_ORG.applicationId,
          bandBefore
        )
      }
    })

    it('shows the band as the lowest, says so, and offers the bands above it', async () => {
      await followUpgradeTonnageLink(ASSUMED_BAND_ORG)
      await waitForPath(stepPath('band', ASSUMED_BAND_ORG))

      await expect(UpgradeTonnageBandPage.assumedBandBanner).toBeDisplayed()
      await expect(UpgradeTonnageBandPage.assumedBandBanner).toHaveText(
        expect.stringContaining(ASSUMED_BAND_NOTICE)
      )
      await expect(UpgradeTonnageBandPage.currentBand).toHaveText(
        `Your current tonnage is ${BAND_LABELS.UpTo500}`
      )
      expect(await UpgradeTonnageBandPage.bandValues()).toEqual([
        'UpTo5000',
        'UpTo10000',
        'Over10000'
      ])

      // The review page says so too, and charges from the lowest band.
      await UpgradeTonnageBandPage.chooseBand('UpTo5000')
      await waitForPath(stepPath('review', ASSUMED_BAND_ORG))
      await expect(UpgradeTonnageReviewPage.assumedBandBanner).toHaveText(
        expect.stringContaining(ASSUMED_BAND_NOTICE)
      )
      // £2,184 - £546 = £1,638, plus the admin fee.
      await expectReview({
        newBand: BAND_LABELS.UpTo5000,
        currentBand: BAND_LABELS.UpTo500,
        total: '£1,738.00'
      })
    })
  })
})

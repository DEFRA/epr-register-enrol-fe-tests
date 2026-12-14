import { browser, expect } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import CmChangeValidFromPage from 'page-objects/cm-change-valid-from.page'
import CmConfirmContactPage from 'page-objects/cm-confirm-contact.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import UpdateOverseasSitePage from 'page-objects/update-overseas-site.page'
import WithdrawOverseasSitePage from 'page-objects/withdraw-overseas-site.page'

import {
  WORK_ITEM_STATES,
  approveWorkItem,
  confirmApplicantContact,
  dulyMakeWorkItem,
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'
import { getAccreditationChanges } from '../../helpers/case-management.js'
import { changeValidFromDate } from '../../helpers/monorepo-case-management.js'
import { assertDeclarationContent } from '../../helpers/declaration.js'
import {
  WITHDRAW_OVERSEAS_SITE_TYPE_ID as WITHDRAW,
  clearChangeRequests,
  discardOverseasSitesSnapshot,
  markOverseasSiteWithdrawn,
  orsWorkItemsFor,
  resetOverseasSites,
  setOverseasSiteCountry,
  skipUnlessMonorepoRun
} from '../../helpers/monorepo.js'
import { signInAsOperator } from '../../helpers/monorepo-journey.js'
import { reportDetails } from '../../helpers/report-step.js'
import { requireStage } from '../../helpers/require-stage.js'
import { readSeededYear } from '../../helpers/seeded-year.js'
import { waitForPath } from '../../helpers/wait-for-url.js'
import {
  INTERIM,
  MANAGE_PATH,
  MATERIAL,
  ORGANISATION_ID,
  ORGANISATION_NAME,
  ORS,
  OVERSEAS_SITES_PATH,
  accreditationApplicationId,
  changeRequestPath
} from '../../fixtures/in-year-update-org.js'

// Runs only against the DEFRA/epr-register-enrol monorepo's local stack:
// npm run test:monorepo (wdio.monorepo.conf.js). Never in CI.
//
// RA-676: an operator withdraws accredited ORSs from their accreditation.
// Org 50025: ORSs A (two interim sites), B and E accredited; C and D
// registered.
//
//   1 AC01/AC02  every free approved ORS has a red Withdraw link and no
//                registered ORS has one; A's confirmation asks for it, sums
//                up the ORS and the interim sites that go with it, warns
//                about PERNs and says the ORS stays on the registration;
//                Cancel goes back
//   2            withdrawing A puts it in the request ("Accreditation: ORS
//                withdraw", nothing to pay) and A shows Draft with
//                View, and no Change or Withdraw
//   3            withdrawing B too, then taking B's withdrawal out again
//   4 AC06       submit: no payment page, straight to the confirmation, with
//                A's reference and the text that a regulator will assess it
//   5 AC04       A is pending, and reads only Submitted until the regulator
//                decides; E can still be withdrawn
//   6            case management raised one free ORS withdrawal work item
//   6a RA-812    the regulator duly makes it (no payment date, RA-813) and
//                approves it with a valid to date, which goes straight on to
//                Confirm applicant contact;
//                changes the date before contacting the applicant, then
//                confirms contact: the operator's request shows Granted,
//                valid to the changed date, with no valid from date (AC07)
//   7 Q9         a withdrawn ORS (B, put in the state a granted withdrawal
//                leaves it in) is Registered, and is added again through the
//                normal journey: its old answers are filled in and editable,
//                and the request is charged for it
//   8 Q9         a withdrawn ORS outside the EU and OECD keeps its country, but
//                its BES evidence is not kept: it is asked for again
//  10 RA-667     a withdrawn ORS (A) keeps its interim sites: the Manage ORS
//                list shows it Registered with both, as they were
//
// The run first deletes 50025's change requests and the case management work
// items and submissions they raised, so it can be run again and again.
// RA-812 grants A's withdrawal, the Q9 tests change B and the RA-667 test
// withdraws A again; `after` puts both back. The decision is made and
// confirmed here (RA-812); mgmt-tests' ra-676 and ra-812 specs cover its pages
// in depth. The tests share one request and run in order:
// each skips when the one before did not get as far as it needs. Never run it
// at the same time as the other specs on org 50025.

const IN_YEAR_CHANGE_REFERENCE = /^IYC-ORS-\d{4}-\d{4,5}$/
const SUBMISSION_REFERENCE = /^SUB-\d{4}-\d{4,}$/

// As the operator's request page shows it (date-fns 'd MMM yyyy').
function shownAsOperatorDate(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number)
  const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
  return `${day} ${months[month - 1]} ${year}`
}

// A yyyy-MM-dd date as a Date on the runner's calendar, for the date inputs.
function localDate(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(year, month - 1, day)
}

// Case management pushes a status change in the background once it has
// recorded it, so the operator side catches up shortly afterwards.
const PUSH_TIMEOUT = 30000

describe('RA-676: withdraw an accredited ORS from the accreditation @monorepo', () => {
  const progress = {}
  let applicationId
  let year

  async function resetOrganisation() {
    const cleared = await clearChangeRequests({
      organisationId: ORGANISATION_ID
    })
    const { sites, ...reset } = await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [ORS.a.siteId, ORS.b.siteId, ORS.e.siteId]
    })
    reportDetails(`Reset organisation ${ORGANISATION_ID}`, {
      ...cleared,
      ...reset,
      names: sites.map((s) => s.siteName)
    })
  }

  async function openRequests() {
    await browser.url(`${MANAGE_PATH}/change-application`)
    await waitForPath('/change-application')
  }

  async function openWithdraw(site) {
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.withdrawSite(site.siteId)
    await waitForPath(`/withdraw/${site.siteId}`)
  }

  before(function () {
    skipUnlessMonorepoRun(this)
  })

  before(async () => {
    await resetOrganisation()
    await browser.deleteCookies()
    await signInAsOperator()
    year = await readSeededYear({
      managePath: MANAGE_PATH,
      organisationName: ORGANISATION_NAME,
      material: MATERIAL
    })
    applicationId = accreditationApplicationId(year)
  })

  after(async () => {
    // Puts A and B back after the withdrawals above, then drops the snapshot.
    await resetOrganisation()
    await discardOverseasSitesSnapshot(ORGANISATION_ID)
  })

  it('AC01/AC02: A offers Withdraw, and its confirmation says what happens', async () => {
    await browser.url(OVERSEAS_SITES_PATH)
    for (const site of [ORS.a, ORS.b, ORS.e]) {
      await expect(
        ManageOverseasSitesPage.withdrawSiteLink(site.siteId)
      ).toBeDisplayed()
    }
    // A registered ORS is added, not withdrawn.
    for (const site of [ORS.c, ORS.d]) {
      await expect(
        ManageOverseasSitesPage.withdrawSiteLink(site.siteId)
      ).not.toExist()
    }

    await ManageOverseasSitesPage.withdrawSite(ORS.a.siteId)
    await waitForPath(`/withdraw/${ORS.a.siteId}`)
    const page = WithdrawOverseasSitePage
    await expect(page.pageHeading).toHaveText(
      `Are you sure you want to withdraw ${ORS.a.siteName} from your accreditation?`
    )
    await expect(page.siteValue).toHaveText(`${ORS.a.orsId} ${ORS.a.siteName}`)
    await expect(page.addressValue).toBeDisplayed()
    await expect(page.interimSites).toBeElementsArrayOfSize(2)
    await expect(page.interimSite(INTERIM.gdynia.siteId)).toHaveText(
      expect.stringContaining(INTERIM.gdynia.siteName)
    )
    await expect(page.interimSite(INTERIM.szczecin.siteId)).toHaveText(
      expect.stringContaining(INTERIM.szczecin.siteName)
    )
    await expect(page.warning).toHaveText(
      expect.stringContaining(
        'If you withdraw this overseas reprocessing site (ORS), you will not be able to issue PERNs for any packaging waste that you export to it.'
      )
    )
    await expect(page.whatElseHeading).toHaveText(
      'What else will happen if you withdraw this ORS'
    )
    await expect(page.withdrawnBullet).toHaveText(
      `will be withdrawn from your ${year} accreditation for ${MATERIAL.toLowerCase()}, along with the 2 interim sites`
    )
    await expect(page.staysOnRegistration).toHaveText(
      'will stay on your registration so that you can still export to it'
    )
    await expect(page.addBackLater).toHaveText(
      'You can apply to add it back to your accreditation at a later date if you need to.'
    )
    await expect(page.withdrawButton).toHaveText(
      'Withdraw site from accreditation'
    )

    // Cancel changes nothing.
    await page.cancel()
    await waitForPath('/overseas-sites')
    await expect(
      ManageOverseasSitesPage.viewRequestLink(ORS.a.siteId)
    ).not.toExist()
    await expect(
      ManageOverseasSitesPage.withdrawSiteLink(ORS.a.siteId)
    ).toBeDisplayed()
    progress.confirm = true
  })

  it('Withdrawing A puts it in the request, free, and holds A in progress', async function () {
    requireStage(this, progress, 'confirm')
    await openWithdraw(ORS.a)
    await WithdrawOverseasSitePage.withdraw()
    await waitForPath('/change-application')

    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      1
    )
    await expect(AccreditationRequestsPage.requestType(ORS.a.orsId)).toHaveText(
      'Withdraw approved ORS'
    )
    await expect(AccreditationRequestsPage.chargeInset).not.toExist()

    await browser.url(OVERSEAS_SITES_PATH)
    // RA-876: "View change application", to the draft submission page.
    await expect(
      ManageOverseasSitesPage.viewRequestLink(ORS.a.siteId)
    ).toHaveAttribute('href', expect.stringMatching(/\/change-application$/))
    await expect(
      ManageOverseasSitesPage.changeSiteLink(ORS.a.siteId)
    ).not.toExist()
    await expect(
      ManageOverseasSitesPage.withdrawSiteLink(ORS.a.siteId)
    ).not.toExist()
    // RA-876: it keeps its own status.
    await expect(ManageOverseasSitesPage.orsStatusTag(ORS.a.siteId)).toHaveText(
      'Approved'
    )
    progress.a = true
  })

  it("Withdraws B as well, then takes B's withdrawal out of the request", async function () {
    requireStage(this, progress, 'a')
    await openWithdraw(ORS.b)
    await WithdrawOverseasSitePage.withdraw()
    await waitForPath('/change-application')
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      2
    )

    await AccreditationRequestsPage.removeRequest(ORS.b.orsId)
    await waitForPath('/change-application')
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      1
    )
    await expect(
      AccreditationRequestsPage.requestRow(ORS.b.orsId)
    ).not.toExist()

    // B is free again, and still approved.
    await browser.url(OVERSEAS_SITES_PATH)
    await expect(
      ManageOverseasSitesPage.withdrawSiteLink(ORS.b.siteId)
    ).toBeDisplayed()
    progress.ready = true
  })

  it('AC06: submits the request: nothing to pay, so no payment page', async function () {
    requireStage(this, progress, 'ready')
    await openRequests()
    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')
    await assertDeclarationContent(SubmitApplicationPage)
    await SubmitApplicationPage.submitApplication()
    await waitForPath('/submitted')

    await expect(UpdateOverseasSitePage.submittedPanel).toHaveText(
      expect.stringContaining('In-year change application submitted')
    )
    // RA-659: the submission's one reference.
    await expect(UpdateOverseasSitePage.submittedReference).toHaveText(
      SUBMISSION_REFERENCE
    )
    await expect(UpdateOverseasSitePage.submittedNext).toHaveText(
      'Your in-year change application will be assessed by your regulator. Your regulator will contact you to confirm their determination or to ask for more information.'
    )

    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      applicationId
    )
    // One request: the before hook cleared 50025's earlier ones.
    expect(requests).toHaveLength(1)
    const [request] = requests
    expect(request.status).toBe('Submitted')
    expect(request.charge.totalPence).toBe(0)
    expect(request.sites).toHaveLength(1)
    expect(request.sites[0].orsId).toBe(ORS.a.orsId)
    expect(request.sites[0].changeType).toBe(WITHDRAW)
    expect(request.sites[0].caseManagementReference).toMatch(
      IN_YEAR_CHANGE_REFERENCE
    )
    progress.itemId = request.sites[0].itemId
    progress.submitted = true
  })

  it('AC04: A shows only View change application until the regulator decides; E can still be withdrawn', async function () {
    requireStage(this, progress, 'submitted')
    await browser.url(OVERSEAS_SITES_PATH)
    // RA-876: A keeps its own status; the withdrawal is free, so paid, and
    // its one action goes to the In-year change applications list filtered
    // to its reference.
    await expect(ManageOverseasSitesPage.orsStatusTag(ORS.a.siteId)).toHaveText(
      'Approved'
    )
    await expect(
      ManageOverseasSitesPage.viewRequestLink(ORS.a.siteId)
    ).toHaveAttribute(
      'href',
      expect.stringMatching(/\/change-requests\?reference=.+$/)
    )
    await expect(
      ManageOverseasSitesPage.withdrawSiteLink(ORS.a.siteId)
    ).not.toExist()
    await expect(
      ManageOverseasSitesPage.changeSiteLink(ORS.a.siteId)
    ).not.toExist()
    await expect(
      ManageOverseasSitesPage.withdrawSiteLink(ORS.e.siteId)
    ).toBeDisplayed()

    // The confirmation of a held ORS is not offered: back to the list.
    await browser.url(
      `${changeRequestPath(applicationId)}/withdraw/${ORS.a.siteId}`
    )
    await waitForPath('/overseas-sites')
  })

  it('Case management: one free ORS withdrawal work item', async function () {
    requireStage(this, progress, 'submitted')
    const workItems = await browser.waitUntil(
      async () => {
        const items = await orsWorkItemsFor({ organisationId: ORGANISATION_ID })
        return items.length > 0 ? items : false
      },
      {
        timeout: 30000,
        timeoutMsg: 'Case management raised no work item for the withdrawal'
      }
    )
    reportDetails('Work items', workItems)

    expect(workItems).toHaveLength(1)
    const [workItem] = workItems
    expect(workItem.typeId).toBe(WITHDRAW)
    expect(Number(workItem.siteId)).toBe(ORS.a.siteId)
    expect(workItem.chargePence).toBe(0)
    expect(workItem.applicationReference).toMatch(IN_YEAR_CHANGE_REFERENCE)
    progress.workItemId = workItem.id
  })

  // RA-812. Fixed days of the accreditation year: the regulator may date a
  // withdrawal anywhere in it.
  const validTo = () => `${year}-09-15`
  const changedValidTo = () => `${year}-09-30`

  async function openWorkItem() {
    await CmWorkItemPage.open(progress.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
  }

  async function currentItem() {
    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      applicationId
    )
    return requests
      .flatMap((r) => r.sites)
      .find((s) => s.itemId === progress.itemId)
  }

  it('RA-812 AC04: the regulator approves it with a valid to date and goes straight on to Confirm applicant contact', async function () {
    requireStage(this, progress, 'submitted')
    expect(progress.workItemId).toBeTruthy()
    await signInToCaseManagement()
    await openWorkItem()
    await dulyMakeWorkItem({ paymentDate: null })
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.dulyMade)

    await openWorkItem()
    await approveWorkItem({
      note: 'RA-812 e2e: the withdrawal is in order.',
      effectiveDate: validTo(),
      expectLanding: 'confirm-contact'
    })

    // Cancel goes back to the work item, still awaiting contact.
    await CmConfirmContactPage.cancel()
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.approved)
    await expect(CmWorkItemPage.pendingContactBanner).toBeDisplayed()
    progress.approvalPending = true
  })

  it('RA-812 AC11: the regulator changes the valid to date before contacting the applicant', async function () {
    requireStage(this, progress, 'approvalPending')
    await openWorkItem()
    await expect(CmChangeValidFromPage.link).toHaveText(
      expect.stringContaining('Change valid to date')
    )
    await changeValidFromDate({
      validFrom: localDate(changedValidTo()),
      reason: 'RA-812 e2e: the operator asked for a later date.'
    })
    const [y, m, d] = changedValidTo().split('-')
    await expect(CmWorkItemPage.flashBanner).toHaveText(
      expect.stringContaining('Updated')
    )
    await expect(CmWorkItemPage.flashBanner).toHaveText(
      expect.stringContaining(`Valid to date updated to ${d}/${m}/${y}`)
    )
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.approved)
    progress.changed = true
  })

  it('RA-812 AC07: once contact is confirmed the operator sees it Granted, valid to the changed date', async function () {
    requireStage(this, progress, 'changed')
    await openWorkItem()
    await confirmApplicantContact()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.granted)
    await expect(CmChangeValidFromPage.link).not.toBeExisting()

    let item
    await browser.waitUntil(
      async () => {
        item = await currentItem()
        return item?.status === 'Approved'
      },
      {
        timeout: PUSH_TIMEOUT,
        interval: 500,
        timeoutMsg: "A's withdrawal never reached Approved"
      }
    )
    reportDetails('Operator backend: item Approved', item)
    expect(String(item.validTo).slice(0, 10)).toBe(changedValidTo())
    expect(item.validFrom ?? null).toBeNull()

    await browser.url(`${MANAGE_PATH}/change-requests/${progress.itemId}`)
    await waitForPath(`/change-requests/${progress.itemId}`)
    await expect(ChangeRequestDetailPage.statusTag).toHaveText('Granted')
    await expect(ChangeRequestDetailPage.requestValidTo).toHaveText(
      shownAsOperatorDate(changedValidTo())
    )
    await expect(ChangeRequestDetailPage.requestValidFrom).toHaveText(
      'Not applicable'
    )
  })

  it('Q9: a withdrawn ORS is Registered, and is added again with its answers editable and a fee to pay', async function () {
    requireStage(this, progress, 'submitted')
    await markOverseasSiteWithdrawn({
      organisationId: ORGANISATION_ID,
      siteId: ORS.b.siteId
    })

    await browser.url(OVERSEAS_SITES_PATH)
    await expect(ManageOverseasSitesPage.orsStatusTag(ORS.b.siteId)).toHaveText(
      'Registered'
    )
    // A registered ORS is added, not withdrawn or changed.
    await expect(
      ManageOverseasSitesPage.withdrawSiteLink(ORS.b.siteId)
    ).not.toExist()
    await expect(
      ManageOverseasSitesPage.addToAccreditationButton(ORS.b.siteId)
    ).toBeDisplayed()

    await ManageOverseasSitesPage.addToAccreditation(ORS.b.siteId)
    await waitForPath(`/add/${ORS.b.siteId}`)

    // Its old answers are filled in, and none is locked: each has a Change.
    await expect(AddToAccreditationPage.rowValue('coordinates')).toHaveText(
      expect.stringContaining('41.1579')
    )
    for (const row of ['location', 'coordinates', 'recycling-operation']) {
      await expect(AddToAccreditationPage.rowAction(row)).toBeDisplayed()
      await expect(AddToAccreditationPage.rowAction(row)).toHaveText(
        expect.stringContaining('Change')
      )
    }

    await AddToAccreditationPage.continue()
    await waitForPath('/change-application')
    await expect(AccreditationRequestsPage.requestType(ORS.b.orsId)).toHaveText(
      'Add registered ORS to accreditation'
    )
    // The normal, charged add journey: £328.00 for the one ORS.
    await expect(AccreditationRequestsPage.chargeEach).toHaveText(
      expect.stringContaining('£328.00')
    )
    await expect(AccreditationRequestsPage.chargeTotal).toHaveText(
      expect.stringContaining('£328.00')
    )
  })

  it('Q9: a withdrawn ORS outside the EU and OECD keeps its country but is asked for BES evidence again', async function () {
    requireStage(this, progress, 'submitted')
    // Clears the previous test's add request for B, then puts B outside the EU
    // and OECD, as a withdrawal leaves it. A withdrawal clears the ORS's BES
    // evidence (descoped pending design), so the add journey asks for it again.
    await clearChangeRequests({ organisationId: ORGANISATION_ID })
    await setOverseasSiteCountry({
      organisationId: ORGANISATION_ID,
      siteId: ORS.b.siteId,
      country: 'India',
      conditionsOfExport: false
    })
    await browser.url(OVERSEAS_SITES_PATH)

    await ManageOverseasSitesPage.addToAccreditation(ORS.b.siteId)
    await waitForPath(`/add/${ORS.b.siteId}`)

    // No held BES file: the evidence is asked for again.
    await expect(AddToAccreditationPage.rowMissingTag('bes-evidence')).toExist()
    await expect(AddToAccreditationPage.rowValue('location')).toHaveText(
      expect.stringContaining('India')
    )
  })

  // F14: B is in Portugal (EU), so no BES evidence is asked for. Changing its
  // country to India in the add journey leaves the stored EU flags as they
  // are, so only the request's country can make the evidence required.
  it('Q9: changing the country to one outside the EU and OECD on the re-add asks for BES evidence', async function () {
    requireStage(this, progress, 'submitted')
    await clearChangeRequests({ organisationId: ORGANISATION_ID })
    await setOverseasSiteCountry({
      organisationId: ORGANISATION_ID,
      siteId: ORS.b.siteId,
      country: 'Portugal',
      isEu: true,
      isOecd: true
    })
    await markOverseasSiteWithdrawn({
      organisationId: ORGANISATION_ID,
      siteId: ORS.b.siteId
    })
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.addToAccreditation(ORS.b.siteId)
    await waitForPath(`/add/${ORS.b.siteId}`)
    await expect(
      AddToAccreditationPage.rowMissingTag('bes-evidence')
    ).not.toExist()

    await AddToAccreditationPage.rowAction('location').click()
    await AddOrsSiteLocationPage.countryInput.waitForDisplayed()
    await AddOrsSiteLocationPage.countryInput.click()
    await browser.keys(['Control', 'a'])
    await browser.keys('India')
    await $('[role="option"]').waitForDisplayed()
    await browser.keys('Enter')
    await AddOrsSiteLocationPage.continue()
    await waitForPath(`/add/${ORS.b.siteId}`)

    await expect(AddToAccreditationPage.rowValue('location')).toHaveText(
      expect.stringContaining('India')
    )
    await expect(AddToAccreditationPage.rowMissingTag('bes-evidence')).toExist()
  })

  // RA-667: a withdrawal leaves the ORS's interim sites alone, so the
  // registered row lists them as they were, ready for a re-add.
  it('RA-667: a withdrawn ORS keeps its active interim sites', async function () {
    requireStage(this, progress, 'submitted')
    await clearChangeRequests({ organisationId: ORGANISATION_ID })
    await markOverseasSiteWithdrawn({
      organisationId: ORGANISATION_ID,
      siteId: ORS.a.siteId
    })

    await browser.url(OVERSEAS_SITES_PATH)
    await expect(ManageOverseasSitesPage.orsStatusTag(ORS.a.siteId)).toHaveText(
      'Registered'
    )
    await expect(
      ManageOverseasSitesPage.interimSiteDisclosureSummary(ORS.a.siteId)
    ).toHaveText(expect.stringContaining('Interim sites (2)'))
    expect(
      await ManageOverseasSitesPage.interimSiteIdsIn(ORS.a.siteId)
    ).toEqual([String(INTERIM.gdynia.siteId), String(INTERIM.szczecin.siteId)])
  })
})

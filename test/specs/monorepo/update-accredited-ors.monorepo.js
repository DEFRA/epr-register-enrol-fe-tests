import { browser, expect } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage, { PAYMENT_OPTIONS } from 'page-objects/pay.page'
import UpdateOverseasSitePage from 'page-objects/update-overseas-site.page'

import { getAccreditationChanges } from '../../helpers/case-management.js'
import { assertDeclarationContent } from '../../helpers/declaration.js'
import {
  ADD_OVERSEAS_SITE_TYPE_ID as ADD,
  UPDATE_OVERSEAS_SITE_TYPE_ID as UPDATE,
  clearChangeRequests,
  discardOverseasSitesSnapshot,
  orsWorkItemsFor,
  resetOverseasSites,
  skipUnlessMonorepoRun
} from '../../helpers/monorepo.js'
import { signInAsOperator } from '../../helpers/monorepo-journey.js'
import { reportDetails, reportStep } from '../../helpers/report-step.js'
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
// RA-682: an operator changes the details of accredited ORSs, and their
// interim sites, as in-year changes, and adds a registered ORS in the same
// request. Org 50025: ORSs A (two interim sites), B and E accredited; C and D
// registered.
//
//   1 AC01/AC02  change A's name and contact; the locked fields have no Change
//                link and country and coordinates are read-only inputs;
//                changing A again keeps one request row
//   2            change B's town: two "ORS update" rows and nothing to pay
//   3            add registered C: three rows, charged for one ORS
//   4 AC04       on A, change one interim site, remove the other and add one
//   5            remove B's update, then change B again
//   6 AC05/AC06  submit: the payment page, for C alone
//   7 AC03       A, B and C are pending; D can still be added, E changed
//     RA-667     A's request detail page lists its interim site changes,
//                tagged; B's says it makes none
//   8            case management raised two ORS update work items and one
//                add-ORS work item, all under the request's id and one SUB
//                reference
//   9 AC05       an interim-only change to E is free: straight to the
//                confirmation, no payment page
//
// The run first deletes 50025's change requests and the case management work
// items and submissions they raised, so it can be run again and again. Nothing
// here is approved, so the seeded ORSs never change. review-ors-update does
// grant a change to A, and puts A and B back in its `after` hook; if a run of
// it is killed before that hook, this run puts them back instead (see
// resetOverseasSites). The tests share one
// request and run in order: each skips when the one before did not get as far
// as it needs.

const IN_YEAR_CHANGE_REFERENCE = /^IYC-ORS-\d{4}-\d{5}$/
const SUBMISSION_REFERENCE = /^SUB-\d{4}-\d{4,}$/

describe('RA-682: change accredited ORSs alongside adding one @monorepo', () => {
  const progress = {}
  let applicationId

  async function openDetails(site) {
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.changeSite(site.siteId)
    await waitForPath(`/update/${site.siteId}`)
  }

  async function openRequests() {
    await browser.url(`${MANAGE_PATH}/change-application`)
    await waitForPath('/change-application')
  }

  before(function () {
    skipUnlessMonorepoRun(this)
  })

  before(async () => {
    const cleared = await clearChangeRequests({
      organisationId: ORGANISATION_ID
    })
    // Restores only what a killed review-ors-update run left; nothing here is
    // granted, so there is no snapshot to keep.
    const { sites, ...reset } = await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [ORS.a.siteId, ORS.b.siteId]
    })
    await discardOverseasSitesSnapshot(ORGANISATION_ID)
    reportDetails(`Cleared organisation ${ORGANISATION_ID}`, {
      ...cleared,
      ...reset,
      names: sites.map((s) => s.siteName)
    })
    await browser.deleteCookies()
    await signInAsOperator()
    const year = await readSeededYear({
      managePath: MANAGE_PATH,
      organisationName: ORGANISATION_NAME,
      material: MATERIAL
    })
    applicationId = accreditationApplicationId(year)
  })

  it("AC01/AC02: changes A's name and contact, with its locked fields locked", async () => {
    await openDetails(ORS.a)
    await expect(UpdateOverseasSitePage.statusTag).toHaveText('Approved')
    for (const locked of [
      'coordinates',
      'recycling-operation',
      'basel-codes',
      'bes-evidence'
    ]) {
      await expect(UpdateOverseasSitePage.rowValue(locked)).toExist()
      await expect(UpdateOverseasSitePage.rowAction(locked)).not.toExist()
    }
    // Conditions of export applies only to steel and aluminium; this org is Plastic.
    await expect(
      UpdateOverseasSitePage.rowValue('conditions-of-export')
    ).not.toExist()

    await reportStep(
      'Location: country and coordinates are read-only',
      async () => {
        await UpdateOverseasSitePage.openRowAction('location')
        await waitForPath(`/update/${ORS.a.siteId}/details/location`)
        await expect(UpdateOverseasSitePage.input('country')).toHaveValue(
          'Poland'
        )
        await expect(UpdateOverseasSitePage.input('country')).toHaveAttribute(
          'readonly'
        )
        await expect(
          UpdateOverseasSitePage.input('coordinates')
        ).toHaveAttribute('readonly')
        // Saved unchanged: the read-only values are shown but not sent.
        await UpdateOverseasSitePage.continue()
        await waitForPath(`/update/${ORS.a.siteId}`)
      }
    )

    await reportStep('Name and contact', async () => {
      await UpdateOverseasSitePage.openRowAction('site-name')
      await UpdateOverseasSitePage.fill({ siteName: 'Gdansk Recycling' })
      await UpdateOverseasSitePage.continue()
      await waitForPath(`/update/${ORS.a.siteId}`)
      await expect(UpdateOverseasSitePage.successBanner).toHaveText(
        expect.stringContaining('Site name updated.')
      )
      await UpdateOverseasSitePage.openRowAction('contact-email')
      await UpdateOverseasSitePage.fill({
        contactName: 'Ola Nowak',
        contactEmail: 'ola.nowak@example.com'
      })
      await UpdateOverseasSitePage.continue()
      await waitForPath(`/update/${ORS.a.siteId}`)
    })

    await expect(UpdateOverseasSitePage.statusTag).toHaveText('Draft')
    await expect(UpdateOverseasSitePage.rowValue('site-name')).toHaveText(
      'Gdansk Recycling'
    )
    await expect(UpdateOverseasSitePage.rowValue('contact-name')).toHaveText(
      'Ola Nowak'
    )

    await openRequests()
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      1
    )
    await expect(AccreditationRequestsPage.requestType(ORS.a.orsId)).toHaveText(
      'Update approved ORS'
    )
    progress.a = true
  })

  it("Changes B's town: two ORS updates and nothing to pay", async function () {
    requireStage(this, progress, 'a')
    await openDetails(ORS.b)
    await UpdateOverseasSitePage.openRowAction('location')
    await UpdateOverseasSitePage.fill({ townOrCity: 'Vila Nova de Gaia' })
    await UpdateOverseasSitePage.continue()
    await waitForPath(`/update/${ORS.b.siteId}`)
    await UpdateOverseasSitePage.saveAndContinue()
    await waitForPath('/change-application')

    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      2
    )
    await expect(AccreditationRequestsPage.requestType(ORS.b.orsId)).toHaveText(
      'Update approved ORS'
    )
    await expect(AccreditationRequestsPage.chargeInset).not.toExist()
    progress.b = true
  })

  it('Adds registered C in the same request: charged for one ORS', async function () {
    requireStage(this, progress, 'b')
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.addToAccreditation(ORS.c.siteId)
    await waitForPath(`/add/${ORS.c.siteId}`)
    await AddToAccreditationPage.continue()
    await waitForPath('/change-application')

    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      3
    )
    await expect(AccreditationRequestsPage.requestType(ORS.c.orsId)).toHaveText(
      'Add registered ORS to accreditation'
    )
    // Only the new ORS is charged; the updates show "-".
    await expect(
      AccreditationRequestsPage.requestCharge(ORS.c.orsId)
    ).toHaveText('£328.00')
    for (const update of [ORS.a, ORS.b]) {
      await expect(
        AccreditationRequestsPage.requestCharge(update.orsId)
      ).toHaveText('-')
    }
    await expect(AccreditationRequestsPage.chargeTotal).toHaveText('£328.00')
    progress.c = true
  })

  it("AC04: changes, removes and adds A's interim sites", async function () {
    requireStage(this, progress, 'c')
    await openDetails(ORS.a)
    const gdynia = `interim-${INTERIM.gdynia.siteId}`
    const szczecin = `interim-${INTERIM.szczecin.siteId}`

    await UpdateOverseasSitePage.changeInterim(gdynia)
    await expect(UpdateOverseasSitePage.input('country')).toHaveAttribute(
      'readonly'
    )
    await UpdateOverseasSitePage.fill({ siteName: 'Gdynia Port Hub' })
    await UpdateOverseasSitePage.continue()
    await waitForPath(`/update/${ORS.a.siteId}`)

    await UpdateOverseasSitePage.removeInterim(szczecin)
    await waitForPath(`/update/${ORS.a.siteId}`)

    await UpdateOverseasSitePage.newInterimSite({
      siteName: 'Krakow Depot',
      country: 'Poland',
      codes: ['R13']
    })
    await waitForPath(`/update/${ORS.a.siteId}`)

    await expect(UpdateOverseasSitePage.interimState(gdynia)).toHaveText(
      'Changed'
    )
    await expect(UpdateOverseasSitePage.interimLine(gdynia)).toHaveText(
      expect.stringContaining('Gdynia Port Hub')
    )
    await expect(UpdateOverseasSitePage.interimState(szczecin)).toHaveText(
      'To be removed'
    )
    await expect(UpdateOverseasSitePage.interimRows).toBeElementsArrayOfSize(3)

    // RA-667: Undo only on a change, Add on a removed site, Change | Remove on
    // an added one.
    const krakow = await UpdateOverseasSitePage.addedInterimKey('Krakow Depot')
    await expect(
      UpdateOverseasSitePage.interimAction(gdynia, 'undo')
    ).toHaveText(expect.stringContaining('Undo'))
    await expect(
      UpdateOverseasSitePage.interimAction(szczecin, 'restore')
    ).toHaveText(expect.stringContaining('Add'))
    await expect(
      UpdateOverseasSitePage.interimAction(szczecin, 'undo')
    ).not.toExist()
    await expect(
      UpdateOverseasSitePage.interimAction(krakow, 'change')
    ).toExist()
    await expect(
      UpdateOverseasSitePage.interimAction(krakow, 'remove')
    ).toHaveText(expect.stringContaining('Remove'))
    await expect(
      UpdateOverseasSitePage.interimAction(krakow, 'undo')
    ).not.toExist()

    // Add puts the removed site back; it is then removed again for the rest
    // of the run.
    await UpdateOverseasSitePage.restoreInterim(szczecin)
    await waitForPath(`/update/${ORS.a.siteId}`)
    await expect(UpdateOverseasSitePage.interimState(szczecin)).not.toExist()
    await UpdateOverseasSitePage.removeInterim(szczecin)
    await waitForPath(`/update/${ORS.a.siteId}`)

    // Remove takes an added site out entirely.
    await UpdateOverseasSitePage.newInterimSite({
      siteName: 'Lodz Depot',
      country: 'Poland',
      codes: ['R12']
    })
    await waitForPath(`/update/${ORS.a.siteId}`)
    await expect(UpdateOverseasSitePage.interimRows).toBeElementsArrayOfSize(4)
    await UpdateOverseasSitePage.removeInterim(
      await UpdateOverseasSitePage.addedInterimKey('Lodz Depot')
    )
    await waitForPath(`/update/${ORS.a.siteId}`)
    await expect(UpdateOverseasSitePage.interimRows).toBeElementsArrayOfSize(3)

    await openRequests()
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      3
    )
    progress.interim = true
  })

  it("Removes B's update from the request, then changes B again", async function () {
    requireStage(this, progress, 'interim')
    await openRequests()
    await AccreditationRequestsPage.removeRequest(ORS.b.orsId)
    await waitForPath('/change-application')
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      2
    )
    await expect(AccreditationRequestsPage.chargeTotal).toHaveText('£328.00')

    await openDetails(ORS.b)
    await expect(UpdateOverseasSitePage.statusTag).toHaveText('Approved')
    await UpdateOverseasSitePage.openRowAction('location')
    await UpdateOverseasSitePage.fill({ townOrCity: 'Vila Nova de Gaia' })
    await UpdateOverseasSitePage.continue()
    await waitForPath(`/update/${ORS.b.siteId}`)
    await openRequests()
    await expect(AccreditationRequestsPage.requestRows).toBeElementsArrayOfSize(
      3
    )
    progress.ready = true
  })

  it('AC05/AC06: submits the request, and pays for C alone', async function () {
    requireStage(this, progress, 'ready')
    await openRequests()
    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')
    await SubmitApplicationPage.submitApplication()
    // Reached only once case management has accepted both submissions.
    // A charged change asks how to pay (RA-600); bank transfer goes on to /bank-transfer.
    await waitForPath('/pay')
    await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
    await waitForPath('/bank-transfer')

    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      applicationId
    )
    // One request: the before hook cleared 50025's earlier ones.
    expect(requests).toHaveLength(1)
    const [request] = requests
    expect(request.status).toBe('Submitted')
    expect(request.sites).toHaveLength(3)
    for (const item of request.sites) {
      expect(item.caseManagementReference).toMatch(IN_YEAR_CHANGE_REFERENCE)
    }
    progress.requestId = request.requestId
    progress.itemIds = Object.fromEntries(
      request.sites.map((s) => [Number(s.siteId), s.itemId])
    )
    progress.submitted = true
    reportDetails(
      'Submitted',
      request.sites.map((s) => ({
        orsId: s.orsId,
        changeType: s.changeType,
        reference: s.caseManagementReference
      }))
    )
  })

  it('AC03: A, B and C are pending; D can still be added and E changed', async function () {
    requireStage(this, progress, 'submitted')
    await browser.url(OVERSEAS_SITES_PATH)
    for (const site of [ORS.a, ORS.b]) {
      await expect(
        ManageOverseasSitesPage.changeSiteLink(site.siteId)
      ).not.toExist()
    }
    await expect(ManageOverseasSitesPage.changeSiteLink(ORS.e.siteId)).toExist()
    await expect(
      ManageOverseasSitesPage.addToAccreditationButton(ORS.c.siteId)
    ).not.toExist()
    await expect(
      ManageOverseasSitesPage.addToAccreditationButton(ORS.d.siteId)
    ).toExist()

    await browser.url(
      `${changeRequestPath(applicationId)}/update/${ORS.a.siteId}`
    )
    await expect(UpdateOverseasSitePage.statusTag).toHaveText('Submitted')
    await expect(UpdateOverseasSitePage.pendingInset).toBeDisplayed()
    await expect(UpdateOverseasSitePage.rowAction('site-name')).not.toExist()
  })

  // RA-667: the request's interim site changes, not the ORS's interim sites.
  it("RA-667: A's request detail page lists its interim site changes, tagged", async function () {
    requireStage(this, progress, 'submitted')
    await browser.url(
      `${MANAGE_PATH}/change-requests/${progress.itemIds[ORS.a.siteId]}`
    )
    await waitForPath(`/change-requests/${progress.itemIds[ORS.a.siteId]}`)

    const changes = await ChangeRequestDetailPage.interimChanges()
    reportDetails("A's interim site changes", changes)
    expect(changes).toHaveLength(3)
    expect(changes.map((c) => c.tag)).toEqual([
      'Changed',
      'To be removed',
      'New'
    ])
    expect(changes[0].line).toContain('Gdynia Port Hub')
    expect(changes[1].line).toContain(INTERIM.szczecin.siteName)
    expect(changes[2].line).toContain('Krakow Depot')
    await expect(
      ChangeRequestDetailPage.interimSite(INTERIM.gdynia.siteId)
    ).not.toExist()
    await expect(ChangeRequestDetailPage.actions).toBeElementsArrayOfSize(0)

    await browser.url(
      `${MANAGE_PATH}/change-requests/${progress.itemIds[ORS.b.siteId]}`
    )
    await waitForPath(`/change-requests/${progress.itemIds[ORS.b.siteId]}`)
    await expect(ChangeRequestDetailPage.noInterimChanges).toHaveText(
      'This request makes no changes to interim sites.'
    )
  })

  it('Case management: two ORS update work items and one add-ORS work item', async function () {
    requireStage(this, progress, 'submitted')
    const workItems = await orsWorkItemsFor({ organisationId: ORGANISATION_ID })
    reportDetails('Work items', workItems)

    const bySite = Object.fromEntries(
      workItems.map((w) => [Number(w.siteId), w])
    )
    expect(workItems).toHaveLength(3)
    expect(bySite[ORS.c.siteId].typeId).toBe(ADD)
    expect(bySite[ORS.c.siteId].chargePence).toBeGreaterThan(0)
    // RA-681: case management names an update's ORS "approved" or
    // "registered" from its selected flag: A and B are approved ORSs. An
    // add's ORS is registered until the add is granted.
    expect(bySite[ORS.c.siteId].selected).toBe(false)
    for (const site of [ORS.a, ORS.b]) {
      expect(bySite[site.siteId].typeId).toBe(UPDATE)
      expect(bySite[site.siteId].chargePence).toBe(0)
      expect(bySite[site.siteId].selected).toBe(true)
    }
    // RA-767: one POST for the whole request, so one submission: every item
    // carries the request's own id, one SUB reference and the request's size.
    for (const workItem of workItems) {
      expect(workItem.operatorRequestId).toBe(progress.requestId)
      expect(workItem.submissionReference).toBe(
        workItems[0].submissionReference
      )
      expect(workItem.submissionSize).toBe(3)
    }
    expect(bySite[ORS.a.siteId].proposed.siteName).toBe('Gdansk Recycling')
    // Order-free: AC04 puts the removed site back and removes it again.
    expect([...bySite[ORS.a.siteId].interimSiteChanges].sort()).toEqual([
      'add',
      'change',
      'remove'
    ])
    expect(bySite[ORS.b.siteId].proposed.townOrCity).toBe('Vila Nova de Gaia')
    const references = workItems.map((w) => w.applicationReference)
    expect(new Set(references).size).toBe(3)
  })

  it('AC05: an interim-only change to E is free, so there is no payment page', async function () {
    requireStage(this, progress, 'submitted')
    await openDetails(ORS.e)
    await UpdateOverseasSitePage.newInterimSite({
      siteName: 'Turin Depot',
      country: 'Italy',
      codes: ['R12']
    })
    await waitForPath(`/update/${ORS.e.siteId}`)
    await UpdateOverseasSitePage.saveAndContinue()
    await waitForPath('/change-application')
    await expect(AccreditationRequestsPage.chargeInset).not.toExist()
    await AccreditationRequestsPage.continue()
    await waitForPath('/declaration')
    await assertDeclarationContent(SubmitApplicationPage)
    await SubmitApplicationPage.submitApplication()
    await waitForPath('/submitted')

    // AC06: informed the submission succeeded, under its submission reference.
    await expect(UpdateOverseasSitePage.submittedPanel).toHaveText(
      expect.stringContaining('Change application submitted')
    )
    await expect(UpdateOverseasSitePage.submittedReference).toHaveText(
      SUBMISSION_REFERENCE
    )
    await expect(UpdateOverseasSitePage.submittedNext).toHaveText(
      'A regulator will assess your application and email you when they’ve made their determination.'
    )
    await expect(UpdateOverseasSitePage.submittedNewOrs).not.toExist()

    // Case management may record the submission after the operator's page
    // has moved on, so wait for E's work item rather than read it once.
    const milano = await browser.waitUntil(
      async () => {
        const workItems = await orsWorkItemsFor({
          organisationId: ORGANISATION_ID
        })
        return workItems.find((w) => Number(w.siteId) === ORS.e.siteId)
      },
      {
        timeout: 30000,
        timeoutMsg: 'Case management raised no work item for E'
      }
    )
    expect(milano).toBeDefined()
    expect(milano.typeId).toBe(UPDATE)
    expect(milano.interimSiteChanges).toEqual(['add'])
  })
})

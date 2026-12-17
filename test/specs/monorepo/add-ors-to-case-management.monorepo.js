import { browser, expect } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import CmQueryPage from 'page-objects/cm-query.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import CmWorkItemReviewPage from 'page-objects/cm-work-item-review.page'
import CmWorkItemsPage from 'page-objects/cm-work-items.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import PayPage, { PAYMENT_OPTIONS } from 'page-objects/pay.page'

import {
  WORK_ITEM_STATES,
  dulyMakeWorkItem,
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'
import { getAccreditationChanges } from '../../helpers/case-management.js'
import {
  ADD_OVERSEAS_SITE_TYPE_ID,
  IN_YEAR_CHANGE_REFERENCE,
  SUBMISSION_REFERENCE,
  clearChangeRequests,
  orsWorkItemsFor,
  skipUnlessMonorepoRun
} from '../../helpers/monorepo.js'
import { signInAsOperator } from '../../helpers/monorepo-journey.js'
import { reportDetails, reportStep } from '../../helpers/report-step.js'
import { requireStage } from '../../helpers/require-stage.js'
import { readSeededYear } from '../../helpers/seeded-year.js'
import { waitForPath } from '../../helpers/wait-for-url.js'
import {
  MANAGE_PATH,
  MATERIAL,
  ORGANISATION_ID,
  ORGANISATION_NAME,
  ORS,
  OVERSEAS_SITES_PATH,
  QUERY_RESPONSE,
  accreditationApplicationId
} from '../../fixtures/in-year-change-org.js'

// Runs only against the DEFRA/epr-register-enrol monorepo's local stack:
// npm run test:monorepo (wdio.monorepo.conf.js). Never in CI.
//
// RA-739: an in-year change request reaches case management. The monorepo's
// operator backend has CaseWorking__UseStub off, so submitting sends the
// request to the real case management backend, which splits it into one
// application per site:
//
//   1 operator    adds two registered ORSs to org 50019's current
//                 accreditation and submits the request
//   2 regulator   sees each site as its own "Add registered ORS
//                 to accreditation" card, with its own IYC-ORS reference and the shared
//                 SUB reference with "(2 requests)", under the "In-year
//                 change" application type
//   3 regulator   opens Lyon's application from the list: its header has the
//                 reference as its caption, "Site name (ORS id)" as its
//                 title and the site's own £328.00 charge; it has the four case
//                 tabs (RA-495); and its Application summary shows the
//                 site's name and location
//   4 operator    sees each site's own reference on its change request
//
// RA-698 continues with Lyon's application:
//
//   5 regulator   raises a query on it: the form shows the ORS and one fixed
//                 "Overseas reprocessing site and BES evidence" scope, with no
//                 section checkboxes, and the work item becomes Queried
//   6 operator    sees the query on the item (status Queried, the banner; not
//                 the note, RA-904), changes the ORS's name and contact
//                 details, and answers through the declaration; the item
//                 becomes Updated
//   7 regulator   sees the work item Updated, with the answered name. It
//                 was queried before it was duly made, so it offers Duly make,
//                 not Continue review (RA-454); duly making it opens the
//                 determination
//
// Org 50019 is seeded by the operator backend's DevExporterAccreditationSeedService
// (test/fixtures/in-year-change-org.js). Its Lyon ORS is complete; Izmir lacks
// a recycling operation (RA-667: Plastic is never asked about conditions of
// export), and is in the OECD so
// needs no BES evidence. The run first deletes 50019's change requests and the
// case management work items and submissions they raised, so it can be run
// again and again. The tests share the one request and run in order: each
// skips when the one before it did not get as far as it needs.

const SITES = [ORS.lyon, ORS.izmir]

// Lyon's name, and its location as case management's Application summary
// shows it: the seed's address line 1, town or city, then country. Kept out
// of the ORS fixture, which the RA-492 spec compares whole.
const LYON = {
  ...ORS.lyon,
  siteName: 'Lyon Plastiques SA',
  location: '901910 Industrial Estate, Port, France'
}

describe('RA-739: an add-ORS change request reaches case management @monorepo', () => {
  // What the run has got to: the submitted request's items by site id, then
  // the case management work items raised for them.
  const progress = {}

  // The backend's view of one change item, by item id.
  async function backendItem(itemId) {
    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      progress.applicationId
    )
    return requests.flatMap((r) => r.sites).find((s) => s.itemId === itemId)
  }

  // Waits for the push from case management to leave the item in the status.
  async function waitForItemStatus(itemId, status) {
    await browser.waitUntil(
      async () => (await backendItem(itemId))?.status === status,
      {
        timeout: 30000,
        interval: 1000,
        timeoutMsg: `The operator backend's item did not become ${status}`
      }
    )
  }

  before(function () {
    skipUnlessMonorepoRun(this)
  })

  before(async () => {
    const cleared = await clearChangeRequests({
      organisationId: ORGANISATION_ID
    })
    reportDetails(`Cleared organisation ${ORGANISATION_ID}`, cleared)

    await browser.deleteCookies()
    await signInAsOperator()
  })

  /** Adds a registered ORS to the request and returns to its summary list. */
  async function addSite(site) {
    await browser.url(OVERSEAS_SITES_PATH)
    await ManageOverseasSitesPage.addToAccreditation(site.siteId)
    await waitForPath(`/add/${site.siteId}`)
  }

  it('Operator: adds two registered ORSs to the accreditation and submits the request', async () => {
    const year = await readSeededYear({
      managePath: MANAGE_PATH,
      organisationName: ORGANISATION_NAME,
      material: MATERIAL
    })
    const applicationId = accreditationApplicationId(year)
    progress.applicationId = applicationId

    await reportStep(`Operator: add ORS ${ORS.lyon.orsId}`, async () => {
      await addSite(ORS.lyon)
      await AddToAccreditationPage.continue()
      await waitForPath('/change-application')
    })

    await reportStep(
      `Operator: add ORS ${ORS.izmir.orsId}, with its missing information`,
      async () => {
        await addSite(ORS.izmir)
        await AddToAccreditationPage.openRowAction('recycling-operation')
        await waitForPath(`/add/${ORS.izmir.siteId}/recycling-operation`)
        await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
        await AddOrsRecyclingOperationPage.continue()
        await waitForPath(`/add/${ORS.izmir.siteId}`)

        await AddToAccreditationPage.continue()
        await waitForPath('/change-application')
        await expect(
          AccreditationRequestsPage.requestRows
        ).toBeElementsArrayOfSize(2)
      }
    )

    await reportStep('Operator: submit the request', async () => {
      await AccreditationRequestsPage.continue()
      await waitForPath('/declaration')
      await SubmitApplicationPage.submitApplication()
      // Only reached once case management has accepted the submission: a
      // refusal reopens the request and shows the submission error instead.
      // A charged change asks how to pay (RA-600); bank transfer goes on to /bank-transfer.
      await waitForPath('/pay')
      await PayPage.payByBankTransfer(PAYMENT_OPTIONS.cardOrBankTransfer)
      await waitForPath('/bank-transfer')
    })

    const { requests } = await getAccreditationChanges(
      ORGANISATION_ID,
      applicationId
    )
    const [request] = requests
    expect(request.status).toBe('Submitted')
    expect(request.sites).toHaveLength(SITES.length)

    // Each site holds its own case management reference.
    progress.items = {}
    for (const item of request.sites) {
      expect(item.caseManagementReference).toMatch(IN_YEAR_CHANGE_REFERENCE)
      progress.items[item.siteId] = {
        itemId: item.itemId,
        siteName: item.siteName,
        orsId: item.orsId,
        reference: item.caseManagementReference
      }
    }
    const references = Object.values(progress.items).map((i) => i.reference)
    expect(new Set(references).size).toBe(SITES.length)
    progress.submitted = true
    reportDetails('Submitted', progress.items)
  })

  it('Case management: raised one work item per site, sharing a submission reference', async function () {
    requireStage(this, progress, 'submitted')

    const workItems = await orsWorkItemsFor({
      organisationId: ORGANISATION_ID,
      typeIds: [ADD_OVERSEAS_SITE_TYPE_ID]
    })
    reportDetails('Work items', workItems)
    expect(workItems).toHaveLength(SITES.length)

    const [{ submissionReference }] = workItems
    expect(submissionReference).toMatch(SUBMISSION_REFERENCE)
    for (const workItem of workItems) {
      const item = progress.items[workItem.siteId]
      expect(workItem).toEqual(
        expect.objectContaining({
          stateId: 'submitted',
          orsId: item.orsId,
          applicationReference: item.reference,
          submissionReference,
          submissionSize: SITES.length,
          // RA-681: an add's ORS is registered until the add is granted
          selected: false
        })
      )
    }
    progress.submissionReference = submissionReference
    progress.raised = true
  })

  it('Regulator: lists each site as its own "Add registered ORS to accreditation" request under the New ORS filter', async function () {
    requireStage(this, progress, 'raised')
    await signInToCaseManagement()

    const listed = await reportStep(
      'Regulator: filter the applications by organisation and New ORS',
      async () => {
        await CmWorkItemsPage.open()
        await CmWorkItemsPage.filterApplications(ORGANISATION_NAME, {
          applicationType: 'new-ors'
        })
        await expect(
          CmWorkItemsPage.applicationTypeOption('new-ors')
        ).toBeSelected()
        return CmWorkItemsPage.workItems()
      }
    )
    reportDetails('Listed', listed)

    // Only the new ORS applications, one per site.
    expect(listed).toHaveLength(SITES.length)
    for (const item of Object.values(progress.items)) {
      const card = listed.find(({ reference }) => reference === item.reference)
      expect(card).toEqual(
        expect.objectContaining({
          state: WORK_ITEM_STATES.notStarted,
          submissionReference: `${progress.submissionReference} (${SITES.length} requests)`,
          site: `${item.siteName} (${item.orsId})`,
          requestType: 'Application type: Add registered ORS to accreditation'
        })
      )
    }
    progress.cards = listed
    progress.listed = true
  })

  it("Regulator: opens a site's application from the list, with its header, tabs and Application summary", async function () {
    requireStage(this, progress, 'listed')

    // Lyon: complete, so everything the page shows came from its ORS.
    const site = LYON
    const item = progress.items[site.siteId]
    const card = progress.cards.find(
      ({ reference }) => reference === item.reference
    )

    await reportStep(`Regulator: open ${item.reference}`, async () => {
      // Still on the filtered list the test before left.
      await CmWorkItemsPage.openWorkItem(card.workItemId)
      await waitForPath(`/work-items/${card.workItemId}`)
      await CmWorkItemPage.waitUntilLoaded()
    })

    await reportStep('Regulator: the header names the site', async () => {
      await expect(CmWorkItemPage.reference).toHaveText(item.reference)
      await expect(CmWorkItemPage.headerCaption).not.toExist()
      await expect(CmWorkItemPage.headerTitle).toHaveText(
        `${site.siteName} (${site.orsId})`
      )
      // The site's own charge, not the two-site submission's.
      await expect(CmWorkItemPage.headerCharge).toHaveText('£328.00')
    })

    // RA-495: the same four tabs as a re-accreditation case.
    await reportStep('Regulator: the four case tabs', async () => {
      expect(await CmWorkItemPage.tabNames()).toEqual([
        'Application summary',
        'Accreditation summary',
        // RA-770: counts every site in the submission (two here).
        'Related change applications (2)',
        'Application history'
      ])
    })

    await reportStep(
      "Regulator: the Application summary shows the site's name and location",
      async () => {
        await expect(CmWorkItemPage.summaryValue('site-name')).toHaveText(
          site.siteName
        )
        await expect(CmWorkItemPage.summaryValue('location')).toHaveText(
          site.location
        )
      }
    )
  })

  it("Operator: each site's change request shows its own case management reference", async function () {
    requireStage(this, progress, 'submitted')
    await signInAsOperator()

    for (const item of Object.values(progress.items)) {
      await reportStep(
        `Operator: ORS ${item.orsId} shows ${item.reference}`,
        async () => {
          await browser.url(`${MANAGE_PATH}/change-requests`)
          await ChangeRequestsPage.viewLink(item.itemId).waitForDisplayed()
          // RA-875: opened by URL, as its row's action is View and pay while
          // the bank transfer is still owed (it's not queried yet; RA-884
          // makes a Queried row's action View).
          await browser.url(`${MANAGE_PATH}/change-requests/${item.itemId}`)
          await waitForPath(`/change-requests/${item.itemId}`)
          await expect(ChangeRequestDetailPage.requestReference).toHaveText(
            item.reference
          )
        }
      )
    }
  })

  it("Regulator: queries Lyon's application with the one combined scope, and no section checkboxes", async function () {
    requireStage(this, progress, 'listed')
    const item = progress.items[LYON.siteId]
    const card = progress.cards.find(
      ({ reference }) => reference === item.reference
    )
    await signInToCaseManagement()

    await reportStep(`Regulator: open ${item.reference}`, async () => {
      await CmWorkItemPage.open(card.workItemId)
      await CmWorkItemPage.waitUntilLoaded()
      await expect(CmWorkItemPage.stateTag).toHaveText(
        WORK_ITEM_STATES.notStarted
      )
    })

    await reportStep(
      'Regulator: the query form is for the whole ORS',
      async () => {
        await CmWorkItemPage.startQuery()
        await waitForPath('/query')
        await expect(CmQueryPage.orsName).toHaveText(LYON.siteName)
        await expect(CmQueryPage.orsId).toHaveText(LYON.orsId)
        await expect(CmQueryPage.orsLocation).toHaveText(
          expect.stringContaining('France')
        )
        await expect(CmQueryPage.scope).toHaveText(
          'Overseas reprocessing site and BES evidence'
        )
        await expect(CmQueryPage.sectionCheckboxes).not.toBeExisting()
      }
    )

    await reportStep('Regulator: send the query', async () => {
      await CmQueryPage.sendQuery({ sections: [], reason: QUERY_RESPONSE.note })
      await CmWorkItemPage.waitUntilLoaded()
      await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.queried)
    })
    progress.queried = true
  })

  it('Operator: answers the query by changing the ORS name and contact details, and the item becomes Updated', async function () {
    requireStage(this, progress, 'queried')
    const { itemId } = progress.items[LYON.siteId]
    const itemPath = `${MANAGE_PATH}/change-requests/${itemId}`
    await signInAsOperator()

    // The push reaches the operator backend as the query is sent.
    await waitForItemStatus(itemId, 'Queried')

    await reportStep('Operator: the item shows the query', async () => {
      await browser.url(itemPath)
      await ChangeRequestDetailPage.pageHeading.waitForDisplayed()
      await expect(ChangeRequestDetailPage.statusTag).toHaveText('Queried')
      await expect(ChangeRequestDetailPage.queryRaisedBanner).toBeDisplayed()
      // RA-904: the regulator's note is internal, so the operator never sees it.
      await expect(ChangeRequestDetailPage.queryNote).not.toExist()
      await expect(await browser.getPageSource()).not.toContain(
        QUERY_RESPONSE.note
      )
    })

    await reportStep('Operator: change the ORS name', async () => {
      await ChangeRequestDetailPage.changeRow('site-name')
      await waitForPath(`${itemPath}/site-name`)
      await AddOrsSiteNamePage.enterSiteName(QUERY_RESPONSE.siteName)
      await AddOrsSiteNamePage.continue()
      await waitForPath(itemPath)
      await expect(ChangeRequestDetailPage.rowValue('site-name')).toHaveText(
        QUERY_RESPONSE.siteName
      )
    })

    await reportStep('Operator: change the contact details', async () => {
      await ChangeRequestDetailPage.changeRow('contact-name')
      await waitForPath(`${itemPath}/contact-details`)
      await AddOrsSiteContactPage.enterContactDetails(QUERY_RESPONSE.contact)
      await AddOrsSiteContactPage.continue()
      await waitForPath(itemPath)
      await expect(ChangeRequestDetailPage.rowValue('contact-name')).toHaveText(
        QUERY_RESPONSE.contact.name
      )
    })

    await reportStep('Operator: send the response', async () => {
      await ChangeRequestDetailPage.saveAndContinue()
      await waitForPath(`${itemPath}/declaration`)
      await SubmitApplicationPage.submitApplication()
      await waitForPath(MANAGE_PATH)
      await expect(
        ManageRegistrationAccreditationPage.successBanner
      ).toHaveText(expect.stringContaining('Application updated'))
    })

    await reportStep('Operator: the item is Updated', async () => {
      expect((await backendItem(itemId)).status).toBe('Updated')
      await browser.url(itemPath)
      await expect(ChangeRequestDetailPage.statusTag).toHaveText('Updated')
      expect(await ChangeRequestDetailPage.rowIdsWithActions()).toEqual([])
    })
    progress.updated = true
  })

  it("Regulator: sees Lyon's application Updated with the operator's answer, and duly makes it to continue", async function () {
    requireStage(this, progress, 'updated')
    const item = progress.items[LYON.siteId]
    const card = progress.cards.find(
      ({ reference }) => reference === item.reference
    )
    await signInToCaseManagement()

    await CmWorkItemPage.open(card.workItemId)
    await CmWorkItemPage.waitUntilLoaded()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.updated)
    // The caseworker sees the ORS as the operator now describes it.
    await expect(CmWorkItemPage.summaryValue('site-name')).toHaveText(
      QUERY_RESPONSE.siteName
    )

    // Queried from Not started, it was never duly made: Duly make is the way
    // on, and there is no review to continue (RA-454, RA-698).
    await expect(CmWorkItemPage.dulyMakeLink).toBeDisplayed()
    await expect(CmWorkItemReviewPage.continueReviewButton).not.toBeExisting()

    await reportStep('Regulator: duly make the work item', async () => {
      await dulyMakeWorkItem()
      await expect(CmWorkItemPage.stateTag).toHaveText(
        WORK_ITEM_STATES.dulyMade
      )
    })
    await expect(CmWorkItemPage.makeDeterminationLink).toBeDisplayed()
  })
})

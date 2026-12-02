import { browser, expect, $ } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsConditionsOfExportPage from 'page-objects/add-ors-conditions-of-export.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import CmWorkItemsPage from 'page-objects/cm-work-items.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import UpdateOverseasSitePage from 'page-objects/update-overseas-site.page'

import { accreditationYear, caseManagementFrontendUrl } from '../../config.js'
import {
  WORK_ITEM_STATES,
  approveWorkItem,
  confirmApplicantContact,
  dulyMakeWorkItem,
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'
import { assertDeclarationContent } from '../../helpers/declaration.js'
import { requireSeededOrganisation } from '../../helpers/integration-organisation/index.js'
import {
  addSiteToChangeRequest,
  currentYear,
  findRegistration,
  grantAccreditation,
  manageUrl,
  openAccreditation,
  updateSiteUrl
} from '../../helpers/integration-organisation/in-year-changes.js'
import { openRegisterEnrolPage } from '../../helpers/integration-organisation/register-enrol-sign-in.js'
import { IN_YEAR_CHANGES_MATERIAL } from '../../helpers/integration-organisation/seeded-organisation.js'
import { reportDetails, reportStep } from '../../helpers/report-step.js'
import { waitForUrl } from '../../helpers/wait-for-url.js'

// In-year changes, end to end on the test environment.
//
//   Prerequisites  the organisation seeded for the run (onPrepare, see
//                  integration-organisation/hooks.js): approved in Re-Ex to
//                  reprocess and export every material, accredited in Re-Ex
//                  for this year, its steel exporter registration with 8
//                  accredited and 8 registered overseas sites
//                  (seeded-organisation.js). onComplete deletes it, pass or
//                  fail.
//   Test 1         the steel reprocessor's accreditation: applied for,
//                  submitted and granted in case management
//   Test 2         the same for the steel exporter, which keeps its 8
//                  accredited sites, adds an interim site to each, and leaves
//                  the 8 registered ones registered
//   Prerequisite   the exporter's Manage overseas reprocessing sites page:
//                  each accredited site Approved with its interim site, each
//                  registered one Registered with none. The in-year tests
//                  (Test 4 on) start from this, and skip without it.
//   Test 3        the manage pages (/manage/{orgId}/{registrationNumber}/
//                  {Material}) open for both registrations
//   Test 4         operator: adds a registered overseas site to the
//                  exporter's accreditation in-year (RA-492), fills in what it
//                  is missing and submits the request
//   Test 5         case management: lists it as an in-year change application
//   Test 6         case management: duly makes, approves and grants it
//   Test 7         operator: the change request reads GRANTED and the site is
//                  accredited
//   Test 8         RA-682 AC01/AC02: operator changes an approved site's (A's)
//                  name and contact from its Change link, its locked fields
//                  (coordinates, recycling operations, Basel codes,
//                  conditions of export, BES evidence) with no Change link and
//                  country and coordinates read-only, and saves it
//   Test 9         RA-682 AC04: operator changes the interim site of another
//                  approved site (B) and saves it
//   Test 10        RA-682 AC05/AC06: the request of A and B is free: the
//                  declaration, then straight to the confirmation, no payment
//   Test 11        RA-682 AC03: A and B are pending, with no Change link,
//                  while another approved site still has one
//
// The accreditations are ACCREDITATION_YEAR's (next year by default), as
// accreditation-workflow's are: an application is built from the year
// before's Re-Ex accreditation, and Re-Ex only holds this year's. The in-year
// pages work on any granted exporter accreditation. On test the /manage pages
// show the latest accreditation granted, so Test 3 and the prerequisite read
// the ACCREDITATION_YEAR one there. The in-year pages are entered from the
// accreditation's landing page (Test 4), and Test 7 still skips until the
// accreditations' year comes.
//
// Tests 5 to 7 need the backend to send a submitted change request to case
// management (AccreditationChanges__SubmitToCaseManagement on
// epr-register-enrol-backend). Until it does on test, case management lists
// no in-year change for the organisation, and they skip, saying so.
//
// The tests share the organisation and run in order: each skips, saying why,
// when the one it builds on did not get as far as it needs.

const MATERIAL = IN_YEAR_CHANGES_MATERIAL
const YEAR = Number(accreditationYear)

const IN_YEAR_CHANGE_REFERENCE = /^IYC-ORS-\d{4}-\d{5}$/
const APPROVAL_NOTE = 'In-year changes integration test: the site is suitable.'

// Case management lists a submission once it has processed it, and pushes a
// decision back to the operator backend shortly after recording it.
const CASE_MANAGEMENT_TIMEOUT = 90 * 1000
const PUSH_TIMEOUT = 2 * 60 * 1000

const mainText = async () =>
  (await $('main').getText()).replace(/\s+/g, ' ').slice(0, 500)

describe('In-year changes: an overseas site added to a granted accreditation - test environment', function () {
  let organisation
  const progress = {}
  const managesYear = YEAR === currentYear()

  function requireStage(context, stage, reason = `not ${stage}`) {
    if (!progress[stage]) {
      reportDetails('Skipped', { reason })
      context.skip()
    }
  }

  async function waitForPath(suffix, { timeout = 30000 } = {}) {
    await waitForUrl(
      (url) => new URL(url).pathname.endsWith(suffix),
      `Did not reach ${suffix}`,
      { timeout }
    )
  }

  async function openManagePage(registration, path = '') {
    await openRegisterEnrolPage(
      `${manageUrl(organisation, registration)}${path}`,
      organisation.email
    )
  }

  async function openWorkItem() {
    await browser.url(
      `${caseManagementFrontendUrl}/work-items/${progress.workItem.workItemId}`
    )
    await CmWorkItemPage.waitUntilLoaded()
  }

  // ── Prerequisites ─────────────────────────────────────────────────────────
  before(function () {
    if (process.env.ENVIRONMENT !== 'test') {
      this.skip()
    }
    // Fails, saying why, should seeding have failed.
    organisation = requireSeededOrganisation()
    progress.reprocessor = findRegistration(
      organisation,
      'reprocessor',
      MATERIAL
    )
    progress.exporter = findRegistration(organisation, 'exporter', MATERIAL)
    reportDetails('Organisation', {
      orgId: organisation.orgId,
      id: organisation.id,
      name: organisation.name,
      defraIdEmail: organisation.email,
      year: YEAR,
      reprocessor: progress.reprocessor.registrationNumber,
      exporter: progress.exporter.registrationNumber,
      exporterOverseasSites: Object.keys(progress.exporter.overseasSites ?? {}),
      reprocessorManageUrl: manageUrl(organisation, progress.reprocessor),
      exporterManageUrl: manageUrl(organisation, progress.exporter)
    })
  })

  it(`Test 1: the ${MATERIAL} reprocessor's ${YEAR} accreditation is submitted and granted`, async () => {
    progress.reprocessorGrant = await grantAccreditation(
      organisation,
      progress.reprocessor,
      { year: YEAR }
    )
    reportDetails('Granted', progress.reprocessorGrant)
  })

  it(`Test 2: the ${MATERIAL} exporter's ${YEAR} accreditation is submitted and granted, its registered sites left registered`, async () => {
    progress.exporterGrant = await grantAccreditation(
      organisation,
      progress.exporter,
      { year: YEAR }
    )
    reportDetails('Granted', progress.exporterGrant)
  })

  it(`Prerequisite: the ${MATERIAL} exporter has accredited sites with interim sites and registered sites`, async function () {
    requireStage(
      this,
      'exporterGrant',
      "the exporter's accreditation was not granted"
    )
    const { accreditedSiteIds, registeredSiteIds, interimSites } =
      progress.exporterGrant

    const interimSiteIdsOf = (siteId) =>
      interimSites
        .filter(({ orsId }) => orsId === siteId)
        .map(({ interimSiteId }) => interimSiteId)
    const expected = new Map([
      ...accreditedSiteIds.map((id) => [id, 'Approved']),
      ...registeredSiteIds.map((id) => [id, 'Registered'])
    ])

    await reportStep('Operator: open Manage overseas reprocessing sites', () =>
      openManagePage(progress.exporter, '/overseas-sites')
    )

    // Ten sites to a page, and the exporter has more: each page's sites are
    // checked, then the next page's, until there is none.
    const checked = []
    for (let page = 1; ; page++) {
      await ManageOverseasSitesPage.table.waitForDisplayed({ timeout: 30000 })
      await reportStep(`Sites on page ${page}`, async () => {
        for (const siteId of await ManageOverseasSitesPage.rowOrsIds()) {
          const status = expected.get(siteId)
          if (!status) {
            continue
          }
          await expect(ManageOverseasSitesPage.orsStatusTag(siteId)).toHaveText(
            status
          )
          if (status === 'Approved') {
            // Each accredited site, with the interim site added for it.
            expect(interimSiteIdsOf(siteId)).not.toHaveLength(0)
            expect(
              await ManageOverseasSitesPage.interimSiteIdsIn(siteId)
            ).toEqual(interimSiteIdsOf(siteId))
          } else {
            await expect(
              ManageOverseasSitesPage.interimSiteDisclosure(siteId)
            ).not.toBeExisting()
          }
          checked.push(siteId)
        }
      })
      const next = ManageOverseasSitesPage.pagination.$(
        '.govuk-pagination__next a'
      )
      if (!(await next.isExisting())) {
        break
      }
      await ManageOverseasSitesPage.clickAndWaitForNextPage(next)
    }
    expect([...checked].sort()).toEqual([...expected.keys()].sort())

    progress.sitesReady = true
    reportDetails('Overseas sites', {
      accredited: accreditedSiteIds,
      registered: registeredSiteIds,
      interimSites
    })
  })

  it('Test 3: the manage pages open for both registrations', async () => {
    for (const type of ['reprocessor', 'exporter']) {
      const registration = progress[type]
      await reportStep(`Operator: open the ${type}'s manage page`, async () => {
        await openManagePage(registration)
        await ManageRegistrationAccreditationPage.registrationNumber.waitForDisplayed(
          { timeout: 30000 }
        )
        await expect(
          ManageRegistrationAccreditationPage.registrationNumber
        ).toHaveText(expect.stringContaining(registration.registrationNumber))
        // The page shows the latest accreditation granted here, the
        // ACCREDITATION_YEAR one once Test 1 or 2 has granted it, and the
        // registration alone before that.
        if (progress[`${type}Grant`]) {
          await expect(
            ManageRegistrationAccreditationPage.accreditationNumber
          ).toBeDisplayed()
        } else {
          await expect(
            ManageRegistrationAccreditationPage.registrationStatusTag
          ).toHaveText(expect.stringMatching(/granted|approved/i))
        }
        // Only an exporter manages overseas sites.
        const sitesLink = expect(
          ManageRegistrationAccreditationPage.manageOverseasSitesLink
        )
        await (type === 'exporter'
          ? sitesLink.toBeDisplayed()
          : sitesLink.not.toBeExisting())
        reportDetails(`${type} manage page`, {
          url: await browser.getUrl(),
          text: await mainText()
        })
      })
    }
  })

  it('Test 4: operator adds a registered overseas site to the accreditation in-year and submits the request', async function () {
    requireStage(
      this,
      'sitesReady',
      "the exporter's overseas sites are not ready (see the prerequisite)"
    )
    const { applicationId, registeredSiteIds } = progress.exporterGrant

    await reportStep(`Operator: enter the ${YEAR} accreditation`, async () => {
      const status = await openAccreditation(
        organisation,
        progress.exporter,
        YEAR
      )
      expect(status).toContain('GRANTED')
    })

    // The first registered site that needs no BES evidence (one in the EU or
    // OECD): any other is taken off the request again.
    const site = await reportStep(
      'Operator: add a registered site to the accreditation',
      async () => {
        for (const siteId of registeredSiteIds) {
          await addSiteToChangeRequest(applicationId, siteId)
          await waitForPath(`/add/${siteId}`)
          if (
            await AddToAccreditationPage.rowMissingTag(
              'bes-evidence'
            ).isExisting()
          ) {
            await AddToAccreditationPage.clickAndWaitForNextPage(
              AddToAccreditationPage.cancelLink
            )
            continue
          }
          return {
            siteId,
            heading: (await AddToAccreditationPage.pageHeading.getText()).trim()
          }
        }
        throw new Error(
          `Every registered site (${registeredSiteIds}) needs BES evidence`
        )
      }
    )
    progress.site = site
    reportDetails('Site', site)

    // A site Re-Ex registered has a location but no recycling operation or
    // conditions of export.
    await reportStep(
      `Operator: fill in site ${site.siteId}'s missing information`,
      async () => {
        if (
          await AddToAccreditationPage.rowMissingTag(
            'recycling-operation'
          ).isExisting()
        ) {
          await AddToAccreditationPage.openRowAction('recycling-operation')
          await waitForPath(`/add/${site.siteId}/recycling-operation`)
          await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
          await AddOrsRecyclingOperationPage.continue()
          await waitForPath(`/add/${site.siteId}`)
        }
        if (
          await AddToAccreditationPage.rowMissingTag(
            'conditions-of-export'
          ).isExisting()
        ) {
          await AddToAccreditationPage.openRowAction('conditions-of-export')
          await waitForPath(`/add/${site.siteId}/conditions-of-export`)
          await AddOrsConditionsOfExportPage.selectNo()
          await AddOrsConditionsOfExportPage.continue()
          await waitForPath(`/add/${site.siteId}`)
        }
        for (const row of ['recycling-operation', 'conditions-of-export']) {
          await expect(
            AddToAccreditationPage.rowMissingTag(row)
          ).not.toBeExisting()
        }
        await AddToAccreditationPage.continue()
        await waitForPath('/requests')
        await expect(
          AccreditationRequestsPage.requestRows
        ).toBeElementsArrayOfSize(1)
      }
    )

    await reportStep('Operator: submit the request', async () => {
      await AccreditationRequestsPage.continue()
      await waitForPath('/declaration')
      await SubmitApplicationPage.submitApplication()
      // Only reached once the request is submitted: a submission case
      // management refuses reopens the request and shows an error instead.
      await waitForPath('/payment', { timeout: 60000 })
      reportDetails('Submitted', {
        url: await browser.getUrl(),
        text: await mainText()
      })
    })
    progress.submitted = true
  })

  it('Test 5: case management lists the request as an in-year change application', async function () {
    requireStage(this, 'submitted')
    await signInToCaseManagement()

    let listed = []
    const found = await reportStep(
      'Case management: filter by organisation and In-year change',
      () =>
        browser
          .waitUntil(
            async () => {
              await CmWorkItemsPage.open()
              await CmWorkItemsPage.filterApplications(organisation.name, {
                applicationType: 'in-year-change'
              })
              listed = await CmWorkItemsPage.workItems()
              return listed.length > 0
            },
            { timeout: CASE_MANAGEMENT_TIMEOUT, interval: 10000 }
          )
          .then(
            () => true,
            () => false
          )
    )
    reportDetails('Listed', listed)
    if (!found) {
      reportDetails('Skipped', {
        reason:
          `Case management lists no in-year change for ${organisation.name} ` +
          `${CASE_MANAGEMENT_TIMEOUT / 1000}s after it was submitted: ` +
          'AccreditationChanges__SubmitToCaseManagement is off for ' +
          'epr-register-enrol-backend on this environment.'
      })
      this.skip()
    }

    expect(listed).toHaveLength(1)
    const [workItem] = listed
    expect(workItem).toEqual(
      expect.objectContaining({
        reference: expect.stringMatching(IN_YEAR_CHANGE_REFERENCE),
        state: WORK_ITEM_STATES.notStarted,
        requestType: 'Request type: Add registered ORS to accreditation'
      })
    )
    progress.workItem = workItem

    await reportStep(
      `Case management: open ${workItem.reference}`,
      async () => {
        await CmWorkItemsPage.openWorkItem(workItem.workItemId)
        await waitForPath(`/work-items/${workItem.workItemId}`)
        await CmWorkItemPage.waitUntilLoaded()
        await expect(CmWorkItemPage.reference).toHaveText(workItem.reference)
      }
    )
    reportDetails('Work item', {
      ...workItem,
      url: `${caseManagementFrontendUrl}/work-items/${workItem.workItemId}`
    })
    progress.listed = true
  })

  it('Test 6: case management duly makes, approves and grants the in-year change', async function () {
    requireStage(this, 'listed')

    await reportStep('Case management: duly make', async () => {
      await openWorkItem()
      await dulyMakeWorkItem({ paymentDate: new Date() })
      await expect(CmWorkItemPage.stateTag).toHaveText(
        WORK_ITEM_STATES.dulyMade
      )
    })

    await reportStep('Case management: approve', async () => {
      await openWorkItem()
      await approveWorkItem({ note: APPROVAL_NOTE })
      await expect(CmWorkItemPage.stateTag).toHaveText(
        WORK_ITEM_STATES.approved
      )
      await expect(CmWorkItemPage.pendingContactBanner).toBeDisplayed()
    })

    await reportStep('Case management: confirm contact (grant)', async () => {
      await openWorkItem()
      await confirmApplicantContact()
      await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.granted)
      await expect(CmWorkItemPage.outcomePanel).toBeDisplayed()
    })
    progress.granted = true
  })

  it('Test 7: operator sees the change request GRANTED and the site accredited', async function () {
    requireStage(this, 'granted')
    if (!managesYear) {
      reportDetails('Skipped', {
        reason: `The manage pages show ${currentYear()}'s accreditation, not ${YEAR}'s, so the change request is not on them yet.`
      })
      this.skip()
    }

    await reportStep('Operator: the change request reads GRANTED', () =>
      browser.waitUntil(
        async () => {
          await openManagePage(progress.exporter, '/change-requests')
          await ChangeRequestsPage.table.waitForDisplayed({ timeout: 30000 })
          const [itemId] = await ChangeRequestsPage.rowItemIds()
          await ChangeRequestsPage.clickReliably(
            ChangeRequestsPage.viewLink(itemId)
          )
          await waitForPath(`/change-requests/${itemId}`)
          return /granted/i.test(
            await ChangeRequestDetailPage.statusTag.getText()
          )
        },
        {
          timeout: PUSH_TIMEOUT,
          interval: 10000,
          timeoutMsg: `${progress.workItem.reference} did not read GRANTED for the operator`
        }
      )
    )

    await reportStep(
      `Operator: site ${progress.site.siteId} is accredited`,
      async () => {
        await openManagePage(progress.exporter, '/overseas-sites')
        await ManageOverseasSitesPage.openTab('accredited')
        await expect(
          ManageOverseasSitesPage.siteRow('accredited', progress.site.siteId)
        ).toBeExisting()
      }
    )
  })

  // ── RA-682: change approved overseas sites' details in-year ────────────────
  // On two of the exporter's approved sites, A and B, each with the interim
  // site the prerequisite checked. They are approved, not registered, so they
  // are not the site Test 4 added, and a change to them is a request of its
  // own, after Tests 5 to 7 have counted Test 4's.

  async function openSiteDetails(siteId) {
    await openManagePage(progress.exporter, '/overseas-sites')
    await ManageOverseasSitesPage.table.waitForDisplayed({ timeout: 30000 })
    await ManageOverseasSitesPage.changeSite(siteId)
    await waitForPath(`/update/${siteId}`)
  }

  it("Test 8: operator changes an approved site's name and contact, its locked fields locked (RA-682 AC01, AC02)", async function () {
    requireStage(
      this,
      'sitesReady',
      "the exporter's overseas sites are not ready (see the prerequisite)"
    )
    const { accreditedSiteIds, interimSites } = progress.exporterGrant

    // A and B: the first two approved sites with a Change link on the first
    // page of Manage overseas reprocessing sites (AC01: a means to change).
    const [a, b] = await reportStep(
      'Operator: approved sites with a Change link',
      async () => {
        await openManagePage(progress.exporter, '/overseas-sites')
        await ManageOverseasSitesPage.table.waitForDisplayed({ timeout: 30000 })
        const changeable = []
        for (const siteId of accreditedSiteIds) {
          if (
            await ManageOverseasSitesPage.changeSiteLink(siteId).isExisting()
          ) {
            changeable.push(siteId)
          }
        }
        expect(changeable.length).toBeGreaterThanOrEqual(3)
        return changeable
      }
    )
    const interimOf = (siteId) =>
      interimSites.find(({ orsId }) => orsId === siteId)
    progress.update = {
      a,
      b,
      bInterim: interimOf(b),
      siteName: `Steel ORS ${a} renamed in-year`,
      contactName: 'Ines Martens',
      contactEmail: `ors${a}.in-year@example.com`,
      interimName: `In-year interim site for ORS ${b}, renamed`
    }
    const update = progress.update
    reportDetails('Sites', { a, b, bInterim: update.bInterim })

    await reportStep(`Operator: open site ${a}'s details`, async () => {
      await openSiteDetails(a)
      await expect(UpdateOverseasSitePage.statusTag).toHaveText('Approved')
    })

    await reportStep(
      'AC02: coordinates, recycling operations, Basel codes, conditions of export and BES evidence have no Change link',
      async () => {
        for (const locked of [
          'coordinates',
          'recycling-operation',
          'basel-codes',
          // Steel: conditions of export applies to steel and aluminium.
          'conditions-of-export',
          'bes-evidence'
        ]) {
          await expect(UpdateOverseasSitePage.rowValue(locked)).toExist()
          await expect(UpdateOverseasSitePage.rowAction(locked)).not.toExist()
        }
        for (const changeable of ['site-name', 'location', 'contact-name']) {
          await expect(UpdateOverseasSitePage.rowAction(changeable)).toExist()
        }
      }
    )

    await reportStep(
      'AC02: on the location step, country and coordinates are read-only',
      async () => {
        await UpdateOverseasSitePage.openRowAction('location')
        await waitForPath(`/update/${a}/details/location`)
        for (const field of ['country', 'coordinates']) {
          await expect(UpdateOverseasSitePage.input(field)).toHaveAttribute(
            'readonly'
          )
          await expect(UpdateOverseasSitePage.input(field)).not.toHaveValue('')
        }
        await expect(
          UpdateOverseasSitePage.input('townOrCity')
        ).not.toHaveAttribute('readonly')
        // Saved unchanged: the read-only values are shown but not sent.
        await UpdateOverseasSitePage.continue()
        await waitForPath(`/update/${a}`)
      }
    )

    await reportStep(
      'AC01: change the name and contact, and review them',
      async () => {
        await UpdateOverseasSitePage.openRowAction('site-name')
        await UpdateOverseasSitePage.fill({ siteName: update.siteName })
        await UpdateOverseasSitePage.continue()
        await waitForPath(`/update/${a}`)
        await expect(UpdateOverseasSitePage.successBanner).toHaveText(
          expect.stringContaining('Site name updated.')
        )

        await UpdateOverseasSitePage.openRowAction('contact-email')
        await UpdateOverseasSitePage.fill({
          contactName: update.contactName,
          contactEmail: update.contactEmail
        })
        await UpdateOverseasSitePage.continue()
        await waitForPath(`/update/${a}`)

        await expect(UpdateOverseasSitePage.statusTag).toHaveText('In progress')
        await expect(UpdateOverseasSitePage.rowValue('site-name')).toHaveText(
          update.siteName
        )
        await expect(
          UpdateOverseasSitePage.rowValue('contact-name')
        ).toHaveText(update.contactName)
        await expect(
          UpdateOverseasSitePage.rowValue('contact-email')
        ).toHaveText(update.contactEmail)
      }
    )

    await reportStep('AC01: save the change', async () => {
      await UpdateOverseasSitePage.saveAndContinue()
      await waitForPath('/requests')
      await expect(
        AccreditationRequestsPage.requestRows
      ).toBeElementsArrayOfSize(1)
      await expect(AccreditationRequestsPage.requestType(a)).toHaveText(
        'ORS update'
      )
    })
    progress.changedA = true
  })

  it("Test 9: operator changes another approved site's interim site (RA-682 AC04)", async function () {
    requireStage(this, 'changedA', "site A's change was not saved")
    const { b, bInterim, interimName } = progress.update
    if (!bInterim) {
      throw new Error(`Site ${b} has no interim site from the prerequisite`)
    }
    const key = `interim-${bInterim.interimSiteId}`

    await reportStep(`Operator: change site ${b}'s interim site`, async () => {
      await openSiteDetails(b)
      await expect(UpdateOverseasSitePage.statusTag).toHaveText('Approved')
      await UpdateOverseasSitePage.changeInterim(key)
      await waitForPath(`/update/${b}/interim-sites/${bInterim.interimSiteId}`)
      // As on the site itself, country and recycling operations are locked.
      for (const field of ['country', 'operation-codes']) {
        await expect(UpdateOverseasSitePage.input(field)).toHaveAttribute(
          'readonly'
        )
      }
      await UpdateOverseasSitePage.fill({ siteName: interimName })
      await UpdateOverseasSitePage.continue()
      await waitForPath(`/update/${b}`)
    })

    await reportStep('Review the interim site change', async () => {
      await expect(UpdateOverseasSitePage.interimState(key)).toHaveText(
        'Changed'
      )
      await expect(UpdateOverseasSitePage.interimLine(key)).toHaveText(
        expect.stringContaining(interimName)
      )
      await expect(UpdateOverseasSitePage.statusTag).toHaveText('In progress')
    })

    await reportStep('Save the change', async () => {
      await UpdateOverseasSitePage.saveAndContinue()
      await waitForPath('/requests')
      await expect(
        AccreditationRequestsPage.requestRows
      ).toBeElementsArrayOfSize(2)
      await expect(AccreditationRequestsPage.requestType(b)).toHaveText(
        'ORS update'
      )
    })
    progress.changedB = true
  })

  it('Test 10: the changes are free: declaration, then the confirmation with no payment (RA-682 AC05, AC06)', async function () {
    requireStage(this, 'changedB', "site B's interim site change was not saved")

    await reportStep('AC05: the request has no charge', async () => {
      await expect(AccreditationRequestsPage.chargeInset).not.toExist()
      await expect(AccreditationRequestsPage.chargeCount).not.toExist()
    })

    await reportStep('AC06: the existing declaration page', async () => {
      await AccreditationRequestsPage.continue()
      await waitForPath('/declaration')
      await assertDeclarationContent(SubmitApplicationPage)
    })

    await reportStep('AC06: submit to the regulator', async () => {
      await SubmitApplicationPage.submitApplication()
      // Straight to the confirmation: a request with a charge goes to
      // /payment instead.
      await waitForPath('/submitted', { timeout: 60000 })
      await expect(UpdateOverseasSitePage.submittedPanel).toHaveText(
        expect.stringContaining('In year change application submitted')
      )
      await expect(
        UpdateOverseasSitePage.submittedReferences
      ).toBeElementsArrayOfSize(2)
      for (const reference of await UpdateOverseasSitePage.submittedReferences) {
        await expect(reference).toHaveText(IN_YEAR_CHANGE_REFERENCE)
      }
      await expect(UpdateOverseasSitePage.submittedNext).toHaveText(
        expect.stringContaining('There is no charge')
      )
      reportDetails('Submitted', {
        url: await browser.getUrl(),
        text: await mainText()
      })
    })
    progress.updateSubmitted = true
  })

  it('Test 11: the changed sites are pending, with no Change link (RA-682 AC03)', async function () {
    requireStage(this, 'updateSubmitted', 'the site changes were not submitted')
    const { a, b } = progress.update
    const others = progress.exporterGrant.accreditedSiteIds.filter(
      (siteId) => ![a, b].includes(siteId)
    )

    await reportStep(
      'Manage overseas reprocessing sites: no Change link on A or B',
      async () => {
        await openManagePage(progress.exporter, '/overseas-sites')
        await ManageOverseasSitesPage.table.waitForDisplayed({ timeout: 30000 })
        for (const siteId of [a, b]) {
          await expect(
            ManageOverseasSitesPage.changeSiteLink(siteId)
          ).not.toExist()
        }
        // Only the pending sites lose it.
        let otherChangeable = false
        for (const siteId of others) {
          otherChangeable ||=
            await ManageOverseasSitesPage.changeSiteLink(siteId).isExisting()
        }
        expect(otherChangeable).toBe(true)
      }
    )

    const { applicationId } = progress.exporterGrant
    await reportStep(
      `Site ${a}'s details: pending, nothing to change`,
      async () => {
        await browser.url(updateSiteUrl(applicationId, a))
        await waitForPath(`/update/${a}`)
        await expect(UpdateOverseasSitePage.statusTag).toHaveText('Pending')
        await expect(UpdateOverseasSitePage.pendingInset).toBeDisplayed()
        for (const row of ['site-name', 'location', 'contact-name']) {
          await expect(UpdateOverseasSitePage.rowAction(row)).not.toExist()
        }
      }
    )

    await reportStep(
      `Site ${b}'s details: its interim site can't be changed`,
      async () => {
        await browser.url(updateSiteUrl(applicationId, b))
        await waitForPath(`/update/${b}`)
        await expect(UpdateOverseasSitePage.statusTag).toHaveText('Pending')
        await expect(
          $(
            `[data-testid="interim-${progress.update.bInterim.interimSiteId}-change"]`
          )
        ).not.toExist()
        await expect($('[data-testid="add-interim-site"]')).not.toExist()
      }
    )
  })
})

import { browser, expect, $, $$ } from '@wdio/globals'
import AccreditationRequestsPage from 'page-objects/accreditation-requests.page'
import AddOrsBaselCodesPage from 'page-objects/add-ors-basel-codes.page'
import AddOrsConditionsOfExportPage from 'page-objects/add-ors-conditions-of-export.page'
import AddOrsRecyclingOperationPage from 'page-objects/add-ors-recycling-operation.page'
import AddOrsRepatriatedLoadsPage from 'page-objects/add-ors-repatriated-loads.page'
import AddOrsSiteContactPage from 'page-objects/add-ors-site-contact.page'
import AddOrsSiteLocationPage from 'page-objects/add-ors-site-location.page'
import AddOrsSiteNamePage from 'page-objects/add-ors-site-name.page'
import AddToAccreditationPage from 'page-objects/add-to-accreditation.page'
import ApplicationSubmittedPage from 'page-objects/application-submitted.page'
import BesEvidencePage from 'page-objects/bes-evidence.page'
import CmDulyMakePage from 'page-objects/cm-duly-make.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import CmWorkItemsPage from 'page-objects/cm-work-items.page'
import GovukPayPage, { SANDBOX_CARD } from 'page-objects/govuk-pay.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import NewOrsCheckAnswersPage from 'page-objects/new-ors-check-answers.page'
import OperatorAccreditationPage from 'page-objects/operator-accreditation.page'
import PayPage from 'page-objects/pay.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import TaskListPage from 'page-objects/tasklist.page'
import UpdateOverseasSitePage from 'page-objects/update-overseas-site.page'

import {
  WORK_ITEM_STATES,
  approveWorkItem,
  confirmApplicantContact,
  dulyMakeWorkItem,
  findWorkItem,
  signInToCaseManagement
} from '../case-management-journey.js'
import { confirmOverseasSites } from '../query-response-journey.js'
import {
  completeOutstandingTasks,
  submitAndAssertConfirmation
} from '../reex-reaccreditation.js'
import { reportDetails, reportStep } from '../report-step.js'
import { waitForPath, waitForUrl } from '../wait-for-url.js'
import {
  operatorAccreditationLinks,
  registerEnrolFrontendUrl
} from './accreditation-links.js'
import { recordAccreditationApplication } from './accreditation-applications.js'
import { mainText, waitOrDescribe } from './operator-pages.js'
import { openRegisterEnrolPage } from './register-enrol-sign-in.js'
import {
  completeIncompleteOverseasSites,
  manageUrl
} from './seeded-accreditation-journey.js'

// In-year changes on the run's seeded organisation (in-year-changes and
// tonnage-upgrade integration specs): granting an accreditation (an
// exporter's with its registered overseas sites left registered), then the
// operator's in-year change application (Manage overseas reprocessing sites),
// paying for it on GOV.UK Pay, and duly making it in case management.

const REJECTED_LOADS =
  'Rejected loads are returned to the UK exporter at its own cost and reprocessed at its UK facility.'
const BASEL_CODES = {
  aluminium: 'B1010',
  steel: 'B1010',
  paper: 'B3020',
  plastic: 'B3011',
  glass: 'B2020',
  wood: 'B3050',
  fibre: 'B3020'
}
export const baselCodeFor = (material) => BASEL_CODES[material] ?? 'B3020'

// waitForPath, saying where the browser got to instead when it fails. A
// suffix ending in / is a path prefix still to be followed by an id.
async function next(suffix, options) {
  try {
    if (suffix.endsWith('/')) {
      return await waitForUrl(
        (url) => new URL(url).pathname.includes(suffix),
        `Did not reach ${suffix}`,
        options
      )
    }
    return await waitForPath(suffix, options)
  } catch (error) {
    throw new Error(
      `${error.message} (at ${await browser.getUrl()}): ${await mainText()}`
    )
  }
}

const pathOf = async () => new URL(await browser.getUrl()).pathname

// ── Granting the accreditation ──────────────────────────────────────────────

function accreditationUrl(organisation, registration, year) {
  const link = operatorAccreditationLinks(organisation, { year }).find(
    (candidate) =>
      candidate.registrationNumber === registration.registrationNumber
  )
  return link.url
}

/**
 * Opens the registration's accreditation for the year as Re/Ex links to it,
 * which puts it in the frontend session, and returns its status as the
 * landing page shows it, upper case (e.g. NOT STARTED, GRANTED).
 */
export async function openAccreditation(organisation, registration, year) {
  const url = accreditationUrl(organisation, registration, year)
  await openRegisterEnrolPage(url, organisation.email)
  try {
    await OperatorAccreditationPage.applicationStatus.waitForDisplayed({
      timeout: 30000
    })
  } catch {
    throw new Error(
      `${url} shows no application status. At ${await browser.getUrl()}: ${await mainText()}`
    )
  }
  return (await OperatorAccreditationPage.applicationStatus.getText())
    .trim()
    .toUpperCase()
}

// The test id suffixes of the elements whose test id starts with prefix.
async function testIds(prefix) {
  return browser.execute(
    (p) =>
      [...document.querySelectorAll(`[data-testid^="${p}"]`)].map((el) =>
        el.getAttribute('data-testid').slice(p.length)
      ),
    prefix
  )
}

// Completes an exporter's tasks keeping its accredited overseas sites and
// leaving its registered ones registered (never added to the application),
// so they are there to add in year. Returns the material and the registered
// sites' ORS ids.
async function completeExporterTasks(applicationId, { tonnageBand } = {}) {
  const material = await completeOutstandingTasks({
    isExporter: false,
    tonnageBand
  })
  await completeIncompleteOverseasSites(applicationId, {
    section: 'accredited-site'
  })
  const registeredOrsIds = await testIds('add-button-registered-')
  reportDetails('Overseas sites', {
    accredited: await testIds('accredited-site-row-'),
    registered: registeredOrsIds
  })
  await confirmOverseasSites()
  // Confirming the sites can land straight on the BES evidence list (RA-903).
  await browser.waitUntil(
    async () =>
      /\/accreditation\/(task-list|upload-evidence-for-overseas-site)\//.test(
        await browser.getUrl()
      ),
    { timeout: 30000, timeoutMsg: 'Confirming the overseas sites went nowhere' }
  )
  if (
    (await browser.getUrl()).includes('/upload-evidence-for-overseas-site/')
  ) {
    await BesEvidencePage.uploadAllEvidence('business-plan.pdf')
  }
  if (!(await browser.getUrl()).includes('/accreditation/task-list/')) {
    await browser.url(
      `${registerEnrolFrontendUrl()}/accreditation/task-list/${applicationId}`
    )
  }
  // Confirming the overseas sites can reopen the PERN tonnage task, which is
  // then done again: on the same band, not on one picked at random.
  await completeOutstandingTasks({
    isExporter: true,
    tonnageBand,
    tonnageAlreadyDone: true
  })
  return { material, registeredOrsIds }
}

async function grantInCaseManagement(
  organisation,
  reference,
  applicantType = 'Exporter',
  { tonnageBand } = {}
) {
  await signInToCaseManagement()
  let workItem
  // findWorkItem's own error says what the list held instead, so the last
  // one is kept for the failure.
  let lastError
  await reportStep(`Case management: find ${reference}`, () =>
    // Case management lists a submission once it has processed it.
    browser
      .waitUntil(
        async () => {
          try {
            workItem = await findWorkItem({
              organisation: organisation.name,
              applicantType,
              state: WORK_ITEM_STATES.notStarted,
              reference
            })
            return true
          } catch (error) {
            lastError = error
            return false
          }
        },
        { timeout: 2 * 60 * 1000, interval: 10000 }
      )
      .catch(() => {
        throw new Error(
          `Case management never listed ${reference} for ${organisation.name}: ${lastError?.message ?? 'no attempt finished'}`
        )
      })
  )
  await CmWorkItemsPage.openWorkItem(workItem.workItemId)
  await CmWorkItemPage.waitUntilLoaded()
  if (tonnageBand) {
    // The band the operator chose and saw on the PRN check answers page,
    // as the submitted application holds it.
    await reportStep(
      `Case management: the application's PRN tonnage is ${tonnageBand}`,
      async () => {
        const text = await $('main').getText()
        const submitted = text.match(/PRN tonnage\s+([^\n]+)/)?.[1]?.trim()
        reportDetails('PRN tonnage', {
          chosen: tonnageBand,
          submitted,
          workItem: await browser.getUrl()
        })
        expect(submitted).toBe(tonnageBand)
      }
    )
  }
  await reportStep(
    'Case management: duly make, approve and grant',
    async () => {
      await dulyMakeWorkItem({ paymentDate: new Date() })
      await expect(CmWorkItemPage.stateTag).toHaveText(
        WORK_ITEM_STATES.dulyMade
      )
      await approveWorkItem({ note: 'Granted for the in-year changes tests.' })
      await expect(CmWorkItemPage.stateTag).toHaveText(
        WORK_ITEM_STATES.approved
      )
      await confirmApplicantContact()
      await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.granted)
    }
  )
}

/**
 * Applies for the registration's accreditation for the year (an exporter's
 * keeping its accredited overseas sites and leaving its registered ones
 * registered), submits it, has case management grant it, and waits until the
 * operator sees it GRANTED. Does nothing but report it when it is GRANTED
 * already, so a rerun on the same organisation (SEEDED_ORGANISATION_ID) goes
 * straight on.
 *
 * @param {object} options
 * @param {number} options.year
 * @param {string} [options.tonnageBand] the PRN tonnage band to apply for, by
 *   its label; one at random when not given
 * @param {string} [options.spec] the integration spec applying, recorded with
 *   the application
 * @returns {Promise<{status: string, applicationReference?: string, registeredOrsIds?: string[]}>}
 */
export async function grantAccreditation(
  organisation,
  registration,
  { year, tonnageBand, spec }
) {
  const isExporter = registration.wasteProcessingType === 'exporter'
  const status = await openAccreditation(organisation, registration, year)
  if (status === 'GRANTED') {
    return { status }
  }
  if (!['NOT STARTED', 'IN PROGRESS'].includes(status)) {
    throw new Error(
      `${registration.registrationNumber}'s ${year} accreditation is ${status}, so it can be neither applied for nor used`
    )
  }

  await OperatorAccreditationPage.clickContinue()
  const taskList = await next('/accreditation/task-list/', { timeout: 30000 })
  const applicationId = new URL(taskList).pathname.split('/').pop()
  const { material, registeredOrsIds } = await reportStep(
    isExporter
      ? 'Operator: complete every task, leaving the registered sites registered'
      : 'Operator: complete every task',
    async () =>
      isExporter
        ? completeExporterTasks(applicationId, { tonnageBand })
        : {
            material: await completeOutstandingTasks({
              isExporter: false,
              tonnageBand
            })
          }
  )
  await TaskListPage.assertAllTasksCompleted({ isExporter: false })
  const applicationReference = await reportStep(
    'Operator: submit the application',
    async () => {
      await TaskListPage.continueToSubmit()
      await submitAndAssertConfirmation(material)
      return (await ApplicationSubmittedPage.referenceNumber.getText()).trim()
    }
  )
  recordAccreditationApplication({
    orgId: organisation.orgId,
    organisationId: organisation.id,
    defraIdEmail: organisation.email,
    defraOrganisation: organisation.defraOrganisation,
    wasteProcessingType: registration.wasteProcessingType,
    material: registration.material,
    registrationNumber: registration.registrationNumber,
    applicationId,
    applicationReference,
    spec
  })

  await grantInCaseManagement(
    organisation,
    applicationReference,
    isExporter ? 'Exporter' : 'Reprocessor',
    { tonnageBand }
  )

  await reportStep('Operator: the application reads GRANTED', () =>
    browser.waitUntil(
      async () =>
        (await openAccreditation(organisation, registration, year)) ===
        'GRANTED',
      {
        timeout: 3 * 60 * 1000,
        interval: 15000,
        timeoutMsg: `${applicationReference} did not read GRANTED for the operator`
      }
    )
  )
  return { status: 'GRANTED', applicationReference, registeredOrsIds }
}

/**
 * From /pay, pays by card on GOV.UK Pay's sandbox and comes back to the
 * payment confirmation.
 *
 * @returns {Promise<{paymentReference: string, amount: string}>}
 */
export async function payByCard(card = SANDBOX_CARD) {
  await PayPage.payByCard.click()
  await PayPage.continueButton.click()
  await GovukPayPage.waitForCardDetails()
  const amount = (await GovukPayPage.amount.getText().catch(() => '')).trim()
  await GovukPayPage.payWithCard(card)
  await waitForUrl(
    (url) => /\/payment\/return\//.test(new URL(url).pathname),
    'Did not come back from GOV.UK Pay',
    { timeout: 90000 }
  )
  const reference = $('[data-testid="payment-reference"]')
  await waitOrDescribe(
    () => reference.waitForDisplayed({ timeout: 60000 }),
    async () =>
      `The payment confirmation shows no payment reference: ${await mainText()}`
  )
  return { paymentReference: (await reference.getText()).trim(), amount }
}

/**
 * Duly makes the case management work item the browser is on. Paid by card,
 * it confirms the documents are in (the payment date is known); a charged one
 * otherwise gets today's payment date. Checks the payment reference when
 * given one.
 *
 * @returns {Promise<{charge: string, paymentReference: string, cardPaymentDate: string}>}
 */
export async function dulyMakeOpenWorkItem({ paymentReference } = {}) {
  await CmWorkItemPage.startDulyMaking()
  await expect(browser).toHaveUrl(expect.stringContaining('/duly-make'))
  await CmDulyMakePage.submitButton.waitForDisplayed({ timeout: 30000 })
  const text = async (element) =>
    (await element.getText().catch(() => '')).trim()
  const details = {
    charge: await text(CmDulyMakePage.chargeAmount),
    paymentReference: await text(CmDulyMakePage.paymentReference),
    cardPaymentDate: await text(CmDulyMakePage.cardPaymentDate)
  }
  if (paymentReference) {
    expect(details.paymentReference).toBe(paymentReference)
  }
  if (await CmDulyMakePage.documentsSubmittedCheckbox.isExisting()) {
    await CmDulyMakePage.confirmDocumentsSubmitted()
  } else if (await CmDulyMakePage.dayInput.isExisting()) {
    await CmDulyMakePage.enterPaymentDate(new Date())
  }
  await CmDulyMakePage.completeDulyMaking()
  await browser.waitUntil(
    async () =>
      (await CmWorkItemPage.stateTag.isDisplayed()) ||
      (await CmDulyMakePage.errorSummary.isDisplayed()),
    { timeout: 30000, timeoutMsg: 'Duly making did not finish' }
  )
  if (await CmDulyMakePage.errorSummary.isDisplayed()) {
    throw new Error(
      `Duly making was refused: ${await CmDulyMakePage.errorSummary.getText()}`
    )
  }
  await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.dulyMade)
  return details
}

// ── In-year changes (Manage overseas reprocessing sites) ────────────────────

/**
 * The operator's in-year change pages for one granted exporter registration.
 *
 * @param {import('./seeded-organisation.js').SeededOrganisation} organisation
 * @param {import('./seeded-organisation.js').SeededRegistration} registration
 */
export function inYearChanges(organisation, registration) {
  const manage = () =>
    manageUrl(registerEnrolFrontendUrl(), registration, organisation)
  const sitesUrl = () => `${manage()}/overseas-sites`
  const changeApplicationUrl = () => `${manage()}/change-application`
  const changeRequestsUrl = () => `${manage()}/change-requests`
  const material = registration.material

  async function openSites() {
    await openRegisterEnrolPage(sitesUrl(), organisation.email)
    await ManageOverseasSitesPage.table.waitForDisplayed({ timeout: 30000 })
  }

  // Visits each page of the sites list until visit returns something.
  async function eachSitesPage(visit) {
    await openSites()
    for (;;) {
      const found = await visit()
      if (found !== undefined) {
        return found
      }
      const nextPage = $(
        '[data-testid="overseas-sites-pagination"] .govuk-pagination__next a'
      )
      if (!(await nextPage.isExisting())) {
        return undefined
      }
      await ManageOverseasSitesPage.clickAndWaitForNextPage(nextPage)
    }
  }

  /**
   * Every site on Manage overseas reprocessing sites: its key (what its test
   * ids and links end with, which the functions below take), ORS id, status
   * tag and what can be done with it.
   */
  async function surveySites() {
    const sites = []
    await eachSitesPage(async () => {
      // A row's test ids end with its site key, which is the ORS id only for
      // some sites, so each row's key is read from its ORS id cell.
      for (const cell of await ManageOverseasSitesPage.table.$$(
        '[data-testid^="site-orsid-"]'
      )) {
        const key = (await cell.getAttribute('data-testid')).replace(
          'site-orsid-',
          ''
        )
        const tag = ManageOverseasSitesPage.orsStatusTag(key)
        sites.push({
          key,
          orsId: (await cell.getText()).trim(),
          name: (
            await ManageOverseasSitesPage.siteName(key)
              .getText()
              .catch(() => '')
          ).trim(),
          status: (await tag.isExisting()) ? (await tag.getText()).trim() : '',
          canChange:
            await ManageOverseasSitesPage.changeSiteLink(key).isExisting(),
          canAdd:
            await ManageOverseasSitesPage.addToAccreditationButton(
              key
            ).isExisting()
        })
      }
    })
    return sites
  }

  async function openSitesPageWith(siteKey) {
    const found = await eachSitesPage(async () =>
      (await ManageOverseasSitesPage.siteRow(siteKey).isExisting())
        ? true
        : undefined
    )
    if (!found) {
      throw new Error(`Site ${siteKey} is on no page of ${sitesUrl()}`)
    }
  }

  // Saving a change goes on to the change application, or back to a page
  // from which it is one step away.
  async function toChangeApplication(from) {
    await waitForUrl((url) => url !== from, `Saving did not leave ${from}`)
    if (!(await pathOf()).endsWith('/change-application')) {
      await browser.url(changeApplicationUrl())
    }
    await next('/change-application')
  }

  // Uploads a BES evidence file from an upload form and follows the journey
  // back to `backTo` (a path suffix): the status page polls, and the
  // application journey asks whether there is more evidence and to confirm.
  async function uploadBes(backTo) {
    await BesEvidencePage.submitUpload('business-plan.pdf')
    await browser.waitUntil(
      async () => {
        if ((await pathOf()).endsWith(backTo)) {
          return true
        }
        if (await $('[data-testid="answer-no"]').isExisting()) {
          await BesEvidencePage.selectNo()
          await BesEvidencePage.confirmEvidence()
        }
        return false
      },
      {
        timeout: 90000,
        interval: 2000,
        timeoutMsg: `The BES evidence upload did not come back to ${backTo}`
      }
    )
  }

  /**
   * "Update approved ORS": changes an approved site's contact details, adds an
   * interim site to it and, where the site's BES evidence is open to change,
   * uploads new evidence, then saves it to the change application. An
   * approved site's BES evidence is read-only unless the site needs it (a
   * site in the EU or the OECD does not).
   *
   * @returns {Promise<{besUploaded: boolean}>}
   */
  async function updateApprovedSite(siteKey, { contact, interimSite }) {
    await openSitesPageWith(siteKey)
    await ManageOverseasSitesPage.changeSite(siteKey)
    const updatePath = `/update/${siteKey}`
    await next(updatePath)

    await UpdateOverseasSitePage.openRowAction('contact-email')
    await UpdateOverseasSitePage.fill({
      contactName: contact.name,
      contactEmail: contact.email
    })
    await UpdateOverseasSitePage.continue()
    await next(updatePath)

    await UpdateOverseasSitePage.newInterimSite(interimSite)
    await next(updatePath)
    await UpdateOverseasSitePage.addedInterimKey(interimSite.siteName)

    const besLink = $(`a[href*="${updatePath}/bes-evidence"]`)
    const besUploaded = await besLink.isExisting()
    if (besUploaded) {
      await UpdateOverseasSitePage.clickAndWaitForNextPage(besLink)
      await next(`${updatePath}/bes-evidence`)
      await uploadBes(updatePath)
    }

    const from = await browser.getUrl()
    await UpdateOverseasSitePage.saveAndContinue()
    await toChangeApplication(from)
    return { besUploaded }
  }

  /**
   * Removes every request from the change application, such as those an
   * earlier, failed attempt left there, so each test submits only its own.
   *
   * @returns {Promise<string[]>} the request types removed
   */
  async function discardDraftRequests() {
    // Read afresh each time: a removal can land elsewhere than the change
    // application, e.g. a cancelled update on the site's page.
    const removed = []
    for (let attempt = 0; attempt < 20; attempt++) {
      const [first] = await draftRequests()
      if (!first) {
        return removed
      }
      await AccreditationRequestsPage.removeRequest(first.rowId)
      removed.push(first.type)
    }
    throw new Error(
      `The change application still has requests after removing ${removed.join(', ')}`
    )
  }

  /**
   * "Add registered ORS to accreditation": the registered site's "Add to
   * accreditation", each missing answer filled in, then saved to the change
   * application.
   */
  async function addRegisteredToAccreditation(siteKey) {
    await openSitesPageWith(siteKey)
    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.addToAccreditationButton(siteKey)
    )
    const summaryPath = `/add/${siteKey}`
    await next(summaryPath)
    const fill = async (row, enter) => {
      if (!(await AddToAccreditationPage.rowMissingTag(row).isExisting())) {
        return
      }
      await AddToAccreditationPage.openRowAction(row)
      await waitForUrl(
        (url) => !new URL(url).pathname.endsWith(summaryPath),
        `Did not open ${row} for ORS ${siteKey}`
      )
      await enter()
      await waitForUrl(
        (url) => new URL(url).pathname.endsWith(summaryPath),
        `Did not come back to ORS ${siteKey}'s summary from ${row}`,
        { timeout: 90000 }
      )
    }
    await fill('recycling-operation', async () => {
      await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
      await AddOrsRecyclingOperationPage.continue()
    })
    await fill('conditions-of-export', async () => {
      await AddOrsConditionsOfExportPage.selectNo()
      await AddOrsConditionsOfExportPage.continue()
    })
    await fill('basel-codes', async () => {
      await AddOrsBaselCodesPage.enterCodes([baselCodeFor(material)])
      await AddOrsBaselCodesPage.continue()
    })
    await fill('repatriated-loads', async () => {
      await AddOrsRepatriatedLoadsPage.enterDescription(REJECTED_LOADS)
      await AddOrsRepatriatedLoadsPage.continue()
    })
    await fill('bes-evidence', async () => {
      await BesEvidencePage.submitUpload('business-plan.pdf')
    })
    const missing = await $$('[data-testid$="-missing"]')
    if (missing.length > 0) {
      throw new Error(
        `ORS ${siteKey} still has missing answers: ${await mainText()}`
      )
    }
    const from = await browser.getUrl()
    await AddToAccreditationPage.continue()
    await toChangeApplication(from)
  }

  /**
   * A new ORS: "New approved ORS" when added to the accreditation, otherwise
   * "New registered ORS" (for the registration only).
   */
  async function addNewSite(site, { toAccreditation }) {
    await openSites()
    await ManageOverseasSitesPage.clickAndWaitForNextPage(
      ManageOverseasSitesPage.addNewSiteButton
    )
    await next('/new-overseas-site')
    await AddOrsSiteNamePage.enterSiteName(site.siteName)
    await AddOrsSiteNamePage.continue()
    await next('/location')
    await AddOrsSiteLocationPage.enterLocation(site)
    await AddOrsSiteLocationPage.continue()
    await next('/contact-details')
    await AddOrsSiteContactPage.enterContactDetails({
      name: site.contactName,
      email: site.contactEmail,
      phone: site.contactPhone
    })
    await AddOrsSiteContactPage.continue()
    await next('/recycling-operations')
    await AddOrsRecyclingOperationPage.selectPrimaryOperationCode()
    await AddOrsRecyclingOperationPage.continue()
    await next('/add-to-accreditation')
    await $(
      toAccreditation ? '[data-testid="radio-yes"]' : '[data-testid="radio-no"]'
    ).click()
    await AddOrsRecyclingOperationPage.clickAndWaitForNextPage(
      $('[data-testid="continue-button"]')
    )
    // The accreditation's questions, in whichever order the journey asks.
    for (let step = 0; step < 8; step++) {
      const path = await pathOf()
      if (path.endsWith('/check-your-answers')) {
        break
      }
      const from = await browser.getUrl()
      if (path.endsWith('/bes-evidence')) {
        await uploadBes('/check-your-answers')
        break
      } else if (path.endsWith('/basel-codes')) {
        await AddOrsBaselCodesPage.enterCodes([baselCodeFor(material)])
        await AddOrsBaselCodesPage.continue()
      } else if (path.endsWith('/rejected-loads')) {
        await AddOrsRepatriatedLoadsPage.enterDescription(REJECTED_LOADS)
        await AddOrsRepatriatedLoadsPage.continue()
      } else if (path.endsWith('/conditions-of-export')) {
        await AddOrsConditionsOfExportPage.selectNo()
        await AddOrsConditionsOfExportPage.continue()
      } else {
        throw new Error(
          `Adding ${site.siteName}: unexpected ${path}: ${await mainText()}`
        )
      }
      await waitForUrl((url) => url !== from, `${path} did not continue`)
    }
    await next('/check-your-answers')
    await NewOrsCheckAnswersPage.continue()
    await next('/change-application')
  }

  /** The change application's requests: each row's id and request type. */
  async function draftRequests() {
    await browser.url(changeApplicationUrl())
    if (!(await pathOf()).endsWith('/change-application')) {
      // An empty change application sends the operator back.
      return []
    }
    const requests = []
    for (const row of await AccreditationRequestsPage.requestRows) {
      const rowId = (await row.getAttribute('data-testid')).replace(
        'request-row-',
        ''
      )
      requests.push({
        rowId,
        type: (
          await AccreditationRequestsPage.requestType(rowId).getText()
        ).trim(),
        text: (await row.getText()).replace(/\s+/g, ' ').trim()
      })
    }
    return requests
  }

  /**
   * Submits the change application through its declaration. A charged one
   * stops on /pay, which gives the submission reference; one with nothing to
   * pay goes straight to its confirmation.
   *
   * @returns {Promise<{submissionReference: string, charged: boolean}>}
   */
  async function submitChangeApplication() {
    await browser.url(changeApplicationUrl())
    await next('/change-application')
    await AccreditationRequestsPage.continue()
    await next('/declaration')
    await SubmitApplicationPage.submitApplication()
    await waitForUrl(
      (url) => /\/(submitted|pay|payment)$/.test(new URL(url).pathname),
      'Submitting did not reach the confirmation or payment page',
      { timeout: 60000 }
    )
    const charged = /\/(pay|payment)$/.test(await pathOf())
    const reference = charged
      ? await (await PayPage.references)[0].getText()
      : await UpdateOverseasSitePage.submittedReference.getText()
    return { submissionReference: reference.trim(), charged }
  }

  return {
    manage,
    sitesUrl,
    changeApplicationUrl,
    changeRequestsUrl,
    openSites,
    surveySites,
    updateApprovedSite,
    addRegisteredToAccreditation,
    addNewSite,
    draftRequests,
    discardDraftRequests,
    submitChangeApplication,
    payByCard
  }
}

/**
 * The in-year change application's work items in case management, by its
 * submission reference, once it lists all `count` of them.
 *
 * @returns {Promise<Awaited<ReturnType<typeof CmWorkItemsPage.workItems>>>}
 */
export async function findSubmissionInCaseManagement(
  submissionReference,
  { count, timeout = 3 * 60 * 1000 }
) {
  let items = []
  await browser.waitUntil(
    async () => {
      await CmWorkItemsPage.open()
      await CmWorkItemsPage.searchByReference(submissionReference)
      items = (await CmWorkItemsPage.workItems()).filter(
        (item) => item.submissionReference.split(' ')[0] === submissionReference
      )
      return items.length >= count
    },
    {
      timeout,
      interval: 10000,
      timeoutMsg: `Case management did not list ${count} work items for ${submissionReference}`
    }
  )
  return items
}

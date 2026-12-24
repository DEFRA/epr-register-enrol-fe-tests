import { browser, expect, $ } from '@wdio/globals'
import ChangeRequestDetailPage from 'page-objects/change-request-detail.page'
import ChangeRequestResponsePage from 'page-objects/change-request-response.page'
import ChangeRequestsPage from 'page-objects/change-requests.page'
import CmDulyMakePage from 'page-objects/cm-duly-make.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import ManageRegistrationAccreditationPage from 'page-objects/manage-registration-accreditation.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'

import { caseManagementFrontendUrl } from '../../config.js'
import {
  WORK_ITEM_STATES,
  approveWorkItem,
  confirmApplicantContact,
  queryWorkItem,
  refuseWorkItem,
  signInToCaseManagement
} from '../../helpers/case-management-journey.js'
import {
  findSubmissionInCaseManagement,
  grantExporterAccreditation,
  inYearChanges,
  openAccreditation
} from '../../helpers/integration-organisation/in-year-changes-journey.js'
import { SPEC_MATERIALS } from '../../helpers/integration-organisation/integration-specs.js'
import { requireSeededOrganisation } from '../../helpers/integration-organisation/index.js'
import { openRegisterEnrolPage } from '../../helpers/integration-organisation/register-enrol-sign-in.js'
import { reportDetails, reportStep } from '../../helpers/report-step.js'
import { waitForPath } from '../../helpers/wait-for-url.js'

// In-year changes on the run's seeded organisation, after its accreditation is
// granted. onPrepare seeds the organisation once, with overseas reprocessing
// sites (ORSs) on its plastic and aluminium exporter registrations: accredited
// (approved) and registered only (seeded-organisation.js). No other spec
// applies for either, so this one:
//
//   Setup   grants the first of them not yet applied for (plastic on a fresh
//           organisation), keeping the approved ORSs and leaving the
//           registered ones registered, so both are there to change in year.
//   Test 1  one change application holding several in-year changes: a new ORS
//           for the registration only, an update to an approved ORS (its
//           contact and a new interim site) and a new ORS added to the
//           accreditation, in India so with new BES evidence (the seeded
//           ORSs are all in the EU, where an approved ORS's BES evidence is
//           read-only). Submitted, and paid by card on GOV.UK
//           Pay's sandbox. In case management: found by its submission
//           reference, its organisation, submission and payment references
//           checked, every change listed. The regulator queries the new
//           accredited ORS; the operator answers with an interim site and BES
//           evidence; the regulator sees the answer. Every change is duly
//           made, granted and the applicant contacted, and the operator sees
//           them granted.
//   Test 2  a change application adding a registered ORS to the accreditation
//           (or, once none is free, a new ORS),
//           paid by card, refused and the applicant contacted, and the
//           operator sees it refused.
//
// The tests share the organisation and run in order: each skips, saying why,
// when the one it builds on did not get as far as it needs, and each starts by
// clearing whatever an earlier, failed attempt left in the change application.

const YEAR = Number(process.env.ACCREDITATION_YEAR || 2027)
// The exporter materials this spec applies for, in order, each seeded with
// approved and registered overseas sites (seeded-organisation.js). Setup takes
// the first not yet applied for, so a rerun or retry on the same organisation
// starts on a fresh accreditation; only when neither is free does it reuse a
// granted one. accreditation-workflow applies for none of them
// (integration-specs.js).
const MATERIALS = SPEC_MATERIALS.inYearChanges
const runId = Date.now().toString(36).slice(-5).toUpperCase()
// An add-ORS approval's effective date must fall in the accreditation year:
// today, or the year's first day while it is still to come.
const EFFECTIVE_DATE = (() => {
  const today = new Date().toISOString().slice(0, 10)
  const yearStart = `${YEAR}-01-01`
  return today < yearStart ? yearStart : today
})()

const newSite = (label, n) => ({
  siteName: `IYC ${runId} ${label}`,
  addressLine1: `${20 + n} Havenlaan`,
  townOrCity: 'Antwerp',
  country: 'Belgium',
  coordinates: `${(51.2194 + n / 1000).toFixed(4)}, 4.4025`,
  contactName: 'Els Peeters',
  contactEmail: `iyc.${runId.toLowerCase()}.${n}@example.com`,
  contactPhone: '+32 3 555 0142'
})

const REGISTERED_ONLY_SITE = newSite('Registered Only Reprocessing', 1)
// Outside the EU and the OECD, so the site needs BES evidence.
const NEW_ACCREDITED_SITE = {
  ...newSite('Accredited Reprocessing', 2),
  addressLine1: '12 Mahim Causeway',
  townOrCity: 'Mumbai',
  country: 'India',
  coordinates: '19.0760, 72.8777',
  contactPhone: '+91 22 5550 0142'
}
// Test 2's stand-in, in the EU so with no BES evidence to give.
const REFUSED_SITE = newSite('Refused Reprocessing', 3)
const UPDATE_CONTACT = {
  name: 'Updated Approved Contact',
  email: `updated.approved.${runId.toLowerCase()}@example.com`
}
const UPDATE_INTERIM_SITE = {
  siteName: `IYC ${runId} Update Interim Depot`,
  country: 'Netherlands',
  codes: ['R13']
}
const QUERY_INTERIM_SITE = {
  siteName: `IYC ${runId} Query Interim Depot`,
  townOrCity: 'Rotterdam',
  country: 'Netherlands',
  codes: ['R13']
}
const QUERY_REASON =
  'Please add the interim site the waste passes through and the evidence of broadly equivalent standards.'

const skipBecause = (context, reason) => {
  process.stdout.write(`Skipping "${context.test.title}": ${reason}\n`)
  context.skip()
}

describe('In-year changes on a granted exporter accreditation - test environment', function () {
  let organisation
  let registration
  let iyc
  let granted = false
  let test1 = {}

  // Case management: the work item for one request type of the submission.
  const itemOfType = (items, pattern) => {
    const item = items.find((candidate) => pattern.test(candidate.requestType))
    if (!item) {
      throw new Error(
        `No ${pattern} request among ${items.map((i) => i.requestType).join(', ')}`
      )
    }
    return item
  }

  async function openWorkItem(workItemId) {
    await browser.url(`${caseManagementFrontendUrl}/work-items/${workItemId}`)
    await CmWorkItemPage.waitUntilLoaded()
  }

  // Duly makes the open work item. A card payment has its date already; a
  // charged item without one is given today's.
  async function dulyMakeOpenItem({ paymentReference } = {}) {
    await CmWorkItemPage.startDulyMaking()
    await expect(browser).toHaveUrl(expect.stringContaining('/duly-make'))
    await CmDulyMakePage.submitButton.waitForDisplayed({ timeout: 30000 })
    const details = {
      charge: (
        await $('[data-testid="duly-making-charge-amount"]')
          .getText()
          .catch(() => '')
      ).trim(),
      paymentReference: (
        await $('[data-testid="duly-making-payment-reference"]')
          .getText()
          .catch(() => '')
      ).trim()
    }
    if (paymentReference) {
      expect(details.paymentReference).toBe(paymentReference)
    }
    details.cardPaymentDate = (
      await CmDulyMakePage.cardPaymentDate.getText().catch(() => '')
    ).trim()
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

  // The operator's "Change requests" page: each of the submission's items by
  // its row's text, with its status.
  async function operatorItems(submissionReference) {
    await openRegisterEnrolPage(
      `${iyc.changeRequestsUrl()}?reference=${encodeURIComponent(submissionReference)}`,
      organisation.email
    )
    await ChangeRequestsPage.table.waitForDisplayed({ timeout: 30000 })
    const items = []
    for (const id of await ChangeRequestsPage.rowItemIds()) {
      items.push({
        id,
        text: (await ChangeRequestsPage.row(id).getText())
          .replace(/\s+/g, ' ')
          .trim(),
        status: (await ChangeRequestsPage.status(id).getText()).trim()
      })
    }
    return items
  }

  before(function () {
    organisation = requireSeededOrganisation()
  })

  // The first of MATERIALS whose accreditation can still be applied for, or
  // failing that the first already granted.
  async function chooseRegistration() {
    const candidates = MATERIALS.map((material) =>
      organisation.registrations.find(
        (candidate) =>
          candidate.wasteProcessingType === 'exporter' &&
          candidate.material === material &&
          !candidate.glassRecyclingProcess
      )
    ).filter(Boolean)
    const statuses = []
    let granted
    for (const candidate of candidates) {
      const status = await openAccreditation(organisation, candidate, YEAR)
      statuses.push(`${candidate.material}: ${status}`)
      if (['NOT STARTED', 'IN PROGRESS'].includes(status)) {
        return { registration: candidate, statuses }
      }
      if (status === 'GRANTED' && !granted) {
        granted = candidate
      }
    }
    if (!granted) {
      throw new Error(
        `None of ${MATERIALS.join(', ')} can be applied for or used on organisation ${organisation.orgId}: ${statuses.join('; ') || 'no such exporter registrations'}`
      )
    }
    return { registration: granted, statuses }
  }

  it(`Setup: grants an exporter's ${YEAR} accreditation (${MATERIALS.join(' or ')}) with its registered sites left registered`, async function () {
    const chosen = await reportStep(
      `Operator: choose the first of ${MATERIALS.join(', ')} not yet applied for`,
      () => chooseRegistration()
    )
    registration = chosen.registration
    reportDetails('Exporter registration', {
      material: registration.material,
      registrationNumber: registration.registrationNumber,
      statuses: chosen.statuses
    })
    iyc = inYearChanges(organisation, registration)
    const result = await grantExporterAccreditation(
      organisation,
      registration,
      {
        year: YEAR
      }
    )
    reportDetails('Accreditation', result)

    // A draft request holds its site: no Change or Add to accreditation on it.
    const leftOver = await iyc.discardDraftRequests()
    if (leftOver.length > 0) {
      reportDetails('Removed from the change application first', leftOver)
    }
    const sites = await reportStep('Operator: the overseas sites', () =>
      iyc.surveySites()
    )
    reportDetails('Overseas sites', sites)
    // Both kinds are seeded. A site held by an open request (from an earlier
    // run on a reused organisation) offers neither Change nor Add, so only
    // one approved site free to change is needed: Test 2 manages without a
    // free registered one.
    expect(
      sites.filter((s) => /approved/i.test(s.status)).length
    ).toBeGreaterThanOrEqual(1)
    expect(
      sites.filter((s) => /registered/i.test(s.status)).length
    ).toBeGreaterThanOrEqual(1)
    expect(
      sites.filter((s) => /approved/i.test(s.status) && s.canChange).length
    ).toBeGreaterThanOrEqual(1)
    granted = true
  })

  it('Test 1: submits several in-year changes as one application, paid by card, then queried, updated and granted', async function () {
    if (!granted) {
      skipBecause(this, 'Setup did not grant the accreditation')
    }

    // ── Operator: the change application ──────────────────────────────────
    await iyc.discardDraftRequests()
    const sites = await iyc.surveySites()
    const approved = sites.find(
      (s) => /approved/i.test(s.status) && s.canChange
    )
    await reportStep(
      `Operator: new ORS for the registration only (${REGISTERED_ONLY_SITE.siteName})`,
      () => iyc.addNewSite(REGISTERED_ONLY_SITE, { toAccreditation: false })
    )
    await reportStep(
      `Operator: update approved ORS ${approved.orsId}: contact and interim site ${UPDATE_INTERIM_SITE.siteName}`,
      () =>
        iyc.updateApprovedSite(approved.key, {
          contact: UPDATE_CONTACT,
          interimSite: UPDATE_INTERIM_SITE
        })
    )
    await reportStep(
      `Operator: new ORS added to the accreditation, with BES evidence (${NEW_ACCREDITED_SITE.siteName}, ${NEW_ACCREDITED_SITE.country})`,
      () => iyc.addNewSite(NEW_ACCREDITED_SITE, { toAccreditation: true })
    )
    const drafted = await iyc.draftRequests()
    reportDetails('Change application', drafted)
    expect(drafted).toHaveLength(3)

    const submitted = await reportStep(
      'Operator: submit the change application',
      () => iyc.submitChangeApplication()
    )
    reportDetails('Submitted', submitted)
    expect(submitted.submissionReference).toMatch(/^SUB-\d{4}-\d{4,}$/)
    expect(submitted.charged).toBe(true)
    const payment = await reportStep(
      'Operator: pay by card on GOV.UK Pay',
      () => iyc.payByCard()
    )
    reportDetails('Payment', payment)
    expect(payment.paymentReference).not.toBe('')
    const { submissionReference } = submitted
    test1 = { submissionReference, ...payment }

    // ── Case management: the submission ───────────────────────────────────
    await signInToCaseManagement()
    const items = await reportStep(
      `Case management: search by submission reference ${submissionReference}`,
      () =>
        findSubmissionInCaseManagement(submissionReference, {
          count: drafted.length
        })
    )
    reportDetails(
      'Work items',
      items.map((item) => ({
        ...item,
        url: `${caseManagementFrontendUrl}/work-items/${item.workItemId}`
      }))
    )
    await reportStep(
      'Case management: every change is listed, with the organisation and submission reference',
      async () => {
        expect(items).toHaveLength(drafted.length)
        for (const item of items) {
          expect(item.organisation).toContain(organisation.name)
          expect(item.organisation).toContain(String(organisation.orgId))
          expect(item.submissionReference).toContain(submissionReference)
          expect(item.submissionReference).toContain(
            `${drafted.length} requests`
          )
          expect(item.state).toBe(WORK_ITEM_STATES.notStarted)
        }
      }
    )
    const newRegistered = itemOfType(items, /new registered/i)
    const update = itemOfType(items, /update approved/i)
    const newAccredited = itemOfType(items, /new approved|add.*ors/i)

    for (const item of [newRegistered, update, newAccredited]) {
      await reportStep(
        `Case management: duly make ${item.requestType} (${item.reference})`,
        async () => {
          await openWorkItem(item.workItemId)
          const details = await dulyMakeOpenItem()
          reportDetails(`${item.requestType} payment details`, details)
          item.payment = details
        }
      )
    }
    await reportStep(
      `Case management: the charged changes carry the payment reference ${payment.paymentReference}`,
      () => {
        const charged = items.filter(
          (item) =>
            item.payment.paymentReference &&
            item.payment.paymentReference !== '-'
        )
        expect(charged.length).toBeGreaterThanOrEqual(1)
        for (const item of charged) {
          expect(item.payment.paymentReference).toBe(payment.paymentReference)
        }
      }
    )

    // ── Query and response on the new accredited ORS ──────────────────────
    await reportStep(
      `Case management: query ${newAccredited.requestType} (${newAccredited.reference})`,
      async () => {
        await openWorkItem(newAccredited.workItemId)
        await queryWorkItem({ sections: [], reason: QUERY_REASON })
        await expect(CmWorkItemPage.stateTag).toHaveText(
          WORK_ITEM_STATES.queried
        )
      }
    )

    await reportStep(
      `Operator: answer the query with interim site ${QUERY_INTERIM_SITE.siteName} and BES evidence`,
      async () => {
        let queried
        await browser.waitUntil(
          async () => {
            queried = (await operatorItems(submissionReference)).find((item) =>
              /queried/i.test(item.status)
            )
            return Boolean(queried)
          },
          {
            timeout: 3 * 60 * 1000,
            interval: 15000,
            timeoutMsg: `The operator's change requests never showed ${submissionReference} Queried`
          }
        )
        await ChangeRequestsPage.openItem(queried.id)
        await ChangeRequestDetailPage.pageHeading.waitForDisplayed()
        const itemPath = new URL(await browser.getUrl()).pathname

        await ChangeRequestResponsePage.addInterimSite(QUERY_INTERIM_SITE)
        await waitForPath(itemPath, { timeout: 60000 })
        await expect($('main')).toHaveText(
          expect.stringContaining(QUERY_INTERIM_SITE.siteName)
        )

        await ChangeRequestDetailPage.changeRow('bes-evidence')
        await waitForPath(`${itemPath}/bes-evidence`)
        await ChangeRequestResponsePage.submitUpload('business-plan.pdf')
        await waitForPath(itemPath, { timeout: 90000 })
        await expect(
          ChangeRequestDetailPage.rowValue('bes-evidence')
        ).toHaveText(expect.stringContaining('business-plan'))

        await ChangeRequestDetailPage.saveAndContinue()
        await waitForPath(`${itemPath}/declaration`)
        await SubmitApplicationPage.submitApplication()
        await ManageRegistrationAccreditationPage.successBanner.waitForDisplayed(
          {
            timeout: 60000
          }
        )
        await expect(
          ManageRegistrationAccreditationPage.successBanner
        ).toHaveText(expect.stringContaining('Application updated'))
      }
    )

    await reportStep(
      'Case management: the regulator sees the operator’s answer',
      async () => {
        await browser.waitUntil(
          async () => {
            await openWorkItem(newAccredited.workItemId)
            return (
              (await CmWorkItemPage.stateTag.getText()).trim() ===
              WORK_ITEM_STATES.updated
            )
          },
          {
            timeout: 3 * 60 * 1000,
            interval: 15000,
            timeoutMsg: `${newAccredited.reference} did not become ${WORK_ITEM_STATES.updated}`
          }
        )
        const response = $('[data-testid="operator-response"]')
        await expect(response).toBeDisplayed()
        await expect(response).toHaveText(
          expect.stringContaining(QUERY_INTERIM_SITE.siteName)
        )
        await expect(
          $('[data-testid="operator-response-bes-files"]')
        ).toHaveText(expect.stringContaining('business-plan'))
      }
    )

    // ── Determination and contact ─────────────────────────────────────────
    for (const item of [newRegistered, update, newAccredited]) {
      await reportStep(
        `Case management: grant ${item.requestType} (${item.reference}) and confirm the applicant has been contacted`,
        async () => {
          await openWorkItem(item.workItemId)
          const landed = await approveWorkItem({
            note: `Granted by the in-year changes test (${runId}).`,
            effectiveDate: EFFECTIVE_DATE
          })
          if (landed !== 'confirm-contact') {
            await expect(CmWorkItemPage.stateTag).toHaveText(
              WORK_ITEM_STATES.approved
            )
          }
          await openWorkItem(item.workItemId)
          await confirmApplicantContact()
          await expect(CmWorkItemPage.stateTag).toHaveText(
            WORK_ITEM_STATES.granted
          )
        }
      )
    }

    await reportStep('Operator: every change reads granted', async () => {
      let operator = []
      await browser
        .waitUntil(
          async () => {
            operator = await operatorItems(submissionReference)
            return (
              operator.length === drafted.length &&
              operator.every((item) => /granted|approved/i.test(item.status))
            )
          },
          { timeout: 3 * 60 * 1000, interval: 15000 }
        )
        .catch(() => {})
      reportDetails('Operator change requests', operator)
      expect(operator).toHaveLength(drafted.length)
      for (const item of operator) {
        expect(item.status).toMatch(/granted|approved/i)
      }
    })
    test1.done = true
  })

  it('Test 2: refuses a change application, and the operator sees it refused', async function () {
    if (!granted) {
      skipBecause(this, 'Setup did not grant the accreditation')
    }

    const leftOver = await iyc.discardDraftRequests()
    if (leftOver.length > 0) {
      reportDetails('Removed from the change application first', leftOver)
    }
    // A registered ORS stays held by its request once that is submitted, so
    // once each has been asked for (by earlier runs on a reused
    // organisation), a new ORS for the accreditation stands in for it.
    const registered = (await iyc.surveySites()).find((s) => s.canAdd)
    if (registered) {
      await reportStep(
        `Operator: add registered ORS ${registered.orsId} to the accreditation`,
        () => iyc.addRegisteredToAccreditation(registered.key)
      )
    } else {
      await reportStep(
        `Operator: no registered ORS is free, so a new ORS added to the accreditation (${REFUSED_SITE.siteName})`,
        () => iyc.addNewSite(REFUSED_SITE, { toAccreditation: true })
      )
    }
    const drafted = await iyc.draftRequests()
    reportDetails('Change application', drafted)
    expect(drafted).toHaveLength(1)

    const submitted = await reportStep(
      'Operator: submit the change application',
      () => iyc.submitChangeApplication()
    )
    reportDetails('Submitted', submitted)
    const { submissionReference } = submitted
    let payment
    if (submitted.charged) {
      payment = await reportStep('Operator: pay by card on GOV.UK Pay', () =>
        iyc.payByCard()
      )
      reportDetails('Payment', payment)
    }

    await signInToCaseManagement()
    const [item] = await reportStep(
      `Case management: search by submission reference ${submissionReference}`,
      () => findSubmissionInCaseManagement(submissionReference, { count: 1 })
    )
    reportDetails('Work item', {
      ...item,
      url: `${caseManagementFrontendUrl}/work-items/${item.workItemId}`
    })
    expect(item.organisation).toContain(organisation.name)
    expect(item.organisation).toContain(String(organisation.orgId))

    await reportStep(
      `Case management: duly make ${item.reference}`,
      async () => {
        await openWorkItem(item.workItemId)
        await dulyMakeOpenItem({ paymentReference: payment?.paymentReference })
      }
    )
    await reportStep(
      `Case management: refuse ${item.reference} and confirm the applicant has been contacted`,
      async () => {
        await refuseWorkItem({
          note: `Refused by the in-year changes test (${runId}).`
        })
        await expect(CmWorkItemPage.stateTag).toHaveText(
          WORK_ITEM_STATES.refused
        )
        await confirmApplicantContact()
        await expect(CmWorkItemPage.stateTag).toHaveText(
          WORK_ITEM_STATES.refused
        )
      }
    )

    await reportStep('Operator: the change reads refused', async () => {
      let operator = []
      await browser
        .waitUntil(
          async () => {
            operator = await operatorItems(submissionReference)
            return operator.some((row) => /refused|rejected/i.test(row.status))
          },
          { timeout: 3 * 60 * 1000, interval: 15000 }
        )
        .catch(() => {})
      reportDetails('Operator change requests', operator)
      expect(operator).toHaveLength(1)
      expect(operator[0].status).toMatch(/refused|rejected/i)
    })
  })
})

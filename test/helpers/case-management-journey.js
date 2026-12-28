import { browser, expect } from '@wdio/globals'
import CmLoginPage from 'page-objects/cm-login.page'
import CmWorkItemsPage from 'page-objects/cm-work-items.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'
import CmDulyMakePage from 'page-objects/cm-duly-make.page'
import CmQueryPage from 'page-objects/cm-query.page'
import CmDecisionPage from 'page-objects/cm-decision.page'
import CmConfirmContactPage from 'page-objects/cm-confirm-contact.page'

// Work item states as the case management list and case header render them.
// "Not started" is the state a freshly submitted application arrives in — the
// list filter calls the same thing "submitted", so the label is the only
// reliable thing to match on in the UI.
export const WORK_ITEM_STATES = {
  notStarted: 'Not started',
  dulyMade: 'Duly made',
  queried: 'Queried',
  updated: 'Updated',
  // An approved determination still waiting on "Confirm applicant contact".
  approved: 'Approved',
  granted: 'Granted',
  // RA-495: a refused determination, both while it waits on "Confirm
  // applicant contact" and once that closes the case.
  refused: 'Refused'
}

export async function signInToCaseManagement() {
  await CmLoginPage.login()
}

/**
 * Filters the work item list by organisation (or, given only a reference,
 * searches it by that reference) and returns the first work item matching
 * the given applicant type and state.
 *
 * @param {object} options
 * @param {string} options.organisation   Organisation name to search for.
 * @param {string} [options.applicantType] e.g. 'Exporter'; any when not given.
 * @param {string} options.state          One of WORK_ITEM_STATES.
 * @param {string} [options.reference]    The application reference, to pick
 *   out one particular application rather than the first of its type.
 * @param {string} [options.applicationType] An Application type filter
 *   option's value, e.g. update-ors, to list only that type.
 * @param {string} [options.submissionReference] An in-year change's SUB
 *   reference, as the operator was given it, to pick out its work item when
 *   its own reference is not known.
 * @returns {Promise<{workItemId: string, reference: string, state: string,
 *   material: string, applicantType: string}>}
 */
export async function findWorkItem({
  organisation,
  applicantType,
  state,
  reference,
  applicationType,
  submissionReference
}) {
  await CmWorkItemsPage.open()
  // The list shows 20 work items a page, so one application of an
  // organisation with more is searched for by its reference, which no other
  // work item shares; otherwise the organisation's first page is read.
  if (reference && !applicationType) {
    await CmWorkItemsPage.searchByReference(reference)
  } else {
    await CmWorkItemsPage.filterApplications(organisation, { applicationType })
  }

  const workItems = await CmWorkItemsPage.workItems()
  // An in-year change card gives its SUB reference with its request count
  // when it has more than one, e.g. "SUB-2026-0001 (2 requests)".
  const match = workItems.find(
    (workItem) =>
      (!applicantType || workItem.applicantType.includes(applicantType)) &&
      workItem.state === state &&
      (!reference || workItem.reference === reference) &&
      (!submissionReference ||
        workItem.submissionReference.split(' ')[0] === submissionReference)
  )

  if (!match) {
    const listed = workItems
      .map((w) =>
        [w.reference, w.applicantType, w.state, w.submissionReference]
          .filter(Boolean)
          .join(' ')
      )
      .join('\n  ')
    const which = [reference, submissionReference].filter(Boolean).join(' ')
    throw new Error(
      `No ${applicantType ? `${applicantType} ` : ''}work item${which ? ` ${which}` : ''} for "${organisation}" is in ${state}. ` +
        `The list holds:\n  ${listed || '(nothing)'}`
    )
  }

  return match
}

/**
 * Records a payment date against the work item, which duly makes it. RA-782:
 * a paymentDate of null duly makes a type that is never charged (an ORS
 * update), whose page has no payment date to enter.
 *
 * Leaves the browser on the work item, which then shows the confirmation
 * banner and the Duly made state.
 */
export async function dulyMakeWorkItem({ paymentDate = new Date() } = {}) {
  await CmWorkItemPage.startDulyMaking()
  await expect(browser).toHaveUrl(expect.stringContaining('/duly-make'))

  if (paymentDate === null) {
    await CmDulyMakePage.submitButton.waitForDisplayed({ timeout: 30000 })
  } else {
    await CmDulyMakePage.enterPaymentDate(paymentDate)
  }
  await CmDulyMakePage.completeDulyMaking()

  await CmWorkItemPage.waitUntilLoaded()
}

/**
 * Queries the given sections, which unlocks them for the operator to update.
 * Values come from QUERY_SECTIONS in cm-query.page.js.
 */
export async function queryWorkItem({ sections, reason }) {
  await CmWorkItemPage.startQuery()
  await expect(browser).toHaveUrl(expect.stringContaining('/query'))

  await CmQueryPage.sendQuery({ sections, reason })

  await CmWorkItemPage.waitUntilLoaded()
}

/**
 * Logs the determination on the work item, the first of its two steps.
 * Approving mints the accreditation and moves the work item to Approved, where
 * it waits for confirmApplicantContact; it cannot be undone. An add-ORS
 * approval also enters effectiveDate (yyyy-MM-dd, today's UK date when not
 * given), as does an ORS withdrawal's (its valid to date).
 *
 * Leaves the browser on the work item, except for an ORS withdrawal, whose
 * approval goes straight on to "Confirm applicant contact" (RA-812 AC04). It
 * asserts it landed on `expectLanding`, so a type that starts landing
 * elsewhere fails here rather than later.
 *
 * @param {object} [options]
 * @param {'work-item'|'confirm-contact'} [options.expectLanding] where the
 *   approval should land, the work item by default
 * @returns {Promise<'work-item'|'confirm-contact'>} where it landed
 */
export async function approveWorkItem({
  note,
  effectiveDate,
  expectLanding = 'work-item'
} = {}) {
  await CmWorkItemPage.startDetermination()
  await expect(browser).toHaveUrl(expect.stringContaining('/decision'))

  await CmDecisionPage.approve({ note, effectiveDate })

  let landed
  await browser.waitUntil(
    async () => {
      if ((await browser.getUrl()).includes('/confirm-contact')) {
        landed = 'confirm-contact'
      } else if (await CmWorkItemPage.stateTag.isDisplayed()) {
        landed = 'work-item'
      }
      return Boolean(landed)
    },
    {
      timeout: 30000,
      timeoutMsg:
        'Approving landed on neither the work item nor Confirm applicant contact'
    }
  )
  expect(landed).toBe(expectLanding)
  return landed
}

/**
 * RA-495: logs a refusal on the work item, the first of its two steps. It
 * moves to Refused, where it waits for confirmApplicantContact; it cannot be
 * undone.
 */
export async function refuseWorkItem({ note } = {}) {
  await CmWorkItemPage.startDetermination()
  await expect(browser).toHaveUrl(expect.stringContaining('/decision'))

  await CmDecisionPage.refuse({ note })

  await CmWorkItemPage.waitUntilLoaded()
}

/**
 * The second step of the determination: confirms the applicant has been
 * contacted about it, which applies it. An Approved work item moves to
 * Granted; a Refused one stays Refused and its case closes. Leaves the
 * browser on the work item.
 */
export async function confirmApplicantContact() {
  await CmWorkItemPage.startConfirmApplicantContact()
  await expect(browser).toHaveUrl(expect.stringContaining('/confirm-contact'))

  await CmConfirmContactPage.confirmContacted()

  await CmWorkItemPage.waitUntilLoaded()
}

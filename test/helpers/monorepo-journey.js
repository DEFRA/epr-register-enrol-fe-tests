import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import ManageOverseasSitesPage from 'page-objects/manage-overseas-sites.page'
import OperatorAccreditationPage from 'page-objects/operator-accreditation.page'
import TaskListPage from 'page-objects/tasklist.page'
import CmQueryPage from 'page-objects/cm-query.page'
import CmWorkItemPage from 'page-objects/cm-work-item.page'

import {
  WORK_ITEM_STATES,
  approveWorkItem,
  confirmApplicantContact,
  dulyMakeWorkItem,
  signInToCaseManagement
} from './case-management-journey.js'
import {
  UPDATE_OVERSEAS_SITE_TYPE_ID,
  clearApplications,
  clearChangeRequests,
  discardOverseasSitesSnapshot,
  orsWorkItemsFor,
  resetOverseasSites,
  skipUnlessMonorepoRun,
  workItemsFor
} from './monorepo.js'
import { continueReview } from './monorepo-case-management.js'
import { completeStubOverseasSites } from './monorepo-overseas-sites.js'
import { confirmOverseasSites } from './query-response-journey.js'
import { reportDetails, reportStep } from './report-step.js'
import {
  completeOutstandingTasks,
  submitAndAssertConfirmation
} from './reex-reaccreditation.js'
import { readSeededYear } from './seeded-year.js'
import { waitForPath } from './wait-for-url.js'
import { accreditationYear } from '../config.js'
import {
  MANAGE_PATH,
  MATERIAL,
  ORGANISATION_ID,
  ORGANISATION_NAME
} from '../fixtures/in-year-update-org.js'

/** Signs in through the stub as the operator. */
export async function signInAsOperator() {
  await LoginPage.openOperatorLogin()
  await LoginPage.loginAsOperator()
}

/**
 * Clears the organisation's application and work items, so the run always
 * starts from Not started, then signs in through the stub as the operator.
 *
 * @param {...{ organisationId: string, registrationId: string }} orgs
 */
export async function startFresh(...orgs) {
  for (const org of orgs) {
    const cleared = await clearApplications(org)
    reportDetails(`Cleared organisation ${org.organisationId}`, cleared)
  }

  await browser.deleteCookies()
  await signInAsOperator()
}

/**
 * Opens the organisation's accreditation landing page.
 *
 * @param {{ organisationId: string, registrationId: string, material: string }} org
 * @returns {Promise<string>} the application status it shows, e.g. Queried
 */
export async function openAccreditation(org) {
  await browser.url(
    `/operator-accreditation/${org.organisationId}/${org.registrationId}/${org.material}/${accreditationYear}`
  )
  await OperatorAccreditationPage.applicationStatus.waitForDisplayed({
    timeout: 30000
  })
  return OperatorAccreditationPage.applicationStatus.getText()
}

/**
 * Opens the organisation's accreditation page, completes every task, submits,
 * and checks the confirmation page and the case management work item the
 * submission raised.
 *
 * @param {object}  options
 * @param {{ organisationId: string, registrationId: string, material: string }} options.org
 * @param {boolean} options.isExporter
 * @returns {Promise<string>} the application reference
 */
export async function submitAccreditation({ org, isExporter }) {
  expect(await openAccreditation(org)).toBe('Not started')

  await OperatorAccreditationPage.clickContinue()
  await browser.waitUntil(
    async () => (await browser.getUrl()).includes('/accreditation/task-list/'),
    { timeout: 30000, timeoutMsg: 'Did not reach the task list' }
  )

  const journeyMaterial = isExporter
    ? await completeExporterTasks()
    : await completeOutstandingTasks({ isExporter: false })
  await TaskListPage.assertAllTasksCompleted({ isExporter })
  await TaskListPage.continueToSubmit()

  const reference = await submitAndAssertConfirmation(journeyMaterial)

  // The monorepo runs the real case management backend, not the sandbox's
  // stub, so the submission must have raised a work item there.
  let workItems = []
  await browser.waitUntil(
    async () => {
      workItems = await workItemsFor(org)
      return workItems.some((item) => item.applicationReference === reference)
    },
    {
      timeout: 30000,
      // Each check is a docker exec, so not every 250ms.
      interval: 2000,
      timeoutMsg: `No case management work item for application ${reference}`
    }
  )

  reportDetails('Submitted', { reference, workItems })
  return reference
}

/**
 * Exporter tasks: the shared ones first, as the overseas sites task only
 * opens once they are done. Then the stub overseas sites, which need filling
 * in before they can be confirmed (monorepo-overseas-sites.js). Their BES
 * evidence is uploaded on each site as they are confirmed. Leaves the browser
 * on the task list.
 *
 * @returns {Promise<string>} the material, as the journey names it
 */
async function completeExporterTasks() {
  const material = await completeOutstandingTasks({ isExporter: false })
  const applicationId = (await browser.getUrl())
    .split('/accreditation/task-list/')[1]
    .split(/[/?]/)[0]

  await completeStubOverseasSites(applicationId)
  await confirmOverseasSites()
  await expect(TaskListPage.overseasSitesStatus).toHaveText('Completed')

  // Nothing should be left, but this also picks up an application an earlier
  // run left part-finished.
  await completeOutstandingTasks({ isExporter: true })
  return material
}

/**
 * Waits for the overseas sites list at `path` to show the ORS under `name`.
 * It loads the page again on each attempt, as a decision pushed in the
 * background after the page loaded would never show on it.
 *
 * @param {{ path: string, siteId: number, name: string }} options
 */
export async function waitForOrsName({ path, siteId, name }) {
  await browser.waitUntil(
    async () => {
      await browser.url(path)
      return (
        await ManageOverseasSitesPage.siteName(siteId).getText()
      ).includes(name)
    },
    {
      timeout: 30000,
      interval: 1000,
      timeoutMsg: `The ORS never took the name ${name}`
    }
  )
}

/**
 * The update work item case management raised for the ORS, if any.
 *
 * @param {number} orsId
 */
export async function updateWorkItemForOrs(orsId) {
  const items = await orsWorkItemsFor({
    organisationId: ORGANISATION_ID,
    typeIds: [UPDATE_OVERSEAS_SITE_TYPE_ID]
  })
  return items.find((w) => w.orsId === orsId)
}

/**
 * Registers the hooks the ORS query specs share. Call it inside the describe
 * block. It skips the spec outside a monorepo run. Before the tests it clears
 * the organisation's change requests, puts the ORS back, signs in as the
 * operator and reads the seeded year. After them it clears and puts the ORS
 * back again (approving changes it for good) and drops the snapshot.
 *
 * @param {object}   options
 * @param {{ prepared?: boolean }} options.progress  the spec's progress record
 * @param {number}   options.siteId  the ORS under test
 * @param {(year: unknown) => void} [options.onSeededYear]
 */
export function registerOrsQueryHooks({ progress, siteId, onSeededYear }) {
  before(function () {
    skipUnlessMonorepoRun(this)
  })

  before(async () => {
    reportDetails(
      `Cleared organisation ${ORGANISATION_ID}`,
      await clearChangeRequests({ organisationId: ORGANISATION_ID })
    )
    await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [siteId]
    })
    progress.prepared = true
    await browser.deleteCookies()
    await signInAsOperator()
    const year = await readSeededYear({
      managePath: MANAGE_PATH,
      organisationName: ORGANISATION_NAME,
      material: MATERIAL
    })
    onSeededYear?.(year)
  })

  after(async () => {
    if (!progress.prepared) {
      return
    }
    await clearChangeRequests({ organisationId: ORGANISATION_ID })
    // Approving changes the ORS for good: put it back, then drop the snapshot.
    await resetOverseasSites({
      organisationId: ORGANISATION_ID,
      siteIds: [siteId]
    })
    await discardOverseasSitesSnapshot(ORGANISATION_ID)
  })
}

/**
 * Regulator: opens the work item, duly makes it, starts the assessment and
 * queries it with a reason only, checking the query's scope text.
 *
 * @param {object} options
 * @param {string} options.workItemId
 * @param {string} options.scope  the scope the query page should show
 * @param {string} options.note   the query reason
 */
export async function dulyMakeAndQuery({ workItemId, scope, note }) {
  await signInToCaseManagement()
  await CmWorkItemPage.open(workItemId)
  await CmWorkItemPage.waitUntilLoaded()
  // Continue review is only offered once an assessment is under way, so duly
  // make it and start the assessment ("Assign to yourself" does both once
  // it is duly made) before querying.
  await dulyMakeWorkItem({ paymentDate: null })
  await CmWorkItemPage.assignToYourself()
  await CmWorkItemPage.startQuery()
  await waitForPath('/query')
  await expect(CmQueryPage.scope).toHaveText(scope)
  await CmQueryPage.sendQuery({ sections: [], reason: note })
  await CmWorkItemPage.waitUntilLoaded()
  await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.queried)
}

/**
 * Regulator: opens the work item, continues the review, approves it and
 * confirms contact, checking each state.
 *
 * @param {string} workItemId
 */
export async function continueApproveAndGrant(workItemId) {
  await signInToCaseManagement()
  await CmWorkItemPage.open(workItemId)
  await CmWorkItemPage.waitUntilLoaded()

  await reportStep('Regulator: continue review', async () => {
    await continueReview()
  })
  await reportStep('Regulator: approve it and confirm contact', async () => {
    await approveWorkItem({ note: 'RA-856 e2e: the response is fine.' })
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.approved)
    await confirmApplicantContact()
    await expect(CmWorkItemPage.stateTag).toHaveText(WORK_ITEM_STATES.granted)
  })
}

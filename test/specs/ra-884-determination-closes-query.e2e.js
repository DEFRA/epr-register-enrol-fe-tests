import { browser, expect } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import OperatorAccreditationPage from 'page-objects/operator-accreditation.page'
import QueryTaskListPage from 'page-objects/query-task-list.page'
import QueryDeclarationPage from 'page-objects/query-declaration.page'
import {
  getApplication,
  pushStatusChanged,
  raiseQuery
} from '../helpers/case-management.js'
import { submitApplicationForYear } from '../helpers/accreditation-journey.js'
import { disposableYear } from '../helpers/disposable-year.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { updateQueriedBusinessPlan } from '../helpers/query-response-journey.js'

/**
 * RA-884: the regulator can make a determination while a query is open, which
 * closes the query. Case management records the close and the determination in
 * one write, then pushes the close to the operator backend: an awaiting-decision
 * status push with actionId close-query-for-determination, sent while the
 * application is Queried. The
 * sandbox has no case management, so the push is sent directly, as
 * status-push.e2e.js does.
 *
 * The operator has started answering the query: the queried business plan is
 * changed and saved, and the declaration is filled in but not sent. Once the
 * query is closed:
 *   - AC06: sending the declaration is refused with "no longer awaiting a
 *     response to a query", not a generic error, and the application reads
 *     Awaiting decision;
 *   - the operator's unsent edits are discarded: the business plan changes,
 *     which the regulator never saw, are gone and the section holds what was
 *     submitted.
 *
 * The case management side (the determination, its audit, the banner) is
 * covered by the mgmt-tests suite. Org 50003 (Delta Green Ltd, Plastic) on a
 * disposable year, so the application is this spec's own.
 */

const QUERY_NOTE = 'Please review the business plan spending breakdown.'
const UNSENT_BUSINESS_PLAN = [40, 10, 10, 10, 10, 10, 10]
const BUSINESS_PLAN_PERCENTAGES = [
  'newInfrastructurePercent',
  'priceSupportPercent',
  'businessCollectionsPercent',
  'communicationsPercent',
  'newMarketsPercent',
  'newUsesPercent',
  'otherPercent'
]
const NOT_QUERIED_MESSAGE =
  'This application is no longer awaiting a response to a query.'

const percentagesOf = (application) =>
  BUSINESS_PLAN_PERCENTAGES.map((field) => application.businessPlan[field])

// The section's content as sent: every field but its status, which the close
// moves on from Queried.
const withoutSectionStatus = ({ sectionStatus, ...content }) => content

describe('RA-884: a determination closes the open query @docker-only', () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  beforeEach(async () => {
    await browser.deleteCookies()
    await LoginPage.open()
    await browser.execute(() => {
      // eslint-disable-next-line no-undef
      localStorage.clear()
      // eslint-disable-next-line no-undef
      sessionStorage.clear()
    })
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()
    await OperatorPage.open()
  })

  afterEach(async () => {
    await LoginPage.signOut()
  })

  it("refuses the operator's reply and discards their unsent changes", async () => {
    const year = disposableYear()
    await OperatorPage.navigateToReaccreditationPlastic()
    const { organisationId, registrationId, materialType, applicationId } =
      await submitApplicationForYear(year)
    const landingUrl = `/operator-accreditation/${organisationId}/${registrationId}/${materialType}/${year}`

    const submitted = await getApplication(organisationId, applicationId)
    expect(percentagesOf(submitted)).not.toEqual(UNSENT_BUSINESS_PLAN)

    await raiseQuery(organisationId, applicationId, {
      queryNote: QUERY_NOTE,
      sectionKeys: ['business-plan']
    })

    // The operator changes the queried business plan and saves it, but does
    // not send the response.
    await browser.url(landingUrl)
    await expect(OperatorAccreditationPage.applicationStatus).toHaveText(
      expect.stringContaining('Queried')
    )
    await OperatorAccreditationPage.clickContinue()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/query-task-list/')
    )
    await updateQueriedBusinessPlan(UNSENT_BUSINESS_PLAN)
    expect(
      percentagesOf(await getApplication(organisationId, applicationId))
    ).toEqual(UNSENT_BUSINESS_PLAN)

    // The declaration is open and filled in when the regulator decides.
    await QueryTaskListPage.continueToDeclaration()
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/query-declaration/')
    )
    await QueryDeclarationPage.fillDeclaration({
      fullName: 'Alice Johnson',
      role: 'Compliance Officer'
    })

    await pushStatusChanged(organisationId, applicationId, {
      toStateId: 'awaiting-decision',
      toStateDisplayName: 'Awaiting decision',
      actionId: 'close-query-for-determination',
      actionDisplayName: 'Query closed by determination'
    })

    // AC06: the reply is refused with the not-queried message.
    await QueryDeclarationPage.clickResubmit()
    await expect(QueryDeclarationPage.errorSummary).toBeDisplayed()
    await expect(QueryDeclarationPage.errorSummary).toHaveText(
      expect.stringContaining(NOT_QUERIED_MESSAGE)
    )
    await expect(browser).toHaveUrl(
      expect.stringContaining('/accreditation/query-declaration/')
    )

    // RA-884: a close by determination discards the unsent business plan changes.
    const closed = await getApplication(organisationId, applicationId)
    expect(closed.applicationStatus).toBe('AwaitingDecision')
    expect(closed.query.querySubmissions).toEqual([])
    expect(closed.businessPlan.sectionStatus).not.toBe('Queried')
    expect(withoutSectionStatus(closed.businessPlan)).toEqual(
      withoutSectionStatus(submitted.businessPlan)
    )

    await browser.url(landingUrl)
    await expect(OperatorAccreditationPage.applicationStatus).toHaveText(
      expect.stringContaining('Awaiting decision')
    )

    // The query pages are closed to the operator now: back to the landing page.
    await QueryDeclarationPage.open(applicationId)
    await expect(browser).toHaveUrl(expect.stringContaining(landingUrl))
    await expect(OperatorAccreditationPage.applicationStatus).toHaveText(
      expect.stringContaining('Awaiting decision')
    )
  })
})

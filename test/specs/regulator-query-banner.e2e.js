import { browser, expect, $ } from '@wdio/globals'
import LoginPage from 'page-objects/login.page'
import OperatorPage from 'page-objects/operator.page'
import OperatorAccreditationPage from 'page-objects/operator-accreditation.page'
import TaskListPage from 'page-objects/tasklist.page'
import PrnTonnagePage from 'page-objects/prn-tonnage.page'
import PrnAuthorityPage from 'page-objects/prn-authority.page'
import PrnCheckAnswersPage from 'page-objects/prn-check-answers.page'
import BusinessPlanPage from 'page-objects/business-plan.page'
import BusinessPlanDetailPage from 'page-objects/business-plan-detail.page'
import BusinessPlanCheckAnswersPage from 'page-objects/business-plan-check-answers.page'
import SamplingPlanPage from 'page-objects/sampling-plan.page'
import SubmitApplicationPage from 'page-objects/submit-application.page'
import QueryTaskListPage from 'page-objects/query-task-list.page'
import { raiseQuery } from '../helpers/case-management.js'
import { regulatorQueryDisabledFrontendUrl } from '../config.js'
import { skipDockerOnlyOnDeployedEnvironment } from '../helpers/docker-only.js'
import { disposableYear } from '../helpers/disposable-year.js'
import {
  ANALYTICS_CONSENT_COOKIE,
  encodeConsentRecord
} from '../helpers/cookie-consent.js'

// Reachability is checked directly against the container's own healthcheck
// endpoint (see compose.yml), not by swallowing errors from the actual
// login/navigation flow - that would let a genuine infra hiccup in this
// suite's own sandbox skip the test instead of failing it.
//
// RA-941: checked from the browser, which is what visits the container.
// The container name resolves only inside the compose network, where the
// selenium-chrome container is; a fetch from the test runner, on the host,
// never resolved it, so the test always skipped, in CI too.
async function isRegulatorQueryDisabledFrontendReachable() {
  try {
    await browser.url(`${regulatorQueryDisabledFrontendUrl}/health`)
    return (await $('body').getText()).includes('success')
  } catch {
    return false
  }
}

describe('RA-439: REGULATOR_QUERY_TEXT_DISABLED kill switch for the regulator-query banner @docker-only', () => {
  before(function () {
    skipDockerOnlyOnDeployedEnvironment(this)
  })

  let organisationId
  let registrationId
  let materialType
  let year
  let applicationId
  const queryNote = 'Please review the business plan spending breakdown.'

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

  // Drives a fresh, run-unique reaccreditation application (org 50003 -
  // Delta Green Ltd, Plastic) to Submitted and raises a query against its
  // business plan section. Uses a disposable year, the same seed-on-miss
  // pattern as status-push.e2e.js and withdraw-application.e2e.js, so this
  // doesn't collide with query-resubmit.e2e.js's fixed-year application on
  // the same org.
  async function reachQueriedApplication() {
    await OperatorPage.navigateToReaccreditationPlastic()
    const landing = await browser.getUrl()
    ;[, organisationId, registrationId, materialType] = new URL(
      landing
    ).pathname
      .split('/')
      .filter(Boolean)
    year = disposableYear()
    await browser.url(
      `/operator-accreditation/${organisationId}/${registrationId}/${materialType}/${year}`
    )

    await OperatorAccreditationPage.clickContinue()
    await browser.waitUntil(
      async () =>
        (await browser.getUrl()).includes('/accreditation/task-list/'),
      { timeout: 10000, timeoutMsg: 'Did not reach task list' }
    )
    applicationId = (await browser.getUrl())
      .split('/accreditation/task-list/')[1]
      .split('?')[0]

    await TaskListPage.PRNTonnageLink.click()
    await PrnTonnagePage.selectRandomOption()
    await PrnTonnagePage.saveAndContinue()
    await PrnAuthorityPage.addAuthoriser()
    await PrnAuthorityPage.saveAndContinue()
    await PrnCheckAnswersPage.confirmAndContinue()

    await TaskListPage.businessPlanLink.click()
    await browser.waitUntil(
      async () =>
        (await browser.getUrl()).includes('/accreditation/business-plan'),
      { timeout: 10000 }
    )
    await BusinessPlanPage.fillPercentages([15, 15, 15, 15, 15, 15, 10])
    await BusinessPlanPage.saveAndContinue()
    await BusinessPlanDetailPage.fillDescriptions()
    await BusinessPlanDetailPage.saveAndContinue()
    await BusinessPlanCheckAnswersPage.confirmAndContinue()

    await TaskListPage.SIPlanLink.click()
    await SamplingPlanPage.uploadFile('business-plan.pdf')
    await SamplingPlanPage.saveAndContinue()

    await TaskListPage.assertAllTasksCompleted({ isExporter: false })
    await TaskListPage.continueToSubmit()
    await SubmitApplicationPage.submitApplication()

    await raiseQuery(organisationId, applicationId, {
      queryNote,
      sectionKeys: ['business-plan']
    })
  }

  // RA-590 removed the officer's free-text note from the banner, and removed
  // the banner from the query task list entirely (that page marks each
  // queried section with a Queried tag instead). So this regression is now
  // asserted on business-plan, which is the section under query here and
  // still renders the banner with its summary sentence and Change links.
  it('shows the regulator query banner, without the officer note, when REGULATOR_QUERY_TEXT_DISABLED is unset (regression)', async () => {
    await reachQueriedApplication()

    await QueryTaskListPage.open(applicationId)
    await QueryTaskListPage.taskLink('task-business-plan').click()
    await browser.waitUntil(
      async () =>
        (await browser.getUrl()).includes('/accreditation/business-plan'),
      { timeout: 10000 }
    )

    await expect(BusinessPlanPage.regulatorQueryBanner).toBeDisplayed()
    // the note must not reach the browser anywhere in the markup - the
    // application record still carries it, so assert on the page source
    // rather than on the removed element alone.
    await expect(await browser.getPageSource()).not.toContain(queryNote)
  })

  // Proves the flag actually hides the banner end to end, not just in the
  // frontend's own unit tests - see compose.yml for why this needs a
  // dedicated second frontend container rather than restarting the primary
  // one. That container only resolves inside this repo's own docker-compose
  // sandbox, so this test skips itself rather than failing when it isn't
  // reachable - e.g. when running against a real CDP environment, where the
  // deployed frontend's flag value is controlled by that environment's own
  // config, not by this suite. Beyond that reachability check, nothing else
  // is caught here - a failure past this point is a real test failure.
  it('hides the regulator query banner when REGULATOR_QUERY_TEXT_DISABLED is true', async function () {
    if (!(await isRegulatorQueryDisabledFrontendReachable())) {
      return this.skip()
    }
    // Back from the health page to where beforeEach left the browser.
    await OperatorPage.open()

    await reachQueriedApplication()

    // The wdio config answers the cookie banner on the primary frontend only.
    // Answer it on this host too, or the banner's button is the first
    // button.govuk-button on the sign-in page and gets the click.
    await browser.url(`${regulatorQueryDisabledFrontendUrl}/health`)
    await browser.setCookies({
      name: ANALYTICS_CONSENT_COOKIE,
      value: encodeConsentRecord('rejected'),
      path: '/'
    })
    await browser.url(`${regulatorQueryDisabledFrontendUrl}/auth/stub/login`)
    await LoginPage.loginAsOperator()

    // The application landing page is what registers the org against this
    // fresh session - jumping straight to an accreditation sub-route on a
    // session that has never visited the org redirects back to /operator.
    await browser.url(
      `${regulatorQueryDisabledFrontendUrl}/operator-accreditation/${organisationId}/${registrationId}/${materialType}/${year}`
    )
    await browser.url(
      `${regulatorQueryDisabledFrontendUrl}/accreditation/query-task-list/${applicationId}`
    )
    await expect(QueryTaskListPage.pageHeading).toBeDisplayed()

    // RA-590: the query task list no longer renders the banner at all, so
    // proving the flag works has to happen on a page that still has one.
    await browser.url(
      `${regulatorQueryDisabledFrontendUrl}/accreditation/business-plan/${applicationId}`
    )
    await expect(await BusinessPlanPage.regulatorQueryBanner.isExisting()).toBe(
      false
    )
    await expect(await browser.getPageSource()).not.toContain(queryNote)

    // Display-only: hiding the banner doesn't touch which sections are
    // still open for the query response.
    await browser.url(
      `${regulatorQueryDisabledFrontendUrl}/accreditation/query-task-list/${applicationId}`
    )
    await expect(
      QueryTaskListPage.taskLink('task-business-plan')
    ).toBeDisplayed()

    // The second frontend has its own cookie jar (different host), so
    // afterEach's LoginPage.signOut() would sign out of the wrong instance -
    // sign out of this one directly.
    await browser.url(`${regulatorQueryDisabledFrontendUrl}/auth/logout`)
  })
})

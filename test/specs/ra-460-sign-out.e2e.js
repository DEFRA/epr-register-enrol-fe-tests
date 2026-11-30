import { browser, expect } from '@wdio/globals'

import LoginPage from 'page-objects/login.page'
import { skipUnlessStubSignIn } from '../helpers/stub-sign-in.js'

/**
 * RA-460 — Where a stub user's sign-out ends. A stub user has no Defra ID
 * session to end, so their sign-out goes back to the stub chooser.
 *
 * A sign-out with no session, which hands off to the Re-Ex frontend's
 * "You have signed out" page, needs a deployed Re-Ex frontend, so it is
 * covered by test/specs/integration/ra-460-sign-out.integration.js.
 */

describe('RA-460 sign-out', () => {
  before(async function () {
    await skipUnlessStubSignIn(this)
  })

  beforeEach(async () => {
    // Clear this app's cookies, not those of wherever the last test ended.
    await LoginPage.openOperatorLogin()
    await browser.deleteCookies()
  })

  it('returns a signed-in stub user to the stub sign-in page', async () => {
    await LoginPage.openOperatorLogin()
    await LoginPage.loginAsOperator()

    await LoginPage.signOutLink.click()

    await expect(browser).toHaveUrl(expect.stringContaining('/auth/stub/login'))
  })
})

import { browser, expect, $ } from '@wdio/globals'

import LoginPage from 'page-objects/login.page'
import { skipUnlessStubSignIn } from '../helpers/stub-sign-in.js'

/**
 * RA-460 — Where sign-out ends.
 *
 * A Defra ID user is signed out of Defra ID first, which returns them to
 * /auth/logout with their session already gone. A request there with no
 * session hands off to the Re-Ex frontend's logout, and the user finishes on
 * its "You have signed out" page (/logged-out). That return leg is what the
 * second test drives.
 *
 * A stub user has no Defra ID session to end, so their sign-out goes back to
 * the stub chooser instead.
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

  it('hands a sign-out with no session to the Re-Ex "You have signed out" page', async () => {
    await LoginPage.signOut()

    await expect(browser).toHaveUrl(expect.stringContaining('/logged-out'))
    await expect($('h1')).toHaveText('You have signed out')
  })
})

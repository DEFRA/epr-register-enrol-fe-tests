import { browser } from '@wdio/globals'
import OperatorAccreditationPage from 'page-objects/operator-accreditation.page'
import ReexRegistrationPage from 'page-objects/reex-registration.page'

import { seededOrganisation } from './seeded-organisation.js'
import { waitForUrl } from '../wait-for-url.js'

// The hand-off from the Re-Ex frontend into epr-register-enrol-frontend, as
// the seeded operator.
//
// A Re-Ex session does not carry over: the register-enrol frontend has its
// own, and on test its login is a stub chooser whose "Sign in with Defra ID"
// goes through a Defra ID stub of its own (epr-register-enrol-defra-id-stub),
// where hooks.js registered the seeded operator. Once signed in there the
// frontend returns to the page the hand-off asked for; a browser that already
// has a register-enrol session goes straight to it.

const isStubChooser = (url) =>
  url.includes('epr-register-enrol-frontend') &&
  url.includes('/auth/stub/login')
const isDefraIdStub = (url) => url.includes('epr-register-enrol-defra-id-stub')
const isAccreditationLanding = (url) =>
  url.includes('epr-register-enrol-frontend') &&
  url.includes('/operator-accreditation/')

async function signInThroughStub(email, target) {
  let url = await waitForUrl(
    (current) =>
      isStubChooser(current) ||
      isDefraIdStub(current) ||
      isAccreditationLanding(current),
    'The accreditation hand-off reached neither the register-enrol sign-in nor its landing page'
  )

  if (isStubChooser(url)) {
    const defraIdLink = $('[data-testid="defra-id-login"]')
    await defraIdLink.waitForDisplayed()
    await defraIdLink.click()
    url = await waitForUrl(
      isDefraIdStub,
      'Sign in with Defra ID did not reach the register-enrol Defra ID stub'
    )
  }

  if (isDefraIdStub(url)) {
    const emailInput = $('#email')
    await emailInput.waitForDisplayed()
    await emailInput.setValue(email)
    await $('button[type="submit"]').click()
    url = await waitForUrl(
      (current) =>
        current.includes('epr-register-enrol-frontend') &&
        !current.includes('/auth/'),
      `Signing in to the register-enrol Defra ID stub as ${email} did not return to the frontend`
    )
  }

  // The frontend returns to the page asked for, but not every version did; go
  // there if it landed somewhere else.
  if (!isAccreditationLanding(url)) {
    await browser.url(target)
  }
}

/**
 * From a Re-Ex registration page, follows its "apply for <year>
 * accreditation" link and signs in to epr-register-enrol-frontend as the
 * seeded operator if it asks. Leaves the browser on the accreditation landing
 * page.
 *
 * @param {string} year
 * @param {string} [email] the operator to sign in as, when not the seeded one
 */
export async function handOffToRegisterEnrol(
  year,
  email = seededOrganisation().email
) {
  const link = ReexRegistrationPage.applyForAccreditationLink(year)
  await link.waitForDisplayed({ timeout: 30000 })
  const target = await link.getAttribute('href')

  await ReexRegistrationPage.applyForAccreditation(year)
  await signInThroughStub(email, target)

  await OperatorAccreditationPage.pageHeading.waitForDisplayed({
    timeout: 30000
  })
}

/**
 * Opens a page of epr-register-enrol-frontend directly, e.g. an
 * /operator-accreditation/ link or a /manage/ page, signing in through its
 * Defra ID stub as `email` if it asks. Leaves the browser on that page.
 *
 * @param {string} target the page's full URL
 * @param {string} email the operator to sign in as
 */
export async function openRegisterEnrolPage(target, email) {
  const { pathname } = new URL(target)
  const isTarget = (url) =>
    url.includes('epr-register-enrol-frontend') &&
    new URL(url).pathname === pathname

  // The URL is read once the page has loaded: read sooner, it can still be the
  // target's before the frontend redirects to its sign-in, and the sign-in is
  // skipped. Should the page still end on the sign-in after signing in, it is
  // signed in to once more.
  const settledUrl = async () => {
    await browser.waitUntil(
      async () =>
        (await browser.execute(() => document.readyState)) === 'complete',
      { timeout: 30000, timeoutMsg: `${target} did not finish loading` }
    )
    return browser.getUrl()
  }

  await browser.url(target)
  for (let attempt = 1; attempt <= 2; attempt++) {
    let url = await waitForUrl(
      (current) =>
        isStubChooser(current) || isDefraIdStub(current) || isTarget(current),
      `Opening ${target} reached neither the register-enrol sign-in nor the page`
    )
    url = await settledUrl()
    if (isStubChooser(url) || isDefraIdStub(url)) {
      await signInThroughStub(email, target)
      url = await settledUrl()
    }
    if (!isTarget(url)) {
      await browser.url(target)
      url = await settledUrl()
    }
    if (isTarget(url)) {
      return
    }
  }
  throw new Error(
    `Opening ${target} as ${email} ended at ${await browser.getUrl()}`
  )
}

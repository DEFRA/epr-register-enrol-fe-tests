import { $ } from '@wdio/globals'
import ChangeRequestsPage from 'page-objects/change-requests.page'

import { openRegisterEnrolPage } from './register-enrol-sign-in.js'

// Readers the integration journeys share for the operator's pages.

/** The page's main content as one line, for a failure message. */
export const mainText = async () =>
  (
    await $('main')
      .getText()
      .catch(() => '(no main)')
  )
    .replace(/\s+/g, ' ')
    .slice(0, 1500)

/**
 * Waits as `wait` does, but should it time out fails with `message`, built
 * then: with the page as it is when the wait gave up, not as it was before.
 *
 * @param {() => Promise<unknown>} wait
 * @param {() => Promise<string>} message
 */
export async function waitOrDescribe(wait, message) {
  try {
    return await wait()
  } catch (error) {
    throw new Error(`${await message()} (${error.message})`)
  }
}

/**
 * The rows of an operator's "In-year change applications" page for one
 * submission: each item's id, request type, row text and status.
 *
 * @param {string} changeRequestsUrl the registration's change requests page
 * @param {string} submissionReference
 * @param {string} email the operator to sign in as
 * @returns {Promise<{id: string, type: string, text: string, status: string}[]>}
 */
export async function readChangeRequests(
  changeRequestsUrl,
  submissionReference,
  email
) {
  await openRegisterEnrolPage(
    `${changeRequestsUrl}?reference=${encodeURIComponent(submissionReference)}`,
    email
  )
  await ChangeRequestsPage.table.waitForDisplayed({ timeout: 30000 })
  const rows = []
  for (const id of await ChangeRequestsPage.rowItemIds()) {
    rows.push({
      id,
      type: (await ChangeRequestsPage.type(id).getText()).trim(),
      text: (await ChangeRequestsPage.row(id).getText())
        .replace(/\s+/g, ' ')
        .trim(),
      status: (await ChangeRequestsPage.status(id).getText()).trim()
    })
  }
  return rows
}

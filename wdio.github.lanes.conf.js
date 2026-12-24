import { config as githubConfig } from './wdio.github.conf.js'

// RA-941: the specs in test/serial-specs that are serial only because they
// drive a seeded org a spec in the parallel run drives too, so they run after
// it (npm run test:github:lanes, from run-journey-tests). None of them shares
// an org with another lane, so the lanes run side by side; specs that do share
// one are in one lane (an inner array: one worker, in file order).
// Every other spec in test/serial-specs, such as a MongoDB fail point, runs
// alone in wdio.github.serial.conf.js. A new spec there runs alone unless it
// is added here.
export const lanes = [
  // Org 50025, shared with RA-659: each clears its change requests.
  [
    './test/serial-specs/ra-667-new-approved-ors.e2e.js',
    './test/serial-specs/ra-683-update-registered-ors.e2e.js'
  ],
  // Org 50018's seeded Queried item, read by RA-697, RA-425 and RA-583.
  './test/serial-specs/ra-698-in-year-query-response.e2e.js',
  // Org 50044, shared with RA-600.
  './test/serial-specs/ra-875-return-to-pay.e2e.js'
]

export const config = {
  ...githubConfig,
  specs: lanes,
  exclude: []
}

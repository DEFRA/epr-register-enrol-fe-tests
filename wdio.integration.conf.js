import fs from 'node:fs'

import allure from 'allure-commandline'

import { reexFrontendUrl } from './test/config.js'
import {
  deleteSeededOrganisations,
  prepareSeededOrganisationOrRecordFailure,
  reportRunOrganisations,
  seedingFailure
} from './test/helpers/integration-organisation/hooks.js'
import {
  ONE_LOGIN_INTEGRATION_SPECS,
  TEST_ENVIRONMENT_INTEGRATION_SPECS
} from './test/helpers/integration-organisation/integration-specs.js'
import { chooseDisposableYearOffset } from './test/helpers/disposable-year.js'

// Picked once in the launcher; the workers inherit it. See
// test/helpers/disposable-year.js.
chooseDisposableYearOffset()

// Local integration run against a deployed environment (ENVIRONMENT, dev by
// default), driving the real Re-Ex frontend and epr-register-enrol-frontend
// rather than this repo's docker-compose sandbox.
//
// On test, onPrepare first seeds an organisation with every material, linked
// to a Defra ID user, with a few overseas sites on some of its exporter
// registrations, and lists it in .integration/created-organisations.jsonl.
// Each test signs in as that user through the Defra ID stubs
// (test/helpers/integration-organisation), and onComplete deletes every
// organisation the file lists. SEEDED_ORGANISATION_ID reuses an organisation
// instead, which is then never deleted. Elsewhere tests sign in through
// GOV.UK One Login as REEX_USERNAME. Which specs run depends on which of the
// two it is: see specs below.

//
//   npm run test:integration          # headless
//   npm run test:integration:headed   # watch it run
//
// Requires network access to *.cdp-int.defra.cloud (Defra VPN). Unlike every
// other config here it needs no local stack, so there is no service health
// check before the run.
//
// On CDP these specs run as part of the standard suite instead (wdio.conf.js,
// on test); this config runs them on their own. HTTP_PROXY and
// CHROMEDRIVER_URL, when set, are used as CDP sets them.

// Only "true" counts: any other value set in the environment (DEBUG=false,
// or a debug-module pattern such as DEBUG=*) leaves the run headless.
const debug = process.env.DEBUG === 'true'
const headed = process.env.HEADED === 'true' || debug
const oneMinute = 60 * 1000

// The repo's own alias loader: esm-module-alias's builds invalid URLs on Windows.
const execArgv = ['--loader', new URL('./loader.mjs', import.meta.url).href]

if (debug) {
  execArgv.push('--inspect')
}

const chromeArgs = [
  '--no-sandbox',
  '--disable-gpu',
  '--window-size=1920,1080',
  '--disable-dev-shm-usage',
  // Chrome's built-in DNS client would intermittently fail to resolve the
  // *.cdp-int.defra.cloud hosts over the Defra VPN's split DNS
  // (net::ERR_NAME_NOT_RESOLVED for minutes at a time) while the system
  // resolver answered them. Use the system resolver.
  '--disable-features=AsyncDns,DnsOverHttps'
]

if (!headed) {
  chromeArgs.push('--headless=new')
}

// SPEC_FILE_RETRIES as a whole number of retries, 0 or more; unset, empty or
// anything else gives the default, 1, so a blank CI variable never turns the
// VPN-drop retry off unnoticed.
function specFileRetries(value) {
  const retries = Number.parseInt(value, 10)
  return Number.isInteger(retries) &&
    retries >= 0 &&
    String(retries) === String(value).trim()
    ? retries
    : 1
}

export const config = {
  runner: 'local',

  // A remote chromedriver when CHROMEDRIVER_URL is set, e.g. a Selenium Chrome
  // container. Left unset locally, so wdio starts a driver for the installed
  // Chrome.
  ...(process.env.CHROMEDRIVER_URL && {
    hostname: process.env.CHROMEDRIVER_URL,
    port: Number(process.env.CHROMEDRIVER_PORT) || 4444
  }),

  // Which ones run where, and why: integration-organisation/integration-specs.js.
  // On test, wdio.conf.js runs the same ones as part of the standard suite.
  // maxInstances below keeps them sequential, in the order listed.
  specs:
    process.env.ENVIRONMENT === 'test'
      ? TEST_ENVIRONMENT_INTEGRATION_SPECS
      : ONE_LOGIN_INTEGRATION_SPECS,
  exclude: [],

  // One at a time on purpose. The journey picks the first material on the
  // target environment that has not already been applied for, so two workers
  // racing the same organisation would both pick the same one.
  maxInstances: 1,

  capabilities: [
    {
      maxInstances: 1,
      ...(process.env.HTTP_PROXY && {
        proxy: {
          proxyType: 'manual',
          httpProxy: new URL(process.env.HTTP_PROXY).host,
          sslProxy: new URL(process.env.HTTP_PROXY).host
        }
      }),
      browserName: 'chrome',
      // No pinned chromedriver binary, unlike wdio.local.conf.js: this config
      // runs on a developer machine against whatever Chrome is installed
      // there, so wdio's own driver management is left to match the two.
      'goog:chromeOptions': {
        args: chromeArgs
      }
    }
  ],

  execArgv,

  // Chrome is headless (and usually in its own driver container), so no X
  // display is needed. Left on, @wdio/xvfb spawns every worker through
  // 'xvfb-run', which breaks the worker's IPC channel on ubuntu-26.04 runners:
  // the first process.send throws 'write EINVAL' and no spec ever runs.
  autoXvfb: false,

  logLevel: debug ? 'debug' : 'info',

  logLevels: {
    webdriver: debug ? 'debug' : 'error'
  },

  bail: 0,

  // The deployed environment is reached over the Defra VPN, which now and then
  // drops out from under a run. The seeded-organisation journeys resume where
  // they stopped (the same in-progress application, finished tasks skipped),
  // so one rerun in a fresh browser carries them through. SPEC_FILE_RETRIES=0
  // runs each spec file once, to see whether it passes first time.
  specFileRetries: specFileRetries(process.env.SPEC_FILE_RETRIES),

  // The Re-Ex frontend, where the journey starts. The register-enrol frontend
  // is reached only by following the in-page hand-off link, so it needs no
  // base URL of its own.
  baseUrl: reexFrontendUrl,

  // Deployed environments, a third-party identity provider and a real
  // virus-scanning upload pipeline are all slower than the local stack.
  waitforTimeout: 30000,
  waitforInterval: 500,

  connectionRetryTimeout: 120000,
  connectionRetryCount: 3,

  framework: 'mocha',

  reporters: [
    'spec',
    [
      'allure',
      {
        outputDir: 'allure-results',
        // Each test's console output (the journey's progress, and the ids of
        // what it created) as an attachment, beside its steps.
        addConsoleLogs: true
      }
    ]
  ],

  mochaOpts: {
    ui: 'bdd',
    // A full journey is a sign-in, a crawl over up to 24 materials and a
    // file upload through the CDP uploader, so it is minutes, not seconds.
    timeout: debug ? 60 * oneMinute : 30 * oneMinute
  },

  // Seeding takes a few minutes of API calls, so it is done once, before any
  // worker starts, rather than per spec. Should it fail, the specs that need
  // the organisation fail, saying why, without running.
  onPrepare: prepareSeededOrganisationOrRecordFailure,

  afterTest: async function (_test, _context, { error }) {
    if (error) {
      await browser.takeScreenshot()
    }
  },

  onComplete: async function (_exitCode, _config, _capabilities, results) {
    // As wdio.conf.js writes it. Appended, should a run before this one in
    // the same directory have written one.
    if (results?.failed && results.failed > 0) {
      fs.appendFileSync('FAILED', JSON.stringify(results) + '\n')
    }
    // Fails the run whatever the specs made of it.
    if (seedingFailure()) {
      fs.appendFileSync(
        'FAILED',
        `Seeding the integration specs' organisation failed: ${seedingFailure()}\n`
      )
    }

    // Before the report, which rejects when it cannot be generated.
    // Runs whether or not the tests passed. A clean-up that throws still
    // leaves the organisations listed for the next run's clean-up, and the
    // report below says which are still there.
    try {
      await deleteSeededOrganisations()
    } catch (err) {
      process.stdout.write(`Deleting the seeded organisations failed: ${err}\n`)
    }
    // Every organisation the run touched, and whether it is still there to
    // delete, in the report's Environment section.
    reportRunOrganisations('allure-results')

    const reportError = new Error('Could not generate Allure report')
    const generation = allure(['generate', 'allure-results', '--clean'])

    return new Promise((resolve, reject) => {
      const generationTimeout = setTimeout(() => reject(reportError), oneMinute)

      generation.on('exit', function (generationExitCode) {
        clearTimeout(generationTimeout)

        if (generationExitCode !== 0) {
          return reject(reportError)
        }
        resolve()
      })
    })
  }
}

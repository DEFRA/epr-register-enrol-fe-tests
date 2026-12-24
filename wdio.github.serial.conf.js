import { config as githubConfig } from './wdio.github.conf.js'
import { lanes } from './wdio.github.lanes.conf.js'

// The specs in test/serial-specs, run one at a time after the parallel run
// and the lanes (npm run test:github:serial, from run-journey-tests). They
// change state every other spec shares, such as a MongoDB fail point, so
// nothing else may run alongside them. No other config picks them up.
// The ones that only share a seeded org run in lanes instead
// (wdio.github.lanes.conf.js).
export const config = {
  ...githubConfig,
  specs: ['./test/serial-specs/**/*.js'],
  exclude: lanes.flat(),
  maxInstances: 1
}

'use strict';
// Source-tree twin of out/main/branch-presence.cjs (assemble copies the marketpos file
// next to cloud-branches.cjs); lets client.cjs load unbuilt, e.g. in unit tests.
module.exports = require('../../marketpos/electron/branch-presence.cjs');

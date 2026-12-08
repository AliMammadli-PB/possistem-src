// No Apple Developer ID yet: ad-hoc sign so Apple Silicon runs the app once the tester allows it.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
exports.default = async ({ appOutDir, packager }) => {
  const app = path.join(appOutDir, `${packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
};

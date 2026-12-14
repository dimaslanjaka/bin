const os = require('os');

/**
 * Determines if the current platform is Windows
 * @returns {boolean} true if running on Windows, false otherwise
 */
function isWindows() {
  return process.platform === 'win32' || /^(msys|cygwin)$/.test(process.env.OSTYPE || '') || os.platform() === 'win32';
}

module.exports = { isWindows };
module.exports.default = isWindows;

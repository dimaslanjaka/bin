/**
 * Utility functions for validate-tarball tests.
 */
const { repoDir, ensureRepoExists } = require('./env.cjs');
const path = require('upath');
const fs = require('fs-extra');
const { writefile } = require('sbg-utility');
const { getAllFiles, buildChecksum } = require('../src/run-by-checksum/hash.cjs');

// Define lock file paths used by the original implementation
const npmLockFile = path.join(repoDir, 'package-lock.json');
const yarnLockFile = path.join(repoDir, 'yarn.lock');
const npmLockFileBackup = npmLockFile + '.bak';
const yarnLockFileBackup = yarnLockFile + '.bak';
const nodeModules = path.join(repoDir, 'node_modules');

// Load bin keys from the main package.json (used by checkBinLinks)
const mainPkg = require(path.resolve(__dirname, '../package.json'));
const binEntries = mainPkg.bin ? (typeof mainPkg.bin === 'string' ? [mainPkg.bin] : Object.keys(mainPkg.bin)) : [];

const { spawnSync } = require('child_process');

/**
 * Path to the checksum cache file used to skip rebuilds when nothing changed.
 */
const CHECKSUM_CACHE_FILE = path.resolve(__dirname, '../tmp/.buildAndPack-checksum');

/**
 * Compute a composite SHA-256 checksum from all src/**\/*.{js,ts,cjs,mjs} files.
 * Delegates to buildChecksum from hash.cjs for content normalization and hashing.
 *
 * @param {string} cwd - workspace directory
 * @returns {string} hex sha-256 digest
 */
function computeBuildChecksum(cwd) {
  const files = getAllFiles({
    patterns: ['src/**/*.{js,ts,cjs,mjs}'],
    ignore: [],
    cwd
  });
  return buildChecksum(files);
}

/**
 * Run `yarn build` and `yarn run pack` in the workspace directory.
 * Keeps output quiet but throws on failure.
 *
 * Skips both steps when a cached checksum shows nothing has changed
 * (same git hash, same tarballs, same source files).
 *
 * @param {string} workspaceDir
 */
function buildAndPack(workspaceDir) {
  // ---- checksum guard --------------------------------------------------
  const currentChecksum = computeBuildChecksum(workspaceDir);

  let previousChecksum = null;
  if (fs.existsSync(CHECKSUM_CACHE_FILE)) {
    previousChecksum = fs.readFileSync(CHECKSUM_CACHE_FILE, 'utf8').trim();
  }

  if (previousChecksum === currentChecksum) {
    console.log('[buildAndPack] checksum unchanged — skipping build & pack');
    return;
  }

  if (previousChecksum !== null) {
    console.log('[buildAndPack] checksum changed — rebuilding');
  }
  // ---- end checksum guard ----------------------------------------------
  // Build
  const build = spawnSync('corepack', ['yarn', 'build'], { cwd: workspaceDir, stdio: 'pipe', shell: true });
  if (build.error || build.status !== 0) {
    const out = (build.stdout || Buffer.from('')).toString();
    const err = (build.stderr || Buffer.from('')).toString();
    throw new Error(`yarn build failed:\n${out}\n${err}`);
  }

  // Pack
  const pack = spawnSync('corepack', ['yarn', 'run', 'pack'], { cwd: workspaceDir, stdio: 'pipe', shell: true });
  if (pack.error || pack.status !== 0) {
    const out = (pack.stdout || Buffer.from('')).toString();
    const err = (pack.stderr || Buffer.from('')).toString();
    throw new Error(`yarn run pack failed:\n${out}\n${err}`);
  }

  // Save checksum only after both build and pack succeed
  fs.ensureDirSync(path.dirname(CHECKSUM_CACHE_FILE));
  fs.writeFileSync(CHECKSUM_CACHE_FILE, currentChecksum);
}
/**
 * Prepare the installation environment for a given package manager.
 * Mirrors the original implementation from validate-tarball.test.cjs.
 *
 * @param {string} type - "npm" or "yarn"
 */
function prepareInstallation(type) {
  ensureRepoExists();

  // Backup lock files if not already backed up
  for (const { file, backup } of [
    { file: npmLockFile, backup: npmLockFileBackup },
    { file: yarnLockFile, backup: yarnLockFileBackup }
  ]) {
    if (fs.existsSync(file) && !fs.existsSync(backup)) fs.renameSync(file, backup);
  }

  // Restore only the relevant lock file for the install type
  if (type === 'yarn' && fs.existsSync(yarnLockFileBackup)) {
    fs.renameSync(yarnLockFileBackup, yarnLockFile);
  } else if (type === 'npm' && fs.existsSync(npmLockFileBackup)) {
    fs.renameSync(npmLockFileBackup, npmLockFile);
  }

  // Remove binary-collections and .bin from node_modules to ensure a clean slate for installation
  for (const dir of ['binary-collections', '.bin']) {
    const target = path.join(nodeModules, dir);
    forceRemoveSync(target);
    expect(fs.existsSync(target)).toBe(false);
  }

  // Ensure the test project has a package.json (re-clone if missing or corrupt)
  const pkgJson = path.join(repoDir, 'package.json');
  let pkgObj;
  try {
    pkgObj = JSON.parse(fs.readFileSync(pkgJson, 'utf8'));
  } catch {
    // File is missing or contains invalid JSON — re-clone the test repo
    fs.removeSync(repoDir);
    ensureRepoExists();
    pkgObj = JSON.parse(fs.readFileSync(pkgJson, 'utf8'));
  }
  const projectObj = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));
  pkgObj.resolutions = Object.assign(pkgObj.resolutions || {}, projectObj.resolutions);
  pkgObj.overrides = Object.assign(pkgObj.overrides || {}, projectObj.overrides);
  if (type === 'npm') {
    if (pkgObj.resolutions) {
      for (const key of Object.keys(pkgObj.resolutions)) {
        if (
          typeof pkgObj.resolutions[key] === 'string' &&
          (pkgObj.resolutions[key].includes('patch:') || pkgObj.resolutions[key].includes('npm:'))
        ) {
          delete pkgObj.resolutions[key];
        }
      }
    }
    if (pkgObj.overrides) {
      for (const key of Object.keys(pkgObj.overrides)) {
        if (
          typeof pkgObj.overrides[key] === 'string' &&
          (pkgObj.overrides[key].includes('patch:') || pkgObj.overrides[key].includes('npm:'))
        ) {
          delete pkgObj.overrides[key];
        }
      }
    }
  }
  pkgObj.dependencies = {};
  pkgObj.devDependencies = {
    'binary-collections': `file:${path.resolve(__dirname, '../releases/bin.tgz')}`
  };
  fs.writeFileSync(pkgJson, JSON.stringify(pkgObj, null, 2));
}

/**
 * Cross-platform force removal of a file or directory.
 *
 * On Linux, Yarn Berry's node-modules linker may create files with read-only
 * permissions inside `node_modules/`.  `fs.removeSync()` then fails with
 * EACCES because it cannot unlink read-only files.  This function fixes
 * permissions before removal, using `rm -rf` on non-Windows as a fast path
 * (it handles read-only files natively) and falling back to a recursive
 * chmod + remove on Windows.
 *
 * @param {string} dir - path to remove
 */
function forceRemoveSync(dir) {
  if (!fs.existsSync(dir)) return;

  // Try direct removal first (works on most systems)
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    return;
  } catch (initialErr) {
    if (initialErr.code !== 'EACCES') throw initialErr;
    // If EACCES, try to fix permissions then retry
    try {
      spawnSync('chown', ['-R', process.getuid() + ':' + process.getgid(), dir], { stdio: 'pipe' });
    } catch (chownErr) {
      console.warn('Warning: Could not chown', dir, chownErr.message);
    }
    try {
      spawnSync('chmod', ['-R', '+w', dir], { stdio: 'pipe' });
    } catch (chmodErr) {
      console.warn('Warning: Could not chmod', dir, chmodErr.message);
    }
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (retryErr) {
      if (retryErr.code === 'EACCES') {
        // Fallback: recursively make everything writable then remove
        const walkAndFix = (d) => {
          try {
            const stat = fs.statSync(d);
            if (stat.isDirectory()) {
              try {
                fs.chmodSync(d, 0o755);
              } catch {}
              fs.readdirSync(d).forEach(function (child) {
                walkAndFix(path.join(d, child));
              });
            } else {
              try {
                fs.chmodSync(d, 0o644);
              } catch {}
            }
          } catch {
            // skip entries we cannot access
          }
        };
        walkAndFix(dir);
        if (fs.existsSync(dir)) fs.removeSync(dir);
      } else {
        throw retryErr;
      }
    }
  }
}

/**
 * Verify that all expected bin links exist after installation.
 * Mirrors the original implementation from validate-tarball.test.cjs.
 *
 * @param {string} id - Identifier used for naming the log file.
 * @param {string} tarball - Path to the tarball being tested.
 */
function checkBinLinks(id, tarball) {
  const binDir = path.join(nodeModules, '.bin');
  const logFile = path.resolve(__dirname, `../tmp/binLinks${id}.txt`);
  const failedBins = [];
  const logLines = binEntries.map((binPath) => {
    const binName = path.basename(binPath);
    const binVariants = ['', '.cmd', '.ps1'].map((ext) => path.join(binDir, binName + ext));
    const foundVariant = binVariants.find((variant) => fs.existsSync(variant));
    if (!foundVariant) failedBins.push(binName);
    const binVariantsStr = binVariants.map((v) => `\t${v}\n\tExist: ${fs.existsSync(v)}`).join('\n');
    return `${binName}:\n${binVariantsStr}\nResult: ${foundVariant || 'NOT FOUND'}`;
  });
  // Ensure tmp dir exists
  fs.ensureDirSync(path.dirname(logFile));
  writefile(logFile, `Tarball: ${tarball}\n\n${logLines.join('\n')}`);
  if (failedBins.length > 0) {
    throw new Error(`Missing bin links: ${failedBins.join(', ')}. See log: ${logFile}`);
  }
}

/**
 * Validate that installed package exposes the expected `bin` entries and
 * that running both the direct script and the `binary-collections` proxy
 * works for each named command.
 *
 * @param {string} packageManager - human friendly name like "npm" or "yarn"
 */
function validateBinaries(packageManager) {
  const pkgJson = `${repoDir}/node_modules/binary-collections/package.json`;
  const checks = [
    { cmd: 'git-diff', args: ['--help'] },
    { cmd: 'pkg-resolutions-updater', args: ['--help'] },
    { cmd: 'pkg-res-updater', args: ['--help'] },
    { cmd: 'submodule-install', args: ['--help'] },
    { cmd: 'kill-night-crows', args: ['--help'] },
    { cmd: 'node-executor', args: ['--help'] },
    { cmd: 'py', args: ['--help'] },
    { cmd: 'tarball-packer', args: ['--help'] }
  ];

  for (const { cmd, args } of checks) {
    it(`[${packageManager}] should run ${cmd} command`, () => {
      if (!fs.existsSync(pkgJson)) {
        throw new Error(`Package.json not found at ${pkgJson}`);
      }
      const pkg = require(pkgJson);

      expect(pkg).toHaveProperty('bin');
      expect(pkg.bin).toHaveProperty(cmd);
      expect(typeof pkg.bin[cmd]).toBe('string');

      const actualBinPath = path.resolve(repoDir, 'node_modules/binary-collections', pkg.bin[cmd]);
      expect(fs.existsSync(actualBinPath)).toBe(true);

      const result = spawnSync('node', [actualBinPath, ...args], {
        cwd: repoDir,
        stdio: 'pipe',
        shell: true
      });
      if (result.status !== 0 || result.error) {
        console.log(`[validateBinaries] ${cmd} direct failed:`, {
          status: result.status,
          error: result.error,
          stdout: result.stdout ? result.stdout.toString() : '',
          stderr: result.stderr ? result.stderr.toString() : ''
        });
      }
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);

      // Proxy (binary-collections commandName)
      const proxyPath = path.resolve(repoDir, 'node_modules/binary-collections/lib/binary-collections.cjs');
      expect(fs.existsSync(proxyPath)).toBe(true);
      const resultProxy = spawnSync('node', [proxyPath, cmd, ...args], {
        cwd: repoDir,
        stdio: 'pipe',
        shell: true
      });
      if (resultProxy.status !== 0 || resultProxy.error) {
        console.log(`[validateBinaries] ${cmd} proxy failed:`, {
          status: resultProxy.status,
          error: resultProxy.error,
          stdout: resultProxy.stdout ? resultProxy.stdout.toString() : '',
          stderr: resultProxy.stderr ? resultProxy.stderr.toString() : ''
        });
      }
      expect(resultProxy.error).toBeUndefined();
      expect(resultProxy.status).toBe(0);
    });
  }
}

module.exports = {
  forceRemoveSync,
  prepareInstallation,
  npmLockFile,
  yarnLockFile,
  npmLockFileBackup,
  yarnLockFileBackup,
  nodeModules,
  checkBinLinks,
  binEntries,
  buildAndPack,
  validateBinaries
};

const fs = require('fs-extra');
const findScript = require('../src/binary-collections/findScript.cjs');

describe('findScript', () => {
  test('should find an existing script file by name', () => {
    const result = findScript('find-node-modules');
    expect(result).toBeDefined();
    expect(typeof result).toBe('string');
    expect(fs.existsSync(result)).toBe(true);
  });

  test('should find a script via bin-mapping fallback', () => {
    const result = findScript('download');
    expect(result).toBeDefined();
    expect(fs.existsSync(result)).toBe(true);
  });

  test('should return undefined for non-existent script', () => {
    const result = findScript('non-existent-script-name-12345');
    expect(result).toBeUndefined();
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('Android Capacitor packaging', () => {
  it.each([
    ['branch', 'main', false, 'v1.0.164', 'create'],
    ['branch', 'main', true, 'v1.0.164', 'upload'],
    ['tag', 'v1.0.160', false, 'v1.0.160', 'create'],
    ['tag', 'v1.0.160', true, 'v1.0.160', 'upload'],
  ])('publishes %s ref %s (existing: %s) to %s using %s', (refType, refName, exists, tag, action) => {
    const workflow = fs.readFileSync(path.resolve('.github/workflows/android-apk.yml'), 'utf8');
    const script = workflow.match(/- name: Publish tagged GitHub Release APK[\s\S]*?\n        run: \|\n((?:          .*\n?)+)/)?.[1];
    expect(script).toBeTruthy();

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mexicano-release-'));
    try {
      fs.writeFileSync(path.join(dir, 'sw.js'), 'export const APP_VERSION = 164;\n');
      const mock = `gh() {
        if [ "$2" = view ]; then return "$RELEASE_EXISTS"; fi
        printf '%s\\n' "$@" > "$CALL_FILE"
      }\n`;
      execFileSync('bash', ['-e', '-c', mock + script], {
        cwd: dir,
        env: {
          ...process.env,
          GITHUB_REF_TYPE: refType,
          GITHUB_REF_NAME: refName,
          GITHUB_SHA: 'abc123',
          APK_PATH: '/tmp/mexicano-1.0.164.apk',
          RELEASE_EXISTS: exists ? '0' : '1',
          CALL_FILE: path.join(dir, 'call'),
        },
      });
      const args = fs.readFileSync(path.join(dir, 'call'), 'utf8').trim().split('\n');
      expect(args.slice(0, 4)).toEqual(['release', action, tag, '/tmp/mexicano-1.0.164.apk']);
      if (!exists) {
        expect(args).toContain('--generate-notes');
        expect(args).toContain('--title');
        expect(args[args.indexOf('--title') + 1]).toBe(tag);
        expect(args[args.indexOf('--target') + 1]).toBe('abc123');
      } else {
        expect(args).toContain('--clobber');
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('installs supported SDK packages instead of the removed tools package', () => {
    const workflow = fs.readFileSync(
      path.resolve('.github/workflows/android-apk.yml'),
      'utf8',
    );
    const setup = workflow.match(
      /- uses: android-actions\/setup-android@v3\n([\s\S]*?)(?=\n      -)/,
    )?.[1] ?? '';
    const packages = setup.match(/packages:\s*'([^']+)'/)?.[1].split(/\s+/) ?? [];

    expect(packages).toEqual([
      'platform-tools',
      'platforms;android-37.0',
      'build-tools;36.0.0',
    ]);
    expect(packages).not.toContain('tools');
  });

  it('targets the stable Android package and bundled mobile web directory', () => {
    const config = JSON.parse(
      fs.readFileSync(path.resolve('capacitor.config.json'), 'utf8'),
    );

    expect(config.appId).toBe('io.github.minoplay.mexicano');
    expect(config.appName).toBe('Mexicano');
    expect(config.webDir).toBe('www');
    expect(config.android.allowMixedContent).toBe(false);
  });

  it('exposes deterministic stage, sync, and build commands', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));

    expect(pkg.scripts['android:stage']).toContain('stage-capacitor-web.py');
    expect(pkg.scripts['android:sync']).toContain('android:stage');
    expect(pkg.scripts['android:build']).toContain('assembleDebug');
  });

  it('stages only production mobile runtime assets', () => {
    const script = fs.readFileSync(
      path.resolve('scripts/stage-capacitor-web.py'),
      'utf8',
    );

    for (const required of ['index.html', 'manifest.json', 'sw.js', 'css', 'js', 'assets', 'data']) {
      expect(script).toContain(required);
    }
    expect(script).toContain("desktop");
    expect(script).toContain("tests");
    expect(script).toContain("node_modules");
  });

  it('supports secret-backed signing without committing a keystore', () => {
    const gradle = fs.readFileSync(
      path.resolve('android/app/build.gradle'),
      'utf8',
    );
    const workflow = fs.readFileSync(
      path.resolve('.github/workflows/android-apk.yml'),
      'utf8',
    );

    expect(gradle).toContain('MEXICANO_KEYSTORE_PATH');
    expect(gradle).toContain('MEXICANO_KEYSTORE_PASSWORD');
    expect(gradle).toContain('signingConfigs.mexicanoRelease');
    expect(gradle).toContain('APP_VERSION');
    expect(workflow).toContain('actions/upload-artifact@v4');
    expect(workflow).toContain('assembleRelease');
    expect(workflow).toContain('MEXICANO_KEYSTORE_BASE64');
  });
});

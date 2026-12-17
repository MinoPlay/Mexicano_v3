import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Android Capacitor packaging', () => {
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

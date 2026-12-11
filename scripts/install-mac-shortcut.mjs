import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const appVersion = String(pkg.version || '1.0.0');
const nodeBinDir = path.dirname(process.execPath);

const appName = 'Overleaf Without Limits.app';
const userAppsDir = path.join(os.homedir(), 'Applications');
const desktopDir = path.join(os.homedir(), 'Desktop');
const userAppBundle = path.join(userAppsDir, appName);
const desktopAppBundle = path.join(desktopDir, appName);

const iconSrc = path.join(projectRoot, 'assets', 'AppIcon.icns');

const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>ru</string>
  <key>CFBundleDisplayName</key>
  <string>Overleaf Without Limits</string>
  <key>CFBundleExecutable</key>
  <string>launcher</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.overleafwithoutlimits.app</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Overleaf Without Limits</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${appVersion}</string>
  <key>CFBundleVersion</key>
  <string>${appVersion}</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;

const escapedProjectRoot = projectRoot.replace(/(["\\$`])/g, '\\$1');
const escapedNodeBinDir = nodeBinDir.replace(/(["\\$`])/g, '\\$1');

const launcherScript = `#!/bin/zsh
export PATH="${escapedNodeBinDir}:/Library/TeX/texbin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
PROJECT_DIR="${escapedProjectRoot}"
ELECTRON_BIN="$PROJECT_DIR/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"

cd "$PROJECT_DIR" || exit 1
if [ ! -x "$ELECTRON_BIN" ]; then
  node "$PROJECT_DIR/scripts/ensure-electron.mjs" >/dev/null 2>&1 || true
fi
if [ ! -f "$PROJECT_DIR/dist/index.html" ] || [ ! -f "$PROJECT_DIR/dist-electron/main.cjs" ]; then
  npm run build >/dev/null 2>&1 || true
fi

exec "$ELECTRON_BIN" "$PROJECT_DIR"
`;

function writeAppBundle(bundlePath) {
  const contentsDir = path.join(bundlePath, 'Contents');
  const macosDir = path.join(contentsDir, 'MacOS');
  const resourcesDir = path.join(contentsDir, 'Resources');

  fs.mkdirSync(path.dirname(bundlePath), { recursive: true });
  fs.rmSync(bundlePath, { recursive: true, force: true });
  fs.mkdirSync(macosDir, { recursive: true });
  fs.mkdirSync(resourcesDir, { recursive: true });

  fs.copyFileSync(iconSrc, path.join(resourcesDir, 'AppIcon.icns'));
  fs.writeFileSync(path.join(contentsDir, 'Info.plist'), infoPlist, 'utf8');

  const launcherPath = path.join(macosDir, 'launcher');
  fs.writeFileSync(launcherPath, launcherScript, { encoding: 'utf8', mode: 0o755 });
  fs.chmodSync(launcherPath, 0o755);

  const now = new Date();
  fs.utimesSync(bundlePath, now, now);
}

// 1. Install into ~/Applications (indexed by Spotlight, Launchpad & Finder) and Desktop
writeAppBundle(userAppBundle);
console.log('Created Applications bundle:', userAppBundle);

if (fs.existsSync(desktopDir)) {
  writeAppBundle(desktopAppBundle);
  console.log('Created Desktop bundle:', desktopAppBundle);
}

// 2. Register with macOS LaunchServices so Spotlight & Finder pick it up immediately
const lsregister =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
if (fs.existsSync(lsregister)) {
  try {
    execFileSync(lsregister, ['-f', userAppBundle], { stdio: 'ignore' });
  } catch {
    // non-fatal
  }
}

// 3. Add to macOS Dock (if not already present)
let currentDock = '';
try {
  currentDock = execFileSync('defaults', ['read', 'com.apple.dock', 'persistent-apps'], {
    encoding: 'utf8',
  });
} catch {
  currentDock = '';
}

if (!currentDock.includes('Overleaf%20Without%20Limits.app') && !currentDock.includes(appName)) {
  try {
    const plistEntry = `<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>${userAppBundle}</string><key>_CFURLStringType</key><integer>0</integer></dict></dict></dict>`;
    execFileSync('defaults', [
      'write',
      'com.apple.dock',
      'persistent-apps',
      '-array-add',
      plistEntry,
    ]);
    console.log('Added to Dock persistent-apps:', userAppBundle);
  } catch {
    console.warn('Could not add to Dock persistent-apps.');
  }
} else {
  console.log('Already present in Dock persistent-apps.');
}

// 4. Refresh Dock so the new icon shows up immediately
try {
  execFileSync('killall', ['Dock'], { stdio: 'ignore' });
  console.log('Dock refreshed successfully!');
} catch {
  // ignore in headless sessions
}

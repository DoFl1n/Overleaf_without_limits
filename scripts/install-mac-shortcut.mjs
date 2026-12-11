import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const desktopDir = path.join(os.homedir(), 'Desktop');
const appName = 'Overleaf Without Limits.app';
const appBundle = path.join(desktopDir, appName);
const contentsDir = path.join(appBundle, 'Contents');
const macosDir = path.join(contentsDir, 'MacOS');
const resourcesDir = path.join(contentsDir, 'Resources');

// 1. Build clean .app bundle on Desktop
fs.rmSync(appBundle, { recursive: true, force: true });
fs.mkdirSync(macosDir, { recursive: true });
fs.mkdirSync(resourcesDir, { recursive: true });

const iconSrc = path.join(projectRoot, 'assets', 'AppIcon.icns');
fs.copyFileSync(iconSrc, path.join(resourcesDir, 'AppIcon.icns'));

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
  <string>0.1.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
fs.writeFileSync(path.join(contentsDir, 'Info.plist'), infoPlist, 'utf8');

const launcherScript = `#!/bin/zsh
export PATH="/Library/TeX/texbin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
PROJECT_DIR="${projectRoot}"
ELECTRON_BIN="$PROJECT_DIR/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"

cd "$PROJECT_DIR" || exit 1
if [ ! -f "$PROJECT_DIR/dist/index.html" ] || [ ! -f "$PROJECT_DIR/dist-electron/main.cjs" ]; then
  npm run build >/dev/null 2>&1
fi

exec "$ELECTRON_BIN" "$PROJECT_DIR"
`;
const launcherPath = path.join(macosDir, 'launcher');
fs.writeFileSync(launcherPath, launcherScript, { encoding: 'utf8', mode: 0o755 });
fs.chmodSync(launcherPath, 0o755);

// Touch bundle so Finder refreshes its custom icon immediately
const now = new Date();
fs.utimesSync(appBundle, now, now);
console.log('Created Desktop app bundle:', appBundle);

// 2. Add to macOS Dock (if not already present)
let currentDock = '';
try {
  currentDock = execFileSync('defaults', ['read', 'com.apple.dock', 'persistent-apps'], {
    encoding: 'utf8',
  });
} catch {
  currentDock = '';
}

const encodedUrl = `file://${encodeURI(appBundle).replace(/%20/g, '%20')}/`;
if (!currentDock.includes('Overleaf%20Without%20Limits.app') && !currentDock.includes(appName)) {
  const plistEntry = `<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>${appBundle}</string><key>_CFURLStringType</key><integer>0</integer></dict></dict></dict>`;
  execFileSync('defaults', [
    'write',
    'com.apple.dock',
    'persistent-apps',
    '-array-add',
    plistEntry,
  ]);
  console.log('Added to Dock persistent-apps:', encodedUrl);
} else {
  console.log('Already present in Dock persistent-apps.');
}

// 3. Restart Dock so the new icon shows up immediately
execFileSync('killall', ['Dock']);
console.log('Dock refreshed successfully!');

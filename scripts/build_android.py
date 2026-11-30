#!/usr/bin/env python3
"""Build an offline debug APK using installed Android SDK tools, with no Gradle downloads."""
import os
import argparse
from pathlib import Path
import shutil
import subprocess
import zipfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--debug', action='store_true', help='Enable Java and WebView debugging in a separate development APK')
ARGS = parser.parse_args()

ROOT = Path(__file__).resolve().parent.parent
SDK = Path(os.environ.get('ANDROID_HOME', os.environ.get('ANDROID_SDK_ROOT', str(Path.home() / 'Library/Android/sdk'))))
BUILD = ROOT / 'build/android'
OUT = ROOT / 'artifacts'
JAVA = os.environ.get('JAVA_HOME')
if not JAVA and shutil.which('/usr/libexec/java_home'):
    JAVA = subprocess.check_output(['/usr/libexec/java_home', '-v', '17'], text=True).strip()
ENV = dict(os.environ)
if JAVA:
    ENV['JAVA_HOME'] = JAVA
    ENV['PATH'] = str(Path(JAVA) / 'bin') + os.pathsep + ENV['PATH']

def run(*args):
    subprocess.run([str(a) for a in args], check=True, env=ENV, cwd=ROOT)

def version(path):
    return tuple(int(p) for p in path.name.replace('android-', '').split('.') if p.isdigit())

if not (SDK / 'build-tools').is_dir():
    raise SystemExit('Android SDK not found. Set ANDROID_HOME to your SDK folder.')
TOOLS = sorted((SDK / 'build-tools').iterdir(), key=version)[-1]
PLATFORM = SDK / 'platforms/android-34/android.jar'
if not PLATFORM.exists():
    PLATFORM = sorted((SDK / 'platforms').iterdir(), key=version)[-1] / 'android.jar'
BUILD.mkdir(parents=True, exist_ok=True)
OUT.mkdir(exist_ok=True)
CLASSES = BUILD / 'classes'
if CLASSES.exists():
    shutil.rmtree(CLASSES)
CLASSES.mkdir()
SRC = ROOT / 'android/app/src/main'
manifest = (SRC / 'AndroidManifest.xml').read_text()
manifest = manifest.replace('<application ', '<application android:debuggable="' + ('true' if ARGS.debug else 'false') + '" ', 1)
MANIFEST = BUILD / 'AndroidManifest.xml'
MANIFEST.write_text(manifest)
run(TOOLS / 'aapt2', 'compile', '--dir', SRC / 'res', '-o', BUILD / 'resources.zip')
run(TOOLS / 'aapt2', 'link', '-o', BUILD / 'unsigned.apk', '-I', PLATFORM, '--manifest', MANIFEST, '--min-sdk-version', '26', '--target-sdk-version', '34', BUILD / 'resources.zip')
bootclasspath = str(PLATFORM) + os.pathsep + str(TOOLS / 'core-lambda-stubs.jar')
run('javac', '-g' if ARGS.debug else '-g:none', '-source', '8', '-target', '8', '-encoding', 'UTF-8', '-bootclasspath', bootclasspath, '-d', CLASSES, *SRC.glob('java/**/*.java'))
run(TOOLS / 'd8', '--lib', PLATFORM, '--min-api', '26', '--output', BUILD, *CLASSES.glob('**/*.class'))
with zipfile.ZipFile(BUILD / 'unsigned.apk', 'a', compression=zipfile.ZIP_DEFLATED) as apk:
    apk.write(BUILD / 'classes.dex', 'classes.dex')
    # Bundle all UI and worker modules under the host's local asset path.
    for asset in (ROOT / 'web').rglob('*'):
        if asset.is_file():
            apk.write(asset, 'assets/web/' + str(asset.relative_to(ROOT / 'web')))
run(TOOLS / 'zipalign', '-f', '4', BUILD / 'unsigned.apk', BUILD / 'aligned.apk')
KEY = ROOT / '.keys/debug.keystore'
KEY.parent.mkdir(exist_ok=True)
if not KEY.exists():
    run('keytool', '-genkeypair', '-keystore', KEY, '-storepass', 'android', '-keypass', 'android', '-alias', 'androiddebugkey', '-dname', 'CN=Piecewise Local Debug', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000')
APK = OUT / ('piecewise-dev.apk' if ARGS.debug else 'piecewise-debug.apk')
run(TOOLS / 'apksigner', 'sign', '--ks', KEY, '--ks-pass', 'pass:android', '--key-pass', 'pass:android', '--out', APK, BUILD / 'aligned.apk')
run(TOOLS / 'apksigner', 'verify', '--verbose', APK)
print(f'\nAPK ready: {APK} ({APK.stat().st_size / 1024:.0f} KB)')

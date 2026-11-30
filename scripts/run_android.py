#!/usr/bin/env python3
"""Build, start an Android emulator if needed, install, and launch the development APK."""
import argparse
import os
import socket
from pathlib import Path
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parent.parent
SDK = Path(os.environ.get('ANDROID_HOME', os.environ.get('ANDROID_SDK_ROOT', str(Path.home() / 'Library/Android/sdk'))))
ADB = SDK / 'platform-tools/adb'
EMULATOR = SDK / 'emulator/emulator'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--serial', help='Explicit target device, for example emulator-5582')
parser.add_argument('--avd', help='AVD to start when no emulator is running')
args = parser.parse_args()

def run(*command, capture=False):
    return subprocess.run([str(x) for x in command], check=True, cwd=ROOT, text=True,
                          stdout=subprocess.PIPE if capture else None).stdout

if not ADB.is_file() or not EMULATOR.is_file():
    raise SystemExit('Android SDK not found. Set ANDROID_HOME to your installed SDK.')
run(sys.executable, ROOT / 'scripts/build_android.py', '--debug')
run(ADB, 'start-server')
rows = run(ADB, 'devices', capture=True).splitlines()[1:]
devices = [row.split()[0] for row in rows if len(row.split()) >= 2 and row.split()[1] == 'device']
serial = args.serial
process = None
if serial and serial not in devices:
    raise SystemExit(f'Device {serial} is not online. Run adb devices to inspect connections.')
if not serial:
    emulators = [device for device in devices if device.startswith('emulator-')]
    if len(emulators) > 1:
        raise SystemExit('Multiple emulators are running; choose one with --serial: ' + ', '.join(emulators))
    serial = emulators[0] if emulators else None
if not serial:
    avds = run(EMULATOR, '-list-avds', capture=True).strip().splitlines()
    if args.avd and args.avd not in avds:
        raise SystemExit(f'AVD not found: {args.avd}. Available: {", ".join(avds)}')
    if not avds:
        raise SystemExit('No Android virtual device found. Create an AVD in Android Studio Device Manager first.')
    avd = args.avd or avds[0]
    # Reserve this development port so a booting emulator is not mistaken for another device.
    port = 5582
    with socket.socket() as probe:
        try:
            probe.bind(('127.0.0.1', port))
        except OSError:
            raise SystemExit(f'Emulator port {port} is in use. Wait for it to boot, then rerun with --serial emulator-{port}.')
    serial = f'emulator-{port}'
    log = ROOT / 'build/emulator.log'
    with log.open('a') as output:
        process = subprocess.Popen([str(EMULATOR), '-avd', avd, '-read-only', '-no-snapshot', '-no-boot-anim', '-no-audio', '-port', str(port)],
                                   stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
    print(f'Starting {avd}; log: {log}', flush=True)
print(f'Waiting for {serial} to boot…', flush=True)
deadline = time.monotonic() + 150
while time.monotonic() < deadline:
    if process and process.poll() is not None:
        raise SystemExit('Emulator exited. Inspect build/emulator.log for details.')
    try:
        result = subprocess.run([str(ADB), '-s', serial, 'shell', 'getprop', 'sys.boot_completed'], capture_output=True, text=True, timeout=10)
    except subprocess.TimeoutExpired:
        continue
    if result.returncode == 0 and result.stdout.strip() == '1':
        break
    time.sleep(1)
else:
    raise SystemExit('Emulator boot timed out. Inspect build/emulator.log and rerun when the device is ready.')
run(ADB, '-s', serial, 'install', '--no-incremental', '-r', ROOT / 'artifacts/piecewise-dev.apk')
run(ADB, '-s', serial, 'shell', 'am', 'force-stop', 'com.piecewise.helper')
run(ADB, '-s', serial, 'shell', 'am', 'start', '-n', 'com.piecewise.helper/.MainActivity')
print(f'\nApp is running on {serial}. Open chrome://inspect/#devices in Chrome to debug the WebView.')
print(f'Logs: {ADB} -s {serial} logcat -s Piecewise AndroidRuntime:E')

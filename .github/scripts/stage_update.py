"""Builds the folder to upload to the update server from the signed APK.

usage: python3 .github/scripts/stage_update.py <folder with the APK> <new output folder> <files URL>

<files URL> is the public address of the folder that will receive Updates/.
The output is what Updates.java downloads:
  update_android.json       Android 9 and older, and apps up to version 14
  update_android_10.json    Android 10 and newer
  Updates/<channel>/app.apk
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys

PACKAGE = "com.aketsuky.aymusic"  # the debug app has another one and must never be published


def tool(name):
    """Newest version of an Android build tool."""
    found = glob.glob(os.path.join(os.environ["ANDROID_HOME"], "build-tools", "*", name))
    return max(found, key=lambda p: [int(n) for n in re.findall(r"\d+", p.split(os.sep)[-2])])


def version_code(apk):
    if subprocess.run([tool("apksigner"), "verify", apk], capture_output=True).returncode != 0:
        sys.exit("%s is not signed: Android would refuse to install it" % apk)
    badging = subprocess.run([tool("aapt2"), "dump", "badging", apk],
                             check=True, capture_output=True, text=True).stdout
    package, code = re.search(r"^package: name='([^']+)' versionCode='(\d+)'", badging).groups()
    if package != PACKAGE:
        sys.exit("%s is %s, expected %s" % (apk, package, PACKAGE))
    return int(code)


def stage(build, site, files_url):
    apks = glob.glob(os.path.join(build, "*.apk"))
    if len(apks) != 1:
        sys.exit("expected one APK in %s, found %d" % (build, len(apks)))
    code = version_code(apks[0])
    for channel in ("android", "android_10"):
        folder = os.path.join(site, "Updates", channel)
        os.makedirs(folder)
        shutil.copyfile(apks[0], os.path.join(folder, "app.apk"))
        url = "%s/Updates/%s/%%file%%" % (files_url.rstrip("/"), channel)
        manifest = {"info": url, "versionCode": code}
        if channel == "android":
            manifest = {"***INFOS***": url, **manifest}  # key read by apps up to version 14
        with open(os.path.join(site, "update_%s.json" % channel), "w") as f:
            json.dump(manifest, f, indent=4)
    print("versionCode %d" % code)


if __name__ == "__main__":
    os.umask(0o022)  # the web server must be able to read what we upload
    stage(*sys.argv[1:])

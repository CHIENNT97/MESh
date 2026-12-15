#!/usr/bin/env python3
"""Build luci-app-wifimesh_2.1.1-1_all.ipk with LF line endings and proper Unix modes."""

import io
import os
import tarfile
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC_DIR = os.path.join(ROOT, "src")
PKG_DIR = os.path.join(ROOT, "pkg")
OUT_IPK = os.path.join(ROOT, "luci-app-wifimesh_2.1.1-1_all.ipk")

EXEC_PATHS = {
    "etc/init.d/wifimesh",
    "etc/uci-defaults/99-wifimesh",
    "usr/libexec/wifimesh-scan",
    "usr/sbin/wifimeshd",
    "postinst",
    "prerm",
}


def to_lf_bytes(path: str) -> bytes:
    with open(path, "rb") as f:
        data = f.read()
    return data.replace(b"\r\n", b"\n")


def add_bytes(tf: tarfile.TarFile, arcname: str, data: bytes, mode: int, mtime: int):
    info = tarfile.TarInfo(name=arcname)
    info.size = len(data)
    info.mode = mode
    info.uid = 0
    info.gid = 0
    info.uname = "root"
    info.gname = "root"
    info.mtime = mtime
    tf.addfile(info, io.BytesIO(data))


def add_dir(tf: tarfile.TarFile, arcname: str, mtime: int):
    info = tarfile.TarInfo(name=arcname)
    info.type = tarfile.DIRTYPE
    info.mode = 0o755
    info.uid = 0
    info.gid = 0
    info.uname = "root"
    info.gname = "root"
    info.mtime = mtime
    tf.addfile(info)


def build_tar_gz(entries, mtime: int) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz", format=tarfile.USTAR_FORMAT) as tf:
        add_dir(tf, ".", mtime)
        seen_dirs = {"."}
        for arcname, data, mode in entries:
            parts = arcname.split("/")
            for i in range(2, len(parts)):
                d = "/".join(parts[:i])
                if d not in seen_dirs:
                    seen_dirs.add(d)
                    add_dir(tf, d, mtime)
            add_bytes(tf, arcname, data, mode, mtime)
    return buf.getvalue()


def main():
    mtime = int(time.time())

    # 1. control.tar.gz
    control_entries = []
    for fname in sorted(os.listdir(PKG_DIR)):
        fpath = os.path.join(PKG_DIR, fname)
        if not os.path.isfile(fpath):
            continue
        mode = 0o755 if fname in EXEC_PATHS else 0o644
        control_entries.append((f"./{fname}", to_lf_bytes(fpath), mode))
    control_tgz = build_tar_gz(control_entries, mtime)

    # 2. data.tar.gz
    data_entries = []
    for dirpath, _, filenames in sorted(os.walk(SRC_DIR)):
        for fname in sorted(filenames):
            fpath = os.path.join(dirpath, fname)
            rel = os.path.relpath(fpath, SRC_DIR).replace("\\", "/")
            mode = 0o755 if rel in EXEC_PATHS else 0o644
            data_entries.append((f"./{rel}", to_lf_bytes(fpath), mode))
    data_tgz = build_tar_gz(data_entries, mtime)

    # 3. Outer .ipk (gzipped tar used by OpenWrt opkg)
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz", format=tarfile.USTAR_FORMAT) as tf:
        add_bytes(tf, "./debian-binary", b"2.0\n", 0o644, mtime)
        add_bytes(tf, "./control.tar.gz", control_tgz, 0o644, mtime)
        add_bytes(tf, "./data.tar.gz", data_tgz, 0o644, mtime)

    with open(OUT_IPK, "wb") as f:
        f.write(buf.getvalue())

    print(f"Built {OUT_IPK} ({os.path.getsize(OUT_IPK)} bytes)")


if __name__ == "__main__":
    main()

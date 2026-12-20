"""Private, atomic persistence helpers for configuration files."""

import json
import os
import tempfile


def atomic_write_private_json(path, payload, *, fsync=False):
    """Write JSON through a unique owner-only file, then atomically publish it.

    ``mkstemp`` creates the file as ``0600`` before the first byte is written,
    independent of the process umask. Keeping it beside the destination makes
    ``os.replace`` atomic, and a unique name prevents concurrent writers from
    colliding on one predictable ``.tmp`` path.
    """
    _atomic_write(path, lambda f: json.dump(payload, f, indent=2), text=True, fsync=fsync)


def atomic_write_private_bytes(path, data, *, fsync=False):
    """Like :func:`atomic_write_private_json`, for raw bytes."""
    _atomic_write(path, lambda f: f.write(data), text=False, fsync=fsync)


def _atomic_write(path, write, *, text, fsync):
    directory = os.path.dirname(path) or '.'
    os.makedirs(directory, exist_ok=True)
    fd, temp_path = tempfile.mkstemp(
        prefix=f'.{os.path.basename(path)}.',
        suffix='.tmp',
        dir=directory,
        text=text,
    )

    try:
        with os.fdopen(fd, 'w' if text else 'wb', encoding='utf-8' if text else None) as file_obj:
            fd = None
            write(file_obj)
            if fsync:
                file_obj.flush()
                os.fsync(file_obj.fileno())
        os.replace(temp_path, path)
    except BaseException:
        if fd is not None:
            os.close(fd)
        try:
            os.unlink(temp_path)
        except FileNotFoundError:
            pass
        raise
